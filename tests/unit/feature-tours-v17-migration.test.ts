import {
  FEATURE_TOUR_STATE_DEFAULT_JSON,
  migrateFeatureToursToV17,
} from '@/src/shared/db/feature-tours-v17';

const createDatabase = ({ hasColumn = false, fail = false } = {}) => {
  const execSync = jest.fn((sql: string) => {
    if (fail && sql.includes('ALTER TABLE')) {
      throw new Error('simulated migration failure');
    }
  });
  const getAllSync = jest.fn((sql: string) => {
    if (sql === 'PRAGMA table_info(user_preferences)') {
      return hasColumn ? [{ name: 'feature_tour_state_json' }] : [{ name: 'id' }];
    }
    return [];
  });

  return { execSync, getAllSync };
};

describe('feature tours v17 migration', () => {
  it('adds a rollout-pending state for every existing user', () => {
    const database = createDatabase();

    migrateFeatureToursToV17(database);

    const executedSql = database.execSync.mock.calls.map(([sql]) => String(sql));
    expect(executedSql).toEqual([
      'BEGIN IMMEDIATE TRANSACTION',
      expect.stringContaining('ADD COLUMN feature_tour_state_json'),
      expect.stringContaining('UPDATE user_preferences'),
      'PRAGMA user_version = 17',
      'COMMIT',
    ]);
    expect(executedSql[1]).toContain(FEATURE_TOUR_STATE_DEFAULT_JSON);
  });

  it('is idempotent when the column already exists', () => {
    const database = createDatabase({ hasColumn: true });

    migrateFeatureToursToV17(database);

    expect(database.execSync.mock.calls.map(([sql]) => String(sql))).toEqual([
      'BEGIN IMMEDIATE TRANSACTION',
      expect.stringContaining('UPDATE user_preferences'),
      'PRAGMA user_version = 17',
      'COMMIT',
    ]);
  });

  it('rolls back when the migration cannot add the column', () => {
    const database = createDatabase({ fail: true });

    expect(() => migrateFeatureToursToV17(database)).toThrow('simulated migration failure');
    expect(database.execSync).toHaveBeenCalledWith('ROLLBACK');
    expect(database.execSync).not.toHaveBeenCalledWith('COMMIT');
  });
});
