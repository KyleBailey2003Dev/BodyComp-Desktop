const assert = require("node:assert/strict");
const test = require("node:test");
const { buildProgressionSuggestions } = require("../electron/progression");

const exercise = { exerciseId: 7, name: "Bench press", isCustom: false };

function rowsFor(sessions) {
  return sessions.flatMap((session, sessionIndex) =>
    session.sets.map((set, setPosition) => ({
      exerciseId: exercise.exerciseId,
      workoutId: sessionIndex + 1,
      startedAt: new Date(Date.UTC(2026, 0, sessionIndex + 1)).toISOString(),
      setPosition,
      ...set,
    })),
  );
}

function suggestionFor(sessions) {
  return buildProgressionSuggestions([exercise], rowsFor(sessions))[0];
}

test("progression requires three valid sessions for a trend", () => {
  const result = suggestionFor([
    { sets: [{ weightKg: 60, reps: 8, rir: 2 }] },
    { sets: [{ weightKg: 60, reps: 9, rir: 2 }] },
  ]);

  assert.equal(result.trend, "insufficient");
  assert.equal(result.suggestion, null);
});

test("missing weights are not mistaken for bodyweight sets", () => {
  const result = suggestionFor([
    { sets: [{ weightKg: null, reps: 8, rir: 2 }] },
    { sets: [{ weightKg: null, reps: 9, rir: 2 }] },
    { sets: [{ weightKg: null, reps: 10, rir: 2 }] },
  ]);

  assert.equal(result.sessionCount, 0);
  assert.equal(result.mode, null);
  assert.equal(result.suggestion, null);
});

test("repeated manageable weighted sets suggest a modest load increase", () => {
  const result = suggestionFor([
    { sets: [{ weightKg: 60, reps: 8, rir: 2 }] },
    { sets: [{ weightKg: 60, reps: 8, rir: 2 }] },
    { sets: [{ weightKg: 60, reps: 8, rir: 2 }] },
  ]);

  assert.equal(result.trend, "steady");
  assert.equal(result.suggestion.type, "increase_weight");
  assert.equal(result.suggestion.sets[0].weightKg, 61.5);
  assert.equal(result.suggestion.sets[0].reps, 8);
});

test("load increase applies only to the strongest set", () => {
  const result = suggestionFor([
    {
      sets: [
        { weightKg: null, reps: 12, rir: 3 },
        { weightKg: 50, reps: 8, rir: 3 },
        { weightKg: 60, reps: 8, rir: 2 },
      ],
    },
    {
      sets: [
        { weightKg: null, reps: 12, rir: 3 },
        { weightKg: 50, reps: 8, rir: 3 },
        { weightKg: 60, reps: 8, rir: 2 },
      ],
    },
    {
      sets: [
        { weightKg: null, reps: 12, rir: 3 },
        { weightKg: 50, reps: 8, rir: 3 },
        { weightKg: 60, reps: 8, rir: 2 },
      ],
    },
  ]);

  assert.equal(result.suggestion.type, "increase_weight");
  assert.equal(result.suggestion.sets[0].weightKg, 50);
  assert.equal(result.suggestion.sets[1].weightKg, 61.5);
});

test("missing RIR never triggers a load increase and suggests a rep instead", () => {
  const result = suggestionFor([
    { sets: [{ weightKg: 40, reps: 8, rir: null }] },
    { sets: [{ weightKg: 40, reps: 8, rir: null }] },
    { sets: [{ weightKg: 40, reps: 8, rir: null }] },
  ]);

  assert.equal(result.suggestion.type, "add_rep");
  assert.equal(result.suggestion.sets[0].weightKg, 40);
  assert.equal(result.suggestion.sets[0].reps, 9);
});

test("invalid RIR and maximum supported loads cannot trigger unusable increases", () => {
  const result = suggestionFor([
    { sets: [{ weightKg: 10000, reps: 1, rir: 99 }] },
    { sets: [{ weightKg: 10000, reps: 1, rir: 99 }] },
    { sets: [{ weightKg: 10000, reps: 1, rir: 99 }] },
  ]);

  assert.equal(result.suggestion.type, "add_rep");
  assert.equal(result.suggestion.sets[0].weightKg, 10000);
  assert.equal(result.suggestion.sets[0].reps, 2);
});

test("bodyweight sessions suggest reps without inventing external load", () => {
  const result = suggestionFor([
    { sets: [{ weightKg: 0, reps: 8, rir: 3 }] },
    { sets: [{ weightKg: 0, reps: 9, rir: 3 }] },
    { sets: [{ weightKg: 0, reps: 10, rir: 3 }] },
  ]);

  assert.equal(result.mode, "bodyweight");
  assert.equal(result.trend, "improving");
  assert.equal(result.suggestion.type, "add_rep");
  assert.equal(result.suggestion.sets[0].weightKg, 0);
  assert.equal(result.suggestion.sets[0].reps, 11);
});

test("declining performance suggests repeating a recent strongest session", () => {
  const result = suggestionFor([
    { sets: [{ weightKg: 60, reps: 10, rir: 2 }] },
    { sets: [{ weightKg: 60, reps: 9, rir: 2 }] },
    { sets: [{ weightKg: 60, reps: 8, rir: 2 }] },
  ]);

  assert.equal(result.trend, "declining");
  assert.equal(result.suggestion.type, "repeat");
  assert.equal(result.suggestion.sets[0].reps, 10);
});
