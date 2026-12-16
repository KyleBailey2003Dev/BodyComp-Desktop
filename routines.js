(() => {
  const STORAGE_KEY = "bodyforge-routines";
  const routineNameInput = document.querySelector("#routineNameInput");
  const routineDays = document.querySelector("#routineDays");
  const addDayButton = document.querySelector("#addDay");
  const deleteDayButton = document.querySelector("#deleteDay");
  const customizationTitle = document.querySelector("#customizationTitle");
  const customizationEmpty = document.querySelector("#customizationEmpty");
  const routineExercises = document.querySelector("#routineExercises");
  const exercisePicker = document.querySelector("#exercisePicker");
  const addExerciseButton = document.querySelector("#addExercise");
  const saveRoutineButton = document.querySelector("#saveRoutine");
  const routineStatus = document.querySelector("#routineStatus");
  const chartExerciseCount = document.querySelector("#chartExerciseCount");
  const chartSetCount = document.querySelector("#chartSetCount");
  const summaryExerciseCount = document.querySelector("#summaryExerciseCount");
  const summarySetCount = document.querySelector("#summarySetCount");

  let exercises = [];
  let selectedDayId = null;
  let state = loadState();

  function loadState() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (saved && Array.isArray(saved.days) && saved.days.length) return saved;
    } catch {}
    return {
      name: "My Routine",
      days: [
        { id: crypto.randomUUID(), name: "Day 1", exercises: [] },
      ],
    };
  }

  function saveState() {
    state.name = routineNameInput.value.trim() || "My Routine";
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function setStatus(message, kind = "") {
    routineStatus.textContent = message;
    routineStatus.className = `form-status ${kind}`;
  }

  function selectedDay() {
    return state.days.find((day) => day.id === selectedDayId) || null;
  }

  function escapeText(value) {
    const element = document.createElement("span");
    element.textContent = value;
    return element.innerHTML;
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
        render();
      });
    });
  }

  function renderExerciseCard(entry) {
    const setCount = entry.sets.length;
    return `
      <article class="routine-exercise-card" data-entry-id="${entry.id}">
        <div class="routine-exercise-header">
          <div>
            <p class="eyebrow">Exercise</p>
            <h3>${escapeText(entry.name)}</h3>
          </div>
          <button class="remove-routine-exercise text-button" type="button" aria-label="Remove ${escapeText(entry.name)}">Remove</button>
        </div>
        <div class="routine-set-head" aria-hidden="true">
          <span>Set</span><span>Sets done</span><span>Reps done</span><span>Weight</span>
        </div>
        <div class="routine-set-list">
          ${entry.sets
            .map(
              (set, index) => `
                <div class="routine-set-row">
                  <span class="routine-set-number">${index + 1}</span>
                  <label><span>Sets done</span><input class="set-done" type="number" min="0" max="20" value="${set.done}" /></label>
                  <label><span>Reps done</span><input class="reps-done" type="number" min="0" max="999" value="${set.reps}" /></label>
                  <label><span>Weight</span><input class="weight-done" type="number" min="0" step="0.5" value="${set.weight}" /></label>
                </div>
              `,
            )
            .join("")}
        </div>
        <div class="routine-set-actions">
          <button class="text-button add-set" type="button">+ Add set</button>
          <button class="text-button remove-set" type="button" ${setCount <= 1 ? "disabled" : ""}>Remove set</button>
        </div>
      </article>
    `;
  }

  function renderExercises() {
    const day = selectedDay();
    customizationEmpty.hidden = Boolean(day?.exercises.length);
    routineExercises.hidden = !day?.exercises.length;
    routineExercises.innerHTML = day
      ? day.exercises.map(renderExerciseCard).join("")
      : "";

    if (day) {
      customizationTitle.textContent = day.name;
    } else {
      customizationTitle.textContent = "Customizations";
    }

    routineExercises.querySelectorAll(".routine-exercise-card").forEach((card) => {
      const entry = day?.exercises.find((item) => item.id === card.dataset.entryId);
      if (!entry) return;

      card.querySelector(".remove-routine-exercise").addEventListener("click", () => {
        day.exercises = day.exercises.filter((item) => item.id !== entry.id);
        saveState();
        render();
        setStatus("Exercise removed.", "success");
      });

      card.querySelector(".add-set").addEventListener("click", () => {
        entry.sets.push({ done: 1, reps: "", weight: "" });
        saveState();
        render();
      });

      card.querySelector(".remove-set").addEventListener("click", () => {
        if (entry.sets.length > 1) entry.sets.pop();
        saveState();
        render();
      });

      card.querySelectorAll(".routine-set-row").forEach((row, index) => {
        row.querySelector(".set-done").addEventListener("input", (event) => {
          entry.sets[index].done = event.target.value;
          saveState();
          updateSummary();
        });
        row.querySelector(".reps-done").addEventListener("input", (event) => {
          entry.sets[index].reps = event.target.value;
          saveState();
        });
        row.querySelector(".weight-done").addEventListener("input", (event) => {
          entry.sets[index].weight = event.target.value;
          saveState();
        });
      });
    });
  }

  function updateSummary() {
    const day = selectedDay();
    const exerciseCount = day?.exercises.length || 0;
    const setCount = day?.exercises.reduce((total, exercise) => total + exercise.sets.length, 0) || 0;
    chartExerciseCount.textContent = `${exerciseCount} exercise${exerciseCount === 1 ? "" : "s"}`;
    chartSetCount.textContent = `${setCount} set${setCount === 1 ? "" : "s"}`;
    summaryExerciseCount.textContent = `${exerciseCount} exercise${exerciseCount === 1 ? "" : "s"}`;
    summarySetCount.textContent = `${setCount} total set${setCount === 1 ? "" : "s"}`;
  }

  function render() {
    renderDays();
    renderExercises();
    updateSummary();
  }

  async function loadExercises() {
    if (!window.MuscleRecoveryApi) return;
    try {
      exercises = await window.MuscleRecoveryApi.getExercises();
      exercisePicker.innerHTML =
        '<option value="">Select an exercise</option>' +
        exercises
          .map((exercise) => `<option value="${exercise.id}">${escapeText(exercise.name)}</option>`)
          .join("");
      exercisePicker.disabled = false;
      addExerciseButton.disabled = false;
    } catch (error) {
      exercisePicker.innerHTML = '<option>Exercises unavailable</option>';
      setStatus(error.message || "Could not load exercises.", "error");
    }
  }

  routineNameInput.value = state.name || "My Routine";
  routineNameInput.addEventListener("input", saveState);

  addDayButton.addEventListener("click", () => {
    const dayNumber = state.days.length + 1;
    const day = { id: crypto.randomUUID(), name: `Day ${dayNumber}`, exercises: [] };
    state.days.push(day);
    selectedDayId = day.id;
    saveState();
    render();
  });

  deleteDayButton.addEventListener("click", () => {
    if (state.days.length <= 1) {
      setStatus("Keep at least one day in your routine.", "error");
      return;
    }
    state.days = state.days.filter((day) => day.id !== selectedDayId);
    selectedDayId = state.days[0]?.id || null;
    saveState();
    render();
    setStatus("Day deleted.", "success");
  });

  addExerciseButton.addEventListener("click", () => {
    const day = selectedDay();
    if (!day) return;
    const exercise = exercises.find((item) => String(item.id) === exercisePicker.value);
    if (!exercise) {
      setStatus("Select an exercise before adding it.", "error");
      return;
    }
    day.exercises.push({
      id: crypto.randomUUID(),
      exerciseId: exercise.id,
      name: exercise.name,
      sets: [{ done: 1, reps: "", weight: "" }],
    });
    saveState();
    render();
    setStatus(`${exercise.name} added.`, "success");
  });

  saveRoutineButton.addEventListener("click", () => {
    saveState();
    setStatus("Routine saved on this device.", "success");
  });

  render();
  loadExercises();
})();
