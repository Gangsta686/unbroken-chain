'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { COACH_THRESHOLDS, EXERCISE_VIEW, ISSUE_CODES, LANDMARK, createCoach } = require('../lib/exerciseCoach');
const { EXERCISES } = require('../lib/challengeUtils');
const { STRINGS } = require('../lib/strings');
const S = require('./helpers/poseSynth');

// ---------------------------------------------------------------------------------------------
// Helpers.

/** Runs frames through a coach and checks invariants every state has to keep. */
function feed(coach, frames) {
  const { last, states } = S.run(coach, frames);
  let prevGood = 0;
  let prevTotal = 0;
  for (const s of states) {
    assert.ok(s.issue === null || ISSUE_CODES.includes(s.issue), `unknown issue ${s.issue}`);
    if (s.lastRep) assert.ok(s.lastRep.issue === null || ISSUE_CODES.includes(s.lastRep.issue));
    assert.ok(s.good <= s.total, 'good never exceeds total');
    assert.ok(s.good >= prevGood && s.total >= prevTotal, 'counts never go down');
    assert.equal(s.isDone, s.good >= s.target);
    prevGood = s.good;
    prevTotal = s.total;
  }
  return { last, states };
}

/** lastRep of every state in which a repetition was added. */
function repsOf(states) {
  const out = [];
  let total = 0;
  for (const s of states) {
    if (s.total > total) out.push(s.lastRep);
    total = s.total;
  }
  return out;
}

/** A stretch of frames without a person. */
const nulls = (ms, fps = 30) => Array.from({ length: Math.round((ms * fps) / 1000) }, (_, i) => ({
  t: Math.round((i * 1000) / fps),
  landmarks: null,
}));

const at15fps = (frames) => S.dropFrames(frames, (i) => i % 2 === 0);

/** 15 fps plus about one lost frame in eight. */
function lossy(frames, seed = 3) {
  const r = S.rng(seed);
  return S.dropFrames(frames, (i) => i % 2 === 0 && r() > 0.12);
}

const withVisibility = (frames, visibility) => frames.map((fr) => ({
  t: fr.t,
  landmarks: fr.landmarks && fr.landmarks.map((p) => ({ ...p, visibility })),
}));

/** Swaps left/right labels without flipping the picture (the other leg in front). */
const swapSides = (frames) => S.mirror(S.mirror(frames, { swapLabels: true }));

const sideReps = (rest, deep, opts) => S.animate(S.standingSide, S.repKeys(rest, deep, opts));
const JACKS_TEMPO = { downMs: 300, holdMs: 50, upMs: 300, pauseMs: 100 };

// Burpee: stand → crouch → plank → crouch → stand → jump with the arms up → stand.
const STAND = S.standingSide({ knee: 175, arm: 10 });
const CROUCH = S.standingSide({ knee: 70, lean: 60, arm: 80 });
const PLANK = S.horizontalSide({ elbow: 170, x: 1.6 });
const JUMP = S.standingSide({ knee: 175, arm: 170, lift: 0.15 });

function burpeeKeys(t0, { plank = true, jump = true }) {
  const keys = [{ t: t0, lm: STAND }, { t: t0 + 500, lm: CROUCH }];
  let t = t0 + 500;
  if (plank) keys.push({ t: (t += 500), lm: PLANK }, { t: (t += 400), lm: PLANK }, { t: (t += 500), lm: CROUCH });
  else keys.push({ t: (t += 300), lm: CROUCH });
  keys.push({ t: (t += 500), lm: STAND });
  if (jump) keys.push({ t: (t += 300), lm: JUMP }, { t: (t += 300), lm: STAND });
  else keys.push({ t: (t += 2500), lm: STAND });
  keys.push({ t: (t += 500), lm: STAND });
  return keys;
}

function burpees(reps, opts = {}) {
  let keys = [{ t: 0, lm: STAND }];
  let t = 1000;
  for (let i = 0; i < reps; i += 1) {
    const k = burpeeKeys(t, opts);
    keys = keys.concat(k);
    t = k[k.length - 1].t;
  }
  return S.animateLandmarks(keys);
}

// ---------------------------------------------------------------------------------------------
// Scenarios for the repetition exercises. `dropout` — a short gap of lost frames inside the first
// repetition; `bad` — repetitions that must be rejected with the given code.

const REP_CASES = [
  {
    key: 'squats',
    good: (reps) => sideReps({ knee: 175 }, { knee: 90 }, { reps }),
    still: () => S.animate(S.standingSide, [{ t: 0, knee: 172 }, { t: 8000, knee: 172 }]),
    dropout: [1300, 1550],
    bad: [
      { name: 'not deep enough', code: 'squat_shallow', total: 3, frames: () => sideReps({ knee: 175 }, { knee: 125 }, { reps: 3 }) },
      {
        name: 'leaning forward',
        code: 'squat_lean',
        total: 3,
        frames: () => sideReps({ knee: 175, lean: 5 }, { knee: 90, lean: 70 }, { reps: 3 }),
      },
      {
        name: 'not straightening up between reps',
        code: 'squat_not_extended',
        total: 3,
        good: 1,
        frames: () => S.animate(S.standingSide, [
          { t: 0, knee: 175 }, { t: 1000, knee: 175 },
          { t: 1800, knee: 90 }, { t: 2000, knee: 90 }, { t: 2700, knee: 138 }, { t: 2800, knee: 138 },
          { t: 3500, knee: 90 }, { t: 3700, knee: 90 }, { t: 4400, knee: 138 }, { t: 4500, knee: 138 },
          { t: 5200, knee: 90 }, { t: 5400, knee: 90 }, { t: 6200, knee: 175 }, { t: 7000, knee: 175 },
        ]),
      },
    ],
  },
  {
    key: 'pushups',
    good: (reps) => S.animate(S.horizontalSide, S.repKeys({ elbow: 170 }, { elbow: 80 }, { reps })),
    still: () => S.animate(S.horizontalSide, [{ t: 0 }, { t: 8000 }]),
    dropout: [1300, 1550],
    bad: [
      {
        name: 'not deep enough',
        code: 'pushup_shallow',
        total: 3,
        frames: () => S.animate(S.horizontalSide, S.repKeys({ elbow: 170 }, { elbow: 120 }, { reps: 3 })),
      },
      {
        name: 'hips sagging',
        code: 'hips_sagging',
        total: 3,
        frames: () => S.animate(S.horizontalSide, S.repKeys({ elbow: 170, sag: 0.15 }, { elbow: 80 }, { reps: 3 })),
      },
      {
        name: 'hips too high',
        code: 'hips_high',
        total: 3,
        frames: () => S.animate(S.horizontalSide, S.repKeys({ elbow: 170, sag: -0.2 }, { elbow: 80 }, { reps: 3 })),
      },
      {
        name: 'knees bent',
        code: 'knees_bent',
        total: 3,
        frames: () => S.animate(S.horizontalSide, S.repKeys({ elbow: 170, kneeDrop: 0.2 }, { elbow: 80 }, { reps: 3 })),
      },
    ],
  },
  {
    key: 'lunges',
    good: (reps) => S.animate(S.lungeSide, S.repKeys({ front: 175, back: 175 }, { front: 90, back: 95 }, { reps })),
    still: () => S.animate(S.lungeSide, [{ t: 0 }, { t: 8000 }]),
    dropout: [1300, 1550],
    bad: [
      {
        name: 'back knee far from the floor',
        code: 'lunge_shallow',
        total: 3,
        frames: () => S.animate(S.lungeSide, S.repKeys({ front: 175, back: 175 }, { front: 110, back: 120 }, { reps: 3 })),
      },
    ],
  },
  {
    key: 'crunches',
    good: (reps) => S.animate(S.crunchSide, S.repKeys({ elev: 3 }, { elev: 32 }, { reps })),
    still: () => S.animate(S.crunchSide, [{ t: 0 }, { t: 8000 }]),
    dropout: [1300, 1550],
    bad: [
      {
        name: 'torso barely rises',
        code: 'crunch_small',
        total: 3,
        frames: () => S.animate(S.crunchSide, S.repKeys({ elev: 3 }, { elev: 17 }, { reps: 3 })),
      },
      {
        name: 'not lowering back between reps',
        code: 'crunch_not_lowered',
        total: 3,
        good: 1,
        frames: () => S.animate(S.crunchSide, [
          { t: 0, elev: 3 }, { t: 1000, elev: 3 }, { t: 1800, elev: 30 }, { t: 2600, elev: 13 }, { t: 3400, elev: 30 },
          { t: 4200, elev: 13 }, { t: 5000, elev: 30 }, { t: 5800, elev: 3 }, { t: 6800, elev: 3 },
        ]),
      },
    ],
  },
  {
    key: 'burpees',
    good: (reps) => burpees(reps),
    still: () => S.animate(S.standingSide, [{ t: 0 }, { t: 8000 }]),
    dropout: [1100, 1350],
    bad: [
      { name: 'no plank', code: 'burpee_no_plank', total: 2, frames: () => burpees(2, { plank: false }) },
      { name: 'no jump', code: 'burpee_no_jump', total: 2, frames: () => burpees(2, { jump: false }) },
    ],
  },
  {
    key: 'jumpingJacks',
    good: (reps) => S.animate(S.frontPose, S.repKeys({ arms: 10, spread: 0.22 }, { arms: 170, spread: 0.8 }, { reps, ...JACKS_TEMPO })),
    still: () => S.animate(S.frontPose, [{ t: 0 }, { t: 8000 }]),
    dropout: [1050, 1200],
    bad: [
      {
        name: 'arms not above the head',
        code: 'jacks_arms',
        total: 3,
        frames: () => S.animate(S.frontPose, S.repKeys({ arms: 10, spread: 0.22 }, { arms: 80, spread: 0.8 }, { reps: 3, ...JACKS_TEMPO })),
      },
      {
        name: 'feet not apart',
        code: 'jacks_legs',
        total: 3,
        frames: () => S.animate(S.frontPose, S.repKeys({ arms: 10, spread: 0.22 }, { arms: 170, spread: 0.3 }, { reps: 3, ...JACKS_TEMPO })),
      },
    ],
  },
];

// ---------------------------------------------------------------------------------------------
// Contract.

test('exports the landmark map, issue codes and camera views', () => {
  assert.equal(typeof createCoach, 'function');
  assert.equal(Object.keys(LANDMARK).length, 33);
  assert.equal(LANDMARK.nose, 0);
  assert.equal(LANDMARK.leftShoulder, 11);
  assert.equal(LANDMARK.rightFootIndex, 32);
  assert.ok(Object.isFrozen(LANDMARK));
  assert.ok(Array.isArray(ISSUE_CODES));
  assert.ok(ISSUE_CODES.includes('not_in_frame'));
  assert.equal(new Set(ISSUE_CODES).size, ISSUE_CODES.length);
  for (const code of ISSUE_CODES) assert.match(code, /^[a-z_]+$/);
  assert.deepEqual(Object.keys(EXERCISE_VIEW).sort(), EXERCISES.map((e) => e.key).sort());
  for (const view of Object.values(EXERCISE_VIEW)) assert.ok(view === 'side' || view === 'front');
  assert.equal(EXERCISE_VIEW.jumpingJacks, 'front');
  assert.equal(typeof COACH_THRESHOLDS.squats.side.depth, 'number');
});

test('createCoach rejects unknown exercises', () => {
  assert.throws(() => createCoach('yoga'), TypeError);
  assert.throws(() => createCoach(undefined), TypeError);
  assert.throws(() => createCoach('toString'), TypeError);
});

test('initial state uses the bet amount and unit by default', () => {
  for (const ex of EXERCISES) {
    const state = createCoach(ex.key).getState();
    assert.deepEqual(state, {
      exercise: ex.key,
      unit: ex.unit,
      good: 0,
      total: 0,
      target: ex.amount,
      isDone: false,
      inFrame: false,
      issue: null,
      lastRep: null,
      phase: 'idle',
    });
  }
  assert.equal(createCoach('plank').getState().unit, 'seconds');
  assert.equal(createCoach('squats', { target: 7 }).getState().target, 7);
  for (const bad of [0, -3, 'abc', null, NaN]) {
    assert.equal(createCoach('squats', { target: bad }).getState().target, 20);
  }
});

test('broken frames never throw and never count', () => {
  const coach = createCoach('squats');
  const lm = S.standingSide();
  const garbage = [
    undefined,
    null,
    {},
    { t: NaN, landmarks: lm },
    { t: 'x', landmarks: lm },
    { t: 10, landmarks: [] },
    { t: 20, landmarks: 'nope' },
    { t: 30, landmarks: lm.slice(0, 20) },
    { t: 40, landmarks: Array(33).fill(null) },
    { t: 50, landmarks: lm.map((p) => ({ ...p, x: NaN, y: NaN })) },
    { t: 60, landmarks: lm.map(() => ({})) },
    { t: 70, landmarks: lm.map((p) => ({ x: p.x, y: p.y })) }, // no visibility field
    { t: 70, landmarks: lm }, // repeated time
    { t: 65, landmarks: lm }, // time going back
  ];
  for (const fr of garbage) {
    const s = coach.push(fr);
    assert.equal(s.good, 0);
    assert.equal(s.total, 0);
  }
});

test('frames that go back in time are ignored', () => {
  const coach = createCoach('squats');
  const frames = sideReps({ knee: 175 }, { knee: 90 }, { reps: 3 });
  for (const fr of frames) {
    coach.push(fr);
    coach.push({ t: fr.t - 500, landmarks: S.standingSide({ knee: 60 }) });
  }
  assert.equal(coach.getState().good, 3);
});

test('reset starts the set over', () => {
  const coach = createCoach('squats');
  const frames = sideReps({ knee: 175 }, { knee: 90 }, { reps: 2 });
  assert.equal(feed(coach, frames).last.good, 2);
  const fresh = coach.reset();
  assert.equal(fresh.good, 0);
  assert.equal(fresh.total, 0);
  assert.equal(fresh.lastRep, null);
  assert.equal(fresh.phase, 'idle');
  // Time may start from zero again after a reset.
  assert.equal(feed(coach, frames).last.good, 2);
  const pushed = coach.push({ t: 1e9, landmarks: S.standingSide() });
  assert.deepEqual(coach.getState(), pushed);
});

test('aspectRatio keeps angles right for a wider picture', () => {
  // The same clip in a frame twice as wide: x shrinks by half around the centre.
  const frames = sideReps({ knee: 175 }, { knee: 90 }, { reps: 4 });
  const wide = frames.map((fr) => ({ t: fr.t, landmarks: fr.landmarks.map((p) => ({ ...p, x: 0.25 + p.x / 2 })) }));
  assert.equal(feed(createCoach('squats', { aspectRatio: 2 * S.ASPECT }), wide).last.good, 4);
  const shallow = sideReps({ knee: 175 }, { knee: 125 }, { reps: 3 }).map((fr) => ({
    t: fr.t,
    landmarks: fr.landmarks.map((p) => ({ ...p, x: 0.25 + p.x / 2 })),
  }));
  assert.equal(feed(createCoach('squats', { aspectRatio: 2 * S.ASPECT }), shallow).last.good, 0);
});

// ---------------------------------------------------------------------------------------------
// The same checks for every repetition exercise.

for (const c of REP_CASES) {
  test(`${c.key}: correct repetitions are counted`, () => {
    const { last, states } = feed(createCoach(c.key), c.good(5));
    assert.equal(last.good, 5);
    assert.equal(last.total, 5);
    assert.deepEqual(last.lastRep, { ok: true, issue: null });
    assert.equal(last.inFrame, true);
    assert.equal(last.issue, null);
    for (const rep of repsOf(states)) assert.deepEqual(rep, { ok: true, issue: null });
  });

  for (const bad of c.bad) {
    test(`${c.key}: ${bad.name} is rejected with ${bad.code}`, () => {
      assert.ok(ISSUE_CODES.includes(bad.code));
      const { last, states } = feed(createCoach(c.key), bad.frames());
      assert.equal(last.total, bad.total);
      assert.equal(last.good, bad.good ?? 0);
      const failed = repsOf(states).filter((r) => !r.ok);
      assert.equal(failed.length, bad.total - (bad.good ?? 0));
      for (const rep of failed) assert.equal(rep.issue, bad.code);
      assert.ok(states.some((s) => s.issue === bad.code), 'the issue is shown to the user');
    });
  }

  test(`${c.key}: jitter while holding still gives no repetitions`, () => {
    for (const amp of [0.006, 0.012]) {
      const { last } = feed(createCoach(c.key), S.jitter(c.still(), amp, 11));
      assert.equal(last.total, 0, `jitter ±${amp}`);
      assert.equal(last.inFrame, true);
    }
  });

  test(`${c.key}: noisy landmarks still count correct repetitions`, () => {
    assert.equal(feed(createCoach(c.key), S.jitter(c.good(4), 0.006, 5)).last.good, 4);
  });

  test(`${c.key}: mirrored picture counts the same`, () => {
    assert.equal(feed(createCoach(c.key), S.mirror(c.good(4))).last.good, 4);
    assert.equal(feed(createCoach(c.key), S.mirror(c.good(4), { swapLabels: true })).last.good, 4);
    for (const bad of c.bad) {
      const { last } = feed(createCoach(c.key), S.mirror(bad.frames(), { swapLabels: true }));
      assert.equal(last.good, bad.good ?? 0, bad.name);
      assert.equal(last.total, bad.total, bad.name);
    }
  });

  test(`${c.key}: isDone turns on exactly at the target`, () => {
    const { states } = feed(createCoach(c.key, { target: 3 }), c.good(4));
    const first = states.findIndex((s) => s.isDone);
    assert.ok(first > 0);
    assert.equal(states[first].good, 3);
    assert.ok(states.slice(0, first).every((s) => !s.isDone && s.good < 3));
    assert.equal(states[states.length - 1].isDone, true);
  });

  test(`${c.key}: leaving the frame pauses the count`, () => {
    const frames = S.chain(c.good(2), nulls(2000), c.good(2));
    const { last, states } = feed(createCoach(c.key), frames);
    assert.equal(last.good, 4);
    const paused = states.filter((s) => !s.inFrame && s.good === 2);
    assert.ok(paused.length > 20, 'paused for most of the two seconds');
    for (const s of paused) {
      assert.equal(s.issue, 'not_in_frame');
      assert.equal(s.phase, 'paused');
      assert.equal(s.total, 2);
    }
  });

  test(`${c.key}: barely visible points count as out of frame`, () => {
    const { last } = feed(createCoach(c.key), withVisibility(c.good(3), 0.1));
    assert.equal(last.total, 0);
    assert.equal(last.inFrame, false);
    assert.equal(last.issue, 'not_in_frame');
  });

  test(`${c.key}: a short gap of lost frames does not break a repetition`, () => {
    const [from, to] = c.dropout;
    const { last } = feed(createCoach(c.key), S.blank(c.good(3), from, to));
    assert.equal(last.good, 3);
    assert.equal(last.inFrame, true);
  });

  test(`${c.key}: works at 15 fps with lost frames`, () => {
    assert.equal(feed(createCoach(c.key), at15fps(c.good(5))).last.good, 5);
    assert.equal(feed(createCoach(c.key), lossy(c.good(5))).last.good, 5);
  });
}

// ---------------------------------------------------------------------------------------------
// Exercise-specific behaviour.

test('squats: walking out at the bottom drops that repetition', () => {
  const frames = S.blank(sideReps({ knee: 175 }, { knee: 90 }, { reps: 2 }), 1800, 3000);
  const { last } = feed(createCoach('squats'), frames);
  assert.equal(last.good, 1); // only the second squat, seen from start to end
});

test('squats: counted from the front as well', () => {
  const good = S.animate(S.frontPose, S.repKeys({ thigh: 0 }, { thigh: 80 }, { reps: 4 }));
  assert.equal(feed(createCoach('squats'), good).last.good, 4);
  assert.equal(feed(createCoach('squats'), S.mirror(good, { swapLabels: true })).last.good, 4);
  const shallow = S.animate(S.frontPose, S.repKeys({ thigh: 0 }, { thigh: 50 }, { reps: 3 }));
  const { last, states } = feed(createCoach('squats'), shallow);
  assert.equal(last.good, 0);
  assert.equal(last.total, 3);
  for (const rep of repsOf(states)) assert.equal(rep.issue, 'squat_shallow');
});

test('squats: works facing either way and with the right side to the camera', () => {
  const keys = S.repKeys({ knee: 175 }, { knee: 90 }, { reps: 3 });
  assert.equal(feed(createCoach('squats'), S.animate((p) => S.standingSide({ ...p, facing: -1 }), keys)).last.good, 3);
  assert.equal(feed(createCoach('squats'), S.animate((p) => S.standingSide({ ...p, nearIsLeft: false }), keys)).last.good, 3);
});

test('squats: too fast bouncing does not count', () => {
  const fast = sideReps({ knee: 175 }, { knee: 90 }, { reps: 12, downMs: 120, holdMs: 0, upMs: 120, pauseMs: 20, leadMs: 500 });
  assert.equal(feed(createCoach('squats'), fast).last.total, 0);
});

test('squats: other movements are not squats', () => {
  const pushups = S.animate(S.horizontalSide, S.repKeys({ elbow: 170 }, { elbow: 80 }, { reps: 3 }));
  assert.equal(feed(createCoach('squats'), pushups).last.good, 0);
  const crunches = S.animate(S.crunchSide, S.repKeys({ elev: 3 }, { elev: 32 }, { reps: 3 }));
  assert.equal(feed(createCoach('squats'), crunches).last.good, 0);
});

test('pushups: standing or squatting is not a push-up', () => {
  const squats = sideReps({ knee: 175 }, { knee: 90 }, { reps: 3 });
  assert.equal(feed(createCoach('pushups'), squats).last.total, 0);
});

test('pushups: facing the camera asks to turn sideways', () => {
  const { last } = feed(createCoach('pushups'), S.animate(S.frontPose, [{ t: 0 }, { t: 2000 }]));
  assert.equal(last.issue, 'turn_sideways');
  assert.equal(last.total, 0);
});

test('lunges: each leg counts, split stance at the top works', () => {
  const lunge = (reps) => S.animate(S.lungeSide, S.repKeys({ front: 175, back: 175 }, { front: 90, back: 95 }, { reps }));
  assert.equal(feed(createCoach('lunges'), S.chain(lunge(2), swapSides(lunge(2)))).last.good, 4);
  const split = S.animate(S.lungeSide, S.repKeys(
    { front: 150, back: 160, backThigh: 15 },
    { front: 90, back: 95, backThigh: 8 },
    { reps: 4 },
  ));
  assert.equal(feed(createCoach('lunges'), split).last.good, 4);
});

test('crunches: bending forward while standing is not a crunch', () => {
  const bend = sideReps({ knee: 175, lean: 5 }, { knee: 170, lean: 85 }, { reps: 3 });
  assert.equal(feed(createCoach('crunches'), bend).last.total, 0);
});

test('jumping jacks: standing sideways asks to face the camera', () => {
  const { last, states } = feed(createCoach('jumpingJacks'), sideReps({ arm: 10 }, { arm: 170 }, { reps: 3 }));
  assert.equal(last.good, 0);
  assert.ok(states.some((s) => s.issue === 'face_camera'));
});

// ---------------------------------------------------------------------------------------------
// Plank: seconds of correct holding.

const plankClip = (ms, params = {}) => S.animate(S.horizontalSide, [{ t: 0, forearm: true, ...params }, { t: ms, forearm: true, ...params }]);

test('plank: counts seconds of a straight hold', () => {
  const { last } = feed(createCoach('plank'), plankClip(10000));
  assert.equal(last.unit, 'seconds');
  assert.ok(last.good >= 9 && last.good <= 10, `good ${last.good}`);
  assert.equal(last.total, last.good);
  assert.equal(last.issue, null);
  assert.equal(last.lastRep, null);
  // On straight arms as well.
  const high = S.animate(S.horizontalSide, [{ t: 0, elbow: 175 }, { t: 6000, elbow: 175 }]);
  assert.ok(feed(createCoach('plank'), high).last.good >= 5);
});

test('plank: only correct seconds count', () => {
  const frames = S.animate(S.horizontalSide, [
    { t: 0, forearm: true, sag: 0 },
    { t: 5000, forearm: true, sag: 0 },
    { t: 5300, forearm: true, sag: 0.15 },
    { t: 10300, forearm: true, sag: 0.15 },
  ]);
  const { last } = feed(createCoach('plank'), frames);
  assert.ok(last.good >= 4 && last.good <= 5, `good ${last.good}`);
  assert.ok(last.total >= 9 && last.total <= 10, `total ${last.total}`);
  assert.equal(last.issue, 'hips_sagging');
});

test('plank: sagging, raised hips or bent knees give no seconds', () => {
  for (const [params, code] of [[{ sag: 0.15 }, 'hips_sagging'], [{ sag: -0.2 }, 'hips_high'], [{ kneeDrop: 0.2 }, 'knees_bent']]) {
    const { last } = feed(createCoach('plank'), plankClip(6000, params));
    assert.equal(last.good, 0, code);
    assert.ok(last.total >= 5, code);
    assert.equal(last.issue, code);
  }
});

test('plank: lying or standing is not a plank', () => {
  assert.equal(feed(createCoach('plank'), plankClip(6000, { lying: true })).last.good, 0);
  assert.equal(feed(createCoach('plank'), S.animate(S.standingSide, [{ t: 0 }, { t: 6000 }])).last.good, 0);
});

test('plank: jitter and a mirrored picture do not break the hold', () => {
  assert.ok(feed(createCoach('plank'), S.jitter(plankClip(10000), 0.008)).last.good >= 9);
  assert.ok(feed(createCoach('plank'), S.mirror(plankClip(10000))).last.good >= 9);
  assert.ok(feed(createCoach('plank'), S.mirror(plankClip(10000), { swapLabels: true })).last.good >= 9);
  assert.ok(feed(createCoach('plank'), lossy(plankClip(10000))).last.good >= 9);
});

test('plank: the timer stops while out of frame', () => {
  const frames = S.chain(plankClip(4000), nulls(3000), plankClip(4000));
  const { last, states } = feed(createCoach('plank'), frames);
  assert.ok(last.good >= 7 && last.good <= 8, `good ${last.good}`);
  const paused = states.filter((s) => !s.inFrame);
  assert.ok(paused.length > 60);
  for (const s of paused) {
    assert.equal(s.issue, 'not_in_frame');
    assert.equal(s.phase, 'paused');
  }
  assert.equal(new Set(paused.map((s) => s.total)).size, 1, 'no seconds while paused');
});

test('plank: isDone at the target seconds', () => {
  const { states } = feed(createCoach('plank', { target: 5 }), plankClip(8000));
  const first = states.findIndex((s) => s.isDone);
  assert.ok(first > 0);
  assert.equal(states[first].good, 5);
});

// ---------------------------------------------------------------------------------------------
// Texts for the issue codes and camera setup.

test('every issue code and exercise has a hint in both languages', () => {
  for (const lang of ['ru', 'en']) {
    const { coachIssues, coachSetup } = STRINGS[lang];
    assert.deepEqual(Object.keys(coachIssues).sort(), [...ISSUE_CODES].sort(), lang);
    assert.deepEqual(Object.keys(coachSetup).sort(), EXERCISES.map((e) => e.key).sort(), lang);
    for (const text of [...Object.values(coachIssues), ...Object.values(coachSetup)]) {
      assert.equal(typeof text, 'string');
      assert.ok(text.trim().length > 0);
      assert.ok(!text.includes('!'), `${lang}: ${text}`);
      assert.ok(!text.endsWith('.'), `${lang}: ${text}`);
    }
  }
});
