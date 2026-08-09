import {
  buildCustomExerciseSlug,
  canonicalExerciseSlug,
  canonicalizeExerciseBackupTables,
  LEGACY_EXERCISE_SLUG_MAP,
  migrateLegacyExerciseCatalog,
} from '@/src/modules/exercises/catalog-migration';

const mandatoryReplacements = {
  'v-up-hold': 'v-up',
  'dumbbell-fly-2': 'dumbbell-fly',
  'ez-bar-curl-2': 'ez-bar-curl',
  'machine-high-row': 'machine-row',
  'plate-loaded-high-row': 'plate-loaded-row',
  'underhand-plate-loaded-high-row': 'underhand-plate-loaded-row',
} as const;

const replacementCases = Object.entries(mandatoryReplacements);
const migratedAt = '2026-08-09T12:00:00.000Z';

const buildDatabase = ({
  standardRows = {},
  customRows = [],
  aggregate = null,
  remainingReferenceCount = 0,
}: {
  standardRows?: Record<string, { id: string }>;
  customRows?: Array<{ id: string; slug: string }>;
  aggregate?: Record<string, number> | null;
  remainingReferenceCount?: number;
} = {}) => ({
  execSync: jest.fn(),
  getAllSync: jest.fn((sql: string) => {
    if (sql.includes('FROM exercises') && sql.includes('is_custom = 1')) {
      return customRows;
    }
    if (sql === 'PRAGMA foreign_key_check') {
      return [];
    }
    return [];
  }),
  getFirstSync: jest.fn((sql: string, ...params: unknown[]) => {
    if (sql.includes('SELECT id FROM exercises') && sql.includes('is_custom = 0')) {
      return standardRows[String(params[0])] ?? null;
    }
    if (sql.includes('SELECT origin_device_id FROM exercises')) {
      return { origin_device_id: 'device-1' };
    }
    if (sql.includes('COUNT(DISTINCT w.id) AS workouts_count')) {
      return aggregate;
    }
    if (sql.includes('SELECT COUNT(*) AS count')) {
      return { count: remainingReferenceCount };
    }
    return null;
  }),
  runSync: jest.fn(),
});

describe('exercise catalog migration', () => {
  it('defines the standard replacements and the stable custom slug namespace', () => {
    expect(LEGACY_EXERCISE_SLUG_MAP).toEqual(mandatoryReplacements);

    replacementCases.forEach(([legacySlug, canonicalSlug]) => {
      expect(canonicalExerciseSlug(legacySlug)).toBe(canonicalSlug);
    });
    expect(canonicalExerciseSlug('bench-press')).toBe('bench-press');
    expect(buildCustomExerciseSlug('0198f52e-1f0a-7000-a000-000000000001')).toBe(
      'custom-0198f52e-1f0a-7000-a000-000000000001',
    );
    expect(() => buildCustomExerciseSlug('   ')).toThrow('exercise id');
  });

  it.each(replacementCases)(
    'renames the standard %s row in place when %s does not exist',
    (legacySlug, canonicalSlug) => {
      const database = buildDatabase({
        standardRows: { [legacySlug]: { id: `old-${legacySlug}` } },
      });

      const result = migrateLegacyExerciseCatalog(database, migratedAt);

      expect(database.getFirstSync).toHaveBeenCalledWith(
        expect.stringContaining('is_custom = 0'),
        legacySlug,
      );
      expect(database.runSync).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE exercises'),
        canonicalSlug,
        migratedAt,
        `old-${legacySlug}`,
      );
      expect(database.execSync.mock.calls).toEqual([
        ['BEGIN IMMEDIATE TRANSACTION'],
        ['PRAGMA user_version = 15'],
        ['COMMIT'],
      ]);
      expect(result).toEqual({
        customSlugsNormalized: 0,
        renamed: 1,
        merged: 0,
        snapshotsRebuilt: 0,
      });
    },
  );

  it.each(replacementCases)(
    'merges standard %s into %s and recomputes the derived snapshot',
    (legacySlug, canonicalSlug) => {
      const database = buildDatabase({
        standardRows: {
          [legacySlug]: { id: `old-${legacySlug}` },
          [canonicalSlug]: { id: `new-${canonicalSlug}` },
        },
        aggregate: {
          workouts_count: 2,
          sets_count: 5,
          total_volume: 2500,
          total_reps: 44,
          best_weight: 80,
          best_estimated_1rm: 96,
        },
      });

      const result = migrateLegacyExerciseCatalog(database, migratedAt);

      for (const tableName of ['routine_exercises', 'workout_exercises', 'pr_records']) {
        expect(database.runSync).toHaveBeenCalledWith(
          expect.stringContaining(`UPDATE ${tableName}`),
          `new-${canonicalSlug}`,
          migratedAt,
          `old-${legacySlug}`,
        );
      }
      expect(database.runSync).toHaveBeenCalledWith(
        expect.stringContaining('DELETE FROM exercise_history_snapshots'),
        `new-${canonicalSlug}`,
        `old-${legacySlug}`,
      );
      expect(database.runSync).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO exercise_history_snapshots'),
        expect.stringContaining(`new-${canonicalSlug}`),
        migratedAt,
        migratedAt,
        'device-1',
        `new-${canonicalSlug}`,
        2,
        5,
        2500,
        44,
        80,
        96,
      );
      expect(database.runSync).toHaveBeenCalledWith(
        'DELETE FROM exercises WHERE id = ? AND is_custom = 0',
        `old-${legacySlug}`,
      );
      expect(
        database.runSync.mock.calls.some(([sql]) => String(sql).includes('UPDATE set_entries')),
      ).toBe(false);
      expect(result).toEqual({
        customSlugsNormalized: 0,
        renamed: 0,
        merged: 1,
        snapshotsRebuilt: 1,
      });
    },
  );

  it('normalizes every custom row first, including rows that use retired standard slugs', () => {
    const database = buildDatabase({
      customRows: [
        { id: 'custom-active', slug: 'machine-high-row' },
        { id: 'custom-deleted', slug: 'custom-custom-deleted' },
      ],
    });

    const result = migrateLegacyExerciseCatalog(database, migratedAt);

    expect(database.runSync).toHaveBeenCalledWith(
      'UPDATE exercises SET slug = ?, updated_at = ? WHERE id = ? AND is_custom = 1',
      '__frog_v15_custom__custom-active',
      migratedAt,
      'custom-active',
    );
    expect(database.runSync).toHaveBeenCalledWith(
      'UPDATE exercises SET slug = ?, updated_at = ? WHERE id = ? AND is_custom = 1',
      'custom-custom-active',
      migratedAt,
      'custom-active',
    );
    expect(database.runSync).toHaveBeenCalledWith(
      'UPDATE exercises SET slug = ?, updated_at = ? WHERE id = ? AND is_custom = 1',
      'custom-custom-deleted',
      migratedAt,
      'custom-deleted',
    );
    expect(database.getFirstSync).toHaveBeenCalledWith(
      expect.stringContaining('is_custom = 0'),
      'machine-high-row',
    );
    expect(result.customSlugsNormalized).toBe(1);
    expect(result.renamed).toBe(0);
    expect(result.merged).toBe(0);
  });

  it('rolls back the complete v15 migration when any write fails', () => {
    const database = buildDatabase({
      standardRows: { 'v-up-hold': { id: 'legacy-v-up' } },
    });
    database.runSync.mockImplementation((sql: string) => {
      if (sql.includes('UPDATE exercises')) {
        throw new Error('simulated write failure');
      }
    });

    expect(() => migrateLegacyExerciseCatalog(database, migratedAt)).toThrow(
      'simulated write failure',
    );
    expect(database.execSync).toHaveBeenCalledWith('BEGIN IMMEDIATE TRANSACTION');
    expect(database.execSync).toHaveBeenCalledWith('ROLLBACK');
    expect(database.execSync).not.toHaveBeenCalledWith('PRAGMA user_version = 15');
    expect(database.execSync).not.toHaveBeenCalledWith('COMMIT');
  });

  it('rolls back instead of deleting a legacy row when a reference remains', () => {
    const database = buildDatabase({
      standardRows: {
        'machine-high-row': { id: 'legacy-machine-high-row' },
        'machine-row': { id: 'canonical-machine-row' },
      },
      remainingReferenceCount: 1,
    });

    expect(() => migrateLegacyExerciseCatalog(database, migratedAt)).toThrow(
      'legacy exercise references',
    );
    expect(database.execSync).toHaveBeenCalledWith('ROLLBACK');
    expect(database.runSync).not.toHaveBeenCalledWith(
      'DELETE FROM exercises WHERE id = ? AND is_custom = 0',
      'legacy-machine-high-row',
    );
  });

  it('canonicalizes only explicit standard backup rows and preserves custom references and sets', () => {
    const tables = canonicalizeExerciseBackupTables({
      exercises: [
        { id: 'standard-old', slug: 'machine-high-row', name: 'Legado', is_custom: 0 },
        { id: 'standard-new', slug: 'machine-row', name: 'Canônico', is_custom: 0 },
        { id: 'custom-old-slug', slug: 'machine-high-row-custom', name: 'Meu exercício', is_custom: 1 },
        { id: 'ambiguous', slug: 'v-up-hold', name: 'Importado sem origem' },
      ],
      workout_exercises: [
        { id: 'we-standard', exercise_id: 'standard-old' },
        { id: 'we-custom', exercise_id: 'custom-old-slug' },
        { id: 'we-ambiguous', exercise_id: 'ambiguous' },
      ],
      routine_exercises: [{ id: 're-standard', exercise_id: 'standard-old' }],
      pr_records: [{ id: 'pr-standard', exercise_id: 'standard-old', value: 100 }],
      exercise_history_snapshots: [{ id: 'snapshot-standard', exercise_id: 'standard-old' }],
      set_entries: [{ id: 'set-1', workout_exercise_id: 'we-standard', weight_kg: 80, reps: 10 }],
    });

    expect(tables.exercises).toEqual([
      expect.objectContaining({ id: 'standard-new', slug: 'machine-row', is_custom: 0 }),
      expect.objectContaining({
        id: 'custom-old-slug',
        slug: 'custom-custom-old-slug',
        is_custom: 1,
      }),
      expect.objectContaining({ id: 'ambiguous', slug: 'custom-ambiguous', is_custom: 1 }),
    ]);
    expect(tables.workout_exercises).toEqual([
      expect.objectContaining({ exercise_id: 'standard-new' }),
      expect.objectContaining({ exercise_id: 'custom-old-slug' }),
      expect.objectContaining({ exercise_id: 'ambiguous' }),
    ]);
    expect(tables.routine_exercises?.[0]?.exercise_id).toBe('standard-new');
    expect(tables.pr_records?.[0]?.exercise_id).toBe('standard-new');
    expect(tables.exercise_history_snapshots?.[0]?.exercise_id).toBe('standard-new');
    expect(tables.set_entries).toEqual([
      { id: 'set-1', workout_exercise_id: 'we-standard', weight_kg: 80, reps: 10 },
    ]);
  });

  it('preserves the standard exercise id when an old backup has no canonical duplicate', () => {
    const tables = canonicalizeExerciseBackupTables({
      exercises: [{ id: 'standard-old', slug: 'v-up-hold', is_custom: 0 }],
      workout_exercises: [{ id: 'we-1', exercise_id: 'standard-old' }],
    });

    expect(tables.exercises).toEqual([
      expect.objectContaining({ id: 'standard-old', slug: 'v-up', is_custom: 0 }),
    ]);
    expect(tables.workout_exercises).toEqual([
      expect.objectContaining({ exercise_id: 'standard-old' }),
    ]);
  });
});
