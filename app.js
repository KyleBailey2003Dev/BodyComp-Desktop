const resetView = document.querySelector("#resetView");
const muscleName = document.querySelector("#muscleName");
const detailTitle = document.querySelector("#detailTitle");
const muscleDescription = document.querySelector("#muscleDescription");
const muscleList = document.querySelector("#muscleList");
const mapContainer = document.querySelector("#muscleMap");
const visibleSide = document.querySelector("#visibleSide");
const totalGroups = document.querySelector("#totalGroups");
const lastWorkout = document.querySelector("#lastWorkout");
const { recoveryGroupForRegion, recoveryIntensity } = window.BodyMapUtils;
const { recoveryLabel } = window.MuscleMapUtils;

const recoveryPalette = {
  ready: "#4fae72",
  light: "#b7c95c",
  moderate: "#e5a94a",
  high: "#d95f68",
};
const recoveryDemandThresholds = { ready: 20, light: 50, moderate: 75 };

const muscles = [
  {
    id: "deltoids",
    name: "Deltoids",
    description: "Shoulder abduction and pressing control.",
    view: "front",
  },
  {
    id: "pectorals",
    name: "Pectorals",
    description: "Primary chest muscles for pressing and shoulder flexion.",
    view: "front",
  },
  {
    id: "biceps",
    name: "Biceps",
    description: "Front upper-arm flexors used in curls, rows, and pulling work.",
    view: "front",
  },
  {
    id: "forearms",
    name: "Forearms",
    description: "Grip and wrist control muscles used in carries, curls, and pulling.",
    view: "front",
  },
  {
    id: "rectus-abdominis",
    name: "Rectus Abdominis",
    description: "Central abdominal wall used for trunk flexion and bracing.",
    view: "front",
  },
  {
    id: "obliques",
    name: "Obliques",
    description: "Side abdominal muscles that rotate, bend, and stabilize the trunk.",
    view: "front",
  },
  {
    id: "hip-flexors",
    name: "Hip Flexors",
    description: "Anterior hip muscles involved in knee drive and leg raises.",
    view: "front",
  },
  {
    id: "adductors",
    name: "Adductors",
    description: "Inner thigh muscles that draw the legs inward and support squats.",
    view: "front",
  },
  {
    id: "quadriceps",
    name: "Quadriceps",
    description: "Front thigh muscles used for knee extension, squats, lunges, and jumping.",
    view: "front",
  },
  {
    id: "trapezius",
    name: "Trapezius",
    description: "Upper-back muscle used in shrugs, carries, rows, and deadlifts.",
    view: "back",
  },
  {
    id: "rear-deltoids",
    name: "Rear Deltoids",
    description: "Back shoulder muscles trained with reverse flyes, rows, and pulling work.",
    view: "back",
  },
  {
    id: "triceps",
    name: "Triceps",
    description: "Back upper-arm muscles used in presses, dips, and extensions.",
    view: "back",
  },
  {
    id: "rhomboids",
    name: "Rhomboids",
    description: "Muscles between the shoulder blades that retract and stabilize the scapulae during rows and pulling.",
    view: "back",
  },
  {
    id: "lats",
    name: "Lats",
    description: "Large back muscles that drive pull-ups, pulldowns, and rows.",
    view: "back",
  },
  {
    id: "lower-back",
    name: "Lower Back",
    description: "Spinal support muscles heavily involved in hinges, squats, and deadlifts.",
    view: "back",
  },
  {
    id: "glutes",
    name: "Glutes",
    description: "Hip-extensor muscles trained in squats, hinges, lunges, and thrusts.",
    view: "back",
  },
  {
    id: "hamstrings",
    name: "Hamstrings",
    description: "Back thigh muscles trained in hinges, curls, and deadlifts.",
    view: "back",
  },
  {
    id: "calves",
    name: "Calves",
    description: "Lower-leg muscles trained with calf raises and loaded carries.",
    view: "back",
  },
];

const musclesById = new Map(muscles.map((item) => [item.id, item]));
const state = {
  selected: null,
  view: document.body.dataset.view || "front",
  recovery: new Map(),
};

configureRecoveryPalette();

const bodyChart = new window.BodyMuscles.BodyChart(mapContainer, {
  view:
    state.view === "back"
      ? window.BodyMuscles.ViewSide.BACK
      : window.BodyMuscles.ViewSide.FRONT,
  bodyState: {},
  ariaLabel: mapContainer.getAttribute("aria-label"),
  enableTransitions: true,
  onMuscleClick(regionId) {
    const groupId = recoveryGroupForRegion(regionId);
    const item = musclesById.get(groupId);
    if (item) selectMuscle(item);
  },
});

init();

async function init() {
  totalGroups.textContent = "…";
  visibleSide.textContent = `${state.view[0].toUpperCase()}${state.view.slice(1)} view`;
  configureMapAccessibility();
  renderMuscleList();
  bindEvents();
  updateBodyChart();
  await Promise.all([loadRecovery(), loadComposition()]);
  window.setInterval(loadRecovery, 60_000);
}

function configureRecoveryPalette() {
  Object.assign(window.BodyMuscles.INTENSITY_COLORS, {
    0: "#3b4051",
    1: recoveryPalette.ready,
    2: recoveryPalette.ready,
    3: recoveryPalette.ready,
    4: recoveryPalette.light,
    5: recoveryPalette.light,
    6: recoveryPalette.light,
    7: recoveryPalette.moderate,
    8: recoveryPalette.moderate,
    9: recoveryPalette.high,
    10: recoveryPalette.high,
  });
}

function configureMapAccessibility() {
  const chartContainer = mapContainer.querySelector(".body-chart-container");
  const svg = mapContainer.querySelector("svg");
  if (chartContainer) {
    chartContainer.setAttribute("role", "group");
    chartContainer.setAttribute(
      "aria-label",
      mapContainer.getAttribute("aria-label"),
    );
    chartContainer.setAttribute("aria-describedby", "mapInstructions");
  }
  if (svg) {
    svg.removeAttribute("aria-hidden");
    svg.setAttribute("role", "group");
  }
}

function bindEvents() {
  resetView.addEventListener("click", resetSelection);
}

function getVisibleMuscles() {
  return muscles.filter((item) => item.view === state.view);
}

function renderMuscleList() {
  muscleList.innerHTML = "";

  getVisibleMuscles().forEach((item) => {
    const button = document.createElement("button");
    button.className = "muscle-chip";
    button.type = "button";
    button.textContent = item.name;
    const recovery = state.recovery.get(item.id);
    const statusLabel = recoveryLabel(recovery?.status);
    const demandPercent = Math.round(Number(recovery?.recoveryDemand) || 0);
    button.setAttribute(
      "aria-label",
      `${item.name}: ${statusLabel}, ${demandPercent}% recovery demand`,
    );
    button.setAttribute("aria-pressed", String(state.selected?.id === item.id));
    button.title = `${item.name}: ${statusLabel}, ${demandPercent}% recovery demand`;
    button.style.setProperty("--recovery-color", recoveryColor(recovery));
    if (recovery) button.classList.add(`status-${recovery.status}`);
    button.addEventListener("click", () => selectMuscle(item));
    muscleList.append(button);
  });
}

function updateBodyChart() {
  const bodyState = {};
  window.BodyMuscles.MUSCLE_MAP.forEach(({ id }) => {
    const groupId = recoveryGroupForRegion(id);
    if (!groupId) return;
    const recovery = state.recovery.get(groupId);
    bodyState[id] = {
      intensity: recoveryIntensity(recovery?.recoveryDemand),
      selected: state.selected?.id === groupId,
    };
  });
  bodyChart.update({ bodyState });
}

async function loadRecovery() {
  try {
    const recovery = await window.MuscleRecoveryApi.getRecovery();
    state.recovery = new Map(recovery.map((item) => [item.slug, item]));
    totalGroups.textContent = recovery.filter(
      (item) => item.status === "ready",
    ).length;
    lastWorkout.textContent = timeSinceMostRecentWorkout(recovery);
    renderMuscleList();
    updateBodyChart();
  } catch (error) {
    totalGroups.textContent = "—";
    lastWorkout.textContent = "—";
    console.error("Unable to load muscle recovery data.", error);
  }
}

async function loadComposition() {
  const bodyFat = document.querySelector("#compositionBodyFat");
  const weight = document.querySelector("#compositionWeight");
  const leanMass = document.querySelector("#compositionLeanMass");
  try {
    const measurements =
      await window.MuscleRecoveryApi.getBodyweightMeasurements();
    const latest = measurements[0];
    if (!latest) {
      bodyFat.textContent = "—";
      weight.textContent = "—";
      leanMass.textContent = "—";
      return;
    }
    const settings = await window.MuscleRecoveryApi.getSettings();
    const unit = settings.weightUnit;
    const { weightFromKg } = window.MuscleMapUtils;
    weight.textContent = `${weightFromKg(latest.weightKg, unit).toFixed(2)} ${unit}`;
    leanMass.textContent = `${weightFromKg(latest.leanMassKg, unit).toFixed(2)} ${unit}`;
    bodyFat.textContent = `${Number(latest.bodyFatPercent).toFixed(1)}%`;
  } catch (error) {
    console.error("Unable to load body composition measurements.", error);
  }
}

function timeSinceMostRecentWorkout(recovery) {
  const dates = recovery.map((item) => item.lastTrainedAt).filter(Boolean);
  if (!dates.length) return "None yet";
  const latest = dates.reduce((current, date) =>
    new Date(date) > new Date(current) ? date : current,
  );
  const hours = Math.max(
    0,
    Math.round((Date.now() - new Date(latest).getTime()) / 36e5),
  );
  return hours < 24 ? `${hours}h` : `${Math.round(hours / 24)}d`;
}

function selectMuscle(item) {
  state.selected = item;
  muscleName.textContent = item.name;
  detailTitle.textContent = item.name;
  const recovery = state.recovery.get(item.id);
  if (!recovery) {
    muscleDescription.textContent = item.description;
  } else if (!recovery.lastTrainedAt) {
    muscleDescription.textContent = `No logged training yet. ${item.description}`;
  } else {
    const demand = Math.round(Number(recovery.recoveryDemand) || 0);
    const exercises =
      recovery.contributingExercises?.join(", ") || "recent training";
    const readyAt = recovery.estimatedReadyAt
      ? new Date(recovery.estimatedReadyAt).toLocaleString()
      : "now";
    const recoveryHours = Number(
      recovery.recoveryBaselineHours ?? recovery.recoveryHours,
    );
    const estimate = Number.isFinite(recoveryHours)
      ? recovery.recoveryEstimateLearned
        ? `Personalized recovery estimate: ${Math.round(recoveryHours)} hours from ${recovery.recoveryHistorySamples} repeat-performance observations.`
        : `Starting recovery estimate: ${Math.round(recoveryHours)} hours; repeat performance will personalize it over time.`
      : "";
    muscleDescription.textContent = `${demand}% estimated recovery demand (${recovery.status === "ready" ? "ready to train" : "recovering"}). ${estimate} Last trained ${new Date(recovery.lastTrainedAt).toLocaleString()} with ${recovery.totalSets} set${recovery.totalSets === 1 ? "" : "s"} of ${exercises}${recovery.averageRir === null ? "" : ` at ${recovery.averageRir} average RIR`}. Estimated ready: ${readyAt}. ${item.description}`;
  }

  muscleList.querySelectorAll(".muscle-chip").forEach((chip) => {
    const isSelected = chip.textContent === item.name;
    chip.classList.toggle("active", isSelected);
    chip.setAttribute("aria-pressed", String(isSelected));
  });
  updateBodyChart();
}

function resetSelection() {
  state.selected = null;
  muscleName.textContent = "Full Body";
  detailTitle.textContent = "Full Body";
  muscleDescription.textContent =
    "Select a muscle group to inspect its recovery status and training history.";
  muscleList.querySelectorAll(".muscle-chip").forEach((chip) => {
    chip.classList.remove("active");
    chip.setAttribute("aria-pressed", "false");
  });
  updateBodyChart();
}

function recoveryColor(recovery) {
  const demand = Math.max(
    0,
    Math.min(100, Number(recovery?.recoveryDemand) || 0),
  );
  if (demand <= recoveryDemandThresholds.ready) return recoveryPalette.ready;
  if (demand <= recoveryDemandThresholds.light) return recoveryPalette.light;
  if (demand <= recoveryDemandThresholds.moderate)
    return recoveryPalette.moderate;
  return recoveryPalette.high;
}

window.addEventListener("beforeunload", () => bodyChart.destroy());
