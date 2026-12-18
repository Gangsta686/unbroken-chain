// Camera check of one bet set. The phone watches the person, MediaPipe Pose finds the body points on
// the device, and lib/exerciseCoach counts the reps done right. Video is never recorded, saved or sent.
//
// Loaded only through CoachGate, so builds without the camera's native code never import this file.
//
// Coordinates: the native plugin turns the points upright (portrait, y down) in the camera frame and
// says whether that frame is already mirrored. The front camera preview is a mirror, so for an
// unmirrored front frame x becomes 1 - x; the coach and the skeleton then get what the person sees.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, Linking, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import {
  Camera,
  VisionCameraProxy,
  useCameraDevice,
  useCameraFormat,
  useCameraPermission,
  useFrameProcessor,
} from 'react-native-vision-camera';
import { useRunOnJS, useSharedValue } from 'react-native-worklets-core';
import { AppText } from '../components/AppText';
import { PoseSkeleton } from '../components/PoseSkeleton';
import { CoachDone, CoachNotice } from './CoachParts';
import { COACH_THRESHOLDS, createCoach } from '../../lib/exerciseCoach';
import { haptic } from '../../lib/haptics';
import {
  LANDMARK_COUNT,
  POSE_PLUGIN_NAME,
  VALUES_PER_LANDMARK,
  installPoseLandmarksPlugin,
  newPoseInstanceId,
  releasePoseDetector,
} from '../../modules/pose-landmarks';
import { useSession } from '../state/SessionContext';
import { useLock } from '../state/LockContext';
import { createStyles, PRESS_SCALE, radius, SCREEN_PADDING, space, themed, TOUCH } from '../theme';

// A 4:3 stream of about 640×480: the full sensor width, cheap to analyse, and the same shape for
// the preview and the analysed frames, so the skeleton lines up with the picture.
const FORMAT_FILTERS = [
  { videoAspectRatio: 4 / 3 },
  { videoResolution: { width: 640, height: 480 } },
  { photoAspectRatio: 4 / 3 },
  { fps: 30 },
];
const TARGET_FPS = 30;
const MIN_DELIVERY_MS = 25; // at most ~40 poses a second go to the JS thread; 30 fps with jitter all pass
const COUNTDOWN_FROM = 5; // time to put the phone down and step back
const BAD_REP_HINT_MS = 2500;
const PLANK_TICK_SECONDS = 10;
const WARNING_GAP_MS = 3000;
const AUTO_CLOSE_MS = 4000;
const CAMERA_PHASES = new Set(['setup', 'countdown', 'active']);
const ENGINE_ERRORS = new Set(['model', 'pixel_format']);
const CONFIDENCE = 0.5;
const PORTRAIT_4_3 = 3 / 4;
// No frames for longer than the coach's grace period (app in the background, screen locked):
// the coach is told the person was not seen, so a half-done rep is dropped, not joined across the pause.
const PAUSE_MS = (COACH_THRESHOLDS.outGraceMs ?? 500) + 1;
const ERROR_KEYS = Object.freeze({
  camera: ['coach.cameraErrorTitle', 'coach.cameraErrorText'],
  engine: ['coach.engineErrorTitle', 'coach.engineErrorText'],
  noCamera: ['coach.noCameraTitle', 'coach.noCameraText'],
});

// Over the video the look does not follow the theme: a dark scrim and light text read on any picture.
const VIDEO = themed(() => ({
  scrim: 'rgba(16,16,15,0.72)',
  scrimLight: 'rgba(16,16,15,0.5)',
  text: '#FFFFFF',
  text2: 'rgba(255,255,255,0.72)',
  idle: 'rgba(255,255,255,0.45)',
  good: '#3FB070',
  bad: '#F07167',
  button: '#FFFFFF',
  buttonPressed: '#E6E6E1',
  buttonText: '#141413',
  bone: 'rgba(255,255,255,0.85)',
  joint: '#FFFFFF',
}));

const EMPTY_VIEW = Object.freeze({ hasPerson: false, inFrame: false, good: 0, total: 0, issue: null });

const sameView = (a, b) =>
  a.hasPerson === b.hasPerson && a.inFrame === b.inFrame && a.good === b.good && a.total === b.total && a.issue === b.issue;

/** Flat native values → 33 points; for the mirrored front preview x is flipped. */
function toLandmarks(flat, isMirrored) {
  const points = new Array(LANDMARK_COUNT);
  for (let i = 0; i < LANDMARK_COUNT; i += 1) {
    const k = i * VALUES_PER_LANDMARK;
    points[i] = { x: isMirrored ? 1 - flat[k] : flat[k], y: flat[k + 1], z: flat[k + 2], visibility: flat[k + 3] };
  }
  return points;
}

/** Text of an issue code, or the fallback when the coach dictionary has no line for it. */
function issueText(t, code) {
  const key = `coachIssues.${code}`;
  const text = t(key);
  return text === key ? t('coach.issueFallback') : text;
}

/** How to place the phone for this exercise (one line or several), or the general advice. */
function setupText(t, exerciseKey) {
  const key = `coachSetup.${exerciseKey}`;
  const text = t(key);
  if (text !== key) return text;
  const lines = t.list(key);
  return lines.length > 0 ? lines.join('\n') : t('coach.setupFallback');
}

/**
 * The status line under the counter: tone of the dot, text, and a code that changes only when the
 * message does (screen readers hear the message when the code of a problem changes).
 */
function describeHint(t, view, phase, badIssue) {
  if (!view.hasPerson) return { tone: 'idle', text: t('coach.lookingForYou'), code: 'looking' };
  if (!view.inFrame) return { tone: 'bad', text: t('coach.notInView'), code: 'not_in_frame', isProblem: true };
  if (view.issue) return { tone: 'bad', text: issueText(t, view.issue), code: view.issue, isProblem: true };
  if (phase === 'active' && badIssue) return { tone: 'bad', text: issueText(t, badIssue), code: badIssue, isProblem: true };
  return { tone: 'good', text: phase === 'active' ? t('coach.keepGoing') : t('coach.inView'), code: 'ok' };
}

function useIsAppActive() {
  const [isActive, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setActive(state === 'active'));
    return () => sub.remove();
  }, []);
  return isActive;
}

/** Round icon button for the video (fixed light-on-dark look). */
function VideoIconButton({ icon, label, onPress }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
    >
      <Ionicons name={icon} size={22} color={VIDEO.text} />
    </Pressable>
  );
}

/** Main action on the video: a light button that reads on any picture, in either theme. */
function VideoButton({ label, onPress }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
    >
      <AppText variant="bodyStrong" color={VIDEO.buttonText}>
        {label}
      </AppText>
    </Pressable>
  );
}

function StatusLine({ tone, text }) {
  const dot = tone === 'good' ? VIDEO.good : tone === 'bad' ? VIDEO.bad : VIDEO.idle;
  return (
    <View style={styles.status}>
      <View style={[styles.statusDot, { backgroundColor: dot }]} />
      <AppText variant="body" color={VIDEO.text} style={styles.flex}>
        {text}
      </AppText>
    </View>
  );
}

/**
 * @param {{exerciseKey: string, target: number, unit: 'reps'|'seconds', setNumber: number, totalSets: number,
 *   onCancel: () => void, onCounted: () => void, onDone: () => void}} props
 */
function CoachScreenView({ exerciseKey, target, unit, setNumber, totalSets, onCancel, onCounted, onDone }) {
  const { t } = useSession();
  const lock = useLock();
  const insets = useSafeAreaInsets();
  const isAppActive = useIsAppActive();
  const { hasPermission, requestPermission } = useCameraPermission();
  const [wasDenied, setDenied] = useState(false);
  const [phase, setPhase] = useState('setup'); // setup | countdown | active | done | error
  const [failure, setFailure] = useState(null); // camera | engine | noCamera
  const [count, setCount] = useState(COUNTDOWN_FROM);
  const [position, setPosition] = useState('front');
  const [view, setView] = useState(EMPTY_VIEW);
  const [badIssue, setBadIssue] = useState(null);
  const [result, setResult] = useState(null);
  const [saveState, setSaveState] = useState(null); // saving | saved | failed

  const frontDevice = useCameraDevice('front');
  const backDevice = useCameraDevice('back');
  // A phone or tablet without a front camera gets the back one (and the other way round).
  const device = position === 'front' ? frontDevice ?? backDevice : backDevice ?? frontDevice;
  const canFlip = frontDevice != null && backDevice != null;
  const isFrontCamera = device?.position === 'front';
  const format = useCameraFormat(device, FORMAT_FILTERS);
  const fps = format ? Math.max(format.minFps, Math.min(TARGET_FPS, format.maxFps)) : undefined;

  // The coach needs the picture's width / height to measure angles; it is known from the first frame.
  const coachRef = useRef(null);
  const instanceId = useMemo(() => newPoseInstanceId(), []);
  const plugin = useMemo(() => {
    try {
      if (!installPoseLandmarksPlugin()) return null;
      return (
        VisionCameraProxy.initFrameProcessorPlugin(POSE_PLUGIN_NAME, {
          instanceId,
          minPoseDetectionConfidence: CONFIDENCE,
          minPosePresenceConfidence: CONFIDENCE,
          minTrackingConfidence: CONFIDENCE,
        }) ?? null
      );
    } catch {
      return null;
    }
  }, [instanceId]);

  const phaseRef = useRef(phase);
  const isFrontRef = useRef(isFrontCamera);
  isFrontRef.current = isFrontCamera;
  const finishedRef = useRef(false);
  const aliveRef = useRef(true);
  const lastTimeRef = useRef(null);
  const progressRef = useRef({ good: 0, total: 0, issue: null });
  const lastWarnAt = useRef(0);
  const badTimer = useRef(null);
  const skeletonRef = useRef(null);
  const onCountedRef = useRef(onCounted);
  onCountedRef.current = onCounted;
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const goTo = useCallback((next) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const fail = useCallback(
    (kind) => {
      if (finishedRef.current) return;
      setFailure(kind);
      goTo('error');
    },
    [goTo]
  );

  useEffect(() => {
    if (plugin == null) fail('engine');
  }, [plugin, fail]);

  // When the screen goes away: no more counting (a pose already on its way is ignored, so a set is
  // never marked after "Cancel"), and the detector's native memory is freed.
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      finishedRef.current = true;
      releasePoseDetector(instanceId);
      clearTimeout(badTimer.current);
    };
  }, [instanceId]);

  const flashBadRep = (issue) => {
    setBadIssue(issue);
    clearTimeout(badTimer.current);
    badTimer.current = setTimeout(() => setBadIssue(null), BAD_REP_HINT_MS);
  };

  /** The coach for this frame shape; a new shape (another camera) gets a new coach before the set starts. */
  const coachFor = (frameWidth, frameHeight) => {
    const aspect = frameWidth > 0 && frameHeight > 0 ? frameWidth / frameHeight : PORTRAIT_4_3;
    const current = coachRef.current;
    if (current && (phaseRef.current === 'active' || Math.abs(current.aspect - aspect) < 0.01)) return current.coach;
    const coach = createCoach(exerciseKey, { target, aspectRatio: aspect });
    coachRef.current = { aspect, coach };
    return coach;
  };

  /** Vibration: one kind for a rep done right, another for a rep that does not count. */
  const reactToProgress = (state) => {
    const prev = progressRef.current;
    if (state.unit === 'seconds') {
      if (Math.floor(state.good / PLANK_TICK_SECONDS) > Math.floor(prev.good / PLANK_TICK_SECONDS)) haptic.selection();
      const now = Date.now();
      if (state.issue && state.issue !== prev.issue && now - lastWarnAt.current > WARNING_GAP_MS) {
        haptic.warning();
        lastWarnAt.current = now;
      }
    } else if (state.total > prev.total) {
      if (state.lastRep?.ok) {
        haptic.medium();
      } else {
        haptic.error();
        flashBadRep(state.lastRep?.issue ?? null);
      }
    }
    progressRef.current = { good: state.good, total: state.total, issue: state.issue ?? null };
  };

  /** Marks the set on the server; "Try again" calls it once more without the camera. */
  const save = useCallback(async () => {
    setSaveState('saving');
    let outcome = null;
    try {
      outcome = await onCountedRef.current();
    } catch {
      outcome = null;
    }
    if (!aliveRef.current) return;
    if (outcome?.ok) {
      setSaveState('saved');
      haptic.success();
    } else {
      setSaveState('failed');
      haptic.error();
    }
  }, []);

  const finish = (state) => {
    finishedRef.current = true;
    setResult({ unit: state.unit, count: Math.floor(Math.min(state.good, state.target ?? target)) });
    goTo('done');
    save();
  };

  // Runs on the JS thread for each pose the frame processor hands over. Read through a ref, so the
  // worklet's bridge function is created once.
  const handlePoseRef = useRef(null);
  handlePoseRef.current = (error, time, frameWidth, frameHeight, flat, isFrameMirrored) => {
    if (finishedRef.current || phaseRef.current === 'error') return;
    if (error) {
      if (ENGINE_ERRORS.has(error)) fail('engine');
      return;
    }
    const hasPoints = Array.isArray(flat) && flat.length >= LANDMARK_COUNT * VALUES_PER_LANDMARK;
    // The preview of the front camera is a mirror; flip x only if the frame is not mirrored already.
    const landmarks = hasPoints ? toLandmarks(flat, isFrontRef.current && !isFrameMirrored) : null;
    skeletonRef.current?.show(landmarks, frameWidth, frameHeight);
    const prevTime = lastTimeRef.current;
    lastTimeRef.current = time;
    let state;
    try {
      const coach = coachFor(frameWidth, frameHeight);
      if (prevTime != null && time - prevTime > PAUSE_MS) coach.push({ t: prevTime + PAUSE_MS, landmarks: null });
      state = coach.push({ t: time, landmarks });
    } catch {
      fail('engine');
      return;
    }
    const isCounting = phaseRef.current === 'active';
    if (isCounting) reactToProgress(state);
    const next = {
      hasPerson: landmarks != null,
      inFrame: Boolean(state.inFrame),
      good: state.good,
      total: state.total,
      issue: state.issue ?? null,
    };
    setView((prev) => (sameView(prev, next) ? prev : next));
    if (isCounting && state.isDone) finish(state);
  };

  const busy = useSharedValue(false);
  const lastSent = useSharedValue(0);
  const deliver = useRunOnJS((error, time, frameWidth, frameHeight, flat, isFrameMirrored) => {
    busy.value = false;
    handlePoseRef.current?.(error, time, frameWidth, frameHeight, flat, isFrameMirrored);
  }, []);

  // Camera thread: detect on every frame, hand at most ~30 poses a second to JS, and skip while JS
  // is still busy with the previous one.
  const frameProcessor = useFrameProcessor(
    (frame) => {
      'worklet';
      if (plugin == null) return;
      const res = plugin.call(frame);
      if (res == null || busy.value) return;
      const time = res.t ?? 0;
      if (res.error == null && time - lastSent.value < MIN_DELIVERY_MS) return;
      busy.value = true;
      lastSent.value = time;
      deliver(res.error ?? null, time, res.w ?? 0, res.h ?? 0, res.landmarks ?? null, res.mirrored === true);
    },
    [plugin, deliver, busy, lastSent]
  );

  // Countdown, then counting from zero.
  useEffect(() => {
    if (phase !== 'countdown') return undefined;
    if (count === 0) {
      coachRef.current?.coach.reset();
      progressRef.current = { good: 0, total: 0, issue: null };
      setView((prev) => ({ ...prev, good: 0, total: 0, issue: null }));
      setBadIssue(null);
      goTo('active');
      return undefined;
    }
    haptic.selection();
    const id = setTimeout(() => setCount((c) => c - 1), 1000);
    return () => clearTimeout(id);
  }, [phase, count, goTo]);

  // Closes by itself only once the server has saved the set.
  useEffect(() => {
    if (saveState !== 'saved') return undefined;
    const id = setTimeout(() => onDoneRef.current(), AUTO_CLOSE_MS);
    return () => clearTimeout(id);
  }, [saveState]);

  // Screen readers: the counter is a live region; a hint is announced only when the problem changes,
  // not on every frame.
  const hintInfo = describeHint(t, view, phase, badIssue);
  const announcedRef = useRef(null);
  const isWatching = hasPermission && (phase === 'setup' || phase === 'active');
  useEffect(() => {
    if (!isWatching) return;
    const code = hintInfo.isProblem ? hintInfo.code : null;
    if (code === announcedRef.current) return;
    announcedRef.current = code;
    if (code) AccessibilityInfo.announceForAccessibility(hintInfo.text);
  }, [isWatching, hintInfo.isProblem, hintInfo.code, hintInfo.text]);

  useEffect(() => {
    if (hasPermission && device == null && CAMERA_PHASES.has(phase)) {
      // Devices are listed asynchronously; give the list a moment before calling it missing.
      const id = setTimeout(() => fail('noCamera'), 1500);
      return () => clearTimeout(id);
    }
    return undefined;
  }, [hasPermission, device, phase, fail]);

  const start = () => {
    setCount(COUNTDOWN_FROM);
    goTo('countdown');
  };

  const flip = () => {
    if (!canFlip) return;
    skeletonRef.current?.show(null, 0, 0);
    setPosition(isFrontCamera ? 'back' : 'front');
  };

  const askPermission = async () => {
    const isGranted = await requestPermission();
    if (!isGranted) setDenied(true);
  };

  const onCameraError = useCallback(
    (error) => {
      if (String(error?.code ?? '').startsWith('permission/')) setDenied(true);
      else fail('camera');
    },
    [fail]
  );

  // ---- Screens without the camera ----

  if (phase === 'done' && result) {
    return (
      <CoachDone
        t={t}
        setNumber={setNumber}
        totalSets={totalSets}
        unit={result.unit}
        count={result.count}
        status={saveState ?? 'saving'}
        onRetry={save}
        onClose={onDone}
      />
    );
  }
  if (phase === 'error') {
    const [titleKey, textKey] = ERROR_KEYS[failure] ?? ERROR_KEYS.camera;
    return (
      <CoachNotice
        t={t}
        title={t(titleKey)}
        text={t(textKey)}
        onBack={onCancel}
        primary={{ label: t('common.back'), onPress: onCancel }}
      />
    );
  }
  if (!hasPermission) {
    return wasDenied ? (
      <CoachNotice
        t={t}
        title={t('coach.deniedTitle')}
        text={t('coach.deniedText')}
        note={t('coach.privacy')}
        onBack={onCancel}
        primary={{ label: t('coach.openSettings'), onPress: () => Linking.openSettings().catch(() => {}) }}
        secondary={{ label: t('common.cancel'), onPress: onCancel }}
      />
    ) : (
      <CoachNotice
        t={t}
        title={t('coach.permissionTitle')}
        text={t('coach.permissionText')}
        note={t('coach.privacy')}
        onBack={onCancel}
        primary={{ label: t('coach.allowCamera'), onPress: askPermission }}
        secondary={{ label: t('common.cancel'), onPress: onCancel }}
      />
    );
  }

  // ---- Camera ----

  const isLockedOut = lock.settings.enabled && lock.isLocked;
  const isCameraOn = device != null && CAMERA_PHASES.has(phase) && isAppActive && !isLockedOut;
  const unitLabel = unit === 'seconds' ? t('coach.unitSeconds') : t('coach.unitReps');
  const good = Math.floor(view.good);
  const missed = Math.max(0, view.total - view.good);

  return (
    <View style={styles.fill}>
      <StatusBar style="light" />
      {device ? (
        <Camera
          style={StyleSheet.absoluteFill}
          device={device}
          format={format}
          fps={fps}
          isActive={isCameraOn}
          pixelFormat="rgb"
          isMirrored={false}
          photo={false}
          video={false}
          audio={false}
          enableZoomGesture={false}
          resizeMode="cover"
          frameProcessor={plugin ? frameProcessor : undefined}
          onError={onCameraError}
        />
      ) : null}
      <PoseSkeleton ref={skeletonRef} boneColor={VIDEO.bone} jointColor={VIDEO.joint} />

      <View style={[styles.topBar, { paddingTop: insets.top + space.sm }]}>
        <VideoIconButton icon="close" label={t('common.cancel')} onPress={onCancel} />
        <View style={styles.title}>
          <AppText variant="label" color={VIDEO.text} numberOfLines={1}>
            {t(`coach.names.${exerciseKey}`)}
          </AppText>
          <AppText variant="small" color={VIDEO.text2} numberOfLines={1}>
            {t('coach.setOf', { n: setNumber, total: totalSets })}
          </AppText>
        </View>
        {phase === 'setup' && canFlip ? (
          <VideoIconButton icon="camera-reverse-outline" label={t('coach.flipCamera')} onPress={flip} />
        ) : (
          <View style={styles.iconSpacer} />
        )}
      </View>

      {phase === 'countdown' ? (
        <View style={styles.countdownWrap} pointerEvents="none">
          <View style={styles.countdown} accessibilityLiveRegion="assertive">
            <AppText variant="display" color={VIDEO.text} style={styles.countdownNumber}>
              {count}
            </AppText>
            <AppText variant="meta" color={VIDEO.text2}>
              {t('coach.getReady')}
            </AppText>
          </View>
        </View>
      ) : null}

      <View style={[styles.bottom, { paddingBottom: insets.bottom + space.lg }]}>
        {phase === 'active' ? (
          <View style={styles.panel}>
            <View
              accessible
              accessibilityLabel={t('coach.counterLabel', { good, target })}
              accessibilityLiveRegion="polite"
              style={styles.counter}
            >
              <View style={styles.counterRow}>
                <AppText variant="display" color={VIDEO.text} style={styles.counterNumber} isNumeric>
                  {good}
                </AppText>
                <AppText variant="h2" color={VIDEO.text2} isNumeric>
                  {t('coach.ofTarget', { target })}
                </AppText>
              </View>
              <AppText variant="meta" color={VIDEO.text2}>
                {unitLabel}
              </AppText>
            </View>
            <StatusLine tone={hintInfo.tone} text={hintInfo.text} />
            {unit !== 'seconds' && missed > 0 ? (
              <AppText variant="meta" color={VIDEO.text2} isNumeric>
                {t('coach.notCounted', { count: missed })}
              </AppText>
            ) : null}
          </View>
        ) : (
          <View style={styles.panel}>
            <View style={styles.gap4}>
              <AppText variant="h3" color={VIDEO.text} accessibilityRole="header">
                {t('coach.setupTitle')}
              </AppText>
              <AppText variant="body" color={VIDEO.text2}>
                {setupText(t, exerciseKey)}
              </AppText>
              <AppText variant="meta" color={VIDEO.text2}>
                {unit === 'seconds' ? t('coach.goalSeconds', { count: target }) : t('coach.goalReps', { count: target })}
              </AppText>
            </View>
            <StatusLine tone={hintInfo.tone} text={hintInfo.text} />
            {phase === 'setup' ? <VideoButton label={t('coach.start')} onPress={start} /> : null}
            <AppText variant="small" color={VIDEO.text2}>
              {t('coach.privacy')}
            </AppText>
          </View>
        )}
      </View>
    </View>
  );
}

const ICON_BUTTON = 44;
const COUNTDOWN_BOX = 144;

const styles = createStyles(() => ({
  fill: { flex: 1, backgroundColor: '#000000' },
  flex: { flex: 1, minWidth: 0 },
  gap4: { gap: space.xs },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: SCREEN_PADDING,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  title: {
    flex: 1,
    minHeight: ICON_BUTTON,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.md,
    backgroundColor: VIDEO.scrimLight,
    justifyContent: 'center',
  },
  iconButton: {
    width: ICON_BUTTON,
    height: ICON_BUTTON,
    borderRadius: ICON_BUTTON / 2,
    backgroundColor: VIDEO.scrimLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconSpacer: { width: ICON_BUTTON, height: ICON_BUTTON },
  pressed: { transform: [{ scale: PRESS_SCALE }], backgroundColor: VIDEO.scrim },
  countdownWrap: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  countdown: {
    width: COUNTDOWN_BOX,
    height: COUNTDOWN_BOX,
    borderRadius: radius.xl,
    backgroundColor: VIDEO.scrim,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
  },
  countdownNumber: { fontSize: 64, lineHeight: 72 },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: SCREEN_PADDING },
  panel: { borderRadius: radius.lg, backgroundColor: VIDEO.scrim, padding: space.xl, gap: space.md },
  counter: { gap: space.xs },
  counterRow: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm },
  counterNumber: { fontSize: 56, lineHeight: 60 },
  status: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  statusDot: { width: 8, height: 8, borderRadius: 4, marginTop: 7 },
  button: {
    minHeight: TOUCH,
    borderRadius: radius.md,
    paddingHorizontal: space.xl,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: VIDEO.button,
  },
  buttonPressed: { backgroundColor: VIDEO.buttonPressed, transform: [{ scale: PRESS_SCALE }] },
}));

// Memoised: CoachGate re-renders on every bet or group update (loads, clock ticks); its props to
// this screen are stable, so the camera screen does not re-render with them.
export const CoachScreen = React.memo(CoachScreenView);
