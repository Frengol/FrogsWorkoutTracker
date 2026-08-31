export const BODY_MEASUREMENTS_V16_COLUMNS_SQL = `
  id TEXT PRIMARY KEY NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  version INTEGER NOT NULL,
  schema_version INTEGER NOT NULL,
  remote_id TEXT,
  sync_state TEXT NOT NULL,
  last_exported_at TEXT,
  origin_device_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  weight_kg REAL,
  chest_cm REAL,
  waist_cm REAL,
  hips_cm REAL,
  left_biceps_cm REAL,
  right_biceps_cm REAL,
  thigh_cm REAL,
  note TEXT
`;

type BodyMeasurementsMigrationDatabase = {
  execSync: (sql: string) => unknown;
  getAllSync: (sql: string) => Record<string, unknown>[];
};

const getBodyMeasurementColumns = (database: BodyMeasurementsMigrationDatabase) =>
  new Set(
    database
      .getAllSync('PRAGMA table_info(body_measurements)')
      .map((column) => String(column.name)),
  );

const getRightBicepsSource = (columns: Set<string>) => {
  if (columns.has('right_biceps_cm') && columns.has('arm_cm')) {
    return 'COALESCE(right_biceps_cm, arm_cm)';
  }
  if (columns.has('right_biceps_cm')) {
    return 'right_biceps_cm';
  }
  if (columns.has('arm_cm')) {
    return 'arm_cm';
  }
  return 'NULL';
};

const rebuildBodyMeasurements = (
  database: BodyMeasurementsMigrationDatabase,
  columns: Set<string>,
) => {
  const leftBicepsSource = columns.has('left_biceps_cm') ? 'left_biceps_cm' : 'NULL';
  const rightBicepsSource = getRightBicepsSource(columns);

  database.execSync('DROP TABLE IF EXISTS body_measurements_v16');
  database.execSync(`CREATE TABLE body_measurements_v16 (${BODY_MEASUREMENTS_V16_COLUMNS_SQL})`);
  database.execSync(`
    INSERT INTO body_measurements_v16 (
      id, created_at, updated_at, deleted_at, version, schema_version, remote_id, sync_state, last_exported_at, origin_device_id,
      user_id, recorded_at, weight_kg, chest_cm, waist_cm, hips_cm, left_biceps_cm, right_biceps_cm, thigh_cm, note
    )
    SELECT
      id, created_at, updated_at, deleted_at, version, schema_version, remote_id, sync_state, last_exported_at, origin_device_id,
      user_id, recorded_at, weight_kg, chest_cm, waist_cm, hips_cm,
      ${leftBicepsSource} AS left_biceps_cm,
      ${rightBicepsSource} AS right_biceps_cm,
      thigh_cm, note
    FROM body_measurements
  `);
  database.execSync('DROP TABLE body_measurements');
  database.execSync('ALTER TABLE body_measurements_v16 RENAME TO body_measurements');
  database.execSync(
    'CREATE INDEX IF NOT EXISTS idx_body_measurements_recorded_at ON body_measurements(recorded_at)',
  );
};

export const migrateBodyMeasurementsToV16 = (database: BodyMeasurementsMigrationDatabase) => {
  database.execSync('BEGIN IMMEDIATE TRANSACTION');

  try {
    const columns = getBodyMeasurementColumns(database);
    const isCanonical =
      columns.has('left_biceps_cm') &&
      columns.has('right_biceps_cm') &&
      !columns.has('arm_cm');

    if (!isCanonical) {
      rebuildBodyMeasurements(database, columns);
    }

    const foreignKeyViolations = database.getAllSync('PRAGMA foreign_key_check');
    if (foreignKeyViolations.length > 0) {
      throw new Error('Body measurement migration produced foreign key violations.');
    }

    database.execSync('PRAGMA user_version = 16');
    database.execSync('COMMIT');
  } catch (error) {
    try {
      database.execSync('ROLLBACK');
    } catch {
      // Preserve the original migration failure if rollback also fails.
    }
    throw error;
  }
};
