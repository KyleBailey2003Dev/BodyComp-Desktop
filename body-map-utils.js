(() => {
  const regionMappings = [
    { prefix: "shoulder-front-", group: "deltoids" },
    { prefix: "shoulder-side-", group: "deltoids" },
    { prefix: "biceps-", group: "biceps" },
    { prefix: "forearm-", group: "forearms" },
    { prefix: "chest-", group: "pectorals" },
    { prefix: "abs-upper-", group: "rectus-abdominis" },
    { prefix: "abs-lower-", group: "rectus-abdominis" },
    { prefix: "obliques-", group: "obliques" },
    { prefix: "hip-flexor-", group: "hip-flexors" },
    { prefix: "adductors-", group: "adductors" },
    { prefix: "quads-", group: "quadriceps" },
    { prefix: "traps-", group: "trapezius" },
    { prefix: "deltoid-rear-", group: "rear-deltoids" },
    { prefix: "triceps-", group: "triceps" },
    { prefix: "lats-", group: "lats" },
    { prefix: "lower-back-", group: "lower-back" },
    { prefix: "gluteus-", group: "glutes" },
    { prefix: "hamstrings-", group: "hamstrings" },
    { prefix: "calves-", group: "calves" },
  ];

  function recoveryGroupForRegion(regionId) {
    return (
      regionMappings.find(({ prefix }) => regionId.startsWith(prefix))?.group ??
      null
    );
  }

  function recoveryIntensity(recoveryDemand) {
    const demand = Number(recoveryDemand);
    if (!Number.isFinite(demand) || demand <= 20) return 1;
    if (demand <= 50) return 4;
    if (demand <= 75) return 7;
    return 9;
  }

  const api = { recoveryGroupForRegion, recoveryIntensity };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (typeof window !== "undefined") {
    window.BodyMapUtils = api;
  }
})();
