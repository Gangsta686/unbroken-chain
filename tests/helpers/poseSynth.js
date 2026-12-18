'use strict';

/**
 * Synthetic MediaPipe poses for the exercise coach tests: a simple 2D skeleton built from joint
 * angles in metres (floor at y = 0, y up), projected into a portrait frame (3:4) with normalised
 * coordinates like MediaPipe gives (y down). Side views put the near side of the body at the
 * camera with high visibility and the far side almost on top of it with lower visibility.
 */

const { LANDMARK: L } = require('../../lib/exerciseCoach');

const BODY = Object.freeze({
  shin: 0.45,
  thigh: 0.45,
  torso: 0.5,
  upperArm: 0.3,
  forearm: 0.27,
  ankleHeight: 0.08,
  shoulderHalf: 0.18,
  hipHalf: 0.12,
});

const FRAME_W = 2.6; // metres seen across the portrait frame
const ASPECT = 3 / 4;
const FRAME_H = FRAME_W / ASPECT;
const FLOOR_Y = 0.92; // floor line in normalised frame coordinates

const rad = (deg) => (deg * Math.PI) / 180;
const add = (p, dx, dy) => ({ x: p.x + dx, y: p.y + dy });
const lerp = (a, b, k) => a + (b - a) * k;

/** Elbow or knee between two joints with segment lengths a, b, bending towards bendX (+1 / -1 in x). */
function twoLink(from, to, a, b, bendX, bendY = 0) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const d = Math.min(Math.hypot(dx, dy), a + b - 1e-6);
  const along = (a * a - b * b + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, a * a - along * along));
  const ux = dx / Math.hypot(dx, dy);
  const uy = dy / Math.hypot(dx, dy);
  const base = { x: from.x + along * ux, y: from.y + along * uy };
  const n1 = { x: -uy, y: ux };
  const score = n1.x * bendX + n1.y * bendY;
  const n = score >= 0 ? n1 : { x: uy, y: -ux };
  return { x: base.x + h * n.x, y: base.y + h * n.y };
}

/**
 * Turns named world points into 33 MediaPipe landmarks.
 * @param {object} near points of the side facing the camera (shoulder, elbow, wrist, hip, knee, ankle, heel, toe)
 * @param {object} far the other side (same names)
 * @param {object} nose
 * @param {{nearIsLeft?: boolean, nearVis?: number, farVis?: number}} opts
 */
function assemble(near, far, nose, { nearIsLeft = true, nearVis = 0.95, farVis = 0.75 } = {}) {
  const out = new Array(33);
  const put = (i, p, vis) => {
    out[i] = { x: p.x / FRAME_W, y: FLOOR_Y - p.y / FRAME_H, z: 0, visibility: vis };
  };
  const left = nearIsLeft ? near : far;
  const right = nearIsLeft ? far : near;
  const lv = nearIsLeft ? nearVis : farVis;
  const rv = nearIsLeft ? farVis : nearVis;
  put(L.nose, nose, 0.98);
  for (const i of [L.leftEyeInner, L.leftEye, L.leftEyeOuter, L.mouthLeft]) put(i, add(nose, 0.01, 0.02), lv);
  for (const i of [L.rightEyeInner, L.rightEye, L.rightEyeOuter, L.mouthRight]) put(i, add(nose, -0.01, 0.02), rv);
  put(L.leftEar, add(nose, 0.03, 0.01), lv);
  put(L.rightEar, add(nose, -0.03, 0.01), rv);
  const sides = [
    [left, lv, [L.leftShoulder, L.leftElbow, L.leftWrist, L.leftPinky, L.leftIndex, L.leftThumb, L.leftHip,
      L.leftKnee, L.leftAnkle, L.leftHeel, L.leftFootIndex]],
    [right, rv, [L.rightShoulder, L.rightElbow, L.rightWrist, L.rightPinky, L.rightIndex, L.rightThumb, L.rightHip,
      L.rightKnee, L.rightAnkle, L.rightHeel, L.rightFootIndex]],
  ];
  for (const [s, v, idx] of sides) {
    const [sh, el, wr, pi, ix, th, hi, kn, an, he, fo] = idx;
    put(sh, s.shoulder, v);
    put(el, s.elbow, v);
    put(wr, s.wrist, v);
    put(pi, add(s.wrist, 0.02, -0.03), v);
    put(ix, add(s.wrist, 0.03, -0.04), v);
    put(th, add(s.wrist, 0.01, -0.02), v);
    put(hi, s.hip, v);
    put(kn, s.knee, v);
    put(an, s.ankle, v);
    put(he, s.heel, v);
    put(fo, s.toe, v);
  }
  return out;
}

const offset = (side, dx, dy) => Object.fromEntries(Object.entries(side).map(([k, p]) => [k, add(p, dx, dy)]));
const FAR_DX = 0.03;
const FAR_DY = 0.01;

/**
 * Standing / squatting person seen from the side, facing +x (facing = 1) or -x.
 * knee — knee angle; shin — shin tilt forward from vertical; lean — torso from vertical;
 * arm — shoulder flexion (0 down, 90 forward, 180 up).
 */
function standingSide({ knee = 175, shin, lean, arm = 20, lift = 0, x = 1.3, facing = 1, nearIsLeft = true } = {}) {
  const f = facing;
  const flex = 180 - knee;
  const phi = shin ?? Math.min(30, 0.35 * flex);
  const lam = lean ?? 0.5 * flex;
  const thetaT = 180 - knee - phi;
  const ankle = { x, y: BODY.ankleHeight + lift };
  const kneeP = add(ankle, f * BODY.shin * Math.sin(rad(phi)), BODY.shin * Math.cos(rad(phi)));
  const hip = add(kneeP, -f * BODY.thigh * Math.sin(rad(thetaT)), BODY.thigh * Math.cos(rad(thetaT)));
  const shoulder = add(hip, f * BODY.torso * Math.sin(rad(lam)), BODY.torso * Math.cos(rad(lam)));
  const elbow = add(shoulder, f * BODY.upperArm * Math.sin(rad(arm)), -BODY.upperArm * Math.cos(rad(arm)));
  const wrist = add(elbow, f * BODY.forearm * Math.sin(rad(arm)), -BODY.forearm * Math.cos(rad(arm)));
  const nose = add(shoulder, f * (0.22 * Math.sin(rad(lam)) + 0.06), 0.22 * Math.cos(rad(lam)));
  const near = {
    shoulder, elbow, wrist, hip, knee: kneeP, ankle,
    heel: add(ankle, -f * 0.06, -0.06),
    toe: add(ankle, f * 0.17, -0.07),
  };
  return assemble(near, offset(near, FAR_DX, FAR_DY), nose, { nearIsLeft });
}

/**
 * Lunge from the side. front / back — knee angles of the front and back leg; backThigh — back thigh
 * angle behind vertical.
 */
function lungeSide({ front = 175, back = 175, backThigh = 8, frontShin = 8, lean = 5, x = 1.4, facing = 1 } = {}) {
  const f = facing;
  const thetaT = 180 - front - frontShin;
  const ankleF = { x, y: BODY.ankleHeight };
  const kneeF = add(ankleF, f * BODY.shin * Math.sin(rad(frontShin)), BODY.shin * Math.cos(rad(frontShin)));
  const hip = add(kneeF, -f * BODY.thigh * Math.sin(rad(thetaT)), BODY.thigh * Math.cos(rad(thetaT)));
  const kneeB = add(hip, -f * BODY.thigh * Math.sin(rad(backThigh)), -BODY.thigh * Math.cos(rad(backThigh)));
  const shinDir = backThigh + (180 - back);
  const ankleB = add(kneeB, -f * BODY.shin * Math.sin(rad(shinDir)), -BODY.shin * Math.cos(rad(shinDir)));
  const shoulder = add(hip, f * BODY.torso * Math.sin(rad(lean)), BODY.torso * Math.cos(rad(lean)));
  const elbow = add(shoulder, 0, -BODY.upperArm);
  const wrist = add(elbow, f * 0.05, -BODY.forearm);
  const nose = add(shoulder, f * 0.07, 0.22);
  const frontLeg = {
    shoulder, elbow, wrist, hip, knee: kneeF, ankle: ankleF,
    heel: add(ankleF, -f * 0.06, -0.06), toe: add(ankleF, f * 0.17, -0.07),
  };
  const backLeg = {
    shoulder: add(shoulder, FAR_DX, FAR_DY), elbow: add(elbow, FAR_DX, FAR_DY), wrist: add(wrist, FAR_DX, FAR_DY),
    hip: add(hip, FAR_DX, FAR_DY), knee: kneeB, ankle: ankleB,
    heel: add(ankleB, -f * 0.06, 0.02), toe: add(ankleB, f * 0.12, -0.06),
  };
  // Near side = front leg (left), far side = back leg; both legs well visible in a lunge.
  return assemble(frontLeg, backLeg, nose, { nearVis: 0.95, farVis: 0.8 });
}

/**
 * Horizontal body from the side: push-up (hands on the floor, elbow angle) or forearm plank.
 * sag — hip offset below the shoulder–ankle line in metres (negative = hips high);
 * kneeDrop — knees pushed towards the floor (bent knees).
 */
function horizontalSide({ elbow = 170, forearm = false, sag = 0, kneeDrop = 0, x = 1.75, facing = 1, lying = false } = {}) {
  const f = facing;
  const legLen = BODY.shin + BODY.thigh;
  const bodyLen = legLen + BODY.torso;
  let shoulder;
  let elbowP;
  let wrist;
  if (lying) {
    shoulder = { x, y: 0.12 };
    elbowP = add(shoulder, -f * BODY.upperArm, -0.02);
    wrist = add(elbowP, -f * BODY.forearm, 0);
  } else if (forearm) {
    elbowP = { x, y: 0.05 };
    shoulder = add(elbowP, 0, BODY.upperArm);
    wrist = add(elbowP, f * BODY.forearm, 0);
  } else {
    wrist = { x, y: 0.03 };
    const d = Math.sqrt(BODY.upperArm ** 2 + BODY.forearm ** 2 - 2 * BODY.upperArm * BODY.forearm * Math.cos(rad(elbow)));
    shoulder = add(wrist, 0, d);
    elbowP = twoLink(shoulder, wrist, BODY.upperArm, BODY.forearm, -f);
  }
  const ankleY = lying ? 0.08 : 0.1;
  const horiz = Math.sqrt(Math.max(0, bodyLen ** 2 - (shoulder.y - ankleY) ** 2));
  const ankle = { x: shoulder.x - f * horiz, y: ankleY };
  const ux = (shoulder.x - ankle.x) / bodyLen;
  const uy = (shoulder.y - ankle.y) / bodyLen;
  // Normal pointing down (towards the floor).
  const n = ux >= 0 ? { x: uy, y: -ux } : { x: -uy, y: ux };
  const k = legLen / bodyLen;
  const hip = { x: ankle.x + k * (shoulder.x - ankle.x) + sag * n.x, y: ankle.y + k * (shoulder.y - ankle.y) + sag * n.y };
  const kneeP = { x: (hip.x + ankle.x) / 2, y: (hip.y + ankle.y) / 2 - kneeDrop };
  const nose = add(shoulder, f * 0.2, lying ? 0 : -0.03);
  const near = {
    shoulder, elbow: elbowP, wrist, hip, knee: kneeP, ankle,
    heel: add(ankle, -f * 0.03, lying ? -0.03 : 0.06),
    toe: add(ankle, f * 0.05, lying ? 0.1 : -0.09),
  };
  return assemble(near, offset(near, FAR_DX, FAR_DY), nose);
}

/** Lying on the back, knees bent, side view; elev — angle of the hip–shoulder line above the floor. */
function crunchSide({ elev = 3, x = 1.4, facing = 1 } = {}) {
  const f = facing;
  const hip = { x, y: 0.1 };
  const ankle = { x: x + f * 0.55, y: BODY.ankleHeight };
  const kneeP = twoLink(hip, ankle, BODY.thigh, BODY.shin, 0, 1);
  const shoulder = add(hip, -f * BODY.torso * Math.cos(rad(elev)), BODY.torso * Math.sin(rad(elev)));
  const elbow = add(shoulder, f * 0.12, 0.1);
  const wrist = add(shoulder, f * 0.22, 0.06);
  const nose = add(shoulder, -f * 0.2 * Math.cos(rad(elev)), 0.2 * Math.sin(rad(elev)) + 0.06);
  const near = {
    shoulder, elbow, wrist, hip, knee: kneeP, ankle,
    heel: add(ankle, -f * 0.05, -0.06), toe: add(ankle, f * 0.17, -0.07),
  };
  return assemble(near, offset(near, FAR_DX, FAR_DY), nose);
}

/**
 * Person facing the camera. arms — abduction (0 down, 180 straight up); spread — distance between ankles;
 * thigh — thigh angle towards the camera (0 standing, 90 parallel), foreshortening the thigh; lift — jump.
 */
function frontPose({ arms = 10, spread = 0.22, thigh = 0, lean, lift = 0, x = 1.3 } = {}) {
  const lam = lean ?? 0.5 * thigh;
  const ankleY = BODY.ankleHeight + lift;
  const sideOf = (sign) => {
    const ankle = { x: x + sign * spread / 2, y: ankleY };
    const hipX = x + sign * BODY.hipHalf;
    const legLen = BODY.shin + BODY.thigh;
    let kneeP;
    let hip;
    if (thigh > 0) {
      kneeP = { x: ankle.x + sign * 0.02, y: ankleY + BODY.shin * Math.cos(rad(Math.min(30, 0.35 * thigh))) };
      hip = { x: hipX, y: kneeP.y + BODY.thigh * Math.cos(rad(thigh)) };
    } else {
      const dx = ankle.x - hipX;
      hip = { x: hipX, y: ankleY + Math.sqrt(legLen ** 2 - dx ** 2) };
      kneeP = { x: (hip.x + ankle.x) / 2, y: (hip.y + ankle.y) / 2 };
    }
    return { ankle, knee: kneeP, hip };
  };
  const l = sideOf(1);
  const r = sideOf(-1);
  const hipY = (l.hip.y + r.hip.y) / 2;
  const shoulderY = hipY + BODY.torso * Math.cos(rad(lam));
  const arm = (sign) => {
    const shoulder = { x: x + sign * BODY.shoulderHalf, y: shoulderY };
    const elbow = add(shoulder, sign * BODY.upperArm * Math.sin(rad(arms)), -BODY.upperArm * Math.cos(rad(arms)));
    const wrist = add(elbow, sign * BODY.forearm * Math.sin(rad(arms)), -BODY.forearm * Math.cos(rad(arms)));
    return { shoulder, elbow, wrist };
  };
  const feet = (s, sign) => ({ heel: add(s.ankle, sign * 0.01, -0.06), toe: add(s.ankle, sign * 0.04, -0.07) });
  const left = { ...arm(1), ...l, ...feet(l, 1) };
  const right = { ...arm(-1), ...r, ...feet(r, -1) };
  const nose = { x, y: shoulderY + 0.22 * Math.cos(rad(lam)) };
  return assemble(left, right, nose, { nearIsLeft: true, nearVis: 0.95, farVis: 0.95 });
}

// ---------------------------------------------------------------------------------------------
// Time series.

const ease = (k) => 0.5 - 0.5 * Math.cos(Math.PI * k);

/**
 * Animates a pose function through parameter keyframes [{t, ...params}] at `fps`.
 * Numeric params are eased between keyframes; the last keyframe's time ends the clip.
 */
function animate(poseFn, keys, { fps = 30, start = 0 } = {}) {
  const frames = [];
  const end = keys[keys.length - 1].t;
  const step = 1000 / fps;
  let seg = 0;
  for (let t = 0; t <= end + 1e-9; t += step) {
    while (seg < keys.length - 2 && t > keys[seg + 1].t) seg += 1;
    const a = keys[seg];
    const b = keys[Math.min(seg + 1, keys.length - 1)];
    const k = b.t > a.t ? ease(Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t)))) : 1;
    const params = {};
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (key === 't') continue;
      if (typeof a[key] === 'number' && typeof b[key] === 'number') params[key] = lerp(a[key], b[key], k);
      else params[key] = k < 0.5 ? a[key] ?? b[key] : b[key] ?? a[key];
    }
    frames.push({ t: Math.round(start + t), landmarks: poseFn(params) });
  }
  return frames;
}

/** Interpolates whole landmark arrays between keyframes [{t, lm}] (for movements across pose families). */
function animateLandmarks(keys, { fps = 30, start = 0 } = {}) {
  const frames = [];
  const end = keys[keys.length - 1].t;
  const step = 1000 / fps;
  let seg = 0;
  for (let t = 0; t <= end + 1e-9; t += step) {
    while (seg < keys.length - 2 && t > keys[seg + 1].t) seg += 1;
    const a = keys[seg];
    const b = keys[Math.min(seg + 1, keys.length - 1)];
    const k = b.t > a.t ? ease(Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t)))) : 1;
    const lm = a.lm.map((p, i) => ({
      x: lerp(p.x, b.lm[i].x, k),
      y: lerp(p.y, b.lm[i].y, k),
      z: 0,
      visibility: Math.min(p.visibility, b.lm[i].visibility),
    }));
    frames.push({ t: Math.round(start + t), landmarks: lm });
  }
  return frames;
}

/**
 * Keyframes for repetitions between a rest and a deep parameter set.
 * @param {object} rest params at rest
 * @param {object|object[]} deep params at the bottom (an array gives one per repetition)
 */
function repKeys(rest, deep, { reps = 3, downMs = 800, holdMs = 200, upMs = 800, pauseMs = 500, leadMs = 1000 } = {}) {
  const keys = [{ t: 0, ...rest }, { t: leadMs, ...rest }];
  let t = leadMs;
  for (let i = 0; i < reps; i += 1) {
    const d = Array.isArray(deep) ? deep[i % deep.length] : deep;
    t += downMs;
    keys.push({ t, ...rest, ...d });
    t += holdMs;
    keys.push({ t, ...rest, ...d });
    t += upMs;
    keys.push({ t, ...rest });
    t += pauseMs;
    keys.push({ t, ...rest });
  }
  return keys;
}

/** Deterministic pseudo-random numbers (mulberry32). */
function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Adds uniform noise of ±amp (share of the frame) to every point. */
function jitter(frames, amp, seed = 7) {
  const r = rng(seed);
  return frames.map((fr) => ({
    t: fr.t,
    landmarks: fr.landmarks && fr.landmarks.map((p) => ({ ...p, x: p.x + (r() * 2 - 1) * amp, y: p.y + (r() * 2 - 1) * amp })),
  }));
}

const SWAP = (() => {
  const pairs = [[1, 4], [2, 5], [3, 6], [7, 8], [9, 10]];
  for (let i = 11; i <= 31; i += 2) pairs.push([i, i + 1]);
  const map = Array.from({ length: 33 }, (_, i) => i);
  for (const [a, b] of pairs) {
    map[a] = b;
    map[b] = a;
  }
  return map;
})();

/** Mirrors the picture (front camera). With swapLabels the left/right names swap as well. */
function mirror(frames, { swapLabels = false } = {}) {
  return frames.map((fr) => {
    if (!fr.landmarks) return fr;
    const flipped = fr.landmarks.map((p) => ({ ...p, x: 1 - p.x }));
    return { t: fr.t, landmarks: swapLabels ? SWAP.map((src) => flipped[src]) : flipped };
  });
}

/** Drops every frame for which keep(index) is false (lower fps, lost frames). */
const dropFrames = (frames, keep) => frames.filter((_, i) => keep(i));

/** Replaces landmarks with null between two times (person walked out of the frame). */
const blank = (frames, from, to) => frames.map((fr) => (fr.t >= from && fr.t < to ? { t: fr.t, landmarks: null } : fr));

/** Shifts a clip in time. */
const shift = (frames, by) => frames.map((fr) => ({ t: fr.t + by, landmarks: fr.landmarks }));

/** Concatenates clips one after another. */
function chain(...clips) {
  const out = [];
  let t0 = 0;
  for (const clip of clips) {
    const base = clip[0].t;
    for (const fr of clip) out.push({ t: t0 + fr.t - base, landmarks: fr.landmarks });
    t0 = out[out.length - 1].t + 33;
  }
  return out;
}

/** Feeds frames into a coach; returns the last state and every state. */
function run(coach, frames) {
  const states = frames.map((fr) => coach.push(fr));
  return { last: states[states.length - 1], states };
}

module.exports = {
  ASPECT,
  BODY,
  animate,
  animateLandmarks,
  blank,
  chain,
  crunchSide,
  dropFrames,
  frontPose,
  horizontalSide,
  jitter,
  lungeSide,
  mirror,
  repKeys,
  rng,
  run,
  shift,
  standingSide,
};
