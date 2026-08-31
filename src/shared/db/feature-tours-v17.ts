export const FEATURE_TOUR_STATE_DEFAULT_JSON = JSON.stringify({
  version: 1,
  completedTours: [],
  disabled: false,
  restAlertSetupVersion: 0,
});

type FeatureTourMigrationDatabase = {
  execSync: (sql: string) => void;
  getAllSync: (sql: string) => unknown[];
};

const hasFeatureTourColumn = (database: FeatureTourMigrationDatabase) =>
  database
    .getAllSync('PRAGMA table_info(user_preferences)')
    .some((column) =>
      Boolean(
        column &&
        typeof column === 'object' &&
        'name' in column &&
        column.name === 'feature_tour_state_json',
      ),
    );

export const migrateFeatureToursToV17 = (database: FeatureTourMigrationDatabase) => {
  database.execSync('BEGIN IMMEDIATE TRANSACTION');

  try {
    if (!hasFeatureTourColumn(database)) {
      database.execSync(
        `ALTER TABLE user_preferences ADD COLUMN feature_tour_state_json TEXT NOT NULL DEFAULT '${FEATURE_TOUR_STATE_DEFAULT_JSON}'`,
      );
    }

    database.execSync(
      `UPDATE user_preferences
       SET feature_tour_state_json = '${FEATURE_TOUR_STATE_DEFAULT_JSON}'
       WHERE feature_tour_state_json IS NULL OR TRIM(feature_tour_state_json) = ''`,
    );
    database.execSync('PRAGMA user_version = 17');
    database.execSync('COMMIT');
  } catch (error) {
    database.execSync('ROLLBACK');
    throw error;
  }
};
