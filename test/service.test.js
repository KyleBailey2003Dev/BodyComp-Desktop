const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const {
  getDatabasePath,
  openDatabase,
  openRawDatabase,
} = require("../electron/database");
const { decodeBackup, encodeBackup } = require("../electron/backup");
const { createService } = require("../electron/service");
const { createProfileManager } = require("../electron/profiles");

function createTestService(dialog = {}, safeStorage = null) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "bodycomp-test-"));
  const databasePath = path.join(directory, "bodycomp.sqlite");
  const database = openDatabase(databasePath);
  const service = createService({
    database,
    databasePath,
    dialog,
    safeStorage,
  });
  return {
    directory,
    database,
    service,
    close() {
      service.close();
      fs.rmSync(directory, { recursive: true, force: true });
    },
  };
}

test("profiles persist data independently and validate stored operations", (t) => {
  const context = createTestService();
  t.after(() => context.close());
  const { service } = context;

  assert.equal(service.invoke("auth:current-user", []), null);
  const firstProfile = service.invoke("auth:register", [
    {
      email: "first@example.test",
      displayName: "First Profile",
      password: "local-password-1",
    },
  ]);
  assert.equal(firstProfile.email, "first@example.test");
  assert.equal(
    context.database
      .prepare(
        `SELECT em.load_factor AS loadFactor
         FROM exercise_muscles em JOIN exercises e ON e.id = em.exercise_id
         WHERE e.profile_id = ? LIMIT 1`,
      )
      .get(firstProfile.id).loadFactor,
    1,
  );

  const exercise = service.invoke("exercises:create", [
    {
      name: "Goblet squat",
      muscles: [{ muscleGroupId: 9, role: "primary" }],
    },
  ]);
  const catalog = service.invoke("exercises:list", []);
  assert.ok(
    catalog.some((item) => item.name === "Back squat" && !item.isCustom),
  );
  assert.deepEqual(service.invoke("custom-exercises:list", []), [exercise]);
  const recordedAt = new Date().toISOString();
  const measurement = service.invoke("bodyweight:create", [
    {
      recordedAt,
      weightKg: 80,
      bodyFatPercent: 20,
    },
  ]);
  assert.equal(measurement.leanMassKg, 64);

  const workout = service.invoke("workouts:create", [
    {
      startedAt: recordedAt,
      finishedAt: recordedAt,
      notes: "Local test",
      exercises: [
        {
          exerciseId: exercise.id,
          sets: [{ weightKg: 20, reps: 8, rir: 2, completedAt: recordedAt }],
        },
      ],
    },
  ]);
  assert.equal(
    service.invoke("workouts:list", [])[0].exercises[0].sets[0].reps,
    8,
  );
  assert.ok(
    service
      .invoke("recovery:get", [])
      .find((item) => item.slug === "quadriceps").recoveryDemand > 0,
  );

  service.invoke("auth:logout", []);
  const secondProfile = service.invoke("auth:register", [
    {
      email: "second@example.test",
      displayName: "Second Profile",
      password: "local-password-2",
    },
  ]);
  assert.notEqual(firstProfile.id, secondProfile.id);
  assert.deepEqual(service.invoke("bodyweight:list", []), []);
  assert.deepEqual(service.invoke("workouts:list", []), []);
  assert.throws(
    () =>
      service.invoke("workouts:update", [
        workout.id,
        {
          startedAt: recordedAt,
          exercises: [{ exerciseId: exercise.id, sets: [{ reps: 8 }] }],
        },
      ]),
    /Workout was not found/,
  );

  service.invoke("auth:logout", []);
  service.invoke("auth:login", [
    { email: firstProfile.email, password: "local-password-1" },
  ]);
  assert.equal(service.invoke("bodyweight:list", [])[0].id, measurement.id);
  assert.equal(service.invoke("workouts:list", [])[0].id, workout.id);
  assert.throws(
    () =>
      service.invoke("bodyweight:create", [
        {
          recordedAt,
          weightKg: -1,
          bodyFatPercent: 20,
        },
      ]),
    /Weight is invalid/,
  );
});

test("migrations are idempotent when reopening the user database", (t) => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "bodycomp-migration-test-"),
  );
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const databasePath = path.join(directory, "bodycomp.sqlite");
  const first = openDatabase(databasePath);
  first.close();
  const reopened = openDatabase(databasePath);
  assert.equal(reopened.pragma("user_version", { simple: true }), 5);
  assert.ok(
    reopened
      .pragma("table_info(routines)")
      .some((column) => column.name === "payload"),
  );
  assert.ok(
    reopened
      .pragma("table_info(exercise_muscles)")
      .some((column) => column.name === "load_factor"),
  );
  assert.ok(
    reopened
      .pragma("table_info(profile_settings)")
      .some((column) => column.name === "theme_json"),
  );
  assert.equal(
    reopened.prepare("SELECT count(*) AS count FROM muscle_groups").get().count,
    18,
  );
  reopened.close();
});

test("local profile registry isolates databases and restores the selected profile", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "bodycomp-profiles-test-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const makeManager = () => createProfileManager({
    userDataPath: directory,
    dialog: {},
    createService,
  });
  let manager = makeManager();
  const first = manager.create("Alex");
  const firstService = manager.getActiveService();
  const firstExercise = firstService.invoke("exercises:list", []).find((item) => item.name === "Barbell bench press");
  firstService.invoke("workouts:create", [{
    startedAt: "2025-01-10T10:00:00.000Z",
    exercises: [{ exerciseId: firstExercise.id, sets: [{ weightKg: 60, reps: 8 }] }],
  }]);
  const second = manager.create("Blair");
  assert.notEqual(first.id, second.id);
  assert.deepEqual(manager.getActiveService().invoke("workouts:list", []), []);
  manager.open(first.id);
  assert.equal(manager.getActiveService().invoke("workouts:list", []).length, 1);
  assert.throws(() => manager.open("../not-a-profile"), /valid local profile/);
  manager.close();
  manager = makeManager();
  assert.equal(manager.getActiveProfile().id, first.id);
  assert.equal(manager.getActiveService().invoke("workouts:list", []).length, 1);
  manager.remove(first.id);
  assert.equal(manager.getActiveProfile(), null);
  assert.equal(manager.list().length, 1);
  manager.close();
});

test("recovery service learns muscle duration after three repeat transitions", (t) => {
  const context = createTestService();
  t.after(() => context.close());
  const { service, database } = context;
  service.invoke("auth:register", [
    {
      email: "recovery@example.test",
      displayName: "Recovery Profile",
      password: "recovery-password-1",
    },
  ]);
  const exercise = database
    .prepare("SELECT id FROM exercises WHERE name = ?")
    .get("Barbell bench press");
  const now = Date.now();

  for (const ageHours of [120, 84, 48, 24]) {
    const startedAt = new Date(now - ageHours * 3_600_000).toISOString();
    service.invoke("workouts:create", [
      {
        startedAt,
        finishedAt: startedAt,
        exercises: [
          {
            exerciseId: exercise.id,
            sets: [
              {
                weightKg: 60,
                reps: 8,
                rir: 2,
                completedAt: startedAt,
              },
            ],
          },
        ],
      },
    ]);
  }

  const pectorals = service
    .invoke("recovery:get", [])
    .find((muscle) => muscle.slug === "pectorals");
  assert.equal(pectorals.recoveryEstimateLearned, true);
  assert.equal(pectorals.recoveryHistorySamples, 3);
  assert.equal(pectorals.recoveryHours, 36);
  assert.equal(pectorals.status, "ready");
  assert.equal(pectorals.totalSets, 3);
  assert.deepEqual(pectorals.contributingExercises, ["Barbell bench press"]);
  assert.equal(pectorals.averageRir, 2);
  assert.equal(typeof pectorals.estimatedReadyAt, "string");
});

test("recovery service uses prior exercise performance as a stimulus reference", (t) => {
  const context = createTestService();
  t.after(() => context.close());
  const { service, database } = context;
  service.invoke("auth:register", [
    {
      email: "relative-intensity@example.test",
      displayName: "Relative Intensity",
      password: "relative-intensity-password-1",
    },
  ]);
  const exercise = database
    .prepare("SELECT id FROM exercises WHERE name = ?")
    .get("Barbell bench press");
  const now = Date.now();
  const currentWorkoutAt = new Date(now).toISOString();
  const workout = (startedAt, weightKg = 60) => ({
    startedAt,
    finishedAt: startedAt,
    exercises: [
      {
        exerciseId: exercise.id,
        sets: [
          {
            weightKg,
            reps: 10,
            rir: 1,
            completedAt: startedAt,
          },
        ],
      },
    ],
  });

  service.invoke("workouts:create", [workout(currentWorkoutAt)]);
  const initialDemand = service
    .invoke("recovery:get", [])
    .find((muscle) => muscle.slug === "pectorals").recoveryDemand;

  service.invoke("workouts:create", [
    workout(new Date(now - 120 * 3_600_000).toISOString(), 70),
  ]);
  const demandWithReference = service
    .invoke("recovery:get", [])
    .find((muscle) => muscle.slug === "pectorals").recoveryDemand;

  assert.ok(demandWithReference < initialDemand);
});

test("settings store a per-profile theme alongside the weight unit", (t) => {
  const context = createTestService();
  t.after(() => context.close());
  const { service } = context;
  service.invoke("auth:register", [
    {
      email: "theme@example.test",
      displayName: "Theme Profile",
      password: "theme-password-1",
    },
  ]);

  assert.deepEqual(service.invoke("settings:get", []), {
    weightUnit: "lb",
    theme: null,
  });

  const theme = { preset: "dark", custom: { "--accent": "#ff8800" } };
  const updated = service.invoke("settings:update", [{ theme }]);
  assert.deepEqual(updated, { weightUnit: "lb", theme });
  assert.deepEqual(service.invoke("settings:get", []), {
    weightUnit: "lb",
    theme,
  });

  // Weight-unit updates must not clobber the stored theme.
  service.invoke("settings:update", [{ weightUnit: "kg" }]);
  assert.deepEqual(service.invoke("settings:get", []), {
    weightUnit: "kg",
    theme,
  });

  // Clearing the theme is allowed.
  service.invoke("settings:update", [{ theme: null }]);
  assert.equal(service.invoke("settings:get", []).theme, null);

  assert.throws(
    () => service.invoke("settings:update", [{}]),
    /Settings payload was empty/,
  );
});

test("progression suggestions use only the active profile's logged sessions", (t) => {
  const context = createTestService();
  t.after(() => context.close());
  const { service, database } = context;
  const profile = service.invoke("auth:register", [
    {
      email: "progression@example.test",
      displayName: "Progression Profile",
      password: "progression-password-1",
    },
  ]);
  service.invoke("settings:update", [{ weightUnit: "kg" }]);
  const exercise = database
    .prepare("SELECT id FROM exercises WHERE profile_id = ? AND name = ?")
    .get(profile.id, "Barbell bench press");
  const now = Date.now();

  for (const daysAgo of [14, 7, 1]) {
    const startedAt = new Date(now - daysAgo * 86_400_000).toISOString();
    service.invoke("workouts:create", [
      {
        startedAt,
        finishedAt: startedAt,
        exercises: [
          {
            exerciseId: exercise.id,
            sets: [{ weightKg: 60, reps: 8, rir: 2 }],
          },
        ],
      },
    ]);
  }
  const futureAt = new Date(now + 86_400_000).toISOString();
  service.invoke("workouts:create", [
    {
      startedAt: futureAt,
      finishedAt: futureAt,
      exercises: [
        {
          exerciseId: exercise.id,
          sets: [{ weightKg: 200, reps: 20, rir: 5 }],
        },
      ],
    },
  ]);

  const suggestions = service.invoke("progression:list", []);
  const bench = suggestions.find((item) => item.exerciseId === exercise.id);
  const untouchedExercise = suggestions.find(
    (item) => item.name === "Push-up",
  );
  assert.equal(bench.sessionCount, 3);
  assert.equal(bench.trend, "steady");
  assert.equal(bench.suggestion.type, "increase_weight");
  assert.equal(bench.suggestion.sets[0].weightKg, 61.5);
  assert.equal(untouchedExercise.sessionCount, 0);
  assert.equal(untouchedExercise.suggestion, null);
});

test("timestamp-only workout updates preserve sets and move their recovery instant", (t) => {
  const context = createTestService();
  t.after(() => context.close());
  const { service } = context;
  service.invoke("auth:register", [{
    email: "timestamp@example.test", displayName: "Timestamp", password: "timestamp-password-1",
  }]);
  const exercise = service.invoke("exercises:list", []).find((item) => item.name === "Barbell bench press");
  const startedAt = "2025-01-10T10:00:00.000Z";
  const completedAt = "2025-01-10T10:30:00.000Z";
  const workout = service.invoke("workouts:create", [{
    startedAt, finishedAt: completedAt,
    exercises: [{ exerciseId: exercise.id, sets: [{ weightKg: 50, reps: 8, completedAt }] }],
  }]);
  const changed = service.invoke("workouts:update-timestamp", [workout.id, {
    startedAt: "2025-01-12T10:00:00.000Z", finishedAt: "2025-01-12T10:30:00.000Z",
  }]);
  assert.equal(changed.exercises[0].sets[0].completedAt, "2025-01-12T10:30:00.000Z");
  assert.equal(changed.exercises[0].sets[0].reps, 8);
  assert.equal(changed.exercises[0].sets[0].weightKg, 50);
});

test("new app database path leaves the legacy database untouched", (t) => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "bodycomp-legacy-data-test-"),
  );
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));

  const legacyPath = path.join(directory, "bodycomp.sqlite");
  const legacy = openRawDatabase(legacyPath);
  legacy.exec("CREATE TABLE legacy_exercises (name TEXT NOT NULL)");
  legacy
    .prepare("INSERT INTO legacy_exercises (name) VALUES (?)")
    .run("Saved exercise");
  legacy.pragma("user_version = 0");
  legacy.close();

  const currentPath = getDatabasePath(directory);
  assert.equal(path.basename(currentPath), "bodycomp-v2.sqlite");
  const current = openDatabase(currentPath);
  assert.equal(current.pragma("user_version", { simple: true }), 5);
  current.close();

  const preservedLegacy = openRawDatabase(legacyPath, { readonly: true });
  assert.equal(preservedLegacy.pragma("user_version", { simple: true }), 0);
  assert.equal(
    preservedLegacy.prepare("SELECT name FROM legacy_exercises").get().name,
    "Saved exercise",
  );
  preservedLegacy.close();
});

test("encrypted backups validate before replacing profiles and records", async (t) => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "bodycomp-backup-test-"),
  );
  const backupPath = path.join(directory, "test.bodycomp");
  const dialog = {
    showSaveDialog: async () => ({ canceled: false, filePath: backupPath }),
    showOpenDialog: async () => ({ canceled: false, filePaths: [backupPath] }),
    showMessageBox: async () => ({ response: 0 }),
  };
  const context = createTestService(dialog);
  t.after(() => {
    context.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const { service } = context;
  const recordedAt = new Date().toISOString();
  const first = service.invoke("auth:register", [
    {
      email: "backup@example.test",
      displayName: "Backup Profile",
      password: "backup-password-1",
    },
  ]);
  service.invoke("bodyweight:create", [
    { recordedAt, weightKg: 72, bodyFatPercent: 18 },
  ]);

  const exported = await service.invoke("backup:export", [
    { passphrase: "correct horse battery" },
  ]);
  assert.equal(exported.filePath, backupPath);
  const validBackup = fs.readFileSync(backupPath, "utf8");
  assert.match(validBackup, /aes-256-gcm/);

  service.invoke("bodyweight:create", [
    { recordedAt, weightKg: 73, bodyFatPercent: 19 },
  ]);
  await assert.rejects(
    service.invoke("backup:restore", [
      { passphrase: "incorrect horse battery" },
    ]),
    /Unable to decrypt this backup/,
  );
  assert.equal(service.invoke("bodyweight:list", []).length, 2);

  fs.writeFileSync(backupPath, "not a backup");
  await assert.rejects(
    service.invoke("backup:restore", [{ passphrase: "correct horse battery" }]),
    /not a valid Body Forge backup/,
  );
  assert.equal(service.invoke("bodyweight:list", []).length, 2);

  const futureDatabasePath = path.join(directory, "future.sqlite");
  fs.writeFileSync(
    futureDatabasePath,
    decodeBackup(validBackup, "correct horse battery"),
  );
  const futureDatabase = openRawDatabase(futureDatabasePath);
  futureDatabase.pragma("user_version = 99");
  futureDatabase.close();
  fs.writeFileSync(
    backupPath,
    JSON.stringify(
      encodeBackup(
        fs.readFileSync(futureDatabasePath),
        "correct horse battery",
      ),
    ),
  );
  await assert.rejects(
    service.invoke("backup:restore", [{ passphrase: "correct horse battery" }]),
    /database version that this app cannot restore/,
  );
  assert.equal(service.invoke("bodyweight:list", []).length, 2);

  fs.writeFileSync(backupPath, validBackup);
  const restored = await service.invoke("backup:restore", [
    { passphrase: "correct horse battery" },
  ]);
  assert.equal(restored.restored, true);
  // A single-profile backup rebinds the restored session during the copy, so
  // the app never lands on "Select a local profile to continue." after restore.
  assert.equal(service.invoke("auth:current-user", []).id, first.id);
  service.invoke("auth:login", [
    { email: first.email, password: "backup-password-1" },
  ]);
  assert.equal(service.invoke("bodyweight:list", []).length, 1);
  assert.equal(service.invoke("bodyweight:list", [])[0].weightKg, 72);
  assert.equal(
    fs.readdirSync(
      path.join(path.dirname(context.database.name), "restore-safety"),
    ).length,
    1,
  );
});

test("restore upgrades encrypted schema-v2 backups before replacing data", async (t) => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "bodycomp-v2-backup-test-"),
  );
  const backupPath = path.join(directory, "v2.bodycomp");
  const dialog = {
    showOpenDialog: async () => ({ canceled: false, filePaths: [backupPath] }),
    showMessageBox: async () => ({ response: 0 }),
  };
  const context = createTestService(dialog);
  t.after(() => {
    context.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const { service, database } = context;
  service.invoke("auth:register", [
    {
      email: "v2-restore@example.test",
      displayName: "V2 Restore",
      password: "v2-restore-password",
    },
  ]);
  const v2DatabasePath = path.join(directory, "v2.sqlite");
  await database.backup(v2DatabasePath);
  const v2Database = openRawDatabase(v2DatabasePath);
  v2Database.exec("ALTER TABLE exercise_muscles DROP COLUMN load_factor");
  v2Database.pragma("user_version = 2");
  v2Database.close();
  fs.writeFileSync(
    backupPath,
    JSON.stringify(
      encodeBackup(fs.readFileSync(v2DatabasePath), "correct horse battery"),
    ),
  );

  const restored = await service.invoke("backup:restore", [
    { passphrase: "correct horse battery" },
  ]);
  assert.equal(restored.restored, true);
  service.invoke("auth:login", [
    { email: "v2-restore@example.test", password: "v2-restore-password" },
  ]);
  assert.equal(database.pragma("user_version", { simple: true }), 5);
  assert.equal(
    database
      .prepare("SELECT min(load_factor) AS factor FROM exercise_muscles")
      .get().factor,
    1,
  );
});
test("opening a restored profile database rebinds its cleared session", (t) => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "bodycomp-open-session-test-"),
  );
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const makeManager = () =>
    createProfileManager({
      userDataPath: directory,
      dialog: {},
      createService,
    });
  const manager = makeManager();
  const profile = manager.create("Rebind");
  const exercise = manager
    .getActiveService()
    .invoke("exercises:list", [])
    .find((item) => item.name === "Barbell bench press");
  manager.getActiveService().invoke("workouts:create", [
    {
      startedAt: new Date().toISOString(),
      exercises: [
        { exerciseId: exercise.id, sets: [{ weightKg: 60, reps: 8 }] },
      ],
    },
  ]);
  manager.close();

  // Simulate a restored database whose session was cleared on export.
  const profilePath = path.join(directory, "profiles", `${profile.id}.sqlite`);
  const cleared = openRawDatabase(profilePath);
  cleared
    .prepare("UPDATE app_state SET active_profile_id = NULL WHERE id = 1")
    .run();
  cleared.close();

  const reopened = makeManager();
  assert.equal(reopened.getActiveProfile().id, profile.id);
  assert.equal(reopened.getActiveService().invoke("workouts:list", []).length, 1);
  reopened.close();
});

test("restoring a single-profile backup rebinds the session for data pages", async (t) => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "bodycomp-restore-session-test-"),
  );
  const backupPath = path.join(directory, "session.bodycomp");
  const dialog = {
    showSaveDialog: async () => ({ canceled: false, filePath: backupPath }),
    showOpenDialog: async () => ({ canceled: false, filePaths: [backupPath] }),
    showMessageBox: async () => ({ response: 0 }),
  };
  const context = createTestService(dialog);
  t.after(() => {
    context.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const { service, database } = context;
  service.invoke("auth:register", [
    {
      email: "session@example.test",
      displayName: "Session Profile",
      password: "session-password-1",
    },
  ]);
  const exercise = service
    .invoke("exercises:list", [])
    .find((item) => item.name === "Barbell bench press");
  service.invoke("workouts:create", [
    {
      startedAt: new Date().toISOString(),
      exercises: [
        { exerciseId: exercise.id, sets: [{ weightKg: 40, reps: 10 }] },
      ],
    },
  ]);

  // Export snapshots always carry a cleared session (active_profile_id
  // NULL), the state that left restored profiles stuck on "Select a local
  // profile to continue."
  const exported = await service.invoke("backup:export", [
    { passphrase: "correct horse battery" },
  ]);
  assert.equal(exported.filePath, backupPath);

  const restored = await service.invoke("backup:restore", [
    { passphrase: "correct horse battery" },
  ]);
  assert.equal(restored.restored, true);
  const activeProfileId = database
    .prepare("SELECT active_profile_id FROM app_state WHERE id = 1")
    .get().active_profile_id;
  assert.equal(
    activeProfileId,
    database.prepare("SELECT id FROM profiles").get().id,
  );
  assert.equal(service.invoke("workouts:list", []).length, 1);
});

test("opening a profile rebinds a database restored from another machine", (t) => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "bodycomp-mismatch-session-test-"),
  );
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const makeManager = () =>
    createProfileManager({ userDataPath: directory, dialog: {}, createService });
  const manager = makeManager();
  const profile = manager.create("Old Name");
  manager.close();

  // Simulate a restore from another machine: the database file keyed by the
  // registry id now holds a different single profile (different id and name).
  const foreignId = "11111111-2222-3333-4444-555555555555";
  const profilePath = path.join(directory, "profiles", `${profile.id}.sqlite`);
  const foreign = openRawDatabase(profilePath);
  foreign.exec("PRAGMA foreign_keys = OFF");
  foreign
    .prepare("UPDATE profiles SET id = ?, display_name = ? WHERE id = ?")
    .run(foreignId, "Kyle Bailey", profile.id);
  foreign
    .prepare("UPDATE profile_settings SET profile_id = ? WHERE profile_id = ?")
    .run(foreignId, profile.id);
  foreign
    .prepare("UPDATE exercises SET profile_id = ? WHERE profile_id = ?")
    .run(foreignId, profile.id);
  foreign.close();

  const reopened = makeManager();
  assert.equal(reopened.getActiveProfile().displayName, "Kyle Bailey");
  assert.equal(
    reopened.getActiveService().invoke("auth:current-user", []).displayName,
    "Kyle Bailey",
  );
  assert.doesNotThrow(() =>
    reopened.getActiveService().invoke("workouts:list", []),
  );
  reopened.close();
});

test("a fresh profile returns the default routine", (t) => {
  const context = createTestService();
  t.after(() => context.close());
  const { service } = context;
  service.invoke("auth:register", [
    {
      email: "routine-default@example.test",
      displayName: "Routine Default",
      password: "routine-default-1",
    },
  ]);
  assert.deepEqual(service.invoke("routines:get", []), {
    name: "My Routine",
    days: [],
  });
});

test("saved routines round-trip through get and save", (t) => {
  const context = createTestService();
  t.after(() => context.close());
  const { service } = context;
  service.invoke("auth:register", [
    {
      email: "routine-roundtrip@example.test",
      displayName: "Routine Round Trip",
      password: "routine-roundtrip-1",
    },
  ]);
  const routine = {
    name: "Push day",
    days: [
      {
        id: "11111111-1111-1111-1111-111111111111",
        name: "Day 1",
        scheduledAt: new Date().toISOString(),
        exercises: [
          {
            id: "22222222-2222-2222-2222-222222222222",
            exerciseId: 1,
            name: "Barbell bench press",
            sets: [
              { weightKg: 60, reps: 8, rir: "" },
              { weightKg: "", reps: "", rir: "" },
            ],
          },
        ],
      },
    ],
  };
  assert.deepEqual(service.invoke("routines:save", [routine]), routine);
  assert.deepEqual(service.invoke("routines:get", []), routine);
  // Saving again replaces the singleton row rather than duplicating it.
  const renamed = { ...routine, name: "Push day v2" };
  assert.deepEqual(service.invoke("routines:save", [renamed]), renamed);
  assert.deepEqual(service.invoke("routines:get", []), renamed);
});

test("routines:save rejects malformed routine payloads", (t) => {
  const context = createTestService();
  t.after(() => context.close());
  const { service } = context;
  service.invoke("auth:register", [
    {
      email: "routine-validation@example.test",
      displayName: "Routine Validation",
      password: "routine-validation-1",
    },
  ]);
  const withSet = (set) => ({
    name: "Push day",
    days: [
      {
        id: "33333333-3333-3333-3333-333333333333",
        name: "Day 1",
        scheduledAt: new Date().toISOString(),
        exercises: [
          {
            id: "44444444-4444-4444-4444-444444444444",
            exerciseId: 1,
            name: "Barbell bench press",
            sets: [set],
          },
        ],
      },
    ],
  });

  assert.throws(
    () => service.invoke("routines:save", [{ days: "nope" }]),
    /Routine days must be an array/,
  );
  assert.throws(
    () =>
      service.invoke(
        "routines:save",
        [withSet({ weightKg: 10001, reps: 5, rir: 2 })],
      ),
    /Routine weight is invalid/,
  );
  assert.throws(
    () =>
      service.invoke(
        "routines:save",
        [withSet({ weightKg: "heavy", reps: 5, rir: 2 })],
      ),
    /Routine weight is invalid/,
  );
  assert.throws(
    () =>
      service.invoke(
        "routines:save",
        [withSet({ weightKg: 60, reps: 5, rir: 11 })],
      ),
    /Routine RIR is invalid/,
  );
  assert.throws(
    () =>
      service.invoke("routines:save", [
        { ...withSet({ weightKg: "", reps: "", rir: "" }), name: "x".repeat(81) },
      ]),
    /Routine name must be between 1 and 80 characters/,
  );
  // A blank name falls back to the default instead of failing.
  assert.equal(
    service.invoke("routines:save", [
      { ...withSet({ weightKg: "", reps: "", rir: "" }), name: "  " },
    ]).name,
    "My Routine",
  );
});

test("backup export and restore preserve routines", async (t) => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "bodycomp-routine-backup-test-"),
  );
  const backupPath = path.join(directory, "routine.bodycomp");
  const dialog = {
    showSaveDialog: async () => ({ canceled: false, filePath: backupPath }),
    showOpenDialog: async () => ({ canceled: false, filePaths: [backupPath] }),
    showMessageBox: async () => ({ response: 0 }),
  };
  const context = createTestService(dialog);
  t.after(() => {
    context.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const { service } = context;
  service.invoke("auth:register", [
    {
      email: "routine-backup@example.test",
      displayName: "Routine Backup",
      password: "routine-backup-1",
    },
  ]);
  const routine = {
    name: "Backup routine",
    days: [
      {
        id: "55555555-5555-5555-5555-555555555555",
        name: "Day 1",
        scheduledAt: new Date().toISOString(),
        exercises: [
          {
            id: "66666666-6666-6666-6666-666666666666",
            exerciseId: 1,
            name: "Back squat",
            sets: [{ weightKg: 100, reps: 5, rir: 1 }],
          },
        ],
      },
    ],
  };
  service.invoke("routines:save", [routine]);

  const exported = await service.invoke("backup:export", [
    { passphrase: "correct horse battery" },
  ]);
  assert.equal(exported.filePath, backupPath);
  const restored = await service.invoke("backup:restore", [
    { passphrase: "correct horse battery" },
  ]);
  assert.equal(restored.restored, true);
  assert.deepEqual(service.invoke("routines:get", []), routine);
});

test("cloud folder candidate detection returns an ordered, usable list", () => {
  const {
    findCloudFolderPath,
    isUsableFolder,
    listCloudFolderCandidates,
  } = require("../electron/onedrive");
  const candidates = listCloudFolderCandidates();
  assert.ok(Array.isArray(candidates));
  const seen = new Set();
  for (const candidate of candidates) {
    assert.ok(
      ["OneDrive", "Dropbox", "Google Drive", "iCloud"].includes(
        candidate.provider,
      ),
    );
    assert.equal(typeof candidate.path, "string");
    assert.equal(typeof candidate.available, "boolean");
    assert.ok(
      !seen.has(candidate.path),
      `duplicate candidate ${candidate.path}`,
    );
    seen.add(candidate.path);
  }
  // The gate is honored: an "available" candidate is always usable.
  for (const candidate of candidates.filter((item) => item.available)) {
    assert.ok(isUsableFolder(candidate.path));
  }
  const found = findCloudFolderPath();
  assert.ok(found === null || isUsableFolder(found));
});

test("sync status reports detected cloud folder candidates", async (t) => {
  const context = createTestService();
  t.after(() => context.close());
  context.service.invoke("auth:register", [
    {
      email: "sync-status@example.test",
      displayName: "Sync Status",
      password: "sync-status-1",
    },
  ]);
  const status = await context.service.invoke("sync:status", []);
  assert.ok(Array.isArray(status.folderCandidates));
  assert.equal(status.enabled, false);
});

test("sync:choose-folder returns the picked folder and enable accepts it", async (t) => {
  const picked = fs.mkdtempSync(path.join(os.tmpdir(), "bodycomp-picked-"));
  const dialog = {
    showOpenDialog: async () => ({ canceled: false, filePaths: [picked] }),
  };
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: (value) => Buffer.from(`enc:${value}`, "utf8"),
    decryptString: (blob) => blob.toString("utf8").replace(/^enc:/, ""),
  };
  const context = createTestService(dialog, safeStorage);
  t.after(() => {
    context.close();
    fs.rmSync(picked, { recursive: true, force: true });
  });
  const { service } = context;
  service.invoke("auth:register", [
    {
      email: "sync-pick@example.test",
      displayName: "Sync Pick",
      password: "sync-pick-1",
    },
  ]);

  const choice = await service.invoke("sync:choose-folder", []);
  assert.equal(choice.canceled, false);
  assert.equal(choice.folderPath, picked);

  const status = await service.invoke("sync:enable", [
    { passphrase: "picked folder pass", folderPath: picked },
  ]);
  assert.equal(status.enabled, true);
  assert.equal(status.folderPath, picked);
  assert.ok(
    fs.existsSync(path.join(picked, "Body Forge", "bodyforge-sync.bodycomp")),
    "sync file should exist inside the picked folder",
  );
});

test("sync:choose-folder reports cancellation", async (t) => {
  const dialog = {
    showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
  };
  const context = createTestService(dialog);
  t.after(() => context.close());
  context.service.invoke("auth:register", [
    {
      email: "sync-cancel@example.test",
      displayName: "Sync Cancel",
      password: "sync-cancel-1",
    },
  ]);
  const choice = await context.service.invoke("sync:choose-folder", []);
  assert.deepEqual(choice, { canceled: true, folderPath: null });
});

test("scheduled sync pulls a newer remote snapshot, applies it, and skips upload", async (t) => {
  const cloudDirectory = fs.mkdtempSync(
    path.join(os.tmpdir(), "bodycomp-cloud-"),
  );
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: (value) => Buffer.from(`enc:${value}`, "utf8"),
    decryptString: (blob) => blob.toString("utf8").replace(/^enc:/, ""),
  };
  const context = createTestService({}, safeStorage);
  t.after(() => {
    context.close();
    fs.rmSync(cloudDirectory, { recursive: true, force: true });
  });
  const { service, database } = context;
  service.invoke("auth:register", [
    {
      email: "device-one@example.test",
      displayName: "Device One",
      password: "device-one-1",
    },
  ]);
  const benchOne = service
    .invoke("exercises:list", [])
    .find((item) => item.name === "Barbell bench press");
  service.invoke("workouts:create", [
    {
      startedAt: "2026-01-01T08:00:00.000Z",
      notes: "Device one workout",
      exercises: [
        { exerciseId: benchOne.id, sets: [{ weightKg: 60, reps: 8 }] },
      ],
    },
  ]);
  const enabled = await service.invoke("sync:enable", [
    { passphrase: "correct device sync pass", folderPath: cloudDirectory },
  ]);
  assert.equal(enabled.enabled, true);

  // Device two: a second machine exports its own data and drops the file
  // into the same cloud folder.
  const deviceTwoDirectory = fs.mkdtempSync(
    path.join(os.tmpdir(), "bodycomp-device-two-"),
  );
  const exportPath = path.join(deviceTwoDirectory, "device-two.bodycomp");
  const deviceTwo = createTestService({
    showSaveDialog: async () => ({ canceled: false, filePath: exportPath }),
  });
  t.after(() => {
    deviceTwo.close();
    fs.rmSync(deviceTwoDirectory, { recursive: true, force: true });
  });
  deviceTwo.service.invoke("auth:register", [
    {
      email: "device-two@example.test",
      displayName: "Device Two",
      password: "device-two-1",
    },
  ]);
  const benchTwo = deviceTwo.service
    .invoke("exercises:list", [])
    .find((item) => item.name === "Barbell bench press");
  deviceTwo.service.invoke("workouts:create", [
    {
      startedAt: "2026-01-02T08:00:00.000Z",
      notes: "Device two workout",
      exercises: [
        { exerciseId: benchTwo.id, sets: [{ weightKg: 80, reps: 5 }] },
      ],
    },
  ]);
  await deviceTwo.service.invoke("backup:export", [
    { passphrase: "correct device sync pass" },
  ]);
  const cloudFile = path.join(
    cloudDirectory,
    "Body Forge",
    "bodyforge-sync.bodycomp",
  );
  fs.copyFileSync(exportPath, cloudFile);

  // Enable stamped last_synced_at with "now", so pin it into the past to
  // make the remote count as newer. The enable trial upload does not clear
  // the dirty flag registration left behind; a real device clears it on its
  // first scheduled upload, so model a clean, in-sync device here.
  database
    .prepare(
      `UPDATE sync_settings
       SET last_synced_at = '2020-01-01T00:00:00.000Z', local_dirty = 0
       WHERE id = 1`,
    )
    .run();
  const autoApply = await service.invoke("sync:set-auto-apply", [
    { enabled: true },
  ]);
  assert.equal(autoApply.autoApply, true);

  const remoteBefore = fs.readFileSync(cloudFile, "utf8");
  const { createSyncService } = require("../electron/sync");
  const puller = createSyncService({
    database,
    safeStorage,
    databasePath: path.join(context.directory, "bodycomp.sqlite"),
  });
  await puller.runScheduledSync();

  const workouts = service.invoke("workouts:list", []);
  assert.equal(workouts.length, 1);
  assert.equal(workouts[0].notes, "Device two workout");
  assert.equal(
    service.invoke("auth:current-user", []).displayName,
    "Device Two",
  );
  assert.equal(
    database
      .prepare(
        "SELECT local_dirty AS localDirty FROM sync_settings WHERE id = 1",
      )
      .get().localDirty,
    0,
  );
  const remote = JSON.parse(remoteBefore);
  assert.equal(
    database
      .prepare(
        "SELECT last_synced_at AS lastSyncedAt FROM sync_settings WHERE id = 1",
      )
      .get().lastSyncedAt,
    remote.createdAt,
  );
  // The apply skipped this cycle's upload, so the remote file is untouched.
  assert.equal(fs.readFileSync(cloudFile, "utf8"), remoteBefore);
});

test("automatic apply snapshots the live database into restore-safety first", async (t) => {
  const cloudDirectory = fs.mkdtempSync(
    path.join(os.tmpdir(), "bodycomp-safety-"),
  );
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: (value) => Buffer.from(`enc:${value}`, "utf8"),
    decryptString: (blob) => blob.toString("utf8").replace(/^enc:/, ""),
  };
  const context = createTestService({}, safeStorage);
  t.after(() => {
    context.close();
    fs.rmSync(cloudDirectory, { recursive: true, force: true });
  });
  const { service, database } = context;
  service.invoke("auth:register", [
    {
      email: "safety@example.test",
      displayName: "Safety Profile",
      password: "safety-1",
    },
  ]);
  await service.invoke("sync:enable", [
    { passphrase: "correct safety sync pass", folderPath: cloudDirectory },
  ]);
  // The enable upload already left a readable remote file; pin the sync
  // time into the past so the scheduled cycle treats it as newer and runs
  // the automatic apply (which must snapshot before replacing data).
  database
    .prepare(
      `UPDATE sync_settings
       SET last_synced_at = '2020-01-01T00:00:00.000Z', local_dirty = 0
       WHERE id = 1`,
    )
    .run();
  await service.invoke("sync:set-auto-apply", [{ enabled: true }]);

  const { createSyncService } = require("../electron/sync");
  const puller = createSyncService({
    database,
    safeStorage,
    databasePath: path.join(context.directory, "bodycomp.sqlite"),
  });
  await puller.runScheduledSync();

  const safetyDirectory = path.join(context.directory, "restore-safety");
  assert.ok(
    fs.existsSync(safetyDirectory),
    "restore-safety directory should exist after an automatic apply",
  );
  const safetyFiles = fs
    .readdirSync(safetyDirectory)
    .filter(
      (name) => name.startsWith("before-sync-") && name.endsWith(".sqlite"),
    );
  assert.ok(safetyFiles.length >= 1, "a before-sync snapshot should exist");
  assert.ok(safetyFiles.length <= 3, "no more than three snapshots are kept");
});

test("local dirty changes block the automatic cloud apply", async (t) => {
  const cloudDirectory = fs.mkdtempSync(
    path.join(os.tmpdir(), "bodycomp-dirty-"),
  );
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: (value) => Buffer.from(`enc:${value}`, "utf8"),
    decryptString: (blob) => blob.toString("utf8").replace(/^enc:/, ""),
  };
  const context = createTestService({}, safeStorage);
  t.after(() => {
    context.close();
    fs.rmSync(cloudDirectory, { recursive: true, force: true });
  });
  const { service, database } = context;
  service.invoke("auth:register", [
    {
      email: "dirty-device@example.test",
      displayName: "Dirty Device",
      password: "dirty-device-1",
    },
  ]);
  await service.invoke("sync:enable", [
    { passphrase: "correct dirty sync pass", folderPath: cloudDirectory },
  ]);
  const exercise = service
    .invoke("exercises:list", [])
    .find((item) => item.name === "Barbell bench press");
  service.invoke("workouts:create", [
    {
      startedAt: "2026-01-03T08:00:00.000Z",
      notes: "Local unsynced workout",
      exercises: [{ exerciseId: exercise.id, sets: [{ weightKg: 90, reps: 3 }] }],
    },
  ]);
  // workouts:create marked the device dirty; make the remote look newer
  // anyway so the only thing protecting local data is the dirty flag.
  database
    .prepare(
      "UPDATE sync_settings SET last_synced_at = '2020-01-01T00:00:00.000Z' WHERE id = 1",
    )
    .run();
  await service.invoke("sync:set-auto-apply", [{ enabled: true }]);

  const { createSyncService } = require("../electron/sync");
  const puller = createSyncService({
    database,
    safeStorage,
    databasePath: path.join(context.directory, "bodycomp.sqlite"),
  });
  await puller.runScheduledSync();

  const workouts = service.invoke("workouts:list", []);
  assert.equal(workouts.length, 1);
  assert.equal(workouts[0].notes, "Local unsynced workout");
  assert.equal(
    database
      .prepare(
        "SELECT local_dirty AS localDirty FROM sync_settings WHERE id = 1",
      )
      .get().localDirty,
    1,
    "the dirty flag must survive a blocked apply",
  );
  const status = await service.invoke("sync:status", []);
  assert.equal(status.conflict, true);
  assert.equal(status.localDirty, true);
  assert.equal(status.autoApply, true);
});

test("the uploaded cloud snapshot carries a readable profile manifest", async (t) => {
  const cloudDirectory = fs.mkdtempSync(
    path.join(os.tmpdir(), "bodycomp-manifest-"),
  );
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: (value) => Buffer.from(`enc:${value}`, "utf8"),
    decryptString: (blob) => blob.toString("utf8").replace(/^enc:/, ""),
  };
  const context = createTestService({}, safeStorage);
  t.after(() => {
    context.close();
    fs.rmSync(cloudDirectory, { recursive: true, force: true });
  });
  const { service } = context;
  service.invoke("auth:register", [
    {
      email: "manifest@example.test",
      displayName: "Manifest Profile",
      password: "manifest-1",
    },
  ]);
  await service.invoke("sync:enable", [
    { passphrase: "manifest-sync-pass", folderPath: cloudDirectory },
  ]);
  const cloudFile = path.join(
    cloudDirectory,
    "Body Forge",
    "bodyforge-sync.bodycomp",
  );
  const { readRemoteManifest } = require("../electron/sync");
  const remote = readRemoteManifest(cloudFile);
  assert.ok(remote.createdAt, "the manifest should carry a timestamp");
  assert.ok(remote.manifest, "the manifest should be attached");
  assert.equal(
    remote.manifest.profileId,
    service.invoke("auth:current-user", []).id,
  );
  assert.equal(remote.manifest.displayName, "Manifest Profile");
  assert.ok(remote.manifest.updatedAt, "the manifest should carry updatedAt");
});

test("local mutations mark the device dirty while read methods stay clean", async (t) => {
  const context = createTestService();
  t.after(() => context.close());
  const { service, database } = context;
  service.invoke("auth:register", [
    {
      email: "flags@example.test",
      displayName: "Flag Profile",
      password: "flag-profile-1",
    },
  ]);

  const readDirty = () =>
    database
      .prepare(
        "SELECT local_dirty AS localDirty FROM sync_settings WHERE id = 1",
      )
      .get().localDirty;
  assert.equal(readDirty(), 1, "register writes the database, so it dirties");

  database.prepare("UPDATE sync_settings SET local_dirty = 0 WHERE id = 1").run();
  for (const [method, payload] of [
    ["routines:get", []],
    ["workouts:list", []],
    ["settings:get", []],
    ["exercises:list", []],
    ["custom-exercises:list", []],
    ["muscle-groups:list", []],
    ["bodyweight:list", []],
    ["progression:list", []],
    ["auth:current-user", []],
    ["sync:status", []],
  ]) {
    await service.invoke(method, payload);
    assert.equal(readDirty(), 0, `${method} should not mark the device dirty`);
  }

  const exercise = service
    .invoke("exercises:list", [])
    .find((item) => item.name === "Barbell bench press");
  const routine = {
    name: "Flag routine",
    days: [
      {
        id: "55555555-5555-5555-5555-555555555555",
        name: "Day 1",
        scheduledAt: new Date().toISOString(),
        exercises: [
          {
            id: "66666666-6666-6666-6666-666666666666",
            exerciseId: exercise.id,
            name: exercise.name,
            sets: [{ weightKg: 70, reps: 6, rir: 1 }],
          },
        ],
      },
    ],
  };
  service.invoke("routines:save", [routine]);
  assert.equal(readDirty(), 1, "routines:save should mark the device dirty");
  database.prepare("UPDATE sync_settings SET local_dirty = 0 WHERE id = 1").run();
  service.invoke("workouts:create", [
    {
      startedAt: "2026-01-04T08:00:00.000Z",
      exercises: [{ exerciseId: exercise.id, sets: [{ weightKg: 70, reps: 6 }] }],
    },
  ]);
  assert.equal(readDirty(), 1, "workouts:create should mark the device dirty");
  database.prepare("UPDATE sync_settings SET local_dirty = 0 WHERE id = 1").run();

  // Sync preferences are device-local, so toggling them never dirties.
  const toggled = await service.invoke("sync:set-auto-apply", [
    { enabled: true },
  ]);
  assert.equal(toggled.autoApply, true);
  assert.equal(readDirty(), 0, "sync settings are device-local, not data");
  const status = await service.invoke("sync:status", []);
  assert.equal(status.autoApply, true);

  let threw = false;
  try {
    await service.invoke("sync:set-auto-apply", [{ enabled: "yes" }]);
  } catch (error) {
    threw = true;
    assert.match(error.message, /Automatic apply must be true or false/);
  }
  assert.ok(threw, "a non-boolean auto-apply payload should be rejected");
  assert.equal(readDirty(), 0, "a failed toggle must not dirty the device");
});

const testSafeStorage = {
  isEncryptionAvailable: () => true,
  encryptString: (value) => Buffer.from(`enc:${value}`, "utf8"),
  decryptString: (blob) => blob.toString("utf8").replace(/^enc:/, ""),
};

function restoreOneDriveEnv(t, previousValue) {
  t.after(() => {
    if (previousValue === undefined) delete process.env.OneDrive;
    else process.env.OneDrive = previousValue;
  });
}

test("enabling sync in a cloud subfolder records a location pointer", async (t) => {
  const cloudRoot = fs.mkdtempSync(
    path.join(os.tmpdir(), "bodycomp-pointer-root-"),
  );
  const syncFolder = path.join(cloudRoot, "Apps", "BodyComp");
  fs.mkdirSync(syncFolder, { recursive: true });
  const previousOneDrive = process.env.OneDrive;
  process.env.OneDrive = cloudRoot;
  t.after(() => fs.rmSync(cloudRoot, { recursive: true, force: true }));
  restoreOneDriveEnv(t, previousOneDrive);
  const context = createTestService({}, testSafeStorage);
  t.after(() => context.close());
  const { service } = context;
  service.invoke("auth:register", [
    {
      email: "pointer@example.test",
      displayName: "Pointer Profile",
      password: "pointer-1",
    },
  ]);

  const status = await service.invoke("sync:enable", [
    { passphrase: "pointer test sync pass", folderPath: syncFolder },
  ]);
  assert.equal(status.enabled, true);
  assert.equal(status.pointerAvailable, true);
  assert.equal(
    status.syncFile,
    path.join(syncFolder, "Body Forge", "bodyforge-sync.bodycomp"),
  );
  assert.equal(
    status.pointer.folderPath,
    path.resolve(cloudRoot, path.join("Apps", "BodyComp")),
  );

  const pointerFile = path.join(cloudRoot, "Body Forge Sync", "location.json");
  const pointer = JSON.parse(fs.readFileSync(pointerFile, "utf8"));
  assert.equal(pointer.version, 1);
  assert.equal(pointer.relativePath, path.join("Apps", "BodyComp"));
  assert.equal(pointer.provider, "OneDrive");

  // Rewriting with the same location leaves the pointer file untouched.
  const { writeSyncPointer } = require("../electron/onedrive");
  const before = fs.readFileSync(pointerFile, "utf8");
  writeSyncPointer(cloudRoot, syncFolder, "OneDrive");
  assert.equal(fs.readFileSync(pointerFile, "utf8"), before);
});

test("a second device joins the picked cloud folder with the passphrase only", async (t) => {
  const cloudRoot = fs.mkdtempSync(
    path.join(os.tmpdir(), "bodycomp-join-root-"),
  );
  const syncFolder = path.join(cloudRoot, "Apps", "BodyComp");
  fs.mkdirSync(syncFolder, { recursive: true });
  const previousOneDrive = process.env.OneDrive;
  process.env.OneDrive = cloudRoot;
  t.after(() => fs.rmSync(cloudRoot, { recursive: true, force: true }));
  restoreOneDriveEnv(t, previousOneDrive);

  // Desktop: pick the folder once, record a workout, enable sync.
  const desktop = createTestService({}, testSafeStorage);
  t.after(() => desktop.close());
  desktop.service.invoke("auth:register", [
    {
      email: "desktop-join@example.test",
      displayName: "Desktop Join Profile",
      password: "desktop-join-1",
    },
  ]);
  const bench = desktop.service
    .invoke("exercises:list", [])
    .find((item) => item.name === "Barbell bench press");
  desktop.service.invoke("workouts:create", [
    {
      startedAt: "2026-01-05T08:00:00.000Z",
      notes: "Desktop workout",
      exercises: [{ exerciseId: bench.id, sets: [{ weightKg: 100, reps: 5 }] }],
    },
  ]);
  const desktopStatus = await desktop.service.invoke("sync:enable", [
    { passphrase: "shared join pass", folderPath: syncFolder },
  ]);
  assert.equal(desktopStatus.enabled, true);
  assert.equal(
    desktopStatus.joined,
    undefined,
    "the first device is a fresh setup, not a join",
  );
  assert.ok(
    fs.existsSync(
      path.join(syncFolder, "Body Forge", "bodyforge-sync.bodycomp"),
    ),
  );

  // Laptop: a fresh machine with no folder picked — enable with the
  // passphrase only and it must adopt the pointer's folder and join.
  const laptop = createTestService({}, testSafeStorage);
  t.after(() => laptop.close());
  laptop.service.invoke("auth:register", [
    {
      email: "laptop-join@example.test",
      displayName: "Laptop Join Profile",
      password: "laptop-join-1",
    },
  ]);
  const joined = await laptop.service.invoke("sync:enable", [
    { passphrase: "shared join pass" },
  ]);
  assert.equal(joined.joined, true);
  assert.equal(joined.enabled, true);
  assert.equal(
    joined.folderPath,
    path.resolve(cloudRoot, "Apps", "BodyComp"),
    "the laptop resolves the same folder through the pointer",
  );
  assert.equal(joined.autoApply, true, "automatic pull is on by default");
  assert.equal(joined.localDirty, false);

  // The laptop now shows the desktop's data and identity.
  const workouts = laptop.service.invoke("workouts:list", []);
  assert.equal(workouts.length, 1);
  assert.equal(workouts[0].notes, "Desktop workout");
  assert.equal(
    laptop.service.invoke("auth:current-user", []).displayName,
    "Desktop Join Profile",
  );

  // The join kept a safety snapshot of the laptop's pre-join database.
  const safetyDirectory = path.join(laptop.directory, "restore-safety");
  const safetyFiles = fs
    .readdirSync(safetyDirectory)
    .filter(
      (name) => name.startsWith("before-sync-") && name.endsWith(".sqlite"),
    );
  assert.ok(safetyFiles.length >= 1, "join snapshots the live database first");
});

test("joining with the wrong passphrase fails without touching local data", async (t) => {
  const cloudRoot = fs.mkdtempSync(
    path.join(os.tmpdir(), "bodycomp-wrongpass-root-"),
  );
  const syncFolder = path.join(cloudRoot, "Apps", "BodyComp");
  fs.mkdirSync(syncFolder, { recursive: true });
  const previousOneDrive = process.env.OneDrive;
  process.env.OneDrive = cloudRoot;
  t.after(() => fs.rmSync(cloudRoot, { recursive: true, force: true }));
  restoreOneDriveEnv(t, previousOneDrive);

  const desktop = createTestService({}, testSafeStorage);
  t.after(() => desktop.close());
  desktop.service.invoke("auth:register", [
    {
      email: "desktop-wrong@example.test",
      displayName: "Desktop Wrong Pass",
      password: "desktop-wrong-1",
    },
  ]);
  await desktop.service.invoke("sync:enable", [
    { passphrase: "desktop secret pass", folderPath: syncFolder },
  ]);

  const laptop = createTestService({}, testSafeStorage);
  t.after(() => laptop.close());
  laptop.service.invoke("auth:register", [
    {
      email: "laptop-wrong@example.test",
      displayName: "Laptop Wrong Pass",
      password: "laptop-wrong-1",
    },
  ]);
  const bench = laptop.service
    .invoke("exercises:list", [])
    .find((item) => item.name === "Barbell bench press");
  laptop.service.invoke("workouts:create", [
    {
      startedAt: "2026-01-06T08:00:00.000Z",
      notes: "Laptop local workout",
      exercises: [{ exerciseId: bench.id, sets: [{ weightKg: 60, reps: 8 }] }],
    },
  ]);

  let error = null;
  try {
    await laptop.service.invoke("sync:enable", [
      { passphrase: "wrong secret pass" },
    ]);
  } catch (caught) {
    error = caught;
  }
  assert.ok(error, "joining with the wrong passphrase should fail");
  assert.match(error.message, /passphrase used on that device/);

  // Nothing changed: sync is still off and the laptop's own data is intact.
  const status = await laptop.service.invoke("sync:status", []);
  assert.equal(status.enabled, false);
  const workouts = laptop.service.invoke("workouts:list", []);
  assert.equal(workouts.length, 1);
  assert.equal(workouts[0].notes, "Laptop local workout");
});

test("location pointers reject malformed, absolute, and traversing paths", () => {
  const {
    findPointerTarget,
    readSyncPointer,
    writeSyncPointer,
  } = require("../electron/onedrive");
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "bodycomp-pointer-validate-"),
  );
  try {
    const candidates = [{ provider: "OneDrive", path: root }];
    const pointerFile = path.join(root, "Body Forge Sync", "location.json");
    fs.mkdirSync(path.dirname(pointerFile), { recursive: true });

    assert.equal(findPointerTarget(candidates), null, "no pointer file at all");

    fs.writeFileSync(pointerFile, "{ not json", "utf8");
    assert.equal(readSyncPointer(root), null, "malformed JSON");

    fs.writeFileSync(
      pointerFile,
      JSON.stringify({ version: 1, relativePath: "Apps\\BodyComp" }),
      "utf8",
    );
    assert.equal(readSyncPointer(root), null, "pointer to a missing folder");

    fs.writeFileSync(
      pointerFile,
      JSON.stringify({ version: 1, relativePath: "C:\\somewhere\\else" }),
      "utf8",
    );
    assert.equal(readSyncPointer(root), null, "absolute relativePath");

    fs.writeFileSync(
      pointerFile,
      JSON.stringify({ version: 1, relativePath: path.join("..", "outside") }),
      "utf8",
    );
    assert.equal(readSyncPointer(root), null, "traversing relativePath");

    fs.writeFileSync(
      pointerFile,
      JSON.stringify({ version: 2, relativePath: "Apps" }),
      "utf8",
    );
    assert.equal(readSyncPointer(root), null, "unknown pointer version");

    const target = path.join(root, "Apps", "BodyComp");
    fs.mkdirSync(target, { recursive: true });
    writeSyncPointer(root, target, "OneDrive");
    const found = findPointerTarget(candidates);
    assert.ok(found, "a valid pointer resolves");
    assert.equal(found.folderPath, path.resolve(target));
    assert.equal(found.relativePath, path.join("Apps", "BodyComp"));
    assert.equal(found.provider, "OneDrive");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("the automatic-apply default flips on once and never overrides a user choice", (t) => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "bodycomp-migrate-"),
  );
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const { openSyncSettings } = require("../electron/sync");
  const database = openDatabase(path.join(directory, "bodycomp.sqlite"));
  try {
    // Simulate a registry written by an older version: the auto_apply
    // columns do not exist yet and automatic pull was off.
    database.exec(
      `DROP TABLE IF EXISTS sync_settings;
       CREATE TABLE sync_settings (
         id INTEGER PRIMARY KEY CHECK (id = 1),
         enabled INTEGER NOT NULL DEFAULT 0,
         folder_path TEXT,
         passphrase_encrypted BLOB,
         last_synced_at TEXT,
         last_error TEXT
       );
       INSERT INTO sync_settings (id, enabled) VALUES (1, 1);`,
    );
    openSyncSettings(database);
    let row = database
      .prepare("SELECT * FROM sync_settings WHERE id = 1")
      .get();
    assert.equal(row.auto_apply, 1, "the one-time migration turns pull on");
    assert.equal(row.auto_apply_migrated, 1);

    // A user who later unticks the box keeps that choice across reopens.
    database
      .prepare("UPDATE sync_settings SET auto_apply = 0 WHERE id = 1")
      .run();
    openSyncSettings(database);
    row = database.prepare("SELECT * FROM sync_settings WHERE id = 1").get();
    assert.equal(
      row.auto_apply,
      0,
      "a later user choice must not be re-flipped",
    );
  } finally {
    database.close();
  }
});

test("a newer remote at an explicitly picked folder is joined instead of rejected", async (t) => {
  const cloudRoot = fs.mkdtempSync(
    path.join(os.tmpdir(), "bodycomp-conflict-root-"),
  );
  const syncFolder = path.join(cloudRoot, "Shared");
  fs.mkdirSync(syncFolder, { recursive: true });
  t.after(() => fs.rmSync(cloudRoot, { recursive: true, force: true }));

  // First device uploads its snapshot to the shared folder.
  const first = createTestService({}, testSafeStorage);
  t.after(() => first.close());
  first.service.invoke("auth:register", [
    {
      email: "first-conflict@example.test",
      displayName: "First Conflict",
      password: "first-conflict-1",
    },
  ]);
  const bench = first.service
    .invoke("exercises:list", [])
    .find((item) => item.name === "Barbell bench press");
  first.service.invoke("workouts:create", [
    {
      startedAt: "2026-01-07T08:00:00.000Z",
      notes: "First conflict workout",
      exercises: [{ exerciseId: bench.id, sets: [{ weightKg: 70, reps: 6 }] }],
    },
  ]);
  await first.service.invoke("sync:enable", [
    { passphrase: "conflict join pass", folderPath: syncFolder },
  ]);

  // Second device picks the same folder explicitly and supplies the same
  // passphrase: the newer remote is joined, not rejected.
  const second = createTestService({}, testSafeStorage);
  t.after(() => second.close());
  second.service.invoke("auth:register", [
    {
      email: "second-conflict@example.test",
      displayName: "Second Conflict",
      password: "second-conflict-1",
    },
  ]);
  const joined = await second.service.invoke("sync:enable", [
    { passphrase: "conflict join pass", folderPath: syncFolder },
  ]);
  assert.equal(joined.joined, true);
  assert.equal(joined.folderPath, syncFolder);
  const workouts = second.service.invoke("workouts:list", []);
  assert.equal(workouts.length, 1);
  assert.equal(workouts[0].notes, "First conflict workout");

  // A third device with the wrong passphrase keeps the manual-review error.
  const third = createTestService({}, testSafeStorage);
  t.after(() => third.close());
  third.service.invoke("auth:register", [
    {
      email: "third-conflict@example.test",
      displayName: "Third Conflict",
      password: "third-conflict-1",
    },
  ]);
  let error = null;
  try {
    await third.service.invoke("sync:enable", [
      { passphrase: "not the pass", folderPath: syncFolder },
    ]);
  } catch (caught) {
    error = caught;
  }
  assert.ok(error, "a wrong passphrase cannot join the shared backup");
  assert.match(error.message, /A newer sync backup already exists/);
  const thirdStatus = await third.service.invoke("sync:status", []);
  assert.equal(thirdStatus.enabled, false);
});

test("a stale stored sync folder is re-resolved through the location pointer", async (t) => {
  const cloudRoot = fs.mkdtempSync(
    path.join(os.tmpdir(), "bodycomp-stale-root-"),
  );
  const previousOneDrive = process.env.OneDrive;
  process.env.OneDrive = cloudRoot;
  t.after(() => fs.rmSync(cloudRoot, { recursive: true, force: true }));
  restoreOneDriveEnv(t, previousOneDrive);
  const { writeSyncPointer } = require("../electron/onedrive");
  const { createSyncService } = require("../electron/sync");

  const context = createTestService({}, testSafeStorage);
  t.after(() => context.close());
  const { service, database } = context;
  service.invoke("auth:register", [
    {
      email: "stale-folder@example.test",
      displayName: "Stale Folder",
      password: "stale-folder-1",
    },
  ]);
  const originalFolder = path.join(cloudRoot, "Apps", "BodyComp");
  fs.mkdirSync(originalFolder, { recursive: true });
  await service.invoke("sync:enable", [
    { passphrase: "stale folder pass", folderPath: originalFolder },
  ]);

  // The cloud root moves (reinstalled OneDrive, changed drive letter): the
  // stored absolute path dies, and the pointer is refreshed to the new spot.
  const movedFolder = path.join(cloudRoot, "Moved", "BodyComp");
  fs.mkdirSync(path.dirname(movedFolder), { recursive: true });
  fs.renameSync(originalFolder, movedFolder);
  writeSyncPointer(cloudRoot, movedFolder, "OneDrive");

  const puller = createSyncService({
    database,
    safeStorage: testSafeStorage,
    databasePath: path.join(context.directory, "bodycomp.sqlite"),
  });
  await puller.runScheduledSync();

  const row = database
    .prepare(
      `SELECT folder_path AS folderPath, last_error AS lastError
       FROM sync_settings WHERE id = 1`,
    )
    .get();
  assert.equal(
    row.folderPath,
    path.resolve(movedFolder),
    "the pointer re-discovers the moved folder",
  );
  assert.equal(row.lastError, null, "the rescheduled sync completed cleanly");
});
