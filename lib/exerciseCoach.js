'use strict';

/**
 * Exercise coach for the weekly bet: counts correct repetitions from MediaPipe Pose landmarks
 * (33 BlazePose points, one person) and names the technique mistake when a repetition does not count.
 *
 * Pure JavaScript without dependencies, meant to run on the device next to the camera
 * (15–30 frames a second). Every decision uses joint angles and length ratios, never absolute
 * positions, so the distance to the phone does not matter. Left/right labels are never trusted:
 * side-view exercises take whichever side of the body is seen better, front-view checks are
 * symmetric, so a mirrored front camera works the same.
 *
 * How a repetition is judged (see createRepCycle): the person has to start from the rest
 * position (standing, arms straight, lying flat), go past a "started" threshold, and come back
 * to rest. The repetition counts as good only if the depth threshold was reached on the way and
 * no form check fired for a noticeable part of it. Turning back early in either direction is an
 * attempt with an issue code. Smoothing (One Euro filter), hysteresis between every pair of
 * thresholds and minimum/maximum durations keep jitter from producing repetitions.
 */

const { EXERCISES } = require('./challengeUtils');

/** MediaPipe BlazePose landmark indices. */
const LANDMARK = Object.freeze({
  nose: 0,
  leftEyeInner: 1,
  leftEye: 2,
  leftEyeOuter: 3,
  rightEyeInner: 4,
  rightEye: 5,
  rightEyeOuter: 6,
  leftEar: 7,
  rightEar: 8,
  mouthLeft: 9,
  mouthRight: 10,
  leftShoulder: 11,
  rightShoulder: 12,
  leftElbow: 13,
  rightElbow: 14,
  leftWrist: 15,
  rightWrist: 16,
  leftPinky: 17,
  rightPinky: 18,
  leftIndex: 19,
  rightIndex: 20,
  leftThumb: 21,
  rightThumb: 22,
  leftHip: 23,
  rightHip: 24,
  leftKnee: 25,
  rightKnee: 26,
  leftAnkle: 27,
  rightAnkle: 28,
  leftHeel: 29,
  rightHeel: 30,
  leftFootIndex: 31,
  rightFootIndex: 32,
});

const LANDMARK_COUNT = 33;

/** Every issue code the coach can report. Hints live in lib/strings (coachIssues.<code>). */
const ISSUE_CODES = Object.freeze([
  'not_in_frame',
  'turn_sideways',
  'face_camera',
  'squat_shallow',
  'squat_lean',
  'squat_not_extended',
  'pushup_shallow',
  'pushup_not_extended',
  'hips_sagging',
  'hips_high',
  'knees_bent',
  'lunge_shallow',
  'lunge_not_extended',
  'crunch_small',
  'crunch_not_lowered',
  'burpee_no_plank',
  'burpee_no_jump',
  'jacks_arms',
  'jacks_legs',
]);

/**
 * Where to put the phone for each exercise: 'side' — the person stands (or lies) side-on to the camera,
 * 'front' — facing it. Squats and lunges are also understood from the front, less precisely.
 */
const EXERCISE_VIEW = Object.freeze({
  squats: 'side',
  pushups: 'side',
  plank: 'side',
  lunges: 'side',
  crunches: 'side',
  burpees: 'side',
  jumpingJacks: 'front',
});

/**
 * Thresholds in one place. Angles are in degrees, ratios are dimensionless, times in milliseconds.
 * For a repetition: rest — back at the start position, start — the movement has clearly begun,
 * depth — what a correct repetition must reach, rev — how far the signal has to come back from
 * its extreme before we believe the direction changed (hysteresis against jitter).
 */
const COACH_THRESHOLDS = Object.freeze({
  // MediaPipe visibility: 0.5 is the value the library itself uses to draw a point.
  visMin: 0.5,
  // Points that are allowed to be partly hidden (far leg in a side view, wrists in fast motion).
  visSoft: 0.3,
  // A point this far outside the picture (share of the frame) is treated as not visible.
  edge: 0.03,
  // Missing frames shorter than this do not pause counting (blur, one bad detection).
  outGraceMs: 500,
  // After a longer gap the smoothing restarts instead of gliding from stale positions.
  filterResetMs: 400,
  // Longest step that still counts towards plank time (drops of a few frames are fine).
  dtCapMs: 250,
  // A form problem must last this long to be shown live (one noisy frame is not a mistake).
  confirmMs: 200,
  // ...and must cover this much of a repetition (absolute floor and share) to fail it.
  formMinMs: 150,
  formShare: 0.2,
  // Shoulder and hip width against torso length: ~0.65 facing the camera, ~0.1 side-on.
  view: { frontEnter: 0.5, sideEnter: 0.35, firstGuess: 0.42 },
  smoothing: { minCutoff: 1.5, beta: 4, dCutoff: 1 },
  squats: {
    // Side view, knee angle hip–knee–ankle. Below 100° the thigh is near parallel. MediaPipe rarely gives
    // more than 150–165° for a person standing upright (and less at the brief top of a fast rep),
    // so "straightened up" is 145°.
    side: { rest: 145, start: 130, depth: 100, rev: 15 },
    // Front view, vertical thigh length against the standing one: 1 standing, ~0.5 near parallel.
    front: { rest: 0.85, start: 0.75, depth: 0.55, rev: 0.12 },
    // Torso angle from vertical. Bodyweight squats to parallel usually lean 30–45°.
    leanSide: 55,
    leanFront: 60,
    minMs: 500,
    maxMs: 10000,
  },
  pushups: {
    // Elbow angle shoulder–elbow–wrist: 160–170° arms straight. The textbook bottom is 90°; on real
    // side-view video MediaPipe gives 80–95° for a chest-to-floor push-up and the bottom lasts one or two
    // frames, so the limit is 100°.
    rest: 150,
    start: 135,
    depth: 100,
    rev: 15,
    minMs: 500,
    maxMs: 10000,
  },
  // Shared by push-ups, plank and the burpee plank.
  body: {
    // Line shoulder–ankle against the floor: in a plank or push-up it stays under ~30°.
    horizontalEnter: 40,
    horizontalExit: 50,
    // Bend at the hip, 180° minus angle shoulder–hip–ankle. 15° is about 8–10 cm of sag on an adult.
    sagEnter: 15,
    sagExit: 11,
    // Hips up: a slight pike is common and harmless, so the limit is looser.
    pikeEnter: 22,
    pikeExit: 18,
    // Knee angle hip–knee–ankle below this means knees bent or on the floor.
    kneeMin: 145,
    kneeExit: 150,
    // Plank: elbow (or wrist) below the shoulder by this share of the torso — the body is propped up,
    // not lying on the floor.
    supportMin: 0.3,
  },
  lunges: {
    // Side view: height of the lower (back) knee above the floor against leg length (hip–knee–ankle).
    // ~0.55 standing, 0.45 in a split stance, under 0.15 when the back knee nearly touches the floor;
    // 0.25 is about 20 cm above the floor for an adult.
    side: { rest: 0.4, start: 0.32, depth: 0.25, rev: 0.08 },
    // ...and the front (higher) knee clearly bent. 90° is the textbook angle; MediaPipe gives 100–120°
    // for good lunges seen from the side.
    frontKneeMax: 125,
    // Front view, shorter vertical thigh length against the standing one.
    front: { rest: 0.85, start: 0.75, depth: 0.45, rev: 0.12 },
    minMs: 600,
    maxMs: 10000,
  },
  crunches: {
    // Rise of the hip–shoulder line above its lying angle. A crunch lifts the shoulder blades:
    // 20–30°; a sit-up goes much higher (also counts).
    rest: 8,
    start: 12,
    depth: 20,
    rev: 6,
    // Above this torso angle the person is sitting, so a set cannot start from here.
    lyingMax: 45,
    // Hip height above the floor against the torso length: lying ~0.2, standing ~1.8.
    hipLowMax: 0.8,
    // Lying angle is learned, within these limits (a pillow or a tilted phone, not a crunch).
    baselineMin: -10,
    baselineMax: 15,
    // How fast the learned lying angle follows the body: down (lying flatter) and up.
    baselineDownMs: 300,
    baselineUpMs: 4000,
    minMs: 400,
    maxMs: 10000,
  },
  burpees: {
    // Shoulder height above the floor against the standing one.
    standRatio: 0.8,
    lowRatio: 0.55,
    standLeanMax: 35,
    // Plank inside the burpee: body line near horizontal, hips and knees open.
    plankElevMax: 30,
    plankHipMin: 140,
    plankKneeMin: 130,
    plankMinMs: 150,
    // Front view fallback: shoulders low and torso foreshortened.
    plankFrontRatio: 0.45,
    plankFrontTorso: 0.6,
    // Feet (toes included) off the floor by this share of the standing shoulder height (~5 cm).
    jumpRatio: 0.035,
    // After standing up, a jump or raised arms is expected within this time.
    riseWindowMs: 2000,
    minMs: 1000,
    maxMs: 15000,
  },
  jumpingJacks: {
    // Wrist height above the shoulders in torso lengths: about -1 with the arms down.
    armsRest: -0.25,
    armsStart: 0,
    // Hands above the head: both wrists above the nose by a quarter of the torso (the top of the head is
    // ~0.25 torso above the nose). Shoulders rise with the arms, so the nose is the steadier reference.
    armsUpOverNose: 0.25,
    // Fallback when the face is not visible: wrists above the shoulders.
    armsUp: 0.6,
    // Ankle spread against shoulder width: ~0.6 feet together, 1.5–2 in the jump.
    legsRest: 1.05,
    legsStart: 1.25,
    legsApart: 1.3,
    minMs: 300,
    maxMs: 4000,
  },
});

const DEFAULT_ASPECT = 3 / 4;
const T = COACH_THRESHOLDS;

const SIDE = Object.freeze({
  left: Object.freeze({
    shoulder: LANDMARK.leftShoulder,
    elbow: LANDMARK.leftElbow,
    wrist: LANDMARK.leftWrist,
    hip: LANDMARK.leftHip,
    knee: LANDMARK.leftKnee,
    ankle: LANDMARK.leftAnkle,
    heel: LANDMARK.leftHeel,
    foot: LANDMARK.leftFootIndex,
  }),
  right: Object.freeze({
    shoulder: LANDMARK.rightShoulder,
    elbow: LANDMARK.rightElbow,
    wrist: LANDMARK.rightWrist,
    hip: LANDMARK.rightHip,
    knee: LANDMARK.rightKnee,
    ankle: LANDMARK.rightAnkle,
    heel: LANDMARK.rightHeel,
    foot: LANDMARK.rightFootIndex,
  }),
});

const FEET = Object.freeze([
  LANDMARK.leftAnkle,
  LANDMARK.rightAnkle,
  LANDMARK.leftHeel,
  LANDMARK.rightHeel,
  LANDMARK.leftFootIndex,
  LANDMARK.rightFootIndex,
]);

const EXERCISE_BY_KEY = Object.freeze(Object.fromEntries(EXERCISES.map((e) => [e.key, e])));

// ---------------------------------------------------------------------------------------------
// Math helpers. Points are {x, y} with x already multiplied by the frame aspect ratio, so both axes
// are in the same units (frame heights) and angles are true angles.

const DEG = 180 / Math.PI;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** Angle at b in the triangle a–b–c, 0..180. NaN when a segment has no length. */
function angleAt(a, b, c) {
  const v1x = a.x - b.x;
  const v1y = a.y - b.y;
  const v2x = c.x - b.x;
  const v2y = c.y - b.y;
  const norm = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
  if (!(norm > 1e-9)) return NaN;
  return Math.acos(clamp((v1x * v2x + v1y * v2y) / norm, -1, 1)) * DEG;
}

/** Angle of segment a–b above the horizontal, 0..90, whichever way the person faces. */
function elevation(a, b) {
  return Math.atan2(Math.abs(a.y - b.y), Math.abs(a.x - b.x)) * DEG;
}

/** Signed angle of the hip → shoulder line above the horizontal: negative when the shoulders are lower. */
function riseAngle(hip, shoulder) {
  return Math.atan2(hip.y - shoulder.y, Math.abs(shoulder.x - hip.x)) * DEG;
}

/** Torso angle from vertical (hip → shoulder): 0 upright, 90 horizontal, more when the head is lower. */
function leanFromVertical(hip, shoulder) {
  return Math.atan2(Math.abs(shoulder.x - hip.x), hip.y - shoulder.y) * DEG;
}

/**
 * Bend at the hip in a horizontal body: 180° minus angle shoulder–hip–ankle, positive when the hip is
 * below the shoulder–ankle line (sagging), negative when it is above (hips high). Image y grows downwards,
 * so "below" is larger y whichever way the person faces.
 */
function hipDeviation(s, h, a) {
  const ang = angleAt(s, h, a);
  if (!Number.isFinite(ang)) return NaN;
  const dx = a.x - s.x;
  const dy = a.y - s.y;
  const len2 = dx * dx + dy * dy;
  const k = len2 > 1e-12 ? ((h.x - s.x) * dx + (h.y - s.y) * dy) / len2 : 0;
  const lineY = s.y + k * dy;
  return h.y > lineY ? 180 - ang : -(180 - ang);
}

/** Smoothing factor of an exponential average with time constant tauMs for a step of dtMs. */
const emaAlpha = (dtMs, tauMs) => (dtMs > 0 ? 1 - Math.exp(-dtMs / tauMs) : 0);

// ---------------------------------------------------------------------------------------------
// One Euro filter (Casiez et al., 2012): little smoothing in fast movement (no lag at the bottom of a
// squat), strong smoothing when still (no jitter at rest).

function lowpassAlpha(cutoffHz, dtSec) {
  const tau = 1 / (2 * Math.PI * cutoffHz);
  return 1 / (1 + tau / dtSec);
}

function createOneEuro({ minCutoff, beta, dCutoff }) {
  let x = null;
  let dx = 0;
  return {
    filter(value, dtSec) {
      if (x === null || !(dtSec > 0)) {
        if (x === null) x = value;
        return x;
      }
      const rawDx = (value - x) / dtSec;
      dx += lowpassAlpha(dCutoff, dtSec) * (rawDx - dx);
      const cutoff = minCutoff + beta * Math.abs(dx);
      x += lowpassAlpha(cutoff, dtSec) * (value - x);
      return x;
    },
    reset() {
      x = null;
      dx = 0;
    },
  };
}

function createLandmarkFilters() {
  const filters = Array.from({ length: LANDMARK_COUNT }, () => ({
    x: createOneEuro(T.smoothing),
    y: createOneEuro(T.smoothing),
  }));
  return {
    at: (i) => filters[i],
    reset() {
      for (const f of filters) {
        f.x.reset();
        f.y.reset();
      }
    },
  };
}

/** Smoothed points and visibility of one frame. */
function buildFrame(raw, aspect, filters, dtSec) {
  const pts = new Array(LANDMARK_COUNT);
  const vis = new Array(LANDMARK_COUNT);
  for (let i = 0; i < LANDMARK_COUNT; i += 1) {
    const lm = raw[i];
    const x = Number(lm?.x);
    const y = Number(lm?.y);
    if (!lm || !Number.isFinite(x) || !Number.isFinite(y)) {
      pts[i] = null;
      vis[i] = 0;
      continue;
    }
    const inside = x >= -T.edge && x <= 1 + T.edge && y >= -T.edge && y <= 1 + T.edge;
    const rawVis = lm.visibility ?? lm.presence;
    const v = rawVis === undefined || rawVis === null ? 1 : clamp(Number(rawVis) || 0, 0, 1);
    vis[i] = inside ? v : 0;
    const f = filters.at(i);
    pts[i] = { x: f.x.filter(x * aspect, dtSec), y: f.y.filter(y, dtSec) };
  }
  return {
    p: (i) => pts[i],
    v: (i) => vis[i],
    ok: (i, min = T.visMin) => pts[i] !== null && vis[i] >= min,
  };
}

/** Lowest visible point of the feet (largest y) — where the floor is. */
function feetY(f) {
  let y = -Infinity;
  for (const i of FEET) if (f.ok(i, T.visSoft) && f.p(i).y > y) y = f.p(i).y;
  return Number.isFinite(y) ? y : null;
}

const sideOk = (f, side, parts, min = T.visMin) => parts.every((part) => f.ok(SIDE[side][part], min));
const bothOk = (f, parts, min = T.visMin) => sideOk(f, 'left', parts, min) && sideOk(f, 'right', parts, min);
const pick = (f, side) => {
  const s = SIDE[side];
  return {
    shoulder: f.p(s.shoulder),
    elbow: f.p(s.elbow),
    wrist: f.p(s.wrist),
    hip: f.p(s.hip),
    knee: f.p(s.knee),
    ankle: f.p(s.ankle),
  };
};

// ---------------------------------------------------------------------------------------------
// Building blocks shared by the exercises.

/** Running maximum that slowly forgets (ratePerSec share per second) — "standing" reference lengths. */
function createDecayingMax(ratePerSec = 0.03) {
  let value = null;
  return {
    update(x, dtMs) {
      if (!Number.isFinite(x)) return value;
      if (value === null || x >= value) value = x;
      else value = Math.max(x, value * (1 - ratePerSec * (dtMs / 1000)));
      return value;
    },
    get value() {
      return value;
    },
    reset() {
      value = null;
    },
  };
}

/** Which side of the body is seen better, with hysteresis so it does not flip every frame. */
function createSidePicker(parts) {
  let side = null;
  const score = { left: null, right: null };
  return {
    update(f, dtMs) {
      for (const s of ['left', 'right']) {
        const raw = parts.reduce((sum, part) => sum + f.v(SIDE[s][part]), 0);
        score[s] = score[s] === null ? raw : score[s] + emaAlpha(dtMs, 400) * (raw - score[s]);
      }
      const margin = 0.1 * parts.length;
      if (side === null) side = score.left >= score.right ? 'left' : 'right';
      else if (score[side === 'left' ? 'right' : 'left'] > score[side] + margin) {
        side = side === 'left' ? 'right' : 'left';
      }
      return side;
    },
    get side() {
      return side;
    },
    reset() {
      side = null;
      score.left = null;
      score.right = null;
    },
  };
}

/**
 * Facing the camera or side-on: shoulder and hip width against torso length.
 * Works for standing and lying bodies alike (in a side view both shoulders overlap).
 */
function createViewDetector() {
  let ema = null;
  let view = null;
  return {
    update(f, dtMs) {
      const ls = f.p(LANDMARK.leftShoulder);
      const rs = f.p(LANDMARK.rightShoulder);
      const lh = f.p(LANDMARK.leftHip);
      const rh = f.p(LANDMARK.rightHip);
      if (!ls || !rs || !lh || !rh) return view;
      const torso = dist(mid(ls, rs), mid(lh, rh));
      if (!(torso > 1e-6)) return view;
      const ratio = (dist(ls, rs) + dist(lh, rh)) / (2 * torso);
      ema = ema === null ? ratio : ema + emaAlpha(dtMs, 300) * (ratio - ema);
      if (view === null) view = ema >= T.view.firstGuess ? 'front' : 'side';
      else if (view === 'side' && ema > T.view.frontEnter) view = 'front';
      else if (view === 'front' && ema < T.view.sideEnter) view = 'side';
      return view;
    },
    get view() {
      return view;
    },
    reset() {
      ema = null;
      view = null;
    },
  };
}

/**
 * A form check with hysteresis: `value` above `enter` switches it on, below `exit` off.
 * `live` — the problem is happening now (held for confirmMs); `flagged(duration)` — it covered enough
 * of the repetition to fail it.
 */
function createFormCheck(code, enter, exit) {
  let on = false;
  let runMs = 0;
  let overMs = 0;
  return {
    code,
    update(value, dtMs, inRep) {
      if (!Number.isFinite(value)) {
        on = false;
        runMs = 0;
        return;
      }
      on = on ? value > exit : value > enter;
      runMs = on ? runMs + dtMs : 0;
      if (on && inRep) overMs += dtMs;
    },
    get live() {
      return runMs >= T.confirmMs;
    },
    flagged(durMs) {
      return overMs >= Math.max(T.formMinMs, T.formShare * durMs);
    },
    resetRep() {
      overMs = 0;
    },
    reset() {
      on = false;
      runMs = 0;
      overMs = 0;
    },
  };
}

/** Thresholds of a signal that falls during the movement (an angle closing), turned into "depth". */
const falling = ({ rest, start, depth, rev }) => ({ rest: -rest, start: -start, depth: -depth, rev });

/**
 * One repetition of a one-dimensional movement. `d` grows into the movement ("depth"):
 * rest < start < depth. Phases: idle (waiting for the start position) → rest → down → up → rest.
 * Emits {kind: 'rep', reached, partial, dur} when the person is back at rest, or — if `partial` is
 * enabled — when they come back past the start line but turn down again before reaching rest
 * (not straightened up). Bounces deeper than the start line stay inside one repetition. Too short cycles come
 * back as {kind: 'fast'} and are ignored; a cycle longer than maxMs is dropped ({kind: 'timeout'}).
 */
function createRepCycle({ rest, start, depth, rev }, { minMs, maxMs, partial = true }) {
  let phase = 'idle';
  let restT = 0;
  let startT = 0;
  let peak = 0;
  let trough = 0;
  let troughT = 0;
  let reached = false;

  function begin(t0, d) {
    phase = 'down';
    startT = t0;
    peak = d;
    reached = d >= depth;
  }

  function finish(tEnd, isPartial) {
    const dur = tEnd - startT;
    if (dur < minMs) return { kind: 'fast', dur };
    return { kind: 'rep', reached, partial: isPartial, dur };
  }

  return {
    get phase() {
      return phase;
    },
    get active() {
      return phase === 'down' || phase === 'up';
    },
    abort() {
      phase = 'idle';
    },
    update(t, d) {
      if (!Number.isFinite(d)) return null;
      if ((phase === 'down' || phase === 'up') && t - startT > maxMs) {
        phase = 'idle';
        return { kind: 'timeout' };
      }
      switch (phase) {
        case 'idle':
          if (d <= rest) {
            phase = 'rest';
            restT = t;
          }
          return null;
        case 'rest':
          if (d <= rest) restT = t;
          else if (d >= start) begin(restT, d);
          return null;
        case 'down':
          if (d > peak) peak = d;
          if (d >= depth) reached = true;
          if (d <= rest) {
            phase = 'rest';
            restT = t;
            return finish(t, false);
          }
          if (d <= peak - rev) {
            phase = 'up';
            trough = d;
            troughT = t;
          }
          return null;
        case 'up':
          if (d <= rest) {
            phase = 'rest';
            restT = t;
            return finish(t, false);
          }
          if (d < trough) {
            trough = d;
            troughT = t;
          }
          if (d >= trough + rev) {
            // Going down again. If the person had come back past the start line, that was a repetition
            // without straightening up; a bounce deeper than that is still the same repetition.
            if (!partial || trough > start) {
              phase = 'down';
              peak = d;
              return null;
            }
            const ev = finish(troughT, true);
            begin(troughT, d);
            return ev;
          }
          return null;
        default:
          return null;
      }
    },
  };
}

/** Turns a cycle event into a repetition result; issue priority: depth, straightening, form. */
function repResult(ev, codes, checks, depthOk = true) {
  if (!ev) return null;
  if (ev.kind !== 'rep') {
    for (const c of checks) c.resetRep();
    return null;
  }
  let issue = null;
  if (!ev.reached || !depthOk) issue = codes.shallow;
  else if (ev.partial) issue = codes.notExtended;
  else {
    const failed = checks.find((c) => c.flagged(ev.dur));
    issue = failed ? failed.code : null;
  }
  for (const c of checks) c.resetRep();
  return { type: 'rep', ok: issue === null, issue };
}

const firstLive = (checks) => checks.find((c) => c.live)?.code ?? null;

/** Shared horizontal-body checks for push-ups and plank. */
function createBodyLine() {
  const b = T.body;
  const sag = createFormCheck('hips_sagging', b.sagEnter, b.sagExit);
  const pike = createFormCheck('hips_high', b.pikeEnter, b.pikeExit);
  const knees = createFormCheck('knees_bent', -b.kneeMin, -b.kneeExit);
  let horizontal = false;
  return {
    checks: [sag, pike, knees],
    /** Updates "body is horizontal" (with hysteresis) and the three checks. Returns horizontal. */
    update(f, side, dtMs, inRep) {
      const s = pick(f, side);
      const elev = elevation(s.shoulder, s.ankle);
      horizontal = horizontal ? elev < b.horizontalExit : elev < b.horizontalEnter;
      if (!horizontal) {
        sag.update(NaN, dtMs, false);
        pike.update(NaN, dtMs, false);
        knees.update(NaN, dtMs, false);
        return false;
      }
      const dev = hipDeviation(s.shoulder, s.hip, s.ankle);
      sag.update(dev, dtMs, inRep);
      pike.update(-dev, dtMs, inRep);
      const kneeOk = f.ok(SIDE[side].knee, T.visSoft);
      knees.update(kneeOk ? -angleAt(s.hip, s.knee, s.ankle) : NaN, dtMs, inRep);
      return true;
    },
    reset() {
      horizontal = false;
      sag.reset();
      pike.reset();
      knees.reset();
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Exercises. Each analyzer: required(frame, dt) → are the needed points visible; step(frame, t, dt) →
// {type: 'rep', ok, issue} | {type: 'time', ms, good} | null; abort(); phase(); liveIssue().

const LEG = ['shoulder', 'hip', 'knee', 'ankle'];

function squatsAnalyzer() {
  const cfg = T.squats;
  const picker = createSidePicker(LEG);
  const viewer = createViewDetector();
  const sideCycle = createRepCycle(falling(cfg.side), cfg);
  const frontCycle = createRepCycle(falling(cfg.front), cfg);
  const thighRef = { left: createDecayingMax(), right: createDecayingMax() };
  const torsoRef = createDecayingMax();
  const lean = createFormCheck('squat_lean', 0, -4);
  const codes = { shallow: 'squat_shallow', notExtended: 'squat_not_extended' };
  let view = null;
  let side = null;
  let cycle = null;

  return {
    required(f, dtMs) {
      view = viewer.update(f, dtMs);
      side = picker.update(f, dtMs);
      return view === 'front' ? bothOk(f, LEG) : sideOk(f, side, LEG);
    },
    step(f, t, dtMs) {
      const active = view === 'front' ? frontCycle : sideCycle;
      if (cycle && cycle !== active) {
        cycle.abort();
        lean.reset();
      }
      cycle = active;
      let d;
      let leanDeg;
      if (view === 'front') {
        const l = pick(f, 'left');
        const r = pick(f, 'right');
        const rl = (l.knee.y - l.hip.y) / thighRef.left.update(dist(l.hip, l.knee), dtMs);
        const rr = (r.knee.y - r.hip.y) / thighRef.right.update(dist(r.hip, r.knee), dtMs);
        d = -(rl + rr) / 2;
        const torso = dist(mid(l.shoulder, r.shoulder), mid(l.hip, r.hip));
        leanDeg = Math.acos(clamp(torso / torsoRef.update(torso, dtMs), 0, 1)) * DEG;
      } else {
        const s = pick(f, side);
        d = -angleAt(s.hip, s.knee, s.ankle);
        leanDeg = leanFromVertical(s.hip, s.shoulder);
      }
      lean.update(leanDeg - (view === 'front' ? cfg.leanFront : cfg.leanSide), dtMs, cycle.active);
      return repResult(cycle.update(t, d), codes, [lean]);
    },
    abort() {
      sideCycle.abort();
      frontCycle.abort();
      lean.reset();
    },
    phase: () => (cycle ? cycle.phase : 'idle'),
    liveIssue: () => (cycle && cycle.active && lean.live ? lean.code : null),
  };
}

function pushupsAnalyzer() {
  const cfg = T.pushups;
  const parts = ['shoulder', 'elbow', 'wrist', 'hip', 'ankle'];
  const picker = createSidePicker(parts);
  const viewer = createViewDetector();
  const cycle = createRepCycle(falling(cfg), cfg);
  const body = createBodyLine();
  const codes = { shallow: 'pushup_shallow', notExtended: 'pushup_not_extended' };
  let side = null;
  let view = null;
  let inPosition = false;

  return {
    required(f, dtMs) {
      view = viewer.update(f, dtMs);
      side = picker.update(f, dtMs);
      return sideOk(f, side, parts);
    },
    step(f, t, dtMs) {
      inPosition = body.update(f, side, dtMs, cycle.active);
      if (!inPosition) {
        cycle.abort();
        return null;
      }
      const s = pick(f, side);
      return repResult(cycle.update(t, -angleAt(s.shoulder, s.elbow, s.wrist)), codes, body.checks);
    },
    abort() {
      cycle.abort();
      body.reset();
      inPosition = false;
    },
    phase: () => (inPosition ? cycle.phase : 'waiting'),
    liveIssue: () => {
      if (view === 'front') return 'turn_sideways';
      return inPosition ? firstLive(body.checks) : null;
    },
  };
}

function plankAnalyzer() {
  const parts = ['shoulder', 'hip', 'ankle'];
  const picker = createSidePicker(parts);
  const viewer = createViewDetector();
  const body = createBodyLine();
  let side = null;
  let view = null;
  let holding = false;
  let live = null;

  return {
    required(f, dtMs) {
      view = viewer.update(f, dtMs);
      side = picker.update(f, dtMs);
      const s = SIDE[side];
      return sideOk(f, side, parts) && (f.ok(s.elbow, T.visSoft) || f.ok(s.wrist, T.visSoft));
    },
    step(f, t, dtMs) {
      const horizontal = body.update(f, side, dtMs, true);
      const s = pick(f, side);
      const support = f.ok(SIDE[side].elbow, T.visSoft) ? s.elbow : s.wrist;
      const torso = dist(s.shoulder, s.hip);
      const propped = torso > 1e-6 && (support.y - s.shoulder.y) / torso >= T.body.supportMin;
      holding = horizontal && propped;
      if (!holding) {
        live = null;
        return null;
      }
      live = firstLive(body.checks);
      return { type: 'time', ms: dtMs, good: live === null };
    },
    abort() {
      body.reset();
      holding = false;
      live = null;
    },
    phase: () => (holding ? 'hold' : 'waiting'),
    liveIssue: () => (view === 'front' ? 'turn_sideways' : live),
  };
}

function lungesAnalyzer() {
  const cfg = T.lunges;
  const picker = createSidePicker(['shoulder', 'hip']);
  const viewer = createViewDetector();
  const sideCycle = createRepCycle(falling(cfg.side), cfg);
  const frontCycle = createRepCycle(falling(cfg.front), cfg);
  const legRef = createDecayingMax();
  const thighRef = { left: createDecayingMax(), right: createDecayingMax() };
  const codes = { shallow: 'lunge_shallow', notExtended: 'lunge_not_extended' };
  let view = null;
  let side = null;
  let cycle = null;
  let frontKneeMin = Infinity;

  return {
    required(f, dtMs) {
      view = viewer.update(f, dtMs);
      side = picker.update(f, dtMs);
      if (view === 'front') return bothOk(f, LEG);
      return sideOk(f, side, ['shoulder', 'hip']) && bothOk(f, ['hip', 'knee', 'ankle'], T.visSoft);
    },
    step(f, t, dtMs) {
      const active = view === 'front' ? frontCycle : sideCycle;
      if (cycle && cycle !== active) cycle.abort();
      cycle = active;
      const l = pick(f, 'left');
      const r = pick(f, 'right');
      let d;
      if (view === 'front') {
        const rl = (l.knee.y - l.hip.y) / thighRef.left.update(dist(l.hip, l.knee), dtMs);
        const rr = (r.knee.y - r.hip.y) / thighRef.right.update(dist(r.hip, r.knee), dtMs);
        d = -Math.min(rl, rr);
      } else {
        // Which leg is in front is decided by geometry (the higher knee), never by the labels.
        const backIsLeft = l.knee.y > r.knee.y;
        const back = backIsLeft ? l : r;
        const front = backIsLeft ? r : l;
        const floor = feetY(f) ?? Math.max(l.ankle.y, r.ankle.y);
        const leg = legRef.update(
          Math.max(dist(l.hip, l.knee) + dist(l.knee, l.ankle), dist(r.hip, r.knee) + dist(r.knee, r.ankle)),
          dtMs
        );
        if (!(leg > 0)) return null;
        d = -(floor - back.knee.y) / leg;
        if (cycle.active) frontKneeMin = Math.min(frontKneeMin, angleAt(front.hip, front.knee, front.ankle));
      }
      const ev = cycle.update(t, d);
      const depthOk = view === 'front' || frontKneeMin <= cfg.frontKneeMax;
      if (ev) frontKneeMin = Infinity;
      return repResult(ev, codes, [], depthOk);
    },
    abort() {
      sideCycle.abort();
      frontCycle.abort();
      frontKneeMin = Infinity;
    },
    phase: () => (cycle ? cycle.phase : 'idle'),
    liveIssue: () => null,
  };
}

function crunchesAnalyzer() {
  const cfg = T.crunches;
  const parts = ['shoulder', 'hip', 'knee'];
  const picker = createSidePicker(parts);
  const viewer = createViewDetector();
  const cycle = createRepCycle(cfg, cfg);
  const codes = { shallow: 'crunch_small', notExtended: 'crunch_not_lowered' };
  let side = null;
  let view = null;
  let lying = false;
  let baseline = null;

  return {
    required(f, dtMs) {
      view = viewer.update(f, dtMs);
      side = picker.update(f, dtMs);
      return sideOk(f, side, parts);
    },
    step(f, t, dtMs) {
      const s = pick(f, side);
      const e = riseAngle(s.hip, s.shoulder);
      const torso = dist(s.hip, s.shoulder);
      const floor = feetY(f);
      // Hips near the floor (or below the feet on a decline bench): lying, not standing bent over.
      const hipLow = floor === null || torso <= 0 || (floor - s.hip.y) / torso < cfg.hipLowMax;
      // Sitting up is part of a sit-up, but a set starts lying down.
      lying = hipLow && (cycle.active || e < cfg.lyingMax);
      if (!lying) {
        cycle.abort();
        return null;
      }
      // Lying angle: follows the body down quickly, up only slowly and only while really lying,
      // so the start of a slow crunch does not drag the baseline along.
      if (baseline === null) baseline = clamp(e, cfg.baselineMin, cfg.baselineMax);
      else if (!cycle.active && e < baseline + cfg.rest / 2) {
        const tau = e < baseline ? cfg.baselineDownMs : cfg.baselineUpMs;
        baseline = clamp(baseline + emaAlpha(dtMs, tau) * (e - baseline), cfg.baselineMin, cfg.baselineMax);
      }
      return repResult(cycle.update(t, e - baseline), codes, []);
    },
    abort() {
      cycle.abort();
      lying = false;
    },
    phase: () => (lying ? cycle.phase : 'waiting'),
    liveIssue: () => (view === 'front' ? 'turn_sideways' : null),
  };
}

function burpeesAnalyzer() {
  const cfg = T.burpees;
  const picker = createSidePicker(LEG);
  const viewer = createViewDetector();
  const heightRef = createDecayingMax();
  const torsoRef = createDecayingMax();
  let side = null;
  let view = null;
  let phase = 'idle';
  let floor = null;
  let standT = 0;
  let startT = 0;
  let riseT = 0;
  let plankMs = 0;

  function complete(t, issue) {
    const dur = t - startT;
    if (dur < cfg.minMs) return null;
    return { type: 'rep', ok: issue === null, issue };
  }

  return {
    required(f, dtMs) {
      view = viewer.update(f, dtMs);
      side = picker.update(f, dtMs);
      return sideOk(f, side, LEG);
    },
    step(f, t, dtMs) {
      const s = pick(f, side);
      const feet = feetY(f) ?? s.ankle.y;
      const ref = heightRef.value;
      // Floor line: the lowest foot point seen lately, forgetting 5% of the standing height per second.
      if (floor === null || feet >= floor) floor = feet;
      else if (ref) floor = Math.max(feet, floor - 0.05 * ref * (dtMs / 1000));
      const lift = floor - feet;
      const height = floor - s.shoulder.y;
      const lean = leanFromVertical(s.hip, s.shoulder);
      const feetDown = !ref || lift < 0.02 * ref;
      if (feetDown && lean < cfg.standLeanMax) heightRef.update(height, dtMs);
      const h = heightRef.value ? height / heightRef.value : 0;
      const ls = f.p(LANDMARK.leftShoulder);
      const rs = f.p(LANDMARK.rightShoulder);
      const lh = f.p(LANDMARK.leftHip);
      const rh = f.p(LANDMARK.rightHip);
      const torso = ls && rs && lh && rh ? dist(mid(ls, rs), mid(lh, rh)) : dist(s.shoulder, s.hip);
      const torsoMax = torsoRef.update(torso, dtMs);

      const standing = h >= cfg.standRatio && lean < cfg.standLeanMax;
      const low = h <= cfg.lowRatio;
      // Side-on: the body line is close to horizontal with hips and knees open (not a crouch).
      // Facing the camera that cannot be seen, so low shoulders and a foreshortened torso count too.
      const sidePlank =
        elevation(s.shoulder, s.ankle) <= cfg.plankElevMax &&
        angleAt(s.shoulder, s.hip, s.ankle) >= cfg.plankHipMin &&
        angleAt(s.hip, s.knee, s.ankle) >= cfg.plankKneeMin;
      const frontPlank = view === 'front' && h <= cfg.plankFrontRatio && torso < cfg.plankFrontTorso * torsoMax;
      const plank = sidePlank || frontPlank;
      const jumped = Boolean(ref) && lift >= cfg.jumpRatio * ref;
      const nose = f.ok(LANDMARK.nose, T.visSoft) ? f.p(LANDMARK.nose) : null;
      const handTop = nose ? nose.y : s.shoulder.y - 0.5 * dist(s.shoulder, s.hip);
      const armsUp = [LANDMARK.leftWrist, LANDMARK.rightWrist].some(
        (i) => f.ok(i, T.visSoft) && f.p(i).y < handTop
      );

      if (phase !== 'idle' && phase !== 'stand' && t - startT > cfg.maxMs) {
        phase = 'idle';
        return null;
      }
      switch (phase) {
        case 'idle':
          if (standing) {
            phase = 'stand';
            standT = t;
          }
          return null;
        case 'stand':
          if (standing) standT = t;
          else if (low) {
            phase = 'down';
            startT = standT;
            plankMs = 0;
          }
          return null;
        case 'down':
          if (plank) plankMs += dtMs;
          if (standing) {
            phase = 'rise';
            riseT = t;
          }
          return null;
        case 'rise': {
          const plankSeen = plankMs >= cfg.plankMinMs;
          if (jumped || armsUp) {
            phase = 'stand';
            standT = t;
            return complete(t, plankSeen ? null : 'burpee_no_plank');
          }
          if (low) {
            const ev = complete(t, plankSeen ? 'burpee_no_jump' : 'burpee_no_plank');
            phase = 'down';
            startT = t;
            plankMs = 0;
            return ev;
          }
          if (t - riseT > cfg.riseWindowMs) {
            phase = 'stand';
            standT = t;
            return complete(t, plankSeen ? 'burpee_no_jump' : 'burpee_no_plank');
          }
          return null;
        }
        default:
          return null;
      }
    },
    abort() {
      phase = 'idle';
      plankMs = 0;
    },
    phase: () => phase,
    liveIssue: () => (view === 'front' ? 'turn_sideways' : null),
  };
}

function jumpingJacksAnalyzer() {
  const cfg = T.jumpingJacks;
  const viewer = createViewDetector();
  let view = null;
  let phase = 'idle';
  let closedT = 0;
  let startT = 0;
  let peakArms = -Infinity;
  let peakLegs = -Infinity;

  return {
    required(f, dtMs) {
      view = viewer.update(f, dtMs);
      return bothOk(f, ['shoulder', 'hip', 'ankle']) && bothOk(f, ['wrist'], T.visSoft);
    },
    step(f, t) {
      const l = pick(f, 'left');
      const r = pick(f, 'right');
      const torso = dist(mid(l.shoulder, r.shoulder), mid(l.hip, r.hip));
      if (!(torso > 1e-6)) return null;
      const shoulderY = (l.shoulder.y + r.shoulder.y) / 2;
      const armL = (shoulderY - l.wrist.y) / torso;
      const armR = (shoulderY - r.wrist.y) / torso;
      // Side-on the shoulders overlap; do not let a tiny width blow up the ratio.
      const width = Math.max(Math.abs(l.shoulder.x - r.shoulder.x), 0.5 * torso);
      const legs = Math.abs(l.ankle.x - r.ankle.x) / width;
      const nose = f.ok(LANDMARK.nose, T.visSoft) ? f.p(LANDMARK.nose) : null;
      // How far the arms are from "hands above the head": >= 0 means there.
      const armsTop = nose
        ? (nose.y - Math.max(l.wrist.y, r.wrist.y)) / torso - cfg.armsUpOverNose
        : Math.min(armL, armR) - cfg.armsUp;
      const closed = Math.max(armL, armR) <= cfg.armsRest && legs <= cfg.legsRest;
      const opening = Math.max(armL, armR) >= cfg.armsStart || legs >= cfg.legsStart;

      if (phase === 'open' && t - startT > cfg.maxMs) {
        phase = 'idle';
        return null;
      }
      switch (phase) {
        case 'idle':
          if (closed) {
            phase = 'closed';
            closedT = t;
          }
          return null;
        case 'closed':
          if (closed) closedT = t;
          else if (opening) {
            phase = 'open';
            startT = closedT;
            peakArms = armsTop;
            peakLegs = legs;
          }
          return null;
        case 'open': {
          peakArms = Math.max(peakArms, armsTop);
          peakLegs = Math.max(peakLegs, legs);
          if (!closed) return null;
          phase = 'closed';
          closedT = t;
          if (t - startT < cfg.minMs) return null;
          let issue = null;
          if (peakArms < 0) issue = 'jacks_arms';
          else if (peakLegs < cfg.legsApart) issue = 'jacks_legs';
          return { type: 'rep', ok: issue === null, issue };
        }
        default:
          return null;
      }
    },
    abort() {
      phase = 'idle';
    },
    phase: () => phase,
    liveIssue: () => (view === 'side' ? 'face_camera' : null),
  };
}

const ANALYZERS = Object.freeze({
  squats: squatsAnalyzer,
  pushups: pushupsAnalyzer,
  plank: plankAnalyzer,
  lunges: lungesAnalyzer,
  crunches: crunchesAnalyzer,
  burpees: burpeesAnalyzer,
  jumpingJacks: jumpingJacksAnalyzer,
});

// ---------------------------------------------------------------------------------------------

/**
 * @typedef {{x: number, y: number, z?: number, visibility?: number}} Landmark
 * @typedef {{
 *   exercise: string, unit: 'reps' | 'seconds', good: number, total: number, target: number,
 *   isDone: boolean, inFrame: boolean, issue: string | null,
 *   lastRep: {ok: boolean, issue: string | null} | null, phase: string,
 * }} CoachState
 */

/**
 * @param {string} exerciseKey key from EXERCISES (lib/challengeUtils)
 * @param {{target?: number, aspectRatio?: number}} [options]
 *   target — repetitions (or seconds for the plank) needed for the set, defaults to the bet amount;
 *   aspectRatio — width / height of the picture the landmarks are normalised to (portrait 3:4 by default).
 *   Pass frame.width / frame.height: x and y are normalised to different sides, and angles need both
 *   in the same units.
 */
function createCoach(exerciseKey, options = {}) {
  const own = (obj) => typeof exerciseKey === 'string' && Object.prototype.hasOwnProperty.call(obj, exerciseKey);
  const exercise = own(EXERCISE_BY_KEY) ? EXERCISE_BY_KEY[exerciseKey] : null;
  const factory = own(ANALYZERS) ? ANALYZERS[exerciseKey] : null;
  if (!exercise || !factory) throw new TypeError(`Unknown exercise: ${String(exerciseKey)}`);
  const unit = exercise.unit;
  const targetNum = Math.floor(Number(options.target));
  const target = targetNum > 0 ? targetNum : exercise.amount;
  const aspectNum = Number(options.aspectRatio);
  const aspect = aspectNum > 0.1 && aspectNum < 10 ? aspectNum : DEFAULT_ASPECT;

  let filters;
  let analyzer;
  let lastT;
  let lastFilterT;
  let lastOkT;
  let seenFrame;
  let inFrame;
  let good;
  let total;
  let goodMs;
  let totalMs;
  let cleanMs;
  let lastRep;
  let lastTimeIssue;

  function reset() {
    filters = createLandmarkFilters();
    analyzer = factory();
    lastT = null;
    lastFilterT = null;
    lastOkT = null;
    seenFrame = false;
    inFrame = false;
    good = 0;
    total = 0;
    goodMs = 0;
    totalMs = 0;
    cleanMs = 0;
    lastRep = null;
    lastTimeIssue = null;
    return getState();
  }

  function getState() {
    const timed = unit === 'seconds';
    const g = timed ? Math.floor(goodMs / 1000) : good;
    const all = timed ? Math.floor(totalMs / 1000) : total;
    let issue = null;
    if (seenFrame && !inFrame) issue = 'not_in_frame';
    else if (inFrame) {
      issue = analyzer.liveIssue() ?? (timed ? lastTimeIssue : lastRep?.issue ?? null);
    }
    return {
      exercise: exercise.key,
      unit,
      good: g,
      total: all,
      target,
      isDone: g >= target,
      inFrame,
      issue,
      lastRep,
      phase: inFrame ? analyzer.phase() : seenFrame ? 'paused' : 'idle',
    };
  }

  function applyEvent(ev, live) {
    if (!ev) return;
    if (ev.type === 'rep') {
      total += 1;
      if (ev.ok) good += 1;
      lastRep = { ok: ev.ok, issue: ev.issue };
      return;
    }
    if (ev.type === 'time') {
      totalMs += ev.ms;
      if (ev.good) {
        goodMs += ev.ms;
        cleanMs += ev.ms;
        if (cleanMs >= 1000) lastTimeIssue = null;
      } else {
        cleanMs = 0;
        lastTimeIssue = live;
      }
    }
  }

  /**
   * @param {{t: number, landmarks: Landmark[] | null}} frame
   * @returns {CoachState}
   */
  function push(frame) {
    const t = Number(frame?.t);
    if (!Number.isFinite(t) || (lastT !== null && t <= lastT)) return getState();
    lastT = t;
    seenFrame = true;
    const raw = frame.landmarks;
    let ok = false;
    if (Array.isArray(raw) && raw.length >= LANDMARK_COUNT) {
      const sinceFilter = lastFilterT === null ? Infinity : t - lastFilterT;
      if (sinceFilter > T.filterResetMs) filters.reset();
      const dtFilter = Number.isFinite(sinceFilter) && sinceFilter <= T.filterResetMs ? sinceFilter : 0;
      lastFilterT = t;
      const f = buildFrame(raw, aspect, filters, dtFilter / 1000);
      ok = analyzer.required(f, dtFilter);
      if (ok) {
        const sinceOk = lastOkT === null ? Infinity : t - lastOkT;
        const dt = sinceOk <= T.dtCapMs ? sinceOk : 0;
        if (!inFrame && sinceOk > T.outGraceMs) analyzer.abort();
        inFrame = true;
        lastOkT = t;
        const ev = analyzer.step(f, t, dt);
        applyEvent(ev, analyzer.liveIssue());
      }
    }
    if (!ok && inFrame && t - lastOkT > T.outGraceMs) {
      inFrame = false;
      analyzer.abort();
    }
    return getState();
  }

  reset();
  return { push, reset, getState };
}

module.exports = {
  COACH_THRESHOLDS,
  EXERCISE_VIEW,
  ISSUE_CODES,
  LANDMARK,
  createCoach,
};
