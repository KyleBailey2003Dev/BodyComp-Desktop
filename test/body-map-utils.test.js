const assert = require("node:assert/strict");
const test = require("node:test");
const {
  recoveryGroupForRegion,
  recoveryIntensity,
} = require("../body-map-utils");
const { MUSCLE_MAP } = require("body-muscles");

test("library regions map to the app's recovery groups", () => {
  assert.equal(recoveryGroupForRegion("shoulder-side-left"), "deltoids");
  assert.equal(recoveryGroupForRegion("chest-upper-right"), "pectorals");
  assert.equal(recoveryGroupForRegion("traps-mid-left"), "trapezius");
  assert.equal(recoveryGroupForRegion("lats-lower-right"), "lats");
  assert.equal(recoveryGroupForRegion("calves-soleus-right"), "calves");
  assert.equal(recoveryGroupForRegion("head"), null);

  const recoveryGroups = new Set([
    "deltoids",
    "biceps",
    "forearms",
    "pectorals",
    "rectus-abdominis",
    "obliques",
    "hip-flexors",
    "adductors",
    "quadriceps",
    "trapezius",
    "rear-deltoids",
    "triceps",
    "lats",
    "lower-back",
    "glutes",
    "hamstrings",
    "calves",
  ]);
  const mappedGroups = new Set();
  for (const region of MUSCLE_MAP) {
    const group = recoveryGroupForRegion(region.id);
    if (group) {
      assert.ok(recoveryGroups.has(group), `${region.id}: ${group}`);
      mappedGroups.add(group);
    }
  }
  for (const group of recoveryGroups) {
    assert.ok(mappedGroups.has(group), `${group} has no library region`);
  }
});

test("recovery demand maps to discrete body-map intensity levels", () => {
  assert.equal(recoveryIntensity(undefined), 1);
  assert.equal(recoveryIntensity(20), 1);
  assert.equal(recoveryIntensity(21), 4);
  assert.equal(recoveryIntensity(50), 4);
  assert.equal(recoveryIntensity(51), 7);
  assert.equal(recoveryIntensity(75), 7);
  assert.equal(recoveryIntensity(76), 9);
  assert.equal(recoveryIntensity(100), 9);
});
