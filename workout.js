(() => {
  const form = document.querySelector("#workoutForm");
  const picker = document.querySelector("#exercisePicker");
  const addExercise = document.querySelector("#addExercise");
  const exerciseList = document.querySelector("#workoutExercises");
  const emptyState = document.querySelector("#workoutEmpty");
  const finishButton = document.querySelector("#finishWorkout");
  const status = document.querySelector("#workoutStatus");
  const notes = document.querySelector("#workoutNotes");
  const customExerciseForm = document.querySelector("#customExerciseForm");
  const customExerciseName = document.querySelector("#customExerciseName");
  const customMuscleRows = document.querySelector("#customMuscleRows");
  const toggleCustomExercise = document.querySelector("#toggleCustomExercise");
  const addPrimaryMuscle = document.querySelector("#addPrimaryMuscle");
  const addSecondaryMuscle = document.querySelector("#addSecondaryMuscle");
  const saveCustomExercise = document.querySelector("#saveCustomExercise");
  const customExerciseStatus = document.querySelector("#customExerciseStatus");
  const workoutDate = document.querySelector("#workoutDate");
  const workoutTime = document.querySelector("#workoutTime");
  let exercises = [];
  let muscleGroups = [];
  let workoutExercises = [];
  let customMuscleAssignments = [];
  const requestedExerciseId = new URLSearchParams(
    window.location.search,
  ).get("exerciseId");

  function localDateTimeParts(value = new Date()) {
    const offset = value.getTimezoneOffset() * 60_000;
    const local = new Date(value.getTime() - offset).toISOString();
    return { date: local.slice(0, 10), time: local.slice(11, 16) };
  }

  function selectedStartedAt() {
    const date = workoutDate.value;
    const time = workoutTime.value;
    if (!date || !time) return null;
    const instant = new Date(`${date}T${time}`);
    return Number.isNaN(instant.getTime()) ? null : instant.toISOString();
  }

  function setStatus(message, kind = "") {
    status.textContent = message;
    status.className = `form-status ${kind}`;
  }

  function setCustomExerciseStatus(message, kind = "") {
    customExerciseStatus.textContent = message;
    customExerciseStatus.className = `form-status ${kind}`;
  }

  function renderCustomMuscleRows() {
    customMuscleRows.innerHTML = "";
    customMuscleAssignments.forEach((assignment, index) => {
      const row = document.createElement("div");
      row.className = "custom-muscle-row";
      const label = document.createElement("label");
      label.textContent =
        assignment.role === "primary" ? "Primary muscle" : "Secondary muscle";
      const select = document.createElement("select");
      select.name = `custom-muscle-${index}`;
      select.setAttribute(
        "aria-label",
        `${assignment.role} muscle ${index + 1}`,
      );
      select.innerHTML =
        '<option value="">Select a muscle</option>' +
        muscleGroups
          .map((group) => `<option value="${group.id}">${group.name}</option>`)
          .join("");
      if (assignment.muscleGroupId !== "")
        select.value = String(assignment.muscleGroupId);
      select.addEventListener("change", (event) => {
        assignment.muscleGroupId = event.target.value;
      });

      const loadFactorLabel = document.createElement("label");
      loadFactorLabel.textContent = "Load factor";
      const loadFactorControl = document.createElement("div");
      loadFactorControl.className = "load-factor-control";
      const loadFactorInput = document.createElement("input");
      loadFactorInput.type = "range";
      loadFactorInput.min = "10";
      loadFactorInput.max = "200";
      loadFactorInput.step = "10";
      loadFactorInput.value = String(
        Math.round((assignment.loadFactor ?? 1) * 100),
      );
      loadFactorInput.setAttribute(
        "aria-label",
        "Muscle load factor from 10% to 200%",
      );
      const loadFactorValue = document.createElement("output");
      loadFactorValue.className = "load-factor-value";
      const renderLoadFactorValue = () => {
        loadFactorValue.textContent = `${loadFactorInput.value}%`;
      };
      loadFactorInput.addEventListener("input", () => {
        assignment.loadFactor = Number(loadFactorInput.value) / 100;
        renderLoadFactorValue();
      });
      renderLoadFactorValue();
      loadFactorControl.append(loadFactorInput, loadFactorValue);
      loadFactorLabel.append(loadFactorControl);

      const removeButton = document.createElement("button");
      removeButton.type = "button";
      removeButton.className = "remove-muscle-button";
      removeButton.textContent = "Remove";
      removeButton.disabled = customMuscleAssignments.length <= 1;
      removeButton.addEventListener("click", () => {
        if (customMuscleAssignments.length <= 1) return;
        customMuscleAssignments = customMuscleAssignments.filter(
          (_, rowIndex) => rowIndex !== index,
        );
        renderCustomMuscleRows();
      });

      label.append(select);
      row.append(label, loadFactorLabel, removeButton);
      customMuscleRows.append(row);
    });
  }

  function addCustomMuscleRow(role) {
    customMuscleAssignments.push({ role, muscleGroupId: "", loadFactor: 1 });
    renderCustomMuscleRows();
  }

  function resetCustomExerciseForm() {
    customExerciseName.value = "";
    customMuscleAssignments = [
      { role: "primary", muscleGroupId: "", loadFactor: 1 },
    ];
    renderCustomMuscleRows();
    customExerciseForm.hidden = true;
    setCustomExerciseStatus("");
  }

  function addSet(exercise) {
    exercise.sets.push({ weight: "", reps: "", rir: "" });
    renderWorkout();
  }

  function setExerciseSetCount(exercise, count) {
    const targetCount = Number(count);
    if (!Number.isInteger(targetCount) || targetCount < 1) return;
    while (exercise.sets.length < targetCount)
      exercise.sets.push({ weight: "", reps: "", rir: "" });
    exercise.sets.length = targetCount;
    renderWorkout();
  }

  function changeWeightUnit(exercise, nextUnit) {
    if (exercise.weightUnit === nextUnit) return;
    const factor = nextUnit === "lb" ? 2.2046226218 : 0.45359237;
    exercise.sets.forEach((set) => {
      if (set.weight !== "")
        set.weight = String(
          Math.round(Number(set.weight) * factor * 100) / 100,
        );
    });
    exercise.weightUnit = nextUnit;
    renderWorkout();
  }

  function populateExercisePicker() {
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Select an exercise";
    picker.replaceChildren(placeholder);
    exercises.forEach((exercise) => {
      const option = document.createElement("option");
      option.value = String(exercise.id);
      option.textContent = exercise.name;
      picker.append(option);
    });
  }

  function addExerciseDraft(selected, initialSets, weightUnit = "kg") {
    const sets = initialSets?.length
      ? initialSets.map((set) => ({
          weight:
            set.weightKg === null || set.weightKg === undefined
              ? ""
              : String(
                  window.MuscleMapUtils.weightFromKg(
                    set.weightKg,
                    weightUnit,
                  ),
                ),
          reps: String(set.reps ?? ""),
          rir: "",
        }))
      : [{ weight: "", reps: "", rir: "" }];
    workoutExercises.push({
      ...selected,
      localId:
        window.crypto?.randomUUID?.() || String(Date.now() + Math.random()),
      weightUnit,
      sets,
    });
    setStatus("");
    renderWorkout();
  }

  function addSelectedExercise() {
    const selected = exercises.find(
      (exercise) => String(exercise.id) === picker.value,
    );
    if (!selected) {
      setStatus("Select an exercise before adding it.", "error");
      return;
    }
    addExerciseDraft(selected);
  }

  function renderWorkout() {
    exerciseList.innerHTML = "";
    emptyState.hidden = workoutExercises.length > 0;
    finishButton.disabled = workoutExercises.length === 0;
    workoutExercises.forEach((exercise) => {
      const card = document.createElement("section");
      card.className = "exercise-card";
      card.innerHTML = `
        <header class="exercise-card-header">
          <div><h3 class="exercise-title"></h3><p class="exercise-muscles"></p></div>
          <button class="text-button remove-exercise" type="button">Remove</button>
        </header>
        <div class="set-entry-controls">
          <label>Number of sets <input class="set-count" type="number" min="1" step="1" value="${exercise.sets.length}" required></label>
          <label>Weight unit <select class="weight-unit"><option value="kg">Kilograms (kg)</option><option value="lb">Pounds (lb)</option></select></label>
        </div>
        <div class="set-table" role="group">
          <div class="set-header"><span>Set</span><span>Weight (${exercise.weightUnit})</span><span>Reps</span><span>RIR</span><span></span></div>
          <div class="set-rows"></div>
        </div>
        <button class="text-button add-set" type="button">+ Add set</button>`;
      card.querySelector(".exercise-title").textContent = exercise.name;
      card.querySelector(".exercise-muscles").textContent = exercise.muscles
        .map((muscle) => muscle.name)
        .join(" · ");
      card
        .querySelector(".set-count")
        .setAttribute("aria-label", `${exercise.name} number of sets`);
      card
        .querySelector(".weight-unit")
        .setAttribute("aria-label", `${exercise.name} weight unit`);
      card
        .querySelector(".set-table")
        .setAttribute("aria-label", `${exercise.name} sets`);
      card.querySelector(".remove-exercise").addEventListener("click", () => {
        workoutExercises = workoutExercises.filter(
          (item) => item.localId !== exercise.localId,
        );
        renderWorkout();
      });
      card
        .querySelector(".add-set")
        .addEventListener("click", () => addSet(exercise));
      card
        .querySelector(".set-count")
        .addEventListener("change", (event) =>
          setExerciseSetCount(exercise, event.target.value),
        );
      const weightUnit = card.querySelector(".weight-unit");
      weightUnit.value = exercise.weightUnit;
      weightUnit.addEventListener("change", (event) =>
        changeWeightUnit(exercise, event.target.value),
      );
      const rows = card.querySelector(".set-rows");
      exercise.sets.forEach((set, index) => {
        const row = document.createElement("div");
        row.className = "set-row";
        const number = document.createElement("span");
        number.textContent = String(index + 1);
        const weightInput = document.createElement("input");
        weightInput.type = "number";
        weightInput.min = "0";
        weightInput.step = "any";
        weightInput.value = set.weight;
        weightInput.required = true;
        weightInput.placeholder = "Optional";
        weightInput.setAttribute(
          "aria-label",
          `Set ${index + 1} weight in ${exercise.weightUnit === "lb" ? "pounds" : "kilograms"}`,
        );
        weightInput.addEventListener("input", (event) => {
          set.weight = event.target.value;
        });
        const repsInput = document.createElement("input");
        repsInput.type = "number";
        repsInput.min = "1";
        repsInput.step = "1";
        repsInput.value = set.reps;
        repsInput.required = true;
        repsInput.setAttribute("aria-label", `Set ${index + 1} repetitions`);
        repsInput.addEventListener("input", (event) => {
          set.reps = event.target.value;
        });
        const rirInput = document.createElement("input");
        rirInput.type = "number";
        rirInput.min = "0";
        rirInput.max = "10";
        rirInput.step = "1";
        rirInput.value = set.rir;
        rirInput.placeholder = "Optional";
        rirInput.setAttribute(
          "aria-label",
          `Set ${index + 1} reps in reserve`,
        );
        rirInput.addEventListener("input", (event) => {
          set.rir = event.target.value;
        });
        const removeSet = document.createElement("button");
        removeSet.className = "remove-set";
        removeSet.type = "button";
        removeSet.setAttribute("aria-label", `Remove set ${index + 1}`);
        removeSet.textContent = "×";
        removeSet.addEventListener("click", () => {
          exercise.sets.splice(index, 1);
          if (!exercise.sets.length) {
            workoutExercises = workoutExercises.filter(
              (item) => item.localId !== exercise.localId,
            );
          }
          renderWorkout();
        });
        row.append(number, weightInput, repsInput, rirInput, removeSet);
        rows.append(row);
      });
      exerciseList.append(card);
    });
  }

  function workoutPayload() {
    const startedAt = selectedStartedAt();
    return {
      startedAt,
      finishedAt: startedAt,
      notes: notes.value.trim() || undefined,
      exercises: workoutExercises.map((exercise) => ({
        exerciseId: Number(exercise.id),
        sets: exercise.sets.map((set) => ({
          weightKg:
            set.weight === ""
              ? undefined
              : window.MuscleMapUtils.weightToKg(
                  Number(set.weight),
                  exercise.weightUnit,
                ),
          reps: Number(set.reps),
          rir: set.rir === "" ? undefined : Number(set.rir),
          completedAt: startedAt,
        })),
      })),
    };
  }

  async function loadExercises() {
    try {
      exercises = await window.MuscleRecoveryApi.getExercises();
      populateExercisePicker();
      picker.disabled = false;
      addExercise.disabled = false;
    } catch (error) {
      const option = document.createElement("option");
      option.textContent = "Unable to load exercises";
      picker.replaceChildren(option);
      setStatus(error.message || "Unable to load local exercises.", "error");
      console.error(error);
      return;
    }

    if (!requestedExerciseId) return;
    const selected = exercises.find(
      (exercise) => String(exercise.id) === requestedExerciseId,
    );
    if (!selected) {
      setStatus("The suggested exercise is no longer available.", "error");
      return;
    }
    try {
      const [suggestions, settings] = await Promise.all([
        window.MuscleRecoveryApi.getProgressionSuggestions(),
        window.MuscleRecoveryApi.getSettings(),
      ]);
      const progression = suggestions.find(
        (item) => String(item.exerciseId) === requestedExerciseId,
      );
      if (!progression?.suggestion?.sets?.length) {
        setStatus(
          "This progression suggestion is no longer available. You can add the exercise manually.",
          "error",
        );
        return;
      }
      picker.value = requestedExerciseId;
      addExerciseDraft(
        selected,
        progression.suggestion.sets,
        settings.weightUnit,
      );
      setStatus("Suggestion loaded. Review or adjust the sets before saving.");
    } catch (error) {
      setStatus(error.message || "Unable to load the progression suggestion.", "error");
      console.error(error);
    }
  }

  async function loadMuscleGroups() {
    try {
      muscleGroups = await window.MuscleRecoveryApi.getMuscleGroups();
      renderCustomMuscleRows();
    } catch (error) {
      console.error(error);
      setCustomExerciseStatus(
        "Unable to load muscle groups for custom workouts.",
        "error",
      );
    }
  }

  addExercise.addEventListener("click", addSelectedExercise);
  toggleCustomExercise.addEventListener("click", () => {
    customExerciseForm.hidden = !customExerciseForm.hidden;
    if (!customExerciseForm.hidden) {
      customExerciseName.focus();
      setCustomExerciseStatus("");
      renderCustomMuscleRows();
    }
  });
  addPrimaryMuscle.addEventListener("click", () =>
    addCustomMuscleRow("primary"),
  );
  addSecondaryMuscle.addEventListener("click", () =>
    addCustomMuscleRow("secondary"),
  );

  async function saveCustomWorkout() {
    const name = customExerciseName.value.trim();
    const muscles = customMuscleAssignments
      .map((assignment) =>
        assignment.muscleGroupId
          ? {
              muscleGroupId: Number(assignment.muscleGroupId),
              role: assignment.role,
              loadFactor: assignment.loadFactor,
            }
          : null,
      )
      .filter(Boolean);

    if (!name) {
      setCustomExerciseStatus(
        "Give your workout a name before saving.",
        "error",
      );
      return;
    }
    if (!muscles.some((muscle) => muscle.role === "primary")) {
      setCustomExerciseStatus(
        "Choose at least one primary muscle target.",
        "error",
      );
      return;
    }
    if (
      new Set(muscles.map((muscle) => muscle.muscleGroupId)).size !==
      muscles.length
    ) {
      setCustomExerciseStatus(
        "Each muscle group can only be assigned once.",
        "error",
      );
      return;
    }

    setCustomExerciseStatus("Saving custom workout…");
    try {
      const created = await window.MuscleRecoveryApi.createExercise({
        name,
        muscles,
      });
      exercises = [...exercises, created];
      populateExercisePicker();
      picker.value = String(created.id);
      addExercise.disabled = false;
      resetCustomExerciseForm();
      setCustomExerciseStatus(
        "Custom workout saved and ready to add.",
        "success",
      );
    } catch (error) {
      setCustomExerciseStatus(
        error.message || "Unable to save custom workout.",
        "error",
      );
      console.error(error);
    }
  }

  function validateWorkout() {
    if (!selectedStartedAt()) {
      setStatus("Choose a valid local workout date and start time.", "error");
      return false;
    }
    if (!workoutExercises.length) {
      setStatus(
        "Add at least one exercise before finishing your workout.",
        "error",
      );
      return false;
    }
    for (const exercise of workoutExercises) {
      for (const [setIndex, set] of exercise.sets.entries()) {
        const weight = Number(set.weight);
        const reps = Number(set.reps);
        if (
          set.weight === "" ||
          !Number.isFinite(weight) ||
          weight < 0 ||
          set.reps === "" ||
          !Number.isInteger(reps) ||
          reps < 1
        ) {
          setStatus(
            `Enter a valid weight and rep count for ${exercise.name}, set ${setIndex + 1}.`,
            "error",
          );
          return false;
        }
      }
    }
    return true;
  }

  saveCustomExercise.addEventListener("click", saveCustomWorkout);

  const initialDateTime = localDateTimeParts();
  workoutDate.value = initialDateTime.date;
  workoutTime.value = initialDateTime.time;

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!validateWorkout()) return;
    finishButton.disabled = true;
    setStatus("Saving workout…");
    try {
      await window.MuscleRecoveryApi.createWorkout(workoutPayload());
      setStatus("Workout saved. Updating your recovery map…", "success");
      window.setTimeout(() => {
        window.location.assign("front_view.html?workoutSaved=1");
      }, 650);
    } catch (error) {
      finishButton.disabled = false;
      setStatus(error.message || "Unable to save workout.", "error");
      console.error(error);
    }
  });

  loadMuscleGroups();
  loadExercises();
})();
