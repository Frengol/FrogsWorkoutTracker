import { migrateBodyMeasurementsToV16 } from '@/src/shared/db/body-measurements-v16';

const baseColumns = [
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
  'thigh_cm',
  'note',
];

const createDatabase = ({
  columns,
  failCopy = false,
  foreignKeyViolations = [],
}: {
  columns: string[];
  failCopy?: boolean;
  foreignKeyViolations?: Record<string, unknown>[];
}) => {
  const execSync = jest.fn((sql: string) => {
    if (failCopy && sql.includes('INSERT INTO body_measurements_v16')) {
      throw new Error('simulated copy failure');
    }
  });
  const getAllSync = jest.fn((sql: string) => {
    if (sql === 'PRAGMA table_info(body_measurements)') {
      return columns.map((name) => ({ name }));
    }
    if (sql === 'PRAGMA foreign_key_check') {
      return foreignKeyViolations;
    }
    return [];
  });

  return { execSync, getAllSync };
};

describe('body measurements v16 migration', () => {
  it('rebuilds a v15 table and preserves the legacy arm as right biceps', () => {
    const database = createDatabase({ columns: [...baseColumns, 'arm_cm'] });

    migrateBodyMeasurementsToV16(database);

    const executedSql = database.execSync.mock.calls.map(([sql]) => String(sql));
    const copySql = executedSql.find((sql) => sql.includes('INSERT INTO body_measurements_v16')) ?? '';

    expect(executedSql[0]).toBe('BEGIN IMMEDIATE TRANSACTION');
    expect(executedSql).toEqual(expect.arrayContaining([
      expect.stringContaining('CREATE TABLE body_measurements_v16'),
      'DROP TABLE body_measurements',
      'ALTER TABLE body_measurements_v16 RENAME TO body_measurements',
      'CREATE INDEX IF NOT EXISTS idx_body_measurements_recorded_at ON body_measurements(recorded_at)',
      'PRAGMA user_version = 16',
      'COMMIT',
    ]));
    expect(copySql).toContain('arm_cm AS right_biceps_cm');
    expect(copySql).toContain('NULL AS left_biceps_cm');
    expect(copySql).toContain('weight_kg');
    expect(copySql).toContain('thigh_cm');
    expect(copySql).toContain('note');
    expect(database.getAllSync).toHaveBeenCalledWith('PRAGMA foreign_key_check');
  });

  it('accepts an already canonical fresh table without rebuilding it', () => {
    const database = createDatabase({
      columns: [...baseColumns, 'left_biceps_cm', 'right_biceps_cm'],
    });

    migrateBodyMeasurementsToV16(database);

    const executedSql = database.execSync.mock.calls.map(([sql]) => String(sql));
    expect(executedSql).toEqual([
      'BEGIN IMMEDIATE TRANSACTION',
      'PRAGMA user_version = 16',
      'COMMIT',
    ]);
  });

  it('prefers an existing canonical right value in a partially prepared table', () => {
    const database = createDatabase({
      columns: [...baseColumns, 'arm_cm', 'left_biceps_cm', 'right_biceps_cm'],
    });

    migrateBodyMeasurementsToV16(database);

    const copySql = database.execSync.mock.calls
      .map(([sql]) => String(sql))
      .find((sql) => sql.includes('INSERT INTO body_measurements_v16')) ?? '';
    expect(copySql).toContain('COALESCE(right_biceps_cm, arm_cm) AS right_biceps_cm');
    expect(copySql).toContain('left_biceps_cm');
  });

  it('rolls back the whole v16 migration when copying fails', () => {
    const database = createDatabase({ columns: [...baseColumns, 'arm_cm'], failCopy: true });

    expect(() => migrateBodyMeasurementsToV16(database)).toThrow('simulated copy failure');

    expect(database.execSync).toHaveBeenCalledWith('ROLLBACK');
    expect(database.execSync).not.toHaveBeenCalledWith('PRAGMA user_version = 16');
    expect(database.execSync).not.toHaveBeenCalledWith('COMMIT');
  });

  it('rolls back when the rebuilt schema has foreign key violations', () => {
    const database = createDatabase({
      columns: [...baseColumns, 'arm_cm'],
      foreignKeyViolations: [{ table: 'body_measurements' }],
    });

    expect(() => migrateBodyMeasurementsToV16(database)).toThrow(
      'Body measurement migration produced foreign key violations.',
    );
    expect(database.execSync).toHaveBeenCalledWith('ROLLBACK');
    expect(database.execSync).not.toHaveBeenCalledWith('COMMIT');
  });
});
