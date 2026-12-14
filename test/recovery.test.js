const assert = require("node:assert/strict");
const test = require("node:test");
const {
  calculateMuscleRecovery,
  calculateSetStimulus,
  combineDemands,
  combineSetDemands,
  estimateOneRepMax,
  estimateRecoveryDuration,
  estimateTransitionHours,
  READY_DEMAND_THRESHOLD,
} = require("../electron/recovery");
const { recoveryLabel } = require("../ui-utils");

test("strength estimate uses reps plus RIR and defaults missing RIR to 2", () => {
  assert.equal(estimateOneRepMax(60, 8, 2), 80);
  assert.equal(estimateOneRepMax(60, 8), 80);
  assert.ok(Math.abs(estimateOneRepMax(60, 1, 10) - 82) < 1e-9);
  assert.equal(estimateOneRepMax(null, 8, 2), null);
});

test("set stimulus uses historical performance, effort, and repetitions", () => {
  const easySet = calculateSetStimulus({ weightKg: 60, reps: 8, rir: 8 });
  const hardSet = calculateSetStimulus({ weightKg: 60, reps: 8, rir: 1 });
  const reducedLoad = calculateSetStimulus({
    weightKg: 60,
    reps: 8,
    rir: 1,
    loadFactor: 0.5,
  });
  const lowerIntensity = calculateSetStimulus({
    weightKg: 60,
    reps: 8,
    rir: 1,
    referenceOneRepMax: 100,
  });
  const higherIntensity = calculateSetStimulus({
    weightKg: 80,
    reps: 8,
    rir: 1,
    referenceOneRepMax: 100,
  });
  assert.ok(hardSet > easySet);
  assert.ok(reducedLoad < hardSet);
  assert.ok(higherIntensity > lowerIntensity);
  assert.ok(hardSet > READY_DEMAND_THRESHOLD);
});

test("set demands add within a workout while workout demands combine multiplicatively", () => {
  const weightKg = 185 * 0.45359237;
  const referenceOneRepMax = estimateOneRepMax(weightKg, 10, 1);
  const setDemands = [1, 1, 0].map((rir) =>
    calculateSetStimulus({
      weightKg,
      reps: 10,
      rir,
      referenceOneRepMax,
    }),
  );
  const workoutDemand = combineSetDemands(setDemands);

  assert.ok(workoutDemand > 50 && workoutDemand < 65);
  assert.equal(combineSetDemands([setDemands[0]]), setDemands[0]);
  assert.equal(combineDemands([50, 50]), 75);
});

test("workout sessions combine multiplicatively and decay linearly", () => {
  assert.equal(combineDemands([50, 50]), 75);
  const now = Date.parse("2026-10-06T12:00:00.000Z");
  const recovery = calculateMuscleRecovery(
    [
      {
        startedAt: new Date(now - 24 * 3_600_000).toISOString(),
        lastTrainedAt: new Date(now - 24 * 3_600_000).toISOString(),
        stimulus: 60,
        recoveryHours: 48,
      },
    ],
    now,
  );
  assert.equal(recovery.recoveryDemand, 30);
  assert.equal(recovery.status, "needs_recovery");
  assert.equal(recovery.estimatedReadyAt, "2026-10-07T00:00:00.000Z");
});

test("recovery status uses the 15 percent ready-demand cutoff", () => {
  const now = Date.parse("2026-10-06T12:00:00.000Z");
  const session = (stimulus) => ({
    startedAt: new Date(now).toISOString(),
    stimulus,
    recoveryHours: 48,
  });

  assert.equal(
    calculateMuscleRecovery([session(READY_DEMAND_THRESHOLD)], now).status,
    "ready",
  );
  assert.equal(
    calculateMuscleRecovery([session(READY_DEMAND_THRESHOLD + 1)], now).status,
    "needs_recovery",
  );
});

test("recovery duration learns from the median after three valid transitions", () => {
  const coldStart = estimateRecoveryDuration([24, 30]);
  assert.equal(coldStart.recoveryHours, 48);
  assert.equal(coldStart.recoveryEstimateLearned, false);
  const learned = estimateRecoveryDuration([24, 48, 72, 96]);
  assert.equal(learned.recoveryHours, 60);
  assert.equal(learned.recoveryHistorySamples, 4);
  assert.equal(learned.recoveryEstimateLearned, true);
  assert.equal(estimateTransitionHours(100, 100, 36), 36);
  assert.ok(estimateTransitionHours(100, 80, 36) > 36);
});

test("recovery labels cover the binary service statuses", () => {
  assert.equal(recoveryLabel("ready"), "ready to train");
  assert.equal(recoveryLabel("needs_recovery"), "recovering");
  for (const status of ["needs_recovery", "light", "moderate", "high"]) {
    assert.equal(recoveryLabel(status), "recovering");
  }
});
