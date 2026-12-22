const MIN_SESSIONS_FOR_TREND = 3;
const TREND_THRESHOLD = 0.02;
const MIN_RIR_FOR_LOAD_INCREASE = 2;
const LOAD_INCREASE_FRACTION = 0.025;
const LOAD_INCREMENT_KG = 0.5;
const LB_TO_KG = 0.45359237;
const KG_TO_LB = 1 / LB_TO_KG;
const LOAD_INCREMENT_LB = 2.5;

function validRir(value) {
  if (value === null || value === undefined || value === "") return null;
  const rir = Number(value);
  return Number.isInteger(rir) && rir >= 0 && rir <= 10 ? rir : null;
}

function isValidSet(row) {
  return (
    row.weightKg !== null &&
    row.weightKg !== undefined &&
    row.weightKg !== "" &&
    Number.isFinite(Number(row.weightKg)) &&
    Number(row.weightKg) >= 0 &&
    Number.isInteger(Number(row.reps)) &&
    Number(row.reps) > 0
  );
}

function sessionBestSet(rows) {
  const validSets = rows.filter(isValidSet);
  if (!validSets.length) return null;

  const isWeighted = validSets.some((set) => Number(set.weightKg) > 0);
  const candidates = validSets.filter(
    (set) => (Number(set.weightKg) > 0) === isWeighted,
  );
  const score = (set) =>
    isWeighted
      ? Number(set.weightKg) * (1 + Number(set.reps) / 30)
      : Number(set.reps);
  const best = candidates.reduce((current, candidate) =>
    score(candidate) > score(current) ? candidate : current,
  );

  return {
    workoutId: best.workoutId,
    startedAt: best.startedAt,
    mode: isWeighted ? "weighted" : "bodyweight",
    score: score(best),
    weightKg: Number(best.weightKg),
    reps: Number(best.reps),
    rir: validRir(best.rir),
    position: best.position,
  };
}

function makeWorkoutSessions(rows) {
  const sessions = new Map();
  for (const row of rows) {
    if (row.workoutId === null || row.workoutId === undefined) continue;
    const key = String(row.workoutId);
    const session = sessions.get(key) || {
      workoutId: row.workoutId,
      startedAt: row.startedAt,
      sets: [],
    };
    if (isValidSet(row)) {
      session.sets.push({
        weightKg: Number(row.weightKg),
        reps: Number(row.reps),
        rir: validRir(row.rir),
        position: session.sets.length,
      });
    }
    sessions.set(key, session);
  }

  return [...sessions.values()]
    .map((session) => {
      const bestSet = sessionBestSet(
        session.sets.map((set) => ({
          ...set,
          workoutId: session.workoutId,
          startedAt: session.startedAt,
        })),
      );
      if (!bestSet) return null;
      return {
        ...session,
        mode: bestSet.mode,
        bestSet: {
          weightKg: bestSet.weightKg,
          reps: bestSet.reps,
          rir: bestSet.rir,
          score: bestSet.score,
          position: bestSet.position,
        },
      };
    })
    .filter(Boolean)
    .sort(
      (left, right) =>
        Date.parse(left.startedAt) - Date.parse(right.startedAt) ||
        Number(left.workoutId) - Number(right.workoutId),
    );
}

function classifyTrend(sessions) {
  if (sessions.length < MIN_SESSIONS_FOR_TREND) return "insufficient";
  const first = sessions[0].bestSet;
  const latest = sessions[sessions.length - 1].bestSet;
  if (sessions[sessions.length - 1].mode === "bodyweight") {
    if (latest.reps > first.reps) return "improving";
    if (latest.reps < first.reps) return "declining";
    return "steady";
  }

  const change = latest.score / first.score - 1;
  if (change >= TREND_THRESHOLD) return "improving";
  if (change <= -TREND_THRESHOLD) return "declining";
  return "steady";
}

function cloneSessionSets(session) {
  return session.sets
    .slice()
    .sort((left, right) => left.position - right.position)
    .map(({ weightKg, reps, rir, position }) => ({
      weightKg,
      reps,
      rir,
      position,
    }));
}

function publicSets(sets) {
  return sets.map(({ weightKg, reps, rir }) => ({ weightKg, reps, rir }));
}

function roundedLoadIncrease(weightKg, weightUnit) {
  if (weightUnit === "lb") {
    const weightLb = Math.round(weightKg * KG_TO_LB * 100) / 100;
    // Snap up to the next multiple of 2.5 lb so suggestions match real
    // dumbbell/plate increments. The epsilon absorbs floating-point error
    // from kg round-trips (e.g. 50 lb stored as 22.68 kg).
    const nextLb =
      (Math.floor((weightLb + 1e-6) / LOAD_INCREMENT_LB) + 1) *
      LOAD_INCREMENT_LB;
    // Keep extra kg precision so converting back to lb still lands on the
    // exact increment (2 decimals would drift, e.g. 47.5 lb -> 21.55 kg
    // -> 47.51 lb).
    const nextWeight = Math.round(nextLb * LB_TO_KG * 10000) / 10000;
    return nextWeight <= 10000 ? nextWeight : null;
  }

  const rawIncrease = weightKg * LOAD_INCREASE_FRACTION;
  const increments = Math.max(
    1,
    Math.round(rawIncrease / LOAD_INCREMENT_KG),
  );
  const nextWeight =
    Math.round((weightKg + increments * LOAD_INCREMENT_KG) * 100) / 100;
  return nextWeight <= 10000 ? nextWeight : null;
}

function makeSuggestion(sessions, trend, weightUnit) {
  const latest = sessions[sessions.length - 1];
  if (trend === "declining") {
    const bestRecent = sessions.reduce((best, session) =>
      session.bestSet.score > best.bestSet.score ? session : best,
    );
    return {
      type: "repeat",
      title: "Repeat a recent successful session",
      reason:
        "Your strongest-set performance has dipped across recent sessions. Repeat this recent session before increasing the challenge.",
      sets: publicSets(cloneSessionSets(bestRecent)),
    };
  }

  const previous = sessions[sessions.length - 2];
  const latestBest = latest.bestSet;
  const previousBest = previous.bestSet;
  const manageableEffort =
    latestBest.rir !== null &&
    latestBest.rir >= MIN_RIR_FOR_LOAD_INCREASE &&
    previousBest.rir !== null &&
    previousBest.rir >= MIN_RIR_FOR_LOAD_INCREASE;
  const repeatedLoad =
    latest.mode === "weighted" &&
    previous.mode === "weighted" &&
    Math.abs(latestBest.weightKg - previousBest.weightKg) < 0.01 &&
    latestBest.reps >= previousBest.reps;

  if (manageableEffort && repeatedLoad) {
    const nextWeight = roundedLoadIncrease(latestBest.weightKg, weightUnit);
    if (nextWeight !== null) {
      const sets = cloneSessionSets(latest);
      const target = sets.find((set) => set.position === latestBest.position);
      if (target) target.weightKg = nextWeight;
      return {
        type: "increase_weight",
        title: "Increase the load on your strongest set",
        targetWeightKg: nextWeight,
        reason:
          "You repeated or improved your top set across two sessions and recorded at least 2 reps in reserve both times.",
        sets: publicSets(sets),
      };
    }
  }

  if (
    (latestBest.rir !== null && latestBest.rir < 2) ||
    latestBest.reps >= 10000
  ) {
    return {
      type: "repeat",
      title: "Repeat your latest session",
      reason:
        latestBest.rir !== null && latestBest.rir < 2
          ? "Your strongest set was close to your limit. Keep the same target before adding reps or load."
          : "The recorded rep count is already at the app's supported limit. Repeat your latest session.",
      sets: publicSets(cloneSessionSets(latest)),
    };
  }

  const sets = cloneSessionSets(latest);
  const target = sets.find((set) => set.position === latestBest.position);
  if (target) target.reps += 1;
  return {
    type: "add_rep",
    title: `Aim for ${latestBest.reps + 1} reps on your strongest set`,
    reason:
      latestBest.rir === null
        ? "RIR was not recorded, so keep the load unchanged and try a small rep increase."
        : "Keep the load unchanged and build reps before adding weight.",
    sets: publicSets(sets),
  };
}

function buildProgressionSuggestions(exercises, rows, weightUnit = "kg") {
  const rowsByExercise = new Map();
  for (const row of rows) {
    const key = String(row.exerciseId);
    const exerciseRows = rowsByExercise.get(key) || [];
    exerciseRows.push(row);
    rowsByExercise.set(key, exerciseRows);
  }

  return exercises.map((exercise) => {
    const sessions = makeWorkoutSessions(
      rowsByExercise.get(String(exercise.exerciseId)) || [],
    );
    const latestMode = sessions[sessions.length - 1]?.mode;
    const comparableSessions = latestMode
      ? sessions.filter((session) => session.mode === latestMode)
      : [];
    const recentSessions = comparableSessions.slice(-MIN_SESSIONS_FOR_TREND);
    const trend = classifyTrend(recentSessions);

    return {
      exerciseId: exercise.exerciseId,
      name: exercise.name,
      isCustom: Boolean(exercise.isCustom),
      lastPerformedAt: sessions[sessions.length - 1]?.startedAt || null,
      sessionCount: comparableSessions.length,
      mode: latestMode || null,
      trend,
      recentSessions: recentSessions.map((session) => ({
        startedAt: session.startedAt,
        weightKg: session.bestSet.weightKg,
        reps: session.bestSet.reps,
        rir: session.bestSet.rir,
        score: session.bestSet.score,
      })),
      suggestion:
        trend === "insufficient"
          ? null
          : makeSuggestion(recentSessions, trend, weightUnit),
    };
  });
}

module.exports = {
  MIN_SESSIONS_FOR_TREND,
  buildProgressionSuggestions,
};
