(() => {
  const totalGroups = document.querySelector("#totalGroups");
  const lastWorkout = document.querySelector("#lastWorkout");
  const statusMessage = document.querySelector("#apiStatus");
  const progressionStatus = document.querySelector("#progressionStatus");
  const progressionList = document.querySelector("#progressionList");
  const historyDetails = document.querySelector("#progressionHistoryDetails");
  const historySummary = historyDetails.querySelector("summary");
  const historyList = document.querySelector("#progressionHistoryList");

  function timeSince(date) {
    if (!date) return "None yet";
    const hours = Math.max(
      0,
      Math.round((Date.now() - new Date(date).getTime()) / 36e5),
    );
    return hours < 24 ? `${hours}h` : `${Math.round(hours / 24)}d`;
  }

  function formatSession(session, mode, weightUnit) {
    const date = new Date(session.startedAt).toLocaleDateString();
    if (mode === "bodyweight") {
      return `${date}: bodyweight · ${session.reps} reps`;
    }
    const weight = window.MuscleMapUtils.weightFromKg(
      session.weightKg,
      weightUnit,
    );
    return `${date}: ${weight.toFixed(1)} ${weightUnit} × ${session.reps}`;
  }

  function createProgressionCard(item, weightUnit) {
    const card = document.createElement("article");
    card.className = "progression-card";

    const header = document.createElement("div");
    header.className = "progression-card-header";
    const title = document.createElement("h3");
    title.textContent = item.name;
    const trend = document.createElement("span");
    trend.className = `progression-trend trend-${item.trend}`;
    trend.textContent =
      item.trend.charAt(0).toUpperCase() + item.trend.slice(1);
    header.append(title, trend);

    const history = document.createElement("p");
    history.className = "progression-performance";
    history.textContent = item.recentSessions
      .map((session) => formatSession(session, item.mode, weightUnit))
      .join(" · ");

    const suggestionTitle = document.createElement("strong");
    suggestionTitle.className = "progression-suggestion-title";
    suggestionTitle.textContent =
      item.suggestion.targetWeightKg === undefined
        ? item.suggestion.title
        : `Try ${window.MuscleMapUtils.weightFromKg(
            item.suggestion.targetWeightKg,
            weightUnit,
          ).toFixed(1)} ${weightUnit} on your strongest set`;
    const reason = document.createElement("p");
    reason.className = "progression-reason";
    reason.textContent = item.suggestion.reason;

    const action = document.createElement("a");
    action.className = "button button-secondary progression-action";
    action.textContent = "Use suggestion";
    const params = new URLSearchParams({
      exerciseId: String(item.exerciseId),
    });
    action.href = `workout.html?${params.toString()}`;

    card.append(header, history, suggestionTitle, reason, action);
    return card;
  }

  function renderProgression(items, weightUnit) {
    progressionList.replaceChildren();
    historyList.replaceChildren();

    const actionable = items
      .filter((item) => item.suggestion)
      .sort(
        (left, right) =>
          Date.parse(right.lastPerformedAt) - Date.parse(left.lastPerformedAt),
      );
    const needsHistory = items
      .filter((item) => !item.suggestion)
      .sort((left, right) => left.name.localeCompare(right.name));

    if (!items.length) {
      progressionStatus.textContent =
        "No active exercises are available for progression suggestions.";
      return;
    }

    progressionStatus.textContent = actionable.length
      ? `${actionable.length} exercise${actionable.length === 1 ? "" : "s"} with enough history for a suggestion.`
      : "Log at least three sessions for an exercise to receive a progression suggestion.";
    actionable.forEach((item) =>
      progressionList.append(createProgressionCard(item, weightUnit)),
    );

    historyDetails.hidden = needsHistory.length === 0;
    if (needsHistory.length) {
      historySummary.textContent = `Need more history (${needsHistory.length})`;
      needsHistory.forEach((item) => {
        const entry = document.createElement("li");
        entry.textContent = `${item.name} — ${item.sessionCount} of 3 usable sessions`;
        historyList.append(entry);
      });
    }
  }

  async function loadRecovery() {
    try {
      const recovery = await window.MuscleRecoveryApi.getRecovery();
      const freshGroups = recovery.filter(
        (muscle) => muscle.status === "ready",
      ).length;
      const latestWorkout = recovery.reduce(
        (latest, muscle) =>
          !muscle.lastTrainedAt ||
          (latest && new Date(muscle.lastTrainedAt) <= new Date(latest))
            ? latest
            : muscle.lastTrainedAt,
        null,
      );
      totalGroups.textContent = freshGroups;
      lastWorkout.textContent = timeSince(latestWorkout);
      statusMessage.textContent = `${freshGroups} of ${recovery.length} groups are ready to train.`;
    } catch (error) {
      totalGroups.textContent = "—";
      lastWorkout.textContent = "—";
      statusMessage.textContent =
        error.message || "Unable to load local recovery data.";
      console.error(error);
    }
  }

  async function loadProgression() {
    try {
      const [suggestions, settings] = await Promise.all([
        window.MuscleRecoveryApi.getProgressionSuggestions(),
        window.MuscleRecoveryApi.getSettings(),
      ]);
      renderProgression(suggestions, settings.weightUnit);
    } catch (error) {
      progressionStatus.textContent =
        error.message || "Unable to load progression suggestions.";
      console.error(error);
    }
  }

  loadRecovery();
  loadProgression();
})();
