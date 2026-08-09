export const LEGACY_EXERCISE_SLUG_MAP = {
  'v-up-hold': 'v-up',
  'dumbbell-fly-2': 'dumbbell-fly',
  'ez-bar-curl-2': 'ez-bar-curl',
  'machine-high-row': 'machine-row',
  'plate-loaded-high-row': 'plate-loaded-row',
  'underhand-plate-loaded-high-row': 'underhand-plate-loaded-row',
} as const;

export const CUSTOM_EXERCISE_SLUG_PREFIX = 'custom-';

export const buildCustomExerciseSlug = (exerciseId: string) => {
  const normalizedId = exerciseId.trim();
  if (!normalizedId) {
    throw new Error('A custom exercise id is required.');
  }

  return `${CUSTOM_EXERCISE_SLUG_PREFIX}${normalizedId}`;
};

export const canonicalExerciseSlug = (slug: string) =>
  LEGACY_EXERCISE_SLUG_MAP[slug as keyof typeof LEGACY_EXERCISE_SLUG_MAP] ?? slug;

export const isLegacyExerciseSlug = (
  slug: string,
): slug is keyof typeof LEGACY_EXERCISE_SLUG_MAP => slug in LEGACY_EXERCISE_SLUG_MAP;

type BackupTables = Record<string, Record<string, unknown>[] | undefined>;

const isExplicitStandardExercise = (value: unknown) => value === 0 || value === '0';

export const canonicalizeExerciseBackupTables = <T extends BackupTables>(tables: T): T => {
  const exercises = tables.exercises ?? [];
  const preparedExercises = exercises.map((row) => {
    const id = String(row.id ?? '').trim();
    if (!id) {
      throw new Error('Exercise backup row is missing an id.');
    }

    const originalSlug = String(row.slug ?? '').trim();
    const isStandard = isExplicitStandardExercise(row.is_custom);
    const normalizedSlug = isStandard
      ? canonicalExerciseSlug(originalSlug)
      : buildCustomExerciseSlug(id);

    return {
      id,
      originalSlug,
      normalizedSlug,
      isStandard,
      row: {
        ...row,
        slug: normalizedSlug,
        is_custom: isStandard ? 0 : 1,
      },
    };
  });

  const canonicalStandardBySlug = new Map<string, (typeof preparedExercises)[number]>();
  preparedExercises.forEach((entry) => {
    if (!entry.isStandard) {
      return;
    }

    const current = canonicalStandardBySlug.get(entry.normalizedSlug);
    if (!current || entry.originalSlug === entry.normalizedSlug) {
      canonicalStandardBySlug.set(entry.normalizedSlug, entry);
    }
  });

  const exerciseIdResolution = new Map<string, string>();
  preparedExercises.forEach((entry) => {
    if (!entry.isStandard) {
      exerciseIdResolution.set(entry.id, entry.id);
      return;
    }

    const canonical = canonicalStandardBySlug.get(entry.normalizedSlug);
    exerciseIdResolution.set(entry.id, canonical?.id ?? entry.id);
  });

  const canonicalRows = preparedExercises
    .filter((entry) => exerciseIdResolution.get(entry.id) === entry.id)
    .map((entry) => entry.row);
  const remapRows = (rows: Record<string, unknown>[] | undefined) =>
    (rows ?? []).map((row) => ({
      ...row,
      exercise_id: exerciseIdResolution.get(String(row.exercise_id ?? '')) ?? row.exercise_id,
    }));

  return {
    ...tables,
    exercises: canonicalRows,
    workout_exercises: remapRows(tables.workout_exercises),
    routine_exercises: remapRows(tables.routine_exercises),
    pr_records: remapRows(tables.pr_records),
    exercise_history_snapshots: tables.exercise_history_snapshots
      ? remapRows(tables.exercise_history_snapshots)
      : undefined,
  };
};

type SqlValue = string | number | null;

type ExerciseCatalogMigrationDatabase = {
  execSync: (sql: string) => unknown;
  getAllSync: (sql: string, ...params: SqlValue[]) => Record<string, unknown>[];
  getFirstSync: (sql: string, ...params: SqlValue[]) => Record<string, unknown> | null;
  runSync: (sql: string, ...params: SqlValue[]) => unknown;
};

type SnapshotAggregate = {
  workouts_count: number;
  sets_count: number;
  total_volume: number;
  total_reps: number;
  best_weight: number;
  best_estimated_1rm: number;
};

const normalizeCustomExerciseSlugs = (
  database: ExerciseCatalogMigrationDatabase,
  migratedAt: string,
) => {
  const customExercises = database.getAllSync(
    'SELECT id, slug FROM exercises WHERE is_custom = 1 ORDER BY id ASC',
  ) as { id: string; slug: string }[];
  const normalizedCount = customExercises.filter(
    (exercise) => exercise.slug !== buildCustomExerciseSlug(exercise.id),
  ).length;

  customExercises.forEach((exercise) => {
    database.runSync(
      'UPDATE exercises SET slug = ?, updated_at = ? WHERE id = ? AND is_custom = 1',
      `__frog_v15_custom__${exercise.id}`,
      migratedAt,
      exercise.id,
    );
  });

  customExercises.forEach((exercise) => {
    database.runSync(
      'UPDATE exercises SET slug = ?, updated_at = ? WHERE id = ? AND is_custom = 1',
      buildCustomExerciseSlug(exercise.id),
      migratedAt,
      exercise.id,
    );
  });

  return normalizedCount;
};

const rebuildCanonicalExerciseSnapshot = (
  database: ExerciseCatalogMigrationDatabase,
  canonicalExerciseId: string,
  legacyExerciseId: string,
  migratedAt: string,
) => {
  database.runSync(
    'DELETE FROM exercise_history_snapshots WHERE exercise_id IN (?, ?)',
    canonicalExerciseId,
    legacyExerciseId,
  );

  const aggregate = database.getFirstSync(
    `
      SELECT
        COUNT(DISTINCT w.id) AS workouts_count,
        COUNT(se.id) AS sets_count,
        COALESCE(SUM(CASE WHEN se.weight_kg IS NOT NULL AND se.reps IS NOT NULL THEN se.weight_kg * se.reps ELSE 0 END), 0) AS total_volume,
        COALESCE(SUM(se.reps), 0) AS total_reps,
        COALESCE(MAX(se.weight_kg), 0) AS best_weight,
        COALESCE(MAX(CASE
          WHEN se.weight_kg IS NOT NULL AND se.reps IS NOT NULL THEN se.weight_kg * (1 + se.reps / 30.0)
          ELSE 0
        END), 0) AS best_estimated_1rm
      FROM workout_exercises we
      JOIN workouts w ON w.id = we.workout_id
      JOIN set_entries se ON se.workout_exercise_id = we.id AND se.deleted_at IS NULL AND se.is_completed = 1
      WHERE we.exercise_id = ?
        AND we.deleted_at IS NULL
        AND w.deleted_at IS NULL
        AND w.status = 'completed'
      GROUP BY we.exercise_id
    `,
    canonicalExerciseId,
  ) as SnapshotAggregate | null;

  if (!aggregate || Number(aggregate.sets_count) <= 0) {
    return false;
  }

  const canonicalExercise = database.getFirstSync(
    'SELECT origin_device_id FROM exercises WHERE id = ? AND is_custom = 0 LIMIT 1',
    canonicalExerciseId,
  ) as { origin_device_id: string } | null;
  if (!canonicalExercise?.origin_device_id) {
    throw new Error(`Canonical exercise ${canonicalExerciseId} was not found while rebuilding snapshots.`);
  }

  database.runSync(
    `
      INSERT INTO exercise_history_snapshots (
        id, created_at, updated_at, deleted_at, version, schema_version, remote_id, sync_state, last_exported_at, origin_device_id,
        exercise_id, period_key, workouts_count, sets_count, total_volume, total_reps, best_weight, best_estimated_1rm
      ) VALUES (?, ?, ?, NULL, 1, 15, NULL, 'local_only', NULL, ?, ?, 'all_time', ?, ?, ?, ?, ?, ?)
    `,
    `v15-history-${canonicalExerciseId}`,
    migratedAt,
    migratedAt,
    canonicalExercise.origin_device_id,
    canonicalExerciseId,
    Number(aggregate.workouts_count),
    Number(aggregate.sets_count),
    Number(aggregate.total_volume),
    Number(aggregate.total_reps),
    Number(aggregate.best_weight),
    Number(aggregate.best_estimated_1rm),
  );

  return true;
};

const assertNoLegacyExerciseReferences = (
  database: ExerciseCatalogMigrationDatabase,
  legacyExerciseId: string,
) => {
  for (const tableName of [
    'routine_exercises',
    'workout_exercises',
    'pr_records',
    'exercise_history_snapshots',
  ]) {
    const row = database.getFirstSync(
      `SELECT COUNT(*) AS count FROM ${tableName} WHERE exercise_id = ?`,
      legacyExerciseId,
    ) as { count: number } | null;
    if (Number(row?.count ?? 0) > 0) {
      throw new Error(`Found legacy exercise references in ${tableName}.`);
    }
  }
};

const applyLegacyStandardExerciseMappings = (
  database: ExerciseCatalogMigrationDatabase,
  migratedAt: string,
) => {
  let renamed = 0;
  let merged = 0;
  let snapshotsRebuilt = 0;

  Object.entries(LEGACY_EXERCISE_SLUG_MAP).forEach(([legacySlug, canonicalSlug]) => {
    const legacy = database.getFirstSync(
      'SELECT id FROM exercises WHERE slug = ? AND is_custom = 0 LIMIT 1',
      legacySlug,
    ) as { id: string } | null;
    if (!legacy) {
      return;
    }

    const canonical = database.getFirstSync(
      'SELECT id FROM exercises WHERE slug = ? AND is_custom = 0 LIMIT 1',
      canonicalSlug,
    ) as { id: string } | null;
    if (!canonical) {
      database.runSync(
        'UPDATE exercises SET slug = ?, updated_at = ? WHERE id = ? AND is_custom = 0',
        canonicalSlug,
        migratedAt,
        legacy.id,
      );
      renamed += 1;
      return;
    }

    for (const tableName of ['routine_exercises', 'workout_exercises', 'pr_records']) {
      database.runSync(
        `UPDATE ${tableName} SET exercise_id = ?, updated_at = ? WHERE exercise_id = ?`,
        canonical.id,
        migratedAt,
        legacy.id,
      );
    }

    if (rebuildCanonicalExerciseSnapshot(database, canonical.id, legacy.id, migratedAt)) {
      snapshotsRebuilt += 1;
    }
    assertNoLegacyExerciseReferences(database, legacy.id);
    database.runSync('DELETE FROM exercises WHERE id = ? AND is_custom = 0', legacy.id);
    merged += 1;
  });

  return { renamed, merged, snapshotsRebuilt };
};

export const migrateLegacyExerciseCatalog = (
  database: ExerciseCatalogMigrationDatabase,
  migratedAt: string,
) => {
  database.execSync('BEGIN IMMEDIATE TRANSACTION');

  try {
    const customSlugsNormalized = normalizeCustomExerciseSlugs(database, migratedAt);
    const standardResult = applyLegacyStandardExerciseMappings(database, migratedAt);
    const foreignKeyViolations = database.getAllSync('PRAGMA foreign_key_check');
    if (foreignKeyViolations.length > 0) {
      throw new Error('Exercise catalog migration produced foreign key violations.');
    }

    database.execSync('PRAGMA user_version = 15');
    database.execSync('COMMIT');
    return { customSlugsNormalized, ...standardResult };
  } catch (error) {
    try {
      database.execSync('ROLLBACK');
    } catch {
      // Preserve the migration error if SQLite also rejects rollback.
    }
    throw error;
  }
};
