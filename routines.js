(() => {
  const STORAGE_KEY = "bodyforge-routines";
  const SVG_NS = "http://www.w3.org/2000/svg";
  const routineNameInput = document.querySelector("#routineNameInput");
  const routineDays = document.querySelector("#routineDays");
  const addDayButton = document.querySelector("#addDay");
  const deleteDayButton = document.querySelector("#deleteDay");
  const customizationTitle = document.querySelector("#customizationTitle");
  const customizationEmpty = document.querySelector("#customizationEmpty");
  const routineExercises = document.querySelector("#routineExercises");
  const exercisePicker = document.querySelector("#exercisePicker");
  const addExerciseButton = document.querySelector("#addExercise");
  const submitDayButton = document.querySelector("#submitDayWorkouts");
  const saveChangesButton = document.querySelector("#saveRoutineChanges");
  const saveIndicator = document.querySelector("#routineSaveIndicator");
  const saveIndicatorLabel = saveIndicator.querySelector(
    ".routine-save-indicator-label",
  );
  const toggleDayDateTimeButton = document.querySelector("#toggleDayDateTime");
  const dayDateTimePanel = document.querySelector("#dayDateTimePanel");
  const dayDateTimeInput = document.querySelector("#dayDateTime");
  const dayDateTimeLabel = toggleDayDateTimeButton.querySelector(
    ".routine-date-button-label",
  );
  const routineStatus = document.querySelector("#routineStatus");
  const routineGraph = document.querySelector("#routineGraph");
  const summaryExerciseCount = document.querySelector("#summaryExerciseCount");
  const summarySetCount = document.querySelector("#summarySetCount");
  const routineMuscleMapFront = document.querySelector("#routineMuscleMapFront");
  const routineMuscleMapBack = document.querySelector("#routineMuscleMapBack");

  // Compact routine muscle map: red = resting, blue = trained once,
  // green = trained twice, with load factors blended in between.
  const MUSCLE_LOAD_COLORS = {
    rest: "#e05252",
    once: "#4f7fe0",
    twice: "#43b06a",
  };
  let routineFrontChart = null;
  let routineBackChart = null;

  let exercises = [];
  let workouts = [];
  let weightUnit = "kg";
  let selectedDayId = null;
  let selectedExerciseEntryId = null;
  let state = null;
  let saveInFlight = null;
  let saveDirty = false;

  function defaultRoutine() {
    return {
      name: "My Routine",
      days: [{
        id: crypto.randomUUID(),
        name: "Day 1",
        scheduledAt: new Date().toISOString(),
        exercises: [],
      }],
    };
  }

  // Routine set fields must be "" or a finite number for the backend
  // validator to accept them, so coerce legacy strings and junk values.
  function normalizeSetNumber(value) {
    if (value === "" || value === null || value === undefined) return "";
    const number = Number(value);
    return Number.isFinite(number) ? number : "";
  }

  function normalizeState(saved) {
    if (saved && Array.isArray(saved.days) && saved.days.length) {
      saved.days.forEach((day) => {
        if (!day.scheduledAt || Number.isNaN(Date.parse(day.scheduledAt))) {
          day.scheduledAt = new Date().toISOString();
        }
        day.exercises = Array.isArray(day.exercises) ? day.exercises : [];
        day.exercises.forEach((exercise) => {
          if (!exercise.id) exercise.id = crypto.randomUUID();
          exercise.sets = Array.isArray(exercise.sets) ? exercise.sets : [];
          exercise.sets.forEach((set) => {
            set.weightKg = normalizeSetNumber(
              set.weightKg ??
                (set.weight === "" || set.weight === undefined
                  ? ""
                  : set.weight),
            );
            set.reps = normalizeSetNumber(set.reps);
            set.rir = normalizeSetNumber(set.rir);
          });
          if (!exercise.sets.length) exercise.sets.push(createSet());
        });
      });
      return saved;
    }
    return defaultRoutine();
  }

  function readLegacyState() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (saved && Array.isArray(saved.days) && saved.days.length) return saved;
    } catch (error) {
      setTimeout(
        () => setStatus(`Saved routine data could not be read: ${error.message}`, "error"),
        0,
      );
    }
    return null;
  }

  async function initializeRoutine() {
    let saved = null;
    try {
      saved = await window.MuscleRecoveryApi.getRoutine();
    } catch (error) {
      // The database is unavailable; fall back to legacy local data.
      saved = readLegacyState();
    }

    if (!saved?.days?.length) {
      // One-time migration from the old localStorage-only storage.
      const legacy = readLegacyState();
      if (legacy) {
        try {
          saved = await window.MuscleRecoveryApi.saveRoutine(routineSavePayload(legacy));
          localStorage.removeItem(STORAGE_KEY);
        } catch (migrationError) {
          setStatus(
            `Routine could not be moved into the database: ${migrationError.message}`,
            "error",
          );
          saved = legacy;
        }
      }
    }

    state = normalizeState(saved ? { name: saved.name, days: saved.days } : null);
  }

  function createSet() {
    return { weightKg: "", reps: "", rir: "" };
  }

  function updateSaveChangesButton() {
    saveChangesButton.disabled = Boolean(saveInFlight);
  }

  function setSaveIndicator(status, withTime = false) {
    const labels = {
      saved: "All changes saved",
      saving: "Saving\u2026",
      dirty: "Unsaved changes",
      error: "Save failed \u2014 press Save changes to retry",
    };
    saveIndicator.dataset.state = status;
    saveIndicatorLabel.textContent =
      status === "saved" && withTime
        ? `${labels.saved} \u00b7 ${new Date().toLocaleTimeString([], {
            hour: "numeric",
            minute: "2-digit",
          })}`
        : labels[status];
  }

  // Every edit persists immediately. If a write is already in flight, the
  // newest state is queued and saved once the current write finishes, so no
  // edit can ever be dropped while still keeping one write at a time.
  function saveState() {
    if (!state) return;
    state.name = routineNameInput.value.trim() || "My Routine";
    if (saveInFlight) {
      saveDirty = true;
      setSaveIndicator("dirty");
      return;
    }
    persistSave();
  }

  // The backend validates routine sets strictly: reps and RIR must be
  // integers and every value must sit inside its range. Inputs can hold
  // values that break those rules mid-typing (e.g. "8.5" reps) and legacy
  // data can carry strings, so normalize the payload before it is sent;
  // a save can then never fail because of an in-progress keystroke.
  function routineSetField(value, { integer = false, max }) {
    if (value === "" || value === null || value === undefined) return "";
    const number = Number(value);
    if (!Number.isFinite(number)) return "";
    const bounded = Math.min(Math.max(number, 0), max);
    return integer ? Math.round(bounded) : bounded;
  }

  function routineSavePayload(source = state) {
    return {
      name: String(source.name || "My Routine").slice(0, 80),
      days: (Array.isArray(source.days) ? source.days : []).map((day) => ({
        id: day.id,
        name: String(day.name || "Day").slice(0, 80),
        scheduledAt: day.scheduledAt,
        exercises: (Array.isArray(day.exercises) ? day.exercises : []).map(
          (entry) => ({
            id: entry.id,
            exerciseId: Number(entry.exerciseId),
            name: String(entry.name || "").slice(0, 80),
            sets: (Array.isArray(entry.sets) ? entry.sets : []).map((set) => ({
              weightKg: routineSetField(set.weightKg, { max: 10000 }),
              reps: routineSetField(set.reps, { integer: true, max: 10000 }),
              rir: routineSetField(set.rir, { integer: true, max: 10 }),
            })),
          }),
        ),
      })),
    };
  }

  function persistSave() {
    if (!state) return Promise.resolve();
    saveDirty = false;
    setSaveIndicator("saving");
    updateSaveChangesButton();
    saveInFlight = window.MuscleRecoveryApi.saveRoutine(routineSavePayload()).then(
      () => {
        saveInFlight = null;
        updateSaveChangesButton();
        if (saveDirty) {
          persistSave();
        } else {
          setSaveIndicator("saved", true);
        }
      },
      (error) => {
        saveInFlight = null;
        updateSaveChangesButton();
        setSaveIndicator("error");
        setStatus(`Routine could not be saved on this device: ${error.message}`, "error");
      },
    );
    return saveInFlight;
  }

  // The "Save changes" button always performs a save round trip, so clicking
  // it gives immediate visible confirmation that the routine is stored.
  async function saveRoutineChanges() {
    if (!state || saveInFlight) return;
    await persistSave();
  }

  // Wait until every queued edit has reached the database. Used before
  // submitting a day's workouts.
  async function ensureSaved() {
    while (saveInFlight) await saveInFlight;
    if (saveDirty) await persistSave();
  }

  // Last-resort net: if the window closes while a save is still queued,
  // push it out immediately instead of losing the last edit.
  window.addEventListener("pagehide", () => {
    if (saveDirty && !saveInFlight) persistSave();
  });

  function setStatus(message, kind = "") {
    routineStatus.textContent = message;
    routineStatus.className = `form-status ${kind}`;
  }

  function selectedDay() {
    return state.days.find((day) => day.id === selectedDayId) || null;
  }

  function selectedExercise() {
    const day = selectedDay();
    return day?.exercises.find((entry) => entry.id === selectedExerciseEntryId) || null;
  }

  function escapeText(value) {
    return String(value).replace(
      /[&<>"']/g,
      (char) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[char],
    );
  }

  function toLocalDateTimeValue(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
    return localDate.toISOString().slice(0, 16);
  }

  function formatDateTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "Choose date & time";
    return date.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  }

  function renderDays() {
    if (!selectedDayId && state.days.length) selectedDayId = state.days[0].id;
    if (selectedDayId && !selectedDay()) selectedDayId = state.days[0]?.id || null;

    routineDays.innerHTML = state.days
      .map(
        (day) => `
          <button class="routine-day-card ${day.id === selectedDayId ? "active" : ""}" type="button" data-day-id="${day.id}">
            <span class="routine-day-name">${escapeText(day.name)}</span>
            <span class="routine-day-count">${day.exercises.length} exercise${day.exercises.length === 1 ? "" : "s"}</span>
            <span class="routine-day-preview" aria-hidden="true">
              ${day.exercises.slice(0, 5).map((exercise) => `<i style="--preview-width:${55 + ((exercise.sets?.length || 1) * 7) % 40}%"></i>`).join("")}
            </span>
          </button>
        `,
      )
      .join("");

    routineDays.querySelectorAll("[data-day-id]").forEach((card) => {
      card.addEventListener("click", () => {
        selectedDayId = card.dataset.dayId;
        selectedExerciseEntryId = selectedDay()?.exercises[0]?.id || null;
        render();
      });
    });
  }

  function displayedWeight(weightKg) {
    if (weightKg === "" || weightKg === null || weightKg === undefined) return "";
    return String(
      window.MuscleMapUtils.weightFromKg(Number(weightKg), weightUnit),
    );
  }

  function renderExerciseCard(entry) {
    return `
      <article class="routine-exercise-card ${entry.id === selectedExerciseEntryId ? "selected" : ""}" data-entry-id="${entry.id}">
        <div class="routine-exercise-header">
          <button class="routine-exercise-select" type="button" aria-pressed="${entry.id === selectedExerciseEntryId}">
            <span class="eyebrow">Exercise progress</span>
            <span class="routine-exercise-name">${escapeText(entry.name)}</span>
          </button>
          <button class="remove-routine-exercise text-button" type="button" aria-label="Remove ${escapeText(entry.name)}">Remove</button>
        </div>
        <div class="routine-set-table" role="group" aria-label="${escapeText(entry.name)} sets">
          <div class="routine-set-head" aria-hidden="true">
            <span>Set</span><span>Weight (${weightUnit})</span><span>Reps</span><span>RIR</span>
          </div>
          <div class="routine-set-list">
            ${entry.sets
              .map(
                (set, index) => `
                  <div class="routine-set-row" data-set-index="${index}">
                    <span class="routine-set-number">${index + 1}</span>
                    <label><span>Weight (${weightUnit})</span><input class="weight-done" type="number" min="0" step="0.5" value="${escapeText(displayedWeight(set.weightKg))}" /></label>
                    <label><span>Reps</span><input class="reps-done" type="number" min="1" max="10000" step="1" value="${escapeText(String(set.reps))}" /></label>
                    <label><span>RIR</span><input class="rir-done" type="number" min="0" max="10" step="1" value="${escapeText(String(set.rir))}" /></label>
                  </div>
                `,
              )
              .join("")}
          </div>
        </div>
        <div class="routine-set-actions">
          <button class="text-button add-set" type="button">+ Add set</button>
          <button class="text-button remove-set" type="button" ${entry.sets.length <= 1 ? "disabled" : ""}>− Remove last set</button>
        </div>
      </article>
    `;
  }

  function bindSetInput(input, set, field, convert = (value) => value) {
    input.addEventListener("input", () => {
      set[field] = input.value === "" ? "" : convert(Number(input.value));
      saveState();
    });
  }

  function renderExercises() {
    const day = selectedDay();
    if (!day?.exercises.some((entry) => entry.id === selectedExerciseEntryId)) {
      selectedExerciseEntryId = day?.exercises[0]?.id || null;
    }
    customizationEmpty.hidden = Boolean(day?.exercises.length);
    routineExercises.hidden = !day?.exercises.length;
    routineExercises.innerHTML = day ? day.exercises.map(renderExerciseCard).join("") : "";
    customizationTitle.textContent = day?.name || "Customizations";
    dayDateTimeInput.value = day ? toLocalDateTimeValue(day.scheduledAt) : "";
    dayDateTimeLabel.textContent = day
      ? formatDateTime(day.scheduledAt)
      : "Choose date & time";
    toggleDayDateTimeButton.disabled = !day;
    submitDayButton.textContent = `Submit Workouts for ${day?.name || "Day"}`;
    submitDayButton.disabled = !day?.exercises.length;
    deleteDayButton.disabled = state.days.length <= 1;

    routineExercises.querySelectorAll(".routine-exercise-card").forEach((card) => {
      const entry = day?.exercises.find((item) => item.id === card.dataset.entryId);
      if (!entry) return;

      card.addEventListener("click", (event) => {
        if (event.target.closest("button, input, select, textarea, label")) return;
        if (selectedExerciseEntryId === entry.id) return;
        selectedExerciseEntryId = entry.id;
        render();
      });
      card.querySelector(".routine-exercise-select").addEventListener("click", () => {
        selectedExerciseEntryId = entry.id;
        render();
      });
      card.querySelector(".remove-routine-exercise").addEventListener("click", () => {
        day.exercises = day.exercises.filter((item) => item.id !== entry.id);
        selectedExerciseEntryId = day.exercises[0]?.id || null;
        saveState();
        render();
      });
      card.querySelector(".add-set").addEventListener("click", () => {
        entry.sets.push(createSet());
        saveState();
        render();
      });
      card.querySelector(".remove-set").addEventListener("click", () => {
        if (entry.sets.length > 1) entry.sets.pop();
        saveState();
        render();
      });

      card.querySelectorAll(".routine-set-row").forEach((row) => {
        const set = entry.sets[Number(row.dataset.setIndex)];
        bindSetInput(
          row.querySelector(".weight-done"),
          set,
          "weightKg",
          (value) => window.MuscleMapUtils.weightToKg(value, weightUnit),
        );
        bindSetInput(row.querySelector(".reps-done"), set, "reps");
        bindSetInput(row.querySelector(".rir-done"), set, "rir");
      });
    });

    updateSummary();
    renderProgressGraph();
  }

  function updateSummary() {
    const day = selectedDay();
    const exerciseCount = day?.exercises.length || 0;
    const setCount = day?.exercises.reduce((total, exercise) => total + exercise.sets.length, 0) || 0;
    summaryExerciseCount.textContent = `${exerciseCount} exercise${exerciseCount === 1 ? "" : "s"}`;
    summarySetCount.textContent = `${setCount} planned set${setCount === 1 ? "" : "s"}`;
  }

  function createSvgElement(tag, attributes = {}) {
    const element = document.createElementNS(SVG_NS, tag);
    Object.entries(attributes).forEach(([name, value]) => element.setAttribute(name, value));
    return element;
  }

  function addSvgText(svg, text, x, y, className, anchor = "middle") {
    const label = createSvgElement("text", {
      x,
      y,
      class: className,
      "text-anchor": anchor,
    });
    label.textContent = text;
    svg.append(label);
    return label;
  }

  function renderProgressGraph() {
    const entry = selectedExercise();
    if (!entry) {
      routineGraph.innerHTML = '<div class="routine-chart-empty">Select an exercise to see its weight history.</div>';
      return;
    }

    const points = workouts
      .map((workout) => {
        const loggedExercises = workout.exercises.filter(
          (item) => Number(item.exerciseId) === Number(entry.exerciseId),
        );
        const weights = loggedExercises
          .flatMap((loggedExercise) => loggedExercise.sets)
          .map((set) => Number(set.weightKg))
          .filter((weight) => Number.isFinite(weight) && weight >= 0);
        if (!weights?.length) return null;
        return {
          date: new Date(workout.startedAt),
          weight: window.MuscleMapUtils.weightFromKg(
            Math.max(...weights),
            weightUnit,
          ),
        };
      })
      .filter(Boolean)
      .sort((left, right) => left.date - right.date);

    if (!points.length) {
      routineGraph.innerHTML = `<div class="routine-chart-empty">${escapeText(entry.name)} has no logged weight history yet.</div>`;
      return;
    }

    const width = 640;
    const height = 300;
    const margin = { top: 20, right: 24, bottom: 52, left: 64 };
    const plotWidth = width - margin.left - margin.right;
    const plotHeight = height - margin.top - margin.bottom;
    const minWeight = Math.min(...points.map((point) => point.weight));
    const maxWeight = Math.max(...points.map((point) => point.weight));
    const range = maxWeight - minWeight || Math.max(maxWeight * 0.1, 1);
    const yMin = Math.max(0, minWeight - range * 0.15);
    const yMax = maxWeight + range * 0.15;
    const x = (index) =>
      margin.left + (points.length === 1 ? plotWidth / 2 : (index / (points.length - 1)) * plotWidth);
    const y = (weight) => margin.top + ((yMax - weight) / (yMax - yMin)) * plotHeight;
    const svg = createSvgElement("svg", {
      class: "routine-chart",
      viewBox: `0 0 ${width} ${height}`,
      role: "img",
      "aria-label": `Weight history for ${entry.name}`,
    });

    for (let tick = 0; tick <= 4; tick += 1) {
      const weight = yMin + ((yMax - yMin) * tick) / 4;
      const tickY = y(weight);
      svg.append(
        createSvgElement("line", {
          x1: margin.left,
          y1: tickY,
          x2: width - margin.right,
          y2: tickY,
          class: "routine-chart-gridline",
        }),
      );
      addSvgText(svg, weight.toFixed(1), margin.left - 10, tickY + 4, "routine-chart-tick", "end");
    }

    const line = createSvgElement("polyline", {
      points: points.map((point, index) => `${x(index)},${y(point.weight)}`).join(" "),
      class: "routine-chart-line",
    });
    svg.append(line);
    const dateLabelIndexes = new Set(
      Array.from({ length: Math.min(points.length, 6) }, (_, index) =>
        Math.round((index / Math.max(Math.min(points.length, 6) - 1, 1)) * (points.length - 1)),
      ),
    );
    points.forEach((point, index) => {
      const pointX = x(index);
      const pointY = y(point.weight);
      svg.append(createSvgElement("circle", {
        cx: pointX,
        cy: pointY,
        r: 4,
        class: "routine-chart-point",
      }));
      if (dateLabelIndexes.has(index)) {
        const dateLabel = point.date.toLocaleDateString(undefined, {
          month: "short",
          day: "numeric",
          year: points.length > 1 ? undefined : "numeric",
        });
        addSvgText(svg, dateLabel, pointX, height - 23, "routine-chart-date");
      }
    });

    addSvgText(
      svg,
      `Weight (${weightUnit})`,
      16,
      margin.top + plotHeight / 2,
      "routine-chart-axis-title",
    ).setAttribute("transform", `rotate(-90 16 ${margin.top + plotHeight / 2})`);
    addSvgText(svg, "Date", margin.left + plotWidth / 2, height - 3, "routine-chart-axis-title");
    routineGraph.replaceChildren(svg);
  }

  function mixHexColors(from, to, amount) {
    const channels = (hex) =>
      [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16));
    const [fromR, fromG, fromB] = channels(from);
    const [toR, toG, toB] = channels(to);
    const channel = (start, end) =>
      Math.round(start + (end - start) * amount)
        .toString(16)
        .padStart(2, "0");
    return `#${channel(fromR, toR)}${channel(fromG, toG)}${channel(fromB, toB)}`;
  }

  function createRoutineMuscleMaps() {
    if (routineFrontChart || !window.BodyMuscles?.BodyChart) return;
    const colors = {};
    for (let level = 0; level <= 10; level += 1) {
      if (level === 0) colors[level] = MUSCLE_LOAD_COLORS.rest;
      else if (level === 5) colors[level] = MUSCLE_LOAD_COLORS.once;
      else if (level === 10) colors[level] = MUSCLE_LOAD_COLORS.twice;
      else if (level < 5)
        colors[level] = mixHexColors(MUSCLE_LOAD_COLORS.rest, MUSCLE_LOAD_COLORS.once, level / 5);
      else
        colors[level] = mixHexColors(
          MUSCLE_LOAD_COLORS.once,
          MUSCLE_LOAD_COLORS.twice,
          (level - 5) / 5,
        );
    }
    Object.assign(window.BodyMuscles.INTENSITY_COLORS, colors);

    routineFrontChart = new window.BodyMuscles.BodyChart(routineMuscleMapFront, {
      view: window.BodyMuscles.ViewSide.FRONT,
      bodyState: {},
      ariaLabel: routineMuscleMapFront.getAttribute("aria-label"),
      enableTransitions: true,
    });
    routineBackChart = new window.BodyMuscles.BodyChart(routineMuscleMapBack, {
      view: window.BodyMuscles.ViewSide.BACK,
      bodyState: {},
      ariaLabel: routineMuscleMapBack.getAttribute("aria-label"),
      enableTransitions: true,
    });
  }

  // Total load per muscle group across every day of the routine, weighted
  // by each exercise's load factor for that muscle.
  function routineMuscleScores() {
    const scores = new Map();
    if (!state) return scores;
    const exercisesById = new Map(
      exercises.map((exercise) => [Number(exercise.id), exercise]),
    );
    state.days.forEach((day) => {
      day.exercises.forEach((entry) => {
        const exercise = exercisesById.get(Number(entry.exerciseId));
        (exercise?.muscles || []).forEach((muscle) => {
          const loadFactor = Number.isFinite(Number(muscle.loadFactor))
            ? Number(muscle.loadFactor)
            : 1;
          scores.set(muscle.slug, (scores.get(muscle.slug) || 0) + loadFactor);
        });
      });
    });
    return scores;
  }

  function updateRoutineMuscleMaps() {
    createRoutineMuscleMaps();
    if (!routineFrontChart || !window.BodyMapUtils) return;
    const scores = routineMuscleScores();
    const bodyState = {};
    window.BodyMuscles.MUSCLE_MAP.forEach(({ id }) => {
      const group = window.BodyMapUtils.recoveryGroupForRegion(id);
      if (!group) return;
      // One day of full-load primary work lands on blue (5);
      // twice the load lands on green (10).
      bodyState[id] = {
        intensity: Math.min(10, Math.round((scores.get(group) || 0) * 5)),
        selected: false,
      };
    });
    routineFrontChart.update({ bodyState });
    routineBackChart.update({ bodyState });
  }

  function render() {
    renderDays();
    renderExercises();
    updateRoutineMuscleMaps();
  }

  async function loadPageData() {
    if (!window.MuscleRecoveryApi) {
      setStatus("The workout data service is unavailable.", "error");
      exercisePicker.innerHTML = '<option>Exercises unavailable</option>';
      return;
    }

    const results = await Promise.allSettled([
      window.MuscleRecoveryApi.getExercises(),
      window.MuscleRecoveryApi.getWorkouts(),
      window.MuscleRecoveryApi.getSettings(),
    ]);

    const [exerciseResult, workoutResult, settingsResult] = results;
    if (exerciseResult.status === "fulfilled") {
      exercises = exerciseResult.value;
      exercisePicker.innerHTML =
        '<option value="">Select an exercise</option>' +
        exercises
          .map((exercise) => `<option value="${exercise.id}">${escapeText(exercise.name)}</option>`)
          .join("");
      exercisePicker.disabled = false;
      addExerciseButton.disabled = false;
    } else {
      exercisePicker.innerHTML = '<option>Exercises unavailable</option>';
      setStatus(`Could not load exercises: ${exerciseResult.reason.message}`, "error");
    }

    if (workoutResult.status === "fulfilled") {
      workouts = workoutResult.value;
    } else {
      setStatus(`Could not load workout history: ${workoutResult.reason.message}`, "error");
    }

    if (settingsResult.status === "fulfilled") {
      weightUnit = settingsResult.value.weightUnit;
    } else {
      setStatus(`Could not load weight units: ${settingsResult.reason.message}`, "error");
    }
    render();
  }

  function addExerciseToDay() {
    const day = selectedDay();
    if (!day) return;
    const exercise = exercises.find((item) => String(item.id) === exercisePicker.value);
    if (!exercise) {
      setStatus("Select an exercise before adding it.", "error");
      return;
    }
    const entry = {
      id: crypto.randomUUID(),
      exerciseId: exercise.id,
      name: exercise.name,
      sets: [createSet()],
    };
    day.exercises.push(entry);
    selectedExerciseEntryId = entry.id;
    saveState();
    render();
    setStatus("");
  }

  function workoutPayload(day) {
    const startedAt = new Date(day.scheduledAt).toISOString();
    return {
      startedAt,
      finishedAt: startedAt,
      notes: `${state.name}: ${day.name}`,
      exercises: day.exercises.map((entry) => ({
        exerciseId: Number(entry.exerciseId),
        sets: entry.sets.map((set) => ({
          weightKg: set.weightKg === "" ? undefined : Number(set.weightKg),
          reps: set.reps === "" ? undefined : Number(set.reps),
          rir: set.rir === "" ? undefined : Number(set.rir),
          completedAt: startedAt,
        })),
      })),
    };
  }

  function validateDay(day) {
    if (!day.scheduledAt || Number.isNaN(Date.parse(day.scheduledAt))) {
      return "Choose a valid workout date and time before submitting.";
    }
    for (const exercise of day.exercises) {
      if (!exercise.sets.length) return `${exercise.name} needs at least one set.`;
      for (let index = 0; index < exercise.sets.length; index += 1) {
        const set = exercise.sets[index];
        const setName = `${exercise.name}, set ${index + 1}`;
        if (set.reps === "" || !Number.isInteger(Number(set.reps)) || Number(set.reps) < 1) {
          return `${setName} has invalid reps.`;
        }
        if (
          set.weightKg !== "" &&
          (!Number.isFinite(Number(set.weightKg)) ||
            Number(set.weightKg) < 0 ||
            Number(set.weightKg) > 10000)
        ) {
          return `${setName} has invalid weight.`;
        }
        if (
          set.rir !== "" &&
          (!Number.isInteger(Number(set.rir)) ||
            Number(set.rir) < 0 ||
            Number(set.rir) > 10)
        ) {
          return `${setName} has invalid RIR.`;
        }
      }
    }
    return "";
  }

  async function submitDayWorkouts() {
    const day = selectedDay();
    if (!day?.exercises.length) {
      setStatus("Add at least one exercise before submitting this day.", "error");
      return;
    }
    const validationError = validateDay(day);
    if (validationError) {
      setStatus(validationError, "error");
      return;
    }

    submitDayButton.disabled = true;
    setStatus("Submitting workouts...");
    try {
      // Persist any pending routine edits before logging the workout.
      await ensureSaved();
      await window.MuscleRecoveryApi.createWorkout(workoutPayload(day));
      setStatus(`${day.name} workout submitted. Your body map has been updated.`, "success");
      try {
        workouts = await window.MuscleRecoveryApi.getWorkouts();
        renderProgressGraph();
      } catch (error) {
        setStatus(
          `${day.name} was saved, but its progress history could not be refreshed: ${error.message}`,
          "error",
        );
      }
    } catch (error) {
      setStatus(`Could not submit ${day.name}: ${error.message}`, "error");
    } finally {
      submitDayButton.disabled = false;
    }
  }

  routineNameInput.addEventListener("input", saveState);
  toggleDayDateTimeButton.addEventListener("click", () => {
    const isExpanded = toggleDayDateTimeButton.getAttribute("aria-expanded") === "true";
    toggleDayDateTimeButton.setAttribute("aria-expanded", String(!isExpanded));
    dayDateTimePanel.hidden = isExpanded;
    if (!isExpanded) dayDateTimeInput.focus();
  });
  dayDateTimeInput.addEventListener("change", () => {
    const day = selectedDay();
    if (!day || !dayDateTimeInput.value) return;
    const scheduledAt = new Date(dayDateTimeInput.value);
    if (Number.isNaN(scheduledAt.getTime())) {
      setStatus("Choose a valid workout date and time.", "error");
      return;
    }
    day.scheduledAt = scheduledAt.toISOString();
    saveState();
    dayDateTimeLabel.textContent = formatDateTime(day.scheduledAt);
    setStatus("");
  });
  addDayButton.addEventListener("click", () => {
    const day = {
      id: crypto.randomUUID(),
      name: `Day ${state.days.length + 1}`,
      scheduledAt: new Date().toISOString(),
      exercises: [],
    };
    state.days.push(day);
    selectedDayId = day.id;
    selectedExerciseEntryId = null;
    saveState();
    render();
  });
  deleteDayButton.addEventListener("click", () => {
    if (state.days.length <= 1) return;
    state.days = state.days.filter((day) => day.id !== selectedDayId);
    selectedDayId = state.days[0]?.id || null;
    selectedExerciseEntryId = selectedDay()?.exercises[0]?.id || null;
    saveState();
    render();
    setStatus("Day deleted.", "success");
  });
  addExerciseButton.addEventListener("click", addExerciseToDay);
  submitDayButton.addEventListener("click", submitDayWorkouts);
  saveChangesButton.addEventListener("click", saveRoutineChanges);
  initializeRoutine()
    .then(() => {
      routineNameInput.value = state.name || "My Routine";
      setSaveIndicator("saved");
      render();
      loadPageData();
    })
    .catch((error) => {
      setStatus(`Routine could not be loaded: ${error.message}`, "error");
    });
})();
