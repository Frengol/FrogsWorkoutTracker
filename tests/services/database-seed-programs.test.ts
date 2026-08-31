type FakeRoutineRow = {
  id: string;
  name: string;
  source: string;
  created_at: string;
  deleted_at: string | null;
  folder_id?: string | null;
  description?: string | null;
  estimated_minutes?: number | null;
};

type FakeFolderRow = {
  id: string;
  name: string;
  color_token: string;
  deleted_at: string | null;
};

type FakeExerciseRow = {
  id: string;
  created_at: string;
  slug: string;
  name: string;
  muscle_group: string;
  secondary_muscles_json: string;
  equipment: string;
  modality: string;
  is_custom: number;
  instructions: string;
  deleted_at: string | null;
  updated_at: string;
  version: number;
  schema_version: number;
  remote_id: string | null;
  sync_state: string;
  last_exported_at: string | null;
  origin_device_id: string;
};

type FakeDatabaseState = {
  userVersion: number;
  meta: Map<string, string>;
  users: Array<{ id: string }>;
  exerciseColumns: string[];
  exercises: FakeExerciseRow[];
  bodyMeasurementColumns: string[];
  routines: FakeRoutineRow[];
  routineFolders: FakeFolderRow[];
};

const buildFakeDatabase = (seed?: Partial<FakeDatabaseState>) => {
  const state: FakeDatabaseState = {
    userVersion: 4,
    meta: new Map<string, string>(),
    users: [],
    exerciseColumns: [
      'id',
      'created_at',
      'updated_at',
      'deleted_at',
      'version',
      'schema_version',
      'remote_id',
      'sync_state',
      'last_exported_at',
      'origin_device_id',
      'slug',
      'name',
      'muscle_group',
      'secondary_muscles_json',
      'equipment',
      'modality',
      'is_custom',
      'instructions',
    ],
    exercises: [],
    bodyMeasurementColumns: [
      'id',
      'created_at',
      'updated_at',
      'deleted_at',
      'version',
      'schema_version',
      'remote_id',
      'sync_state',
      'last_exported_at',
      'origin_device_id',
      'user_id',
      'recorded_at',
      'weight_kg',
      'chest_cm',
      'waist_cm',
      'hips_cm',
      'left_biceps_cm',
      'right_biceps_cm',
      'thigh_cm',
      'note',
    ],
    routines: [],
    routineFolders: [],
    ...seed,
  };

  const execSync = jest.fn((sql: string) => {
    if (sql.startsWith('PRAGMA user_version = ')) {
      state.userVersion = Number(sql.replace('PRAGMA user_version = ', ''));
      return;
    }

    if (sql.includes('ALTER TABLE exercises_v12 RENAME TO exercises')) {
      state.exerciseColumns = state.exerciseColumns.filter((column) => column !== 'is_archived');
      return;
    }

    if (sql === 'ALTER TABLE body_measurements_v16 RENAME TO body_measurements') {
      state.bodyMeasurementColumns = state.bodyMeasurementColumns
        .filter((column) => column !== 'arm_cm')
        .filter((column) => column !== 'left_biceps_cm' && column !== 'right_biceps_cm')
        .concat(['left_biceps_cm', 'right_biceps_cm']);
      return;
    }

    const deleteMatch = sql.match(/^DELETE FROM ([a-z_]+)$/);
    if (!deleteMatch) {
      return;
    }

    const [, tableName] = deleteMatch;
    switch (tableName) {
      case 'users':
        state.users = [];
        return;
      case 'routines':
        state.routines = [];
        return;
      case 'routine_folders':
        state.routineFolders = [];
        return;
      default:
        return;
    }
  });

  const getFirstSync = jest.fn((sql: string, ...args: unknown[]) => {
    if (sql === 'PRAGMA user_version') {
      return { user_version: state.userVersion };
    }

    if (sql === 'SELECT value FROM app_meta WHERE key = ?') {
      const value = state.meta.get(String(args[0]));
      return value == null ? null : { value };
    }

    if (sql === 'SELECT COUNT(*) AS count FROM routines WHERE source = ?') {
      return {
        count: state.routines.filter((routine) => routine.source === String(args[0])).length,
      };
    }

    if (sql === 'SELECT COUNT(*) AS count FROM users') {
      return { count: state.users.length };
    }

    if (sql === 'SELECT id FROM routine_folders WHERE deleted_at IS NULL AND (name = ? OR name = ?) LIMIT 1') {
      const folder = state.routineFolders.find(
        (entry) => entry.deleted_at == null && (entry.name === String(args[0]) || entry.name === String(args[1])),
      );
      return folder ? { id: folder.id } : null;
    }

    if (sql === 'SELECT id FROM routines WHERE source = ? AND (name = ? OR name = ?) LIMIT 1') {
      const routine = state.routines.find(
        (entry) => entry.source === String(args[0]) && (entry.name === String(args[1]) || entry.name === String(args[2])),
      );
      return routine ? { id: routine.id } : null;
    }

    if (sql === 'SELECT created_at FROM routines WHERE id = ? LIMIT 1') {
      const routine = state.routines.find((entry) => entry.id === String(args[0]));
      return routine ? { created_at: routine.created_at } : null;
    }

    if (
      sql === 'SELECT id FROM exercises WHERE slug = ? LIMIT 1' ||
      sql === 'SELECT id FROM exercises WHERE slug = ? AND is_custom = 0 LIMIT 1'
    ) {
      const exercise = state.exercises.find(
        (entry) =>
          entry.slug === String(args[0]) &&
          (sql.includes('is_custom = 0') ? entry.is_custom === 0 : true),
      );
      return exercise ? { id: exercise.id } : null;
    }

    return null;
  });

  const getAllSync = jest.fn((sql: string) => {
    if (sql === 'PRAGMA table_info(exercises)') {
      return state.exerciseColumns.map((name) => ({ name }));
    }

    if (sql === 'PRAGMA table_info(body_measurements)') {
      return state.bodyMeasurementColumns.map((name) => ({ name }));
    }

    if (sql === 'PRAGMA foreign_key_check') {
      return [];
    }

    return [];
  });

  const runSync = jest.fn((sql: string, ...args: unknown[]) => {
    if (sql.startsWith('INSERT INTO app_meta')) {
      state.meta.set(String(args[0]), String(args[1]));
      return;
    }

    if (sql === 'DELETE FROM app_meta WHERE key = ?') {
      state.meta.delete(String(args[0]));
      return;
    }

    if (sql.includes('INSERT INTO users')) {
      state.users.push({ id: String(args[0]) });
      return;
    }

    if (sql.includes('INSERT INTO exercises')) {
      state.exercises.push({
        id: String(args[0]),
        created_at: String(args[1]),
        slug: String(args[10]),
        name: String(args[11]),
        muscle_group: String(args[12]),
        secondary_muscles_json: String(args[13]),
        equipment: String(args[14]),
        modality: String(args[15]),
        is_custom: Number(args[16]),
        instructions: String(args[17]),
        deleted_at: args[3] == null ? null : String(args[3]),
        updated_at: String(args[2]),
        version: Number(args[4]),
        schema_version: Number(args[5]),
        remote_id: args[6] == null ? null : String(args[6]),
        sync_state: String(args[7]),
        last_exported_at: args[8] == null ? null : String(args[8]),
        origin_device_id: String(args[9]),
      });
      return;
    }

    if (sql.includes('UPDATE exercises') && sql.includes('WHERE id = ? AND is_custom = 0')) {
      const exercise = state.exercises.find(
        (entry) => entry.id === String(args[7]) && entry.is_custom === 0,
      );
      if (exercise) {
        exercise.name = String(args[0]);
        exercise.muscle_group = String(args[1]);
        exercise.secondary_muscles_json = String(args[2]);
        exercise.equipment = String(args[3]);
        exercise.modality = String(args[4]);
        exercise.instructions = String(args[5]);
        exercise.updated_at = String(args[6]);
        exercise.deleted_at = null;
      }
      return;
    }

    if (sql.includes('INSERT INTO routine_folders')) {
      state.routineFolders.push({
        id: String(args[0]),
        name: String(args[10]),
        color_token: String(args[11]),
        deleted_at: args[3] == null ? null : String(args[3]),
      });
      return;
    }

    if (sql === 'UPDATE routine_folders SET name = ?, color_token = ?, updated_at = ? WHERE id = ?') {
      const folder = state.routineFolders.find((entry) => entry.id === String(args[3]));
      if (folder) {
        folder.name = String(args[0]);
        folder.color_token = String(args[1]);
      }
      return;
    }

    if (sql.includes('INSERT INTO routines')) {
      state.routines.push({
        id: String(args[0]),
        created_at: String(args[1]),
        name: String(args[11]),
        source: String(args[13]),
        deleted_at: args[3] == null ? null : String(args[3]),
        folder_id: args[10] == null ? null : String(args[10]),
        description: args[12] == null ? null : String(args[12]),
        estimated_minutes: args[14] == null ? null : Number(args[14]),
      });
      return;
    }

    if (sql.includes('UPDATE routines')) {
      const routine = state.routines.find((entry) => entry.id === String(args[5]));
      if (routine) {
        routine.folder_id = args[0] == null ? null : String(args[0]);
        routine.name = String(args[1]);
        routine.description = args[2] == null ? null : String(args[2]);
        routine.estimated_minutes = args[3] == null ? null : Number(args[3]);
        routine.deleted_at = null;
      }
      return;
    }
  });

  return {
    state,
    db: {
      execSync,
      getAllSync,
      getFirstSync,
      runSync,
    },
  };
};

const starterPrograms = [
  {
    name: 'Superior foco A',
    description: 'Seed one',
    source: 'library',
    estimatedMinutes: 45,
    folderName: 'Blocos iniciais',
    colorToken: 'blue',
    exercises: [],
  },
  {
    name: 'Inferior força B',
    description: 'Seed two',
    source: 'library',
    estimatedMinutes: 50,
    folderName: 'Blocos iniciais',
    colorToken: 'blue',
    exercises: [],
  },
];

describe('database routine seed bootstrap', () => {
  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
  });

  const loadDatabaseModule = (
    seed?: Partial<FakeDatabaseState>,
    options: {
      exerciseCatalog?: Array<Record<string, unknown>>;
      failCatalogInsertOnce?: boolean;
    } = {},
  ) => {
    const fake = buildFakeDatabase(seed);
    let createIdCounter = 0;

    if (options.failCatalogInsertOnce) {
      const originalRunSync = fake.db.runSync.getMockImplementation();
      let shouldFail = true;
      fake.db.runSync.mockImplementation((sql: string, ...args: unknown[]) => {
        if (shouldFail && sql.includes('INSERT INTO exercises')) {
          shouldFail = false;
          throw new Error('simulated catalog sync failure');
        }
        return originalRunSync?.(sql, ...args);
      });
    }

    jest.doMock('expo-sqlite', () => ({
      openDatabaseSync: jest.fn(() => fake.db),
    }));

    jest.doMock('@/src/shared/content/library-content', () => ({
      exerciseCatalog: options.exerciseCatalog ?? [],
      workoutLibrary: starterPrograms,
    }));

    jest.doMock('@/src/shared/utils/id', () => ({
      createDeviceId: jest.fn(() => 'device-1'),
      createId: jest.fn(() => {
        createIdCounter += 1;
        return `entity-${createIdCounter}`;
      }),
    }));

    jest.doMock('@/src/shared/utils/date', () => ({
      nowIso: jest.fn(() => '2026-04-21T12:00:00.000Z'),
    }));

    let databaseModule: typeof import('@/src/shared/db/database');
    jest.isolateModules(() => {
      databaseModule = require('@/src/shared/db/database');
    });

    return {
      fake,
      databaseModule: databaseModule!,
    };
  };

  it('does not create starter routines or folders on a fresh local database', () => {
    const { fake, databaseModule } = loadDatabaseModule();

    databaseModule.initializeDatabase();

    expect(fake.state.routines).toEqual([]);
    expect(fake.state.routineFolders).toEqual([]);
    expect(fake.state.users).toHaveLength(1);

    databaseModule.initializeDatabase();

    expect(fake.state.routines).toEqual([]);
    expect(fake.state.routineFolders).toEqual([]);
  });

  it('does not create or seed the removed exercise archive column', () => {
    const { fake, databaseModule } = loadDatabaseModule(undefined, {
      exerciseCatalog: [
        {
          slug: 'supino-reto',
          name: 'Supino reto',
          muscleGroup: 'chest',
          secondaryMuscles: ['triceps'],
          equipment: 'barbell',
          modality: 'strength',
          instructions: 'Mantenha escápulas firmes.',
        },
      ],
    });

    databaseModule.initializeDatabase();

    const createTablesSql = fake.db.execSync.mock.calls.map(([sql]) => String(sql)).join('\n');
    const exerciseTableSql = createTablesSql.slice(
      createTablesSql.indexOf('CREATE TABLE IF NOT EXISTS exercises'),
      createTablesSql.indexOf('CREATE TABLE IF NOT EXISTS routine_folders'),
    );
    const exerciseInsertSql = fake.db.runSync.mock.calls
      .map(([sql]) => String(sql))
      .find((sql) => sql.includes('INSERT INTO exercises'));

    expect(exerciseTableSql).not.toContain('is_archived');
    expect(fake.db.execSync).not.toHaveBeenCalledWith('ALTER TABLE exercises ADD COLUMN is_archived INTEGER NOT NULL DEFAULT 0');
    expect(exerciseInsertSql).toBeTruthy();
    expect(exerciseInsertSql).not.toContain('is_archived');
  });

  it('upgrades published v14 through v15, v16 and v17 before synchronizing the catalog', () => {
    const { fake, databaseModule } = loadDatabaseModule(
      {
        userVersion: 14,
        users: [{ id: 'user-existing' }],
        bodyMeasurementColumns: [
          'id',
          'created_at',
          'updated_at',
          'deleted_at',
          'version',
          'schema_version',
          'remote_id',
          'sync_state',
          'last_exported_at',
          'origin_device_id',
          'user_id',
          'recorded_at',
          'weight_kg',
          'chest_cm',
          'waist_cm',
          'hips_cm',
          'arm_cm',
          'thigh_cm',
          'note',
        ],
      },
      {
        exerciseCatalog: [
          {
            slug: 'supino-reto',
            name: 'Supino reto',
            muscleGroup: 'chest',
            secondaryMuscles: ['triceps'],
            equipment: 'barbell',
            modality: 'strength',
            instructions: 'Mantenha escápulas firmes.',
          },
        ],
      },
    );

    databaseModule.initializeDatabase();

    expect(
      fake.db.execSync.mock.calls
        .map(([sql]) => String(sql))
        .filter((sql) => sql === 'BEGIN IMMEDIATE TRANSACTION' || sql === 'COMMIT' || sql.startsWith('PRAGMA user_version =')),
    ).toEqual([
      'BEGIN IMMEDIATE TRANSACTION',
      'PRAGMA user_version = 15',
      'COMMIT',
      'BEGIN IMMEDIATE TRANSACTION',
      'PRAGMA user_version = 16',
      'COMMIT',
      'BEGIN IMMEDIATE TRANSACTION',
      'PRAGMA user_version = 17',
      'COMMIT',
      'BEGIN IMMEDIATE TRANSACTION',
      'COMMIT',
    ]);
    expect(fake.state.userVersion).toBe(17);
    expect(fake.state.bodyMeasurementColumns).toEqual(expect.arrayContaining(['left_biceps_cm', 'right_biceps_cm']));
    expect(fake.state.bodyMeasurementColumns).not.toContain('arm_cm');
  });

  it('can synchronize the current catalog inside a caller-owned restore transaction', () => {
    const { fake, databaseModule } = loadDatabaseModule(
      { userVersion: 15, users: [{ id: 'user-existing' }] },
      {
        exerciseCatalog: [
          {
            slug: 'single-arm-plate-loaded-row',
            name: 'Remada serrote articulada',
            muscleGroup: 'back',
            secondaryMuscles: ['biceps'],
            equipment: 'machine',
            modality: 'strength',
            instructions: 'Mantenha o tronco estável e controle a alavanca.',
          },
        ],
      },
    );
    fake.db.execSync.mockClear();
    fake.db.runSync.mockClear();

    databaseModule.syncExerciseCatalogWithinTransaction('restore-device');

    expect(fake.db.execSync).not.toHaveBeenCalledWith('BEGIN IMMEDIATE TRANSACTION');
    expect(fake.db.execSync).not.toHaveBeenCalledWith('COMMIT');
    expect(fake.db.execSync).not.toHaveBeenCalledWith('ROLLBACK');
    const catalogInsert = fake.db.runSync.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO exercises'),
    );
    expect(catalogInsert?.[10]).toBe('restore-device');
    expect(catalogInsert?.[11]).toBe('single-arm-plate-loaded-row');
    expect(catalogInsert?.[12]).toBe('Remada serrote articulada');
  });

  it('does not write when asked to materialize a slug outside the bundled catalog allowlist', () => {
    const { fake, databaseModule } = loadDatabaseModule(
      { userVersion: 16, users: [{ id: 'user-existing' }] },
      {
        exerciseCatalog: [
          {
            slug: 'known-standard',
            name: 'Exercício oficial',
            muscleGroup: 'back',
            secondaryMuscles: ['biceps'],
            equipment: 'machine',
            modality: 'strength',
            instructions: 'Instruções oficiais.',
          },
        ],
      },
    );
    fake.db.execSync.mockClear();
    fake.db.getFirstSync.mockClear();
    fake.db.runSync.mockClear();

    expect(
      databaseModule.ensureStandardExerciseWithinTransaction('unknown-standard', 'restore-device'),
    ).toBeNull();
    expect(fake.db.getFirstSync).not.toHaveBeenCalled();
    expect(fake.db.runSync).not.toHaveBeenCalled();
    expect(fake.db.execSync).not.toHaveBeenCalled();
  });

  it('refreshes and reactivates an existing standard from official catalog metadata', () => {
    const { fake, databaseModule } = loadDatabaseModule(
      {
        userVersion: 16,
        users: [{ id: 'user-existing' }],
        exercises: [
          {
            id: 'standard-existing',
            created_at: '2025-01-01T00:00:00.000Z',
            updated_at: '2025-01-01T00:00:00.000Z',
            deleted_at: '2026-01-01T00:00:00.000Z',
            version: 1,
            schema_version: 16,
            remote_id: null,
            sync_state: 'local_only',
            last_exported_at: null,
            origin_device_id: 'old-device',
            slug: 'known-standard',
            name: 'Nome antigo',
            muscle_group: 'chest',
            secondary_muscles_json: '[]',
            equipment: 'barbell',
            modality: 'cardio',
            is_custom: 0,
            instructions: 'Instruções antigas.',
          },
        ],
      },
      {
        exerciseCatalog: [
          {
            slug: 'known-standard',
            name: 'Exercício oficial',
            muscleGroup: 'back',
            secondaryMuscles: ['biceps'],
            equipment: 'machine',
            modality: 'strength',
            instructions: 'Instruções oficiais.',
          },
        ],
      },
    );
    fake.db.execSync.mockClear();
    fake.db.runSync.mockClear();

    expect(
      databaseModule.ensureStandardExerciseWithinTransaction('known-standard', 'restore-device'),
    ).toBe('standard-existing');
    expect(fake.state.exercises[0]).toEqual(
      expect.objectContaining({
        id: 'standard-existing',
        slug: 'known-standard',
        name: 'Exercício oficial',
        muscle_group: 'back',
        secondary_muscles_json: '["biceps"]',
        equipment: 'machine',
        modality: 'strength',
        instructions: 'Instruções oficiais.',
        deleted_at: null,
        updated_at: '2026-04-21T12:00:00.000Z',
        origin_device_id: 'old-device',
      }),
    );
    expect(fake.db.execSync).not.toHaveBeenCalled();
  });

  it('creates a missing allowlisted standard with the normal entity base and returns its id', () => {
    const { fake, databaseModule } = loadDatabaseModule(
      { userVersion: 16, users: [{ id: 'user-existing' }] },
      {
        exerciseCatalog: [
          {
            slug: 'known-standard',
            name: 'Exercício oficial',
            muscleGroup: 'back',
            secondaryMuscles: ['biceps'],
            equipment: 'machine',
            modality: 'strength',
            instructions: 'Instruções oficiais.',
          },
        ],
      },
    );
    fake.db.execSync.mockClear();
    fake.db.runSync.mockClear();

    expect(
      databaseModule.ensureStandardExerciseWithinTransaction('known-standard', 'restore-device'),
    ).toBe('entity-1');
    expect(fake.state.exercises).toEqual([
      expect.objectContaining({
        id: 'entity-1',
        created_at: '2026-04-21T12:00:00.000Z',
        updated_at: '2026-04-21T12:00:00.000Z',
        deleted_at: null,
        version: 1,
        schema_version: 17,
        remote_id: null,
        sync_state: 'local_only',
        last_exported_at: null,
        origin_device_id: 'restore-device',
        slug: 'known-standard',
        name: 'Exercício oficial',
        muscle_group: 'back',
        secondary_muscles_json: '["biceps"]',
        equipment: 'machine',
        modality: 'strength',
        is_custom: 0,
        instructions: 'Instruções oficiais.',
      }),
    ]);
    expect(fake.db.execSync).not.toHaveBeenCalled();
  });

  it('retries catalog synchronization after a failed initialization without rerunning v15', () => {
    const { fake, databaseModule } = loadDatabaseModule(
      { userVersion: 14, users: [{ id: 'user-existing' }] },
      {
        failCatalogInsertOnce: true,
        exerciseCatalog: [
          {
            slug: 'supino-reto',
            name: 'Supino reto',
            muscleGroup: 'chest',
            secondaryMuscles: ['triceps'],
            equipment: 'barbell',
            modality: 'strength',
            instructions: 'Mantenha escápulas firmes.',
          },
        ],
      },
    );

    expect(() => databaseModule.initializeDatabase()).toThrow('simulated catalog sync failure');
    expect(fake.state.userVersion).toBe(17);
    expect(fake.db.execSync).toHaveBeenCalledWith('ROLLBACK');

    expect(() => databaseModule.initializeDatabase()).not.toThrow();
    expect(
      fake.db.execSync.mock.calls.filter(([sql]) => String(sql) === 'PRAGMA user_version = 15'),
    ).toHaveLength(1);
    expect(
      fake.db.runSync.mock.calls.filter(([sql]) => String(sql).includes('INSERT INTO exercises')),
    ).toHaveLength(2);
  });

  it('removes the legacy exercise archive column during schema migration', () => {
    const { fake, databaseModule } = loadDatabaseModule({
      userVersion: 11,
      exerciseColumns: [
        'id',
        'created_at',
        'updated_at',
        'deleted_at',
        'version',
        'schema_version',
        'remote_id',
        'sync_state',
        'last_exported_at',
        'origin_device_id',
        'slug',
        'name',
        'muscle_group',
        'secondary_muscles_json',
        'equipment',
        'modality',
        'is_custom',
        'is_archived',
        'instructions',
      ],
    });

    databaseModule.initializeDatabase();

    expect(fake.state.userVersion).toBe(17);
    expect(fake.state.exerciseColumns).not.toContain('is_archived');
    expect(fake.db.execSync).toHaveBeenCalledWith(expect.stringContaining('CREATE TABLE exercises_v12'));
    expect(fake.db.execSync).toHaveBeenCalledWith('DROP TABLE exercises');
    expect(fake.db.execSync).toHaveBeenCalledWith('ALTER TABLE exercises_v12 RENAME TO exercises');
    expect(fake.db.execSync).toHaveBeenCalledWith('ALTER TABLE routine_exercises ADD COLUMN set_type_sequence_json TEXT');
  });

  it('adds the conservative seconds rest timer display preference during schema migration', () => {
    const { fake, databaseModule } = loadDatabaseModule({
      userVersion: 12,
    });

    databaseModule.initializeDatabase();

    expect(fake.state.userVersion).toBe(17);
    expect(fake.db.execSync).toHaveBeenCalledWith(
      "ALTER TABLE user_preferences ADD COLUMN rest_timer_display_format TEXT NOT NULL DEFAULT 'seconds'",
    );
    expect(fake.db.execSync).toHaveBeenCalledWith('ALTER TABLE routine_exercises ADD COLUMN set_type_sequence_json TEXT');
    expect(fake.db.getFirstSync).toHaveBeenCalledWith(
      'SELECT id FROM exercises WHERE slug = ? AND is_custom = 0 LIMIT 1',
      'v-up-hold',
    );
  });

  it('preserves visible library routines from existing installs during normal updates', () => {
    const { fake, databaseModule } = loadDatabaseModule({
      userVersion: 4,
      routines: [
        {
          id: 'routine-existing',
          name: 'Superior foco A',
          source: 'library',
          created_at: '2026-04-01T09:00:00.000Z',
          deleted_at: null,
        },
      ],
    });

    databaseModule.initializeDatabase();

    expect(fake.state.routines).toHaveLength(1);
    expect(fake.state.routines[0]?.id).toBe('routine-existing');
  });

  it('does not resurrect deleted starter routines on existing installs', () => {
    const { fake, databaseModule } = loadDatabaseModule({
      userVersion: 4,
      routines: [
        {
          id: 'routine-deleted',
          name: 'Inferior força B',
          source: 'library',
          created_at: '2026-04-01T09:00:00.000Z',
          deleted_at: '2026-04-10T09:00:00.000Z',
        },
      ],
    });

    databaseModule.initializeDatabase();

    expect(fake.state.routines).toHaveLength(1);
    expect(fake.state.routines[0]?.deleted_at).toBe('2026-04-10T09:00:00.000Z');
  });

  it('does not recreate starter routines after an explicit reset of the local database', () => {
    const { fake, databaseModule } = loadDatabaseModule({
      meta: new Map([['starter_library_seed_v1_completed', '2026-04-01T10:00:00.000Z']]),
      routines: [
        {
          id: 'routine-old',
          name: 'Superior foco A',
          source: 'library',
          created_at: '2026-04-01T09:00:00.000Z',
          deleted_at: '2026-04-05T09:00:00.000Z',
        },
      ],
    });

    databaseModule.resetSeededDatabase();

    expect(fake.state.routines).toEqual([]);
    expect(fake.state.routineFolders).toEqual([]);
    expect(fake.state.users).toHaveLength(1);
  });
});
