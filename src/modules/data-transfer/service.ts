import { Directory, File, Paths } from 'expo-file-system';
import * as LegacyFileSystem from 'expo-file-system/legacy';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { z } from 'zod';

import {
  BackupEnvelopeV1,
  CustomExerciseDraft,
  Equipment,
  ExerciseModality,
  ImportReview,
  ImportReviewGroupSummary,
  ImportReviewSummary,
  ImportJobResult,
  ImportSourceType,
  MeasurementCsvRow,
  MuscleGroup,
  WorkoutCsvRow,
} from '@/src/shared/types/domain';
import {
  clearTable,
  createEntityBase,
  database,
  getAppUser,
  getDeviceId,
  getUserPreferences,
  getTableRows,
  ensureStandardExerciseWithinTransaction,
  insertRow,
  resetSeededDatabase,
  runInTransaction,
  syncExerciseCatalogWithinTransaction,
  writeAuditLog,
} from '@/src/shared/db/database';
import {
  recordDiagnosticError,
  runDiagnosticAsyncOperation,
  runDiagnosticOperation,
} from '@/src/shared/diagnostics/service';
import { parseCsv, simpleChecksum, toCsv } from '@/src/shared/utils/csv';
import { createId } from '@/src/shared/utils/id';
import { nowIso } from '@/src/shared/utils/date';
import { normalizeRestTimerDisplayFormat } from '@/src/modules/workouts/rest-timer-display';
import { normalizeFeatureTourState } from '@/src/modules/feature-tours/state';
import {
  countRoutineTargetSets,
  hasRoutineWarmup,
  normalizeRoutineSetTypes,
  stringifyRoutineSetTypes,
} from '@/src/modules/routines/set-types';
import { refreshAnalyticsCaches } from '@/src/modules/progress/service';
import { clearAllWorkoutMediaFiles } from '@/src/modules/media/service';
import {
  rebuildCompletedWorkoutDerivedData,
  rebuildExerciseHistorySnapshotsWithinTransaction,
} from '@/src/modules/workouts/service';
import {
  buildCustomExerciseSlug,
  canonicalExerciseSlug,
  canonicalizeExerciseBackupTables,
} from '@/src/modules/exercises/catalog-migration';
import { equipmentOptions, modalityOptions, muscleGroups } from '@/src/modules/exercises/constants';
import { getExercisesByIds, saveCustomExercise } from '@/src/modules/exercises/service';
import { publishLocalDataReplacement } from '@/src/shared/runtime/local-data-replacement';
import { exerciseCatalog } from '@/src/shared/content/library-content';
import {
  detectCsvImportKind,
  inferHevySetType,
  parseNullableImportNumber,
} from '@/src/modules/data-transfer/adapters';
import {
  createFrogsExportMetadata,
  createManualExportFileName,
  FrogsExportKind,
  ManualExportExtension,
  ManualExportKind,
} from '@/src/modules/data-transfer/export-contract';
import {
  ImportedExerciseCandidate,
  ImportedExerciseIdentity,
  resolveImportedExerciseIdentity,
  validateImportedExerciseOccurrences,
} from '@/src/modules/data-transfer/imported-exercise-identity';

const EXPORT_DIRECTORY_NAME = 'frog-exports';
const AUTO_BACKUP_DIRECTORY_NAME = 'frog-auto-backup';
const AUTO_BACKUP_FILE_NAME = 'frog-backup-v1.json';

const BACKUP_TABLES = [
  'users',
  'user_preferences',
  'notification_preferences',
  'exercises',
  'routine_folders',
  'routines',
  'routine_exercises',
  'workouts',
  'workout_exercises',
  'set_entries',
  'body_measurements',
  'pr_records',
  'workout_draft_snapshots',
] as const;

const RESTORE_CLEAR_ORDER = [
  'import_jobs',
  'yearly_reviews',
  'monthly_reports',
  'muscle_period_snapshots',
  'analytics_daily',
  'audit_logs',
  'workout_draft_snapshots',
  'sync_queue_items',
  'exercise_history_snapshots',
  'pr_records',
  'body_measurements',
  'workout_media',
  'set_entries',
  'workout_exercises',
  'workouts',
  'routine_exercises',
  'routines',
  'routine_folders',
  'exercises',
  'notification_preferences',
  'user_preferences',
  'users',
] as const;

const AUTO_BACKUP_TABLES = BACKUP_TABLES;

type AutoBackupStatus = {
  enabled: boolean;
  lastUpdatedAt: string | null;
  fileSizeBytes: number;
};

const backupSchema = z.object({
  producer: z.literal('frogs_workout_tracker').optional(),
  kind: z.literal('frog_backup').optional(),
  version: z.literal(1),
  exportedAt: z.string(),
  deviceId: z.string(),
  tables: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
});

const hasEssentialBackupTableData = (tables: BackupEnvelopeV1['tables']) =>
  BACKUP_TABLES.some((tableName) => Array.isArray(tables[tableName]) && tables[tableName].length > 0);

const parseBackupEnvelope = (content: string) => {
  const parsed = backupSchema.parse(JSON.parse(content));
  if (!hasEssentialBackupTableData(parsed.tables)) {
    throw new Error('Cópia de segurança sem dados essenciais.');
  }

  return parsed;
};

const parseBackupEnvelopeValue = (value: unknown): BackupEnvelopeV1 => {
  const parsed = backupSchema.parse(value);
  if (!hasEssentialBackupTableData(parsed.tables)) {
    throw new Error('Cópia de segurança sem dados essenciais.');
  }

  return parsed;
};

const sanitizeBackupRow = (tableName: string, row: Record<string, unknown>) => {
  if (tableName === 'user_preferences') {
    const {
      default_workout_visibility: _removedVisibility,
      haptics_enabled: _removedHaptics,
      show_rpe: _removedRpe,
      show_previous_values: _removedPreviousValues,
      ...sanitized
    } = row;
    return {
      ...sanitized,
      rest_timer_display_format: normalizeRestTimerDisplayFormat(sanitized.rest_timer_display_format),
      feature_tour_state_json: JSON.stringify(
        normalizeFeatureTourState(sanitized.feature_tour_state_json),
      ),
    };
  }

  if (tableName === 'workouts') {
    const { visibility: _removed, ...sanitized } = row;
    return sanitized;
  }

  if (tableName === 'body_measurements') {
    const {
      related_workout_id: _removedRelatedWorkout,
      arm_cm: legacyRightBiceps,
      ...sanitized
    } = row;
    const hasCanonicalRightBiceps = Object.prototype.hasOwnProperty.call(
      sanitized,
      'right_biceps_cm',
    );
    return {
      ...sanitized,
      left_biceps_cm: sanitized.left_biceps_cm ?? null,
      right_biceps_cm: hasCanonicalRightBiceps
        ? sanitized.right_biceps_cm ?? null
        : legacyRightBiceps ?? null,
    };
  }

  if (tableName === 'exercises') {
    const { is_archived: _removed, ...sanitized } = row;
    return sanitized;
  }

  if (tableName === 'pr_records') {
    return {
      ...row,
      record_type: row.record_type ?? (row.metric === 'estimated_1rm' ? 'one_rm' : 'pr'),
    };
  }

  if (tableName === 'routine_exercises') {
    const setTypes = normalizeRoutineSetTypes({
      setTypes: row.set_type_sequence_json,
      targetSets: Number(row.target_sets ?? 1),
      warmupEnabled: Number(row.warmup_enabled ?? 0) === 1,
    });

    return {
      ...row,
      target_sets: countRoutineTargetSets(setTypes),
      warmup_enabled: hasRoutineWarmup(setTypes) ? 1 : 0,
      set_type_sequence_json: stringifyRoutineSetTypes(setTypes),
    };
  }

  return row;
};

const sanitizeBackupEnvelope = (envelope: BackupEnvelopeV1): BackupEnvelopeV1 => {
  const sanitizedTables = Object.fromEntries(
    BACKUP_TABLES.map((tableName) => [
      tableName,
      (envelope.tables[tableName] ?? []).map((row) => sanitizeBackupRow(tableName, row)),
    ]),
  );

  return {
    ...envelope,
    tables: canonicalizeExerciseBackupTables(sanitizedTables),
  };
};

const routineSetTypeSchema = z.enum(['warmup', 'normal', 'failure']);

const routineJsonExerciseSchema = z.object({
  exerciseId: z.string().optional(),
  targetSets: z.coerce.number().int().min(1).default(1),
  setTypes: z.array(routineSetTypeSchema).optional().default([]),
  targetRepsLabel: z.string().optional().default(''),
  restSeconds: z.coerce.number().int().min(0).default(0),
  cardioDurationSeconds: z.coerce.number().int().min(0).nullable().optional().default(null),
  cardioDistanceMeters: z.coerce.number().min(0).nullable().optional().default(null),
  cardioSpeed: z.coerce.number().nullable().optional().default(null),
  cardioElevation: z.coerce.number().nullable().optional().default(null),
  note: z.string().optional().default(''),
  privateLink: z.string().optional().default(''),
  supersetGroup: z.string().optional().default(''),
  warmupEnabled: z.boolean().optional().default(false),
  exercise: z.object({
    id: z.string().optional(),
    slug: z.string().optional(),
    name: z.string().min(1),
    muscleGroup: z.string().optional(),
    secondaryMuscles: z.array(z.string()).optional(),
    equipment: z.string().optional(),
    modality: z.string().optional(),
    instructions: z.string().nullable().optional().default(''),
    isCustom: z.boolean().optional(),
  }),
});

const routineJsonRoutineSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1),
  description: z.string().nullable().optional().default(''),
  folderName: z.string().nullable().optional().default(''),
  exercises: z.array(routineJsonExerciseSchema).default([]),
});

const routineJsonEnvelopeSchema = z.object({
  producer: z.literal('frogs_workout_tracker').optional(),
  kind: z.literal('frog_routine'),
  version: z.literal(1),
  exportedAt: z.string(),
  routine: routineJsonRoutineSchema,
});

const routinesJsonEnvelopeSchema = z.object({
  producer: z.literal('frogs_workout_tracker').optional(),
  kind: z.literal('frog_routines'),
  version: z.literal(1),
  exportedAt: z.string(),
  routines: z.array(routineJsonRoutineSchema).default([]),
});

const workoutRowSchema = z.object({
  frog_producer: z.string().optional(),
  frog_kind: z.string().optional(),
  frog_version: z.string().optional(),
  frog_exported_at: z.string().optional(),
  workout_id: z.string().min(1),
  workout_title: z.string().min(1),
  workout_started_at: z.string().min(1),
  workout_ended_at: z.string().optional().default(''),
  workout_duration_seconds: z.coerce.number().min(0),
  workout_status: z.enum(['draft', 'in_progress', 'completed', 'discarded']),
  workout_source: z.enum(['empty', 'routine', 'library', 'copied']),
  workout_note: z.string().optional().default(''),
  workout_exercise_id: z.string().min(1),
  exercise_id: z.string().min(1),
  exercise_slug: z.string().optional(),
  exercise_is_custom: z.string().optional(),
  exercise_name: z.string().min(1),
  exercise_sort_order: z.coerce.number().int().min(0),
  exercise_note: z.string().optional().default(''),
  rest_seconds: z.coerce.number().int().min(0),
  previous_performance: z.string().optional().default(''),
  superset_group: z.string().optional().default(''),
  muscle_group: z.string(),
  secondary_muscles_json: z.string().optional(),
  equipment: z.string().optional(),
  modality: z.string().optional(),
  instructions: z.string().optional().default('Exercicio importado localmente.'),
  set_id: z.string().min(1),
  set_index: z.coerce.number().int().min(0),
  set_type: z.enum(['normal', 'warmup', 'drop', 'failure', 'superset', 'assisted', 'timed', 'distance']),
  reps: z.string().optional().transform((value) => parseNullableImportNumber(value)),
  weight_kg: z.string().optional().transform((value) => parseNullableImportNumber(value)),
  duration_seconds: z.string().optional().transform((value) => parseNullableImportNumber(value)),
  distance_meters: z.string().optional().transform((value) => parseNullableImportNumber(value)),
  speed: z.string().optional().transform((value) => parseNullableImportNumber(value)),
  elevation: z.string().optional().transform((value) => parseNullableImportNumber(value)),
  rpe: z.string().optional().transform((value) => parseNullableImportNumber(value)),
  is_completed: z.string().transform((value) => (value === '1' ? 1 : 0)),
});

type ParsedWorkoutCsvRow = z.infer<typeof workoutRowSchema>;
type WorkoutCsvIdentityContract = 'legacy' | 'versioned' | 'invalid';

const workoutCsvIdentityFields = [
  'frog_producer',
  'frog_kind',
  'frog_version',
  'frog_exported_at',
  'exercise_slug',
  'exercise_is_custom',
] as const;

const hasValidUtcExportInstant = (value: string | undefined) => {
  if (!value || !value.endsWith('Z')) {
    return false;
  }
  const parsed = new Date(value);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString() === value;
};

const detectWorkoutCsvIdentityContract = (rows: readonly ParsedWorkoutCsvRow[]): WorkoutCsvIdentityContract => {
  const hasAnyIdentityField = rows.some((row) =>
    workoutCsvIdentityFields.some((field) => row[field] !== undefined));
  if (!hasAnyIdentityField) {
    return 'legacy';
  }

  const exportedAtValues = new Set(rows.map((row) => row.frog_exported_at));
  const isValidVersionedFile = exportedAtValues.size === 1 && rows.every((row) =>
    row.frog_producer === 'frogs_workout_tracker' &&
    row.frog_kind === 'frog_workouts' &&
    row.frog_version === '1' &&
    hasValidUtcExportInstant(row.frog_exported_at) &&
    Boolean(row.exercise_slug?.trim()) &&
    (row.exercise_is_custom === '0' || row.exercise_is_custom === '1'));
  return isValidVersionedFile ? 'versioned' : 'invalid';
};

const measurementRowSchema = z.object({
  measurement_id: z.string().min(1),
  recorded_at: z.string().min(1),
  weight_kg: z.string().optional().transform((value) => parseNullableImportNumber(value)),
  chest_cm: z.string().optional().transform((value) => parseNullableImportNumber(value)),
  waist_cm: z.string().optional().transform((value) => parseNullableImportNumber(value)),
  hips_cm: z.string().optional().transform((value) => parseNullableImportNumber(value)),
  left_biceps_cm: z.string().optional().transform((value) => parseNullableImportNumber(value)),
  right_biceps_cm: z.string().optional().transform((value) => parseNullableImportNumber(value)),
  arm_cm: z.string().optional().transform((value) => parseNullableImportNumber(value)),
  thigh_cm: z.string().optional().transform((value) => parseNullableImportNumber(value)),
  related_workout_id: z.string().optional().transform((value) => value?.trim() || null),
  note: z.string().optional().transform((value) => value?.trim() || null),
});

const slugify = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

const getExportDirectory = () => {
  const directory = new Directory(Paths.document, EXPORT_DIRECTORY_NAME);
  if (!directory.exists) {
    directory.create({ idempotent: true, intermediates: true });
  }
  return directory;
};

const writeManualExportFile = (
  kind: ManualExportKind,
  extension: ManualExportExtension,
  exportedAt: Date,
  content: string,
) => {
  const directory = getExportDirectory();
  let sequence = 1;
  let file = new File(directory, createManualExportFileName(kind, extension, exportedAt, sequence));
  while (file.exists) {
    sequence += 1;
    file = new File(directory, createManualExportFileName(kind, extension, exportedAt, sequence));
  }
  file.create({ intermediates: true });
  file.write(content);
  return file;
};

const getAutoBackupDirectory = () => new Directory(Paths.document, AUTO_BACKUP_DIRECTORY_NAME);

const getWritableAutoBackupDirectory = () => {
  const directory = getAutoBackupDirectory();
  if (!directory.exists) {
    directory.create({ idempotent: true, intermediates: true });
  }
  return directory;
};

const getAutoBackupFile = () => new File(getAutoBackupDirectory(), AUTO_BACKUP_FILE_NAME);

const writeAutoBackupFile = (content: string) => {
  const file = new File(getWritableAutoBackupDirectory(), AUTO_BACKUP_FILE_NAME);

  if (file.exists) {
    file.delete();
  }

  file.create({ intermediates: true, overwrite: true });
  file.write(content);
  return file;
};

const deleteAutoBackupPayload = () => {
  const directory = getAutoBackupDirectory();
  if (directory.exists) {
    directory.delete();
  }
};

const shareFile = async (file: File, mimeType: string, dialogTitle: string) => {
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, {
      mimeType,
      dialogTitle,
      UTI: mimeType === 'application/json' ? 'public.json' : 'public.comma-separated-values-text',
    });
  }

  return file.uri;
};

const getBlockingImportByChecksum = (checksum: string) =>
  database.getFirstSync<{ id: string }>(
    `
      SELECT id
      FROM import_jobs
      WHERE checksum = ? AND status IN ('success', 'pending_review')
      LIMIT 1
    `,
    checksum,
  );

const recordImportJob = (
  result: ImportJobResult,
  checksum: string,
  fileName: string,
  summary?: Record<string, unknown>,
) => {
  const timestamp = nowIso();
  const importJobId = createId();
  database.runSync(
    `
      INSERT INTO import_jobs (
        id, created_at, updated_at, source_type, file_name, checksum, status, summary_json, error_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    importJobId,
    timestamp,
    timestamp,
    result.sourceType,
    fileName,
    checksum,
    result.status,
    JSON.stringify(summary ?? {
      insertedCount: result.insertedCount,
      skippedCount: result.skippedCount,
    }),
    result.errors.length > 0 ? JSON.stringify(result.errors) : null,
  );

  writeAuditLog('import_job', fileName, result.status, {
    checksum,
    ...result,
  });

  return importJobId;
};

const ensureExerciseExists = (exerciseId: string, exerciseName: string, muscleGroup: MuscleGroup) => {
  const existing = database.getFirstSync<{ id: string }>('SELECT id FROM exercises WHERE id = ? LIMIT 1', exerciseId);
  if (existing) {
    return existing.id;
  }

  const base = createEntityBase();
  const resolvedExerciseId = exerciseId || base.id;
  database.runSync(
    `
      INSERT INTO exercises (
        id, created_at, updated_at, deleted_at, version, schema_version, remote_id, sync_state, last_exported_at, origin_device_id,
        slug, name, muscle_group, secondary_muscles_json, equipment, modality, is_custom, instructions
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    resolvedExerciseId,
    base.createdAt,
    base.updatedAt,
    null,
    base.version,
    base.schemaVersion,
    null,
    base.syncState,
    null,
    base.originDeviceId,
    buildCustomExerciseSlug(resolvedExerciseId),
    exerciseName,
    muscleGroup,
    '[]',
    'other',
    'strength',
    1,
    'Exercicio importado localmente.',
  );

  return resolvedExerciseId;
};

const findExerciseById = (exerciseId: string) =>
  database.getFirstSync<{ id: string }>('SELECT id FROM exercises WHERE id = ? LIMIT 1', exerciseId);

const recomputeWorkoutTotals = (workoutIds: string[]) => {
  const uniqueWorkoutIds = [...new Set(workoutIds)];

  uniqueWorkoutIds.forEach((workoutId) => {
    const aggregate =
      database.getFirstSync<{
        total_volume: number;
        total_reps: number;
        total_distance_meters: number;
      }>(
        `
          SELECT
            COALESCE(SUM(CASE WHEN se.weight_kg IS NOT NULL AND se.reps IS NOT NULL THEN se.weight_kg * se.reps ELSE 0 END), 0) AS total_volume,
            COALESCE(SUM(se.reps), 0) AS total_reps,
            COALESCE(SUM(se.distance_meters), 0) AS total_distance_meters
          FROM workout_exercises we
          LEFT JOIN set_entries se ON se.workout_exercise_id = we.id AND se.is_completed = 1
          WHERE we.workout_id = ?
        `,
        workoutId,
      ) ?? {
        total_volume: 0,
        total_reps: 0,
        total_distance_meters: 0,
      };

    database.runSync(
      `
        UPDATE workouts
        SET total_volume = ?, total_reps = ?, total_distance_meters = ?, updated_at = ?
        WHERE id = ?
      `,
      aggregate.total_volume,
      aggregate.total_reps,
      aggregate.total_distance_meters,
      nowIso(),
      workoutId,
    );
  });
};

const refreshImportedWorkoutDerivedData = (workoutIds: string[]) => {
  if (workoutIds.length > 0) {
    rebuildCompletedWorkoutDerivedData();
    return;
  }

  refreshAnalyticsCaches();
};

type WorkoutCsvExportOptions = {
  workoutId?: string;
  workoutIds?: string[];
};

type ExportWorkoutsCsvOptions = {
  workoutIds?: string[];
};

type WorkoutCsvDataRow = Omit<
  WorkoutCsvRow,
  'frog_producer' | 'frog_kind' | 'frog_version' | 'frog_exported_at'
>;
type MeasurementCsvDataRow = Omit<
  MeasurementCsvRow,
  'frog_producer' | 'frog_kind' | 'frog_version' | 'frog_exported_at'
>;

const toCsvMetadata = <TKind extends Extract<FrogsExportKind, 'frog_workouts' | 'frog_measurements'>>(
  kind: TKind,
  exportedAt: Date,
) => {
  const metadata = createFrogsExportMetadata(kind, exportedAt);
  return {
    frog_producer: metadata.producer,
    frog_kind: kind,
    frog_version: metadata.version,
    frog_exported_at: metadata.exportedAt,
  };
};

const toWorkoutCsvRows = ({ workoutId, workoutIds }: WorkoutCsvExportOptions = {}): WorkoutCsvDataRow[] => {
  const selectedWorkoutIds =
    workoutIds === undefined
      ? null
      : Array.from(new Set(workoutIds.map((id) => id.trim()).filter((id) => id.length > 0)));

  if (selectedWorkoutIds?.length === 0) {
    return [];
  }

  const workoutIdClause = selectedWorkoutIds
    ? `AND w.id IN (${selectedWorkoutIds.map(() => '?').join(', ')})`
    : workoutId
      ? 'AND w.id = ?'
      : '';
  const params = selectedWorkoutIds ?? (workoutId ? [workoutId] : []);

  return database.getAllSync<WorkoutCsvDataRow>(
    `
      SELECT
        w.id AS workout_id,
        w.title AS workout_title,
        w.started_at AS workout_started_at,
        COALESCE(w.ended_at, '') AS workout_ended_at,
        w.duration_seconds AS workout_duration_seconds,
        w.status AS workout_status,
        w.source AS workout_source,
        COALESCE(w.general_note, '') AS workout_note,
        we.id AS workout_exercise_id,
        e.id AS exercise_id,
        e.slug AS exercise_slug,
        e.is_custom AS exercise_is_custom,
        e.name AS exercise_name,
        we.sort_order AS exercise_sort_order,
        COALESCE(we.note, '') AS exercise_note,
        we.rest_seconds AS rest_seconds,
        COALESCE(we.previous_performance, '') AS previous_performance,
        COALESCE(we.superset_group, '') AS superset_group,
        e.muscle_group AS muscle_group,
        COALESCE(e.secondary_muscles_json, '[]') AS secondary_muscles_json,
        e.equipment AS equipment,
        e.modality AS modality,
        COALESCE(e.instructions, '') AS instructions,
        se.id AS set_id,
        se.set_index AS set_index,
        se.type AS set_type,
        se.reps AS reps,
        se.weight_kg AS weight_kg,
        se.duration_seconds AS duration_seconds,
        se.distance_meters AS distance_meters,
        se.speed AS speed,
        se.elevation AS elevation,
        se.rpe AS rpe,
        se.is_completed AS is_completed
      FROM workouts w
      JOIN workout_exercises we ON we.workout_id = w.id
      JOIN exercises e ON e.id = we.exercise_id
      JOIN set_entries se ON se.workout_exercise_id = we.id
      WHERE w.status = 'completed'
        AND w.deleted_at IS NULL
        AND we.deleted_at IS NULL
        AND se.deleted_at IS NULL
        ${workoutIdClause}
      ORDER BY w.started_at DESC, we.sort_order ASC, se.set_index ASC
    `,
    ...params,
  );
};

const toMeasurementCsvRows = (): MeasurementCsvDataRow[] =>
  database.getAllSync<MeasurementCsvDataRow>(
    `
      SELECT
        id AS measurement_id,
        recorded_at,
        weight_kg,
        chest_cm,
        waist_cm,
        hips_cm,
        left_biceps_cm,
        right_biceps_cm,
        thigh_cm,
        COALESCE(note, '') AS note
      FROM body_measurements
      ORDER BY recorded_at DESC
    `,
  );

const exportWorkoutsCsvInternal = async (options: ExportWorkoutsCsvOptions = {}) => {
  const exportedAt = new Date();
  const dataRows = toWorkoutCsvRows({ workoutIds: options.workoutIds });
  if (dataRows.length === 0) {
    throw new Error('Nenhum treino encontrado para exportar.');
  }
  const metadata = toCsvMetadata('frog_workouts', exportedAt);
  const rows = dataRows.map((row) => ({ ...metadata, ...row } satisfies WorkoutCsvRow));

  const content = toCsv(rows as unknown as Record<string, unknown>[]);
  const file = writeManualExportFile('workouts', 'csv', exportedAt, content);
  writeAuditLog('data_export', 'workouts_csv', 'exported', { rows: rows.length, uri: file.uri });
  return shareFile(file, 'text/csv', 'Exportar treinos');
};

export const exportWorkoutsCsv = (options: ExportWorkoutsCsvOptions = {}) =>
  runDiagnosticAsyncOperation(
    {
      scope: 'service',
      operation: 'dataTransfer.exportWorkouts',
      errorCode: 'export_workouts_failed',
      detail: {
        selected: options.workoutIds !== undefined,
        selectionCount: options.workoutIds?.length ?? 0,
      },
    },
    () => exportWorkoutsCsvInternal(options),
    () => ({ exported: true }),
  );

const exportWorkoutCsvInternal = async (workoutId: string) => {
  const exportedAt = new Date();
  const dataRows = toWorkoutCsvRows({ workoutId });
  if (dataRows.length === 0) {
    throw new Error('Este treino ainda não tem séries para compartilhar.');
  }

  const metadata = toCsvMetadata('frog_workouts', exportedAt);
  const rows = dataRows.map((row) => ({ ...metadata, ...row } satisfies WorkoutCsvRow));
  const content = toCsv(rows as unknown as Record<string, unknown>[]);
  const file = writeManualExportFile('workouts', 'csv', exportedAt, content);
  writeAuditLog('data_export', 'workout_csv', 'exported', { workoutId, rows: rows.length, uri: file.uri });
  return shareFile(file, 'text/csv', 'Compartilhar treino');
};

export const exportWorkoutCsv = (workoutId: string) =>
  runDiagnosticAsyncOperation(
    {
      scope: 'service',
      operation: 'dataTransfer.exportWorkout',
      entity: { kind: 'workout', id: workoutId },
      errorCode: 'export_workout_failed',
    },
    () => exportWorkoutCsvInternal(workoutId),
    () => ({ exported: true }),
  );

const parseJsonStringArray = (value: string | null | undefined) => {
  try {
    const parsed = JSON.parse(value ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
};

const toRoutineJsonRoutine = (routineId: string) => {
  const routine = database.getFirstSync<{
    id: string;
    name: string;
    description: string | null;
    source: string;
    estimated_minutes: number | null;
    folder_name: string | null;
  }>(
    `
      SELECT
        r.id,
        r.name,
        r.description,
        r.source,
        r.estimated_minutes,
        rf.name AS folder_name
      FROM routines r
      LEFT JOIN routine_folders rf ON rf.id = r.folder_id AND rf.deleted_at IS NULL
      WHERE r.id = ? AND r.deleted_at IS NULL
      LIMIT 1
    `,
    routineId,
  );

  if (!routine) {
    return null;
  }

  const exercises = database.getAllSync<{
    id: string;
    exercise_id: string;
    target_sets: number;
    target_reps_label: string;
    rest_seconds: number;
    cardio_duration_seconds: number | null;
    cardio_distance_meters: number | null;
    cardio_speed: number | null;
    cardio_elevation: number | null;
    note: string | null;
    private_link: string | null;
    superset_group: string | null;
    warmup_enabled: number;
    set_type_sequence_json: string | null;
    exercise_slug: string;
    exercise_name: string;
    muscle_group: string;
    secondary_muscles_json: string;
    equipment: string;
    modality: string;
    is_custom: number;
    instructions: string | null;
  }>(
    `
      SELECT
        re.id,
        re.exercise_id,
        re.target_sets,
        re.target_reps_label,
        re.rest_seconds,
        re.cardio_duration_seconds,
        re.cardio_distance_meters,
        re.cardio_speed,
        re.cardio_elevation,
        re.note,
        re.private_link,
        re.superset_group,
        re.warmup_enabled,
        re.set_type_sequence_json,
        e.slug AS exercise_slug,
        e.name AS exercise_name,
        e.muscle_group,
        e.secondary_muscles_json,
        e.equipment,
        e.modality,
        e.is_custom,
        e.instructions
      FROM routine_exercises re
      JOIN exercises e ON e.id = re.exercise_id AND e.deleted_at IS NULL
      WHERE re.routine_id = ? AND re.deleted_at IS NULL
      ORDER BY re.sort_order ASC
    `,
    routineId,
  );

  return {
    id: routine.id,
    name: routine.name,
    description: routine.description ?? '',
    source: routine.source,
    estimatedMinutes: routine.estimated_minutes,
    folderName: routine.folder_name ?? '',
    exercises: exercises.map((exercise) => ({
      routineExerciseId: exercise.id,
      exerciseId: exercise.exercise_id,
      targetSets: exercise.target_sets,
      setTypes: normalizeRoutineSetTypes({
        setTypes: exercise.set_type_sequence_json,
        targetSets: exercise.target_sets,
        warmupEnabled: exercise.warmup_enabled === 1,
      }),
      targetRepsLabel: exercise.target_reps_label,
      restSeconds: exercise.rest_seconds,
      cardioDurationSeconds: exercise.cardio_duration_seconds,
      cardioDistanceMeters: exercise.cardio_distance_meters,
      cardioSpeed: exercise.cardio_speed,
      cardioElevation: exercise.cardio_elevation,
      note: exercise.note ?? '',
      privateLink: exercise.private_link ?? '',
      supersetGroup: exercise.superset_group ?? '',
      warmupEnabled: exercise.warmup_enabled === 1,
      exercise: {
        id: exercise.exercise_id,
        slug: exercise.exercise_slug,
        name: exercise.exercise_name,
        muscleGroup: exercise.muscle_group,
        secondaryMuscles: parseJsonStringArray(exercise.secondary_muscles_json),
        equipment: exercise.equipment,
        modality: exercise.modality,
        instructions: exercise.instructions ?? '',
        isCustom: exercise.is_custom === 1,
      },
    })),
  };
};

const toRoutineJsonEnvelope = (routineId: string) => {
  const routine = toRoutineJsonRoutine(routineId);
  if (!routine) {
    return null;
  }

  return {
    ...createFrogsExportMetadata('frog_routine', new Date()),
    routine,
  };
};

const exportRoutineJsonInternal = async (routineId: string) => {
  const envelope = toRoutineJsonEnvelope(routineId);
  if (!envelope) {
    throw new Error('Treino salvo não encontrado.');
  }

  const exportedAt = new Date(envelope.exportedAt);
  const file = writeManualExportFile('routines', 'json', exportedAt, JSON.stringify(envelope, null, 2));
  writeAuditLog('data_export', 'routine_json', 'exported', {
    routineId,
    exercises: envelope.routine.exercises.length,
    uri: file.uri,
  });
  return shareFile(file, 'application/json', 'Compartilhar treino');
};

export const exportRoutineJson = (routineId: string) =>
  runDiagnosticAsyncOperation(
    {
      scope: 'service',
      operation: 'dataTransfer.exportRoutine',
      entity: { kind: 'routine', id: routineId },
      errorCode: 'export_routine_failed',
    },
    () => exportRoutineJsonInternal(routineId),
    () => ({ exported: true }),
  );

const exportRoutinesJsonInternal = async ({ routineIds }: { routineIds?: string[] } = {}) => {
  const exportRoutineIds = routineIds?.length
    ? [...new Set(routineIds)]
    : database.getAllSync<{ id: string }>(
        `
          SELECT id
          FROM routines
          WHERE deleted_at IS NULL AND is_archived = 0
          ORDER BY created_at DESC
        `,
      ).map((routine) => routine.id);
  const routines = exportRoutineIds
    .map((routineId) => toRoutineJsonRoutine(routineId))
    .filter((routine): routine is NonNullable<ReturnType<typeof toRoutineJsonRoutine>> => Boolean(routine));

  if (routines.length === 0) {
    throw new Error('Nenhuma rotina encontrada para exportar.');
  }

  const exportedAt = new Date();
  const envelope = {
    ...createFrogsExportMetadata('frog_routines', exportedAt),
    routines,
  };
  const file = writeManualExportFile('routines', 'json', exportedAt, JSON.stringify(envelope, null, 2));
  writeAuditLog('data_export', 'routines_json', 'exported', {
    routines: routines.length,
    uri: file.uri,
  });
  return shareFile(file, 'application/json', 'Compartilhar rotinas');
};

export const exportRoutinesJson = (options: { routineIds?: string[] } = {}) =>
  runDiagnosticAsyncOperation(
    {
      scope: 'service',
      operation: 'dataTransfer.exportRoutines',
      errorCode: 'export_routines_failed',
      detail: {
        selected: options.routineIds !== undefined,
        selectionCount: options.routineIds?.length ?? 0,
      },
    },
    () => exportRoutinesJsonInternal(options),
    () => ({ exported: true }),
  );

const exportMeasurementsCsvInternal = async () => {
  const exportedAt = new Date();
  const metadata = toCsvMetadata('frog_measurements', exportedAt);
  const rows = toMeasurementCsvRows().map((row) => ({ ...metadata, ...row } satisfies MeasurementCsvRow));
  if (rows.length === 0) {
    throw new Error('Nenhuma medida encontrada para exportar.');
  }
  const content = toCsv(rows as unknown as Record<string, unknown>[]);
  const file = writeManualExportFile('measurements', 'csv', exportedAt, content);
  writeAuditLog('data_export', 'measurements_csv', 'exported', { rows: rows.length, uri: file.uri });
  return shareFile(file, 'text/csv', 'Exportar medidas');
};

export const exportMeasurementsCsv = () =>
  runDiagnosticAsyncOperation(
    {
      scope: 'service',
      operation: 'dataTransfer.exportMeasurements',
      errorCode: 'export_measurements_failed',
    },
    exportMeasurementsCsvInternal,
    () => ({ exported: true }),
  );

const createBackupEnvelope = (
  tableNames: readonly string[] = BACKUP_TABLES,
  exportedAt = nowIso(),
): BackupEnvelopeV1 => ({
    producer: 'frogs_workout_tracker',
    kind: 'frog_backup',
    version: 1,
    exportedAt,
    deviceId: getDeviceId(),
    tables: Object.fromEntries(tableNames.map((tableName) => [tableName, getTableRows(tableName)])),
  });

const getAutoBackupFileSize = () => {
  const file = getAutoBackupFile();
  return file.exists ? (file.info().size ?? 0) : 0;
};

const readAutoBackupStatus = (): AutoBackupStatus => {
  const preferences = getUserPreferences();

  return {
    enabled: preferences?.auto_backup_enabled === 1,
    lastUpdatedAt: preferences?.auto_backup_last_exported_at ?? null,
    fileSizeBytes: getAutoBackupFileSize(),
  };
};

const updateAutoBackupPreference = (enabled: boolean, lastUpdatedAt: string | null) => {
  const preferences = getUserPreferences();
  if (!preferences) {
    throw new Error('Preferências locais não inicializadas.');
  }

  const timestamp = nowIso();
  database.runSync(
    `
      UPDATE user_preferences
      SET auto_backup_enabled = ?, auto_backup_last_exported_at = ?, updated_at = ?
      WHERE id = ?
    `,
    enabled ? 1 : 0,
    lastUpdatedAt,
    timestamp,
    preferences.id,
  );
};

const writeAutoBackupSnapshotSync = () => {
  const exportedAt = nowIso();
  const backup = createBackupEnvelope(AUTO_BACKUP_TABLES, exportedAt);
  const file = writeAutoBackupFile(JSON.stringify(backup, null, 2));
  updateAutoBackupPreference(true, exportedAt);
  writeAuditLog('data_export', 'android_auto_backup', 'snapshot_written', {
    uri: file.uri,
    tables: AUTO_BACKUP_TABLES.length,
  });
  return {
    enabled: true,
    lastUpdatedAt: exportedAt,
    fileSizeBytes: file.info().size ?? 0,
  };
};

export const getAutoBackupStatus = () =>
  runDiagnosticOperation(
    { scope: 'service', operation: 'dataTransfer.loadAutoBackupStatus', coalesce: true },
    readAutoBackupStatus,
    (status) => ({ enabled: status.enabled }),
  );

export const writeAutoBackupSnapshot = () =>
  runDiagnosticAsyncOperation(
    {
      scope: 'service',
      operation: 'dataTransfer.writeAutoBackup',
      errorCode: 'write_auto_backup_failed',
    },
    async () => writeAutoBackupSnapshotSync(),
    (status) => ({ enabled: status.enabled }),
  );

const syncAutoBackupSnapshotIfEnabledInternal = async () => {
  const status = readAutoBackupStatus();
  if (!status.enabled) {
    return status;
  }

  return writeAutoBackupSnapshotSync();
};

export const syncAutoBackupSnapshotIfEnabled = () =>
  runDiagnosticAsyncOperation(
    {
      scope: 'service',
      operation: 'dataTransfer.syncAutoBackup',
      errorCode: 'sync_auto_backup_failed',
    },
    syncAutoBackupSnapshotIfEnabledInternal,
    (status) => ({ enabled: status.enabled }),
  );

const setAutoBackupEnabledInternal = async (enabled: boolean) => {
  if (!enabled) {
    deleteAutoBackupPayload();
    updateAutoBackupPreference(false, null);
    writeAuditLog('data_export', 'android_auto_backup', 'disabled', {});
    return {
      enabled: false,
      lastUpdatedAt: null,
      fileSizeBytes: 0,
    };
  }

  const status = writeAutoBackupSnapshotSync();
  writeAuditLog('data_export', 'android_auto_backup', 'enabled', {
    fileSizeBytes: status.fileSizeBytes,
  });
  return status;
};

export const setAutoBackupEnabled = (enabled: boolean) =>
  runDiagnosticAsyncOperation(
    {
      scope: 'service',
      operation: 'dataTransfer.setAutoBackup',
      errorCode: 'set_auto_backup_failed',
      detail: { enabled },
    },
    () => setAutoBackupEnabledInternal(enabled),
    (status) => ({ enabled: status.enabled }),
  );

const exportBackupJsonInternal = async () => {
  const exportedAt = new Date();
  const backup = createBackupEnvelope(BACKUP_TABLES, exportedAt.toISOString());
  const file = writeManualExportFile('backup', 'json', exportedAt, JSON.stringify(backup, null, 2));
  writeAuditLog('data_export', 'backup_json', 'exported', { uri: file.uri, tables: BACKUP_TABLES.length });
  return shareFile(file, 'application/json', 'Exportar backup');
};

export const exportBackupJson = () =>
  runDiagnosticAsyncOperation(
    {
      scope: 'service',
      operation: 'dataTransfer.exportBackup',
      errorCode: 'export_backup_failed',
    },
    exportBackupJsonInternal,
    () => ({ exported: true }),
  );

const utf8ReplacementChar = '\ufffd';
const commonUtf8MojibakePattern = /(?:Ã[\u0080-\u00bf]|Â[\u0080-\u00bf])/;
const commonUtf8MojibakePatternGlobal = /(?:Ã[\u0080-\u00bf]|Â[\u0080-\u00bf])/g;

const stripUtf8Bom = (value: string) => (value.charCodeAt(0) === 0xfeff ? value.slice(1) : value);

const isUtf8ContinuationByte = (byte: number | undefined): byte is number =>
  byte != null && (byte & 0xc0) === 0x80;

const stringFromCodePoint = (codePoint: number) => {
  if (codePoint <= 0xffff) {
    return String.fromCharCode(codePoint);
  }

  const adjusted = codePoint - 0x10000;
  return String.fromCharCode(0xd800 + (adjusted >> 10), 0xdc00 + (adjusted & 0x3ff));
};

const appendCodePointAsUtf8 = (codePoint: number, target: number[]) => {
  if (codePoint <= 0x7f) {
    target.push(codePoint);
    return;
  }

  if (codePoint <= 0x7ff) {
    target.push(0xc0 | (codePoint >> 6), 0x80 | (codePoint & 0x3f));
    return;
  }

  if (codePoint <= 0xffff) {
    target.push(0xe0 | (codePoint >> 12), 0x80 | ((codePoint >> 6) & 0x3f), 0x80 | (codePoint & 0x3f));
    return;
  }

  target.push(
    0xf0 | (codePoint >> 18),
    0x80 | ((codePoint >> 12) & 0x3f),
    0x80 | ((codePoint >> 6) & 0x3f),
    0x80 | (codePoint & 0x3f),
  );
};

const decodeUtf8Bytes = (bytes: Uint8Array) => {
  const chars: string[] = [];
  let index = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;

  while (index < bytes.length) {
    const first = bytes[index];
    index += 1;

    if (first < 0x80) {
      chars.push(String.fromCharCode(first));
      continue;
    }

    if (first >= 0xc2 && first <= 0xdf) {
      const second = bytes[index];
      if (isUtf8ContinuationByte(second)) {
        index += 1;
        chars.push(stringFromCodePoint(((first & 0x1f) << 6) | (second & 0x3f)));
        continue;
      }
    }

    if (first >= 0xe0 && first <= 0xef) {
      const second = bytes[index];
      const third = bytes[index + 1];
      const validSecond =
        isUtf8ContinuationByte(second) &&
        !(first === 0xe0 && second < 0xa0) &&
        !(first === 0xed && second >= 0xa0);

      if (validSecond && isUtf8ContinuationByte(third)) {
        index += 2;
        chars.push(stringFromCodePoint(((first & 0x0f) << 12) | ((second & 0x3f) << 6) | (third & 0x3f)));
        continue;
      }
    }

    if (first >= 0xf0 && first <= 0xf4) {
      const second = bytes[index];
      const third = bytes[index + 1];
      const fourth = bytes[index + 2];
      const validSecond =
        isUtf8ContinuationByte(second) &&
        !(first === 0xf0 && second < 0x90) &&
        !(first === 0xf4 && second >= 0x90);

      if (validSecond && isUtf8ContinuationByte(third) && isUtf8ContinuationByte(fourth)) {
        index += 3;
        chars.push(
          stringFromCodePoint(
            ((first & 0x07) << 18) | ((second & 0x3f) << 12) | ((third & 0x3f) << 6) | (fourth & 0x3f),
          ),
        );
        continue;
      }
    }

    chars.push(utf8ReplacementChar);
  }

  return chars.join('');
};

const getUtf8MojibakeMarkerCount = (value: string) => value.match(commonUtf8MojibakePatternGlobal)?.length ?? 0;

const encodeLegacyTextForMojibakeRepair = (value: string) => {
  const bytes: number[] = [];

  for (let index = 0; index < value.length; index += 1) {
    const codeUnit = value.charCodeAt(index);

    if (codeUnit >= 0xd800 && codeUnit <= 0xdbff && index + 1 < value.length) {
      const nextCodeUnit = value.charCodeAt(index + 1);
      if (nextCodeUnit >= 0xdc00 && nextCodeUnit <= 0xdfff) {
        appendCodePointAsUtf8(0x10000 + ((codeUnit - 0xd800) << 10) + (nextCodeUnit - 0xdc00), bytes);
        index += 1;
        continue;
      }
    }

    if (codeUnit <= 0xff) {
      bytes.push(codeUnit);
      continue;
    }

    appendCodePointAsUtf8(codeUnit, bytes);
  }

  return Uint8Array.from(bytes);
};

const repairUtf8Mojibake = (value: string) => {
  const normalizedValue = stripUtf8Bom(value);
  if (!commonUtf8MojibakePattern.test(normalizedValue)) {
    return normalizedValue;
  }

  const repaired = stripUtf8Bom(decodeUtf8Bytes(encodeLegacyTextForMojibakeRepair(normalizedValue)));
  return getUtf8MojibakeMarkerCount(repaired) < getUtf8MojibakeMarkerCount(normalizedValue) ? repaired : normalizedValue;
};

const decodeUtf8Text = (bytes: Uint8Array) => repairUtf8Mojibake(decodeUtf8Bytes(bytes));

const readTextFileContent = async (uri: string) => {
  const file = new File(uri);

  try {
    return decodeUtf8Text(await file.bytes());
  } catch {
    return repairUtf8Mojibake(await file.text());
  }
};

const isContentUri = (uri: string) => uri.trim().toLowerCase().startsWith('content://');

const sanitizeExternalImportFileName = (fileName: string) =>
  fileName
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'arquivo-importado';

const getExternalImportCacheUri = (fileName: string) => {
  if (!LegacyFileSystem.cacheDirectory) {
    throw new Error('Cache directory unavailable');
  }

  const cacheDirectory = LegacyFileSystem.cacheDirectory.endsWith('/')
    ? LegacyFileSystem.cacheDirectory
    : `${LegacyFileSystem.cacheDirectory}/`;
  return `${cacheDirectory}frogs-external-import-${Date.now()}-${sanitizeExternalImportFileName(fileName)}`;
};

const readExternalFileContent = async (uri: string, fileName: string) => {
  if (!isContentUri(uri)) {
    return readTextFileContent(uri);
  }

  const cachedUri = getExternalImportCacheUri(fileName);
  try {
    await LegacyFileSystem.copyAsync({ from: uri, to: cachedUri });
    return await readTextFileContent(cachedUri);
  } finally {
    await LegacyFileSystem.deleteAsync(cachedUri, { idempotent: true }).catch(() => undefined);
  }
};

const readPickedFile = async (acceptedTypes: string | string[]) => {
  const result = await DocumentPicker.getDocumentAsync({
    type: acceptedTypes,
    copyToCacheDirectory: true,
    multiple: false,
  });

  if (result.canceled || !result.assets?.[0]) {
    return null;
  }

  const asset = result.assets[0];

  return {
    fileName: asset.name,
    content: await readTextFileContent(asset.uri),
  };
};

type RoutineJsonEnvelope = z.infer<typeof routineJsonEnvelopeSchema>;
type RoutineJsonRoutine = z.infer<typeof routineJsonRoutineSchema>;
type RoutineJsonExercise = RoutineJsonEnvelope['routine']['exercises'][number];

const normalizeRoutineImportText = (value: string | null | undefined) => value?.trim() ?? '';

const isKnownMuscleGroup = (value: string): value is MuscleGroup => muscleGroups.includes(value as MuscleGroup);
const isKnownEquipment = (value: string): value is Equipment => equipmentOptions.includes(value as Equipment);
const isKnownModality = (value: string): value is ExerciseModality => modalityOptions.includes(value as ExerciseModality);

const normalizeImportedMuscleGroup = (value: string | null | undefined, fallback: MuscleGroup = 'full_body'): MuscleGroup =>
  value && isKnownMuscleGroup(value) ? value : fallback;

const normalizeImportedEquipment = (value: string | null | undefined): Equipment =>
  value && isKnownEquipment(value) ? value : 'other';

const normalizeImportedModality = (value: string | null | undefined): ExerciseModality =>
  value && isKnownModality(value) ? value : 'strength';

const normalizeImportedSecondaryMuscles = (
  values: readonly string[],
  primaryMuscle: MuscleGroup,
): MuscleGroup[] =>
  values
    .filter(isKnownMuscleGroup)
    .filter((muscleGroup) => muscleGroup !== primaryMuscle)
    .slice(0, 4);

type ImportedExercisePlaceholderDraft = {
  preferredId?: string | null;
  name: string;
  muscleGroup: MuscleGroup;
  secondaryMuscles: MuscleGroup[];
  equipment: Equipment;
  modality: ExerciseModality;
  instructions: string;
};

type ImportedExerciseComparisonResult = {
  differenceCount: number;
  matchedExerciseId: string | null;
  matchedExerciseIsCustom: boolean | null;
};

type ExerciseComparisonRow = {
  id: string;
  created_at: string;
  slug: string;
  name: string;
  muscle_group: string;
  secondary_muscles_json: string | null;
  equipment: string;
  modality: string;
  is_custom: number;
  instructions: string | null;
};

const normalizeComparisonText = (value: string | null | undefined) =>
  normalizeRoutineImportText(value)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');

const normalizeComparisonMuscles = (values: readonly string[]) =>
  [...new Set(values.filter(isKnownMuscleGroup))].sort();

const parseComparisonSecondaryMuscles = (value: string | null | undefined) => {
  try {
    const parsed = value ? JSON.parse(value) : [];
    return Array.isArray(parsed) ? normalizeComparisonMuscles(parsed.map(String)) : [];
  } catch {
    return [];
  }
};

const countImportedExerciseDifferences = (
  draft: ImportedExercisePlaceholderDraft,
  existing: ExerciseComparisonRow,
) => {
  let differenceCount = 0;

  if (normalizeComparisonText(draft.name) !== normalizeComparisonText(existing.name)) {
    differenceCount += 1;
  }

  if (draft.muscleGroup !== normalizeImportedMuscleGroup(existing.muscle_group)) {
    differenceCount += 1;
  }

  const draftSecondary = normalizeComparisonMuscles(draft.secondaryMuscles);
  const existingSecondary = parseComparisonSecondaryMuscles(existing.secondary_muscles_json);
  if (JSON.stringify(draftSecondary) !== JSON.stringify(existingSecondary)) {
    differenceCount += 1;
  }

  if (draft.equipment !== normalizeImportedEquipment(existing.equipment)) {
    differenceCount += 1;
  }

  if (draft.modality !== normalizeImportedModality(existing.modality)) {
    differenceCount += 1;
  }

  return differenceCount;
};

const getExistingExerciseComparisonRows = () =>
  database.getAllSync<ExerciseComparisonRow>(
    `
      SELECT id, created_at, slug, name, muscle_group, secondary_muscles_json, equipment, modality, is_custom, instructions
      FROM exercises
      WHERE deleted_at IS NULL
    `,
  );

const findCanonicalStandardExerciseBySlug = (
  importedSlugValue: string | null | undefined,
  isExplicitStandard: boolean,
): ExerciseComparisonRow | null => {
  const importedSlug = normalizeRoutineImportText(importedSlugValue);
  if (!isExplicitStandard || !importedSlug) {
    return null;
  }

  return database.getFirstSync<ExerciseComparisonRow>(
    `
      SELECT id, created_at, slug, name, muscle_group, secondary_muscles_json, equipment, modality, is_custom, instructions
      FROM exercises
      WHERE slug = ? AND is_custom = 0 AND deleted_at IS NULL
      LIMIT 1
    `,
    canonicalExerciseSlug(importedSlug),
  );
};

const compareImportedExerciseWithExistingBase = (
  draft: ImportedExercisePlaceholderDraft,
): ImportedExerciseComparisonResult => {
  const normalizedName = normalizeComparisonText(draft.name);
  const candidates = getExistingExerciseComparisonRows().filter(
    (exercise) => normalizeComparisonText(exercise.name) === normalizedName,
  );

  if (candidates.length === 0) {
    return {
      differenceCount: 5,
      matchedExerciseId: null,
      matchedExerciseIsCustom: null,
    };
  }

  const [bestMatch] = candidates
    .map((candidate) => ({
      differenceCount: countImportedExerciseDifferences(draft, candidate),
      matchedExerciseId: candidate.id,
      matchedExerciseIsCustom: Number(candidate.is_custom) === 1,
    }))
    .sort((left, right) => left.differenceCount - right.differenceCount);

  return bestMatch ?? {
    differenceCount: 5,
    matchedExerciseId: null,
    matchedExerciseIsCustom: null,
  };
};

const toExerciseCandidate = (row: ExerciseComparisonRow): ImportedExerciseCandidate => ({
  id: row.id,
  createdAt: row.created_at ?? '',
  slug: row.slug ?? '',
  isCustom: Number(row.is_custom) === 1,
  name: row.name,
  muscleGroup: normalizeImportedMuscleGroup(row.muscle_group),
  secondaryMuscles: parseComparisonSecondaryMuscles(row.secondary_muscles_json),
  equipment: normalizeImportedEquipment(row.equipment),
  modality: normalizeImportedModality(row.modality),
  instructions: row.instructions,
  isStructurallyComplete: true,
});

const findCanonicalStandardCandidate = (
  candidates: readonly ImportedExerciseCandidate[],
  slug: string | null | undefined,
) => {
  const normalizedSlug = normalizeRoutineImportText(slug);
  if (!normalizedSlug) {
    return null;
  }
  const canonicalSlug = canonicalExerciseSlug(normalizedSlug);
  return candidates.find((candidate) => !candidate.isCustom && candidate.slug === canonicalSlug) ?? null;
};

const findCanonicalStandardCandidateInDatabase = (
  slug: string | null | undefined,
): ImportedExerciseCandidate | null => {
  const row = findCanonicalStandardExerciseBySlug(slug, true);
  return row ? toExerciseCandidate(row) : null;
};

const ensureCanonicalStandardCandidate = (
  slug: string | null | undefined,
): ImportedExerciseCandidate | null => {
  const normalizedSlug = normalizeRoutineImportText(slug);
  if (!normalizedSlug) {
    return null;
  }
  const canonicalSlug = canonicalExerciseSlug(normalizedSlug);
  const existing = findCanonicalStandardCandidateInDatabase(canonicalSlug);
  if (existing) {
    return existing;
  }
  const exerciseId = ensureStandardExerciseWithinTransaction(canonicalSlug, getDeviceId());
  if (!exerciseId) {
    return null;
  }
  const materialized = database.getFirstSync<ExerciseComparisonRow>(
    `
      SELECT id, created_at, slug, name, muscle_group, secondary_muscles_json, equipment, modality, is_custom, instructions
      FROM exercises
      WHERE id = ? AND is_custom = 0 AND deleted_at IS NULL
      LIMIT 1
    `,
    exerciseId,
  );
  return materialized
    ? toExerciseCandidate(materialized)
    : findBundledStandardCandidate(canonicalSlug, exerciseId);
};

const findBundledStandardCandidate = (
  slug: string | null | undefined,
  exerciseId: string | null | undefined,
): ImportedExerciseCandidate | null => {
  const normalizedSlug = normalizeRoutineImportText(slug);
  const normalizedExerciseId = normalizeRoutineImportText(exerciseId);
  if (!normalizedSlug || !normalizedExerciseId) {
    return null;
  }
  const canonicalSlug = canonicalExerciseSlug(normalizedSlug);
  const catalogEntry = exerciseCatalog.find((entry) => entry.slug === canonicalSlug);
  if (!catalogEntry) {
    return null;
  }

  return {
    id: normalizedExerciseId,
    createdAt: '',
    slug: catalogEntry.slug,
    isCustom: false,
    name: catalogEntry.name,
    muscleGroup: catalogEntry.muscleGroup,
    secondaryMuscles: catalogEntry.secondaryMuscles,
    equipment: catalogEntry.equipment,
    modality: catalogEntry.modality,
    instructions: catalogEntry.instructions,
    isStructurallyComplete: true,
  };
};

const resolveImportedExercise = ({
  identity,
  candidates,
  materializeMissingStandard = true,
}: {
  identity: ImportedExerciseIdentity;
  candidates: readonly ImportedExerciseCandidate[];
  materializeMissingStandard?: boolean;
}) => {
  const canonicalStandard = identity.isCustom === false
    ? findCanonicalStandardCandidate(candidates, identity.slug) ?? (
        materializeMissingStandard
          ? ensureCanonicalStandardCandidate(identity.slug)
          : findCanonicalStandardCandidateInDatabase(identity.slug) ??
            findBundledStandardCandidate(identity.slug, identity.sourceExerciseId)
      )
    : null;
  const effectiveCandidates = canonicalStandard && !candidates.some((candidate) => candidate.id === canonicalStandard.id)
    ? [...candidates, canonicalStandard]
    : [...candidates];
  return resolveImportedExerciseIdentity({
    imported: identity,
    canonicalStandard,
    candidates: effectiveCandidates,
  });
};

const hasCompleteStructuralIdentity = ({
  name,
  muscleGroup,
  secondaryMuscles,
  equipment,
  modality,
}: {
  name: unknown;
  muscleGroup: unknown;
  secondaryMuscles: unknown;
  equipment: unknown;
  modality: unknown;
}) => typeof name === 'string' && name.trim().length > 0 &&
  typeof muscleGroup === 'string' && isKnownMuscleGroup(muscleGroup) &&
  Array.isArray(secondaryMuscles) && secondaryMuscles.every(
    (muscle) => typeof muscle === 'string' && isKnownMuscleGroup(muscle),
  ) && secondaryMuscles.length <= 4 && !secondaryMuscles.includes(muscleGroup) &&
  typeof equipment === 'string' && isKnownEquipment(equipment) &&
  typeof modality === 'string' && isKnownModality(modality);

const importedExerciseOccurrenceKey = ({
  exerciseName,
  sourceExerciseId,
  slug,
}: {
  exerciseName: string;
  sourceExerciseId?: string | null;
  slug?: string | null;
}) => {
  const normalizedSourceId = normalizeRoutineImportText(sourceExerciseId);
  if (normalizedSourceId) {
    return `source-${normalizedSourceId}`;
  }
  const normalizedSlug = normalizeRoutineImportText(slug);
  if (normalizedSlug) {
    return `slug-${canonicalExerciseSlug(normalizedSlug)}`;
  }
  return `name-${slugify(exerciseName) || simpleChecksum(exerciseName)}`;
};

const assertConsistentImportedExerciseOccurrences = (
  occurrences: { key: string; identity: ImportedExerciseIdentity }[],
) => {
  const validation = validateImportedExerciseOccurrenceSet(occurrences);
  if (validation.status === 'conflict') {
    throw new Error('O arquivo contém identidades contraditórias para o mesmo exercício.');
  }
};

const validateImportedExerciseOccurrenceSet = (
  occurrences: { key: string; identity: ImportedExerciseIdentity }[],
) => validateImportedExerciseOccurrences(occurrences.flatMap(({ key, identity }) => {
  const sourceExerciseId = normalizeRoutineImportText(identity.sourceExerciseId);
  const slug = normalizeRoutineImportText(identity.slug);
  const expanded: { key: string; identity: ImportedExerciseIdentity }[] = [];
  if (sourceExerciseId) {
    expanded.push({ key: `source-${sourceExerciseId}`, identity });
  }
  if (slug) {
    expanded.push({
      key: `slug-${canonicalExerciseSlug(slug)}`,
      identity: { ...identity, sourceExerciseId: undefined },
    });
  }
  return expanded.length > 0 ? expanded : [{ key, identity }];
}));

const parseImportedSecondaryMuscleIdentity = (value: string | null | undefined) => {
  if (value == null) {
    return { values: [] as MuscleGroup[], valid: false };
  }
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed) || !parsed.every((muscle) => typeof muscle === 'string' && isKnownMuscleGroup(muscle))) {
      return { values: [] as MuscleGroup[], valid: false };
    }
    return { values: parsed as MuscleGroup[], valid: true };
  } catch {
    return { values: [] as MuscleGroup[], valid: false };
  }
};

const createImportedExercisePlaceholder = (draft: ImportedExercisePlaceholderDraft) => {
  const base = createEntityBase();
  const exerciseName = normalizeRoutineImportText(draft.name) || 'Exercício importado';
  const preferredId = normalizeRoutineImportText(draft.preferredId);
  const exerciseId = preferredId && !findExerciseById(preferredId) ? preferredId : createId();
  const slug = buildCustomExerciseSlug(exerciseId);

  database.runSync(
    `
      INSERT INTO exercises (
        id, created_at, updated_at, deleted_at, version, schema_version, remote_id, sync_state, last_exported_at, origin_device_id,
        slug, name, muscle_group, secondary_muscles_json, equipment, modality, is_custom, instructions
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    exerciseId,
    base.createdAt,
    base.updatedAt,
    null,
    base.version,
    base.schemaVersion,
    null,
    base.syncState,
    null,
    base.originDeviceId,
    slug,
    exerciseName,
    draft.muscleGroup,
    JSON.stringify(draft.secondaryMuscles),
    draft.equipment,
    draft.modality,
    1,
    normalizeRoutineImportText(draft.instructions),
  );

  return exerciseId;
};

const buildImportedRoutineExerciseDraft = (exercise: RoutineJsonExercise): ImportedExercisePlaceholderDraft => {
  const muscleGroup = normalizeImportedMuscleGroup(exercise.exercise.muscleGroup);

  return {
    preferredId: exercise.exerciseId ?? exercise.exercise.id,
    name: exercise.exercise.name,
    muscleGroup,
    secondaryMuscles: normalizeImportedSecondaryMuscles(exercise.exercise.secondaryMuscles ?? [], muscleGroup),
    equipment: normalizeImportedEquipment(exercise.exercise.equipment),
    modality: normalizeImportedModality(exercise.exercise.modality),
    instructions: normalizeRoutineImportText(exercise.exercise.instructions ?? ''),
  };
};

const buildImportedRoutineExerciseIdentity = (exercise: RoutineJsonExercise): ImportedExerciseIdentity => {
  const rawSecondaryMuscles = exercise.exercise.secondaryMuscles;
  const isComplete = hasCompleteStructuralIdentity({
    name: exercise.exercise.name,
    muscleGroup: exercise.exercise.muscleGroup,
    secondaryMuscles: rawSecondaryMuscles,
    equipment: exercise.exercise.equipment,
    modality: exercise.exercise.modality,
  });
  const draft = buildImportedRoutineExerciseDraft(exercise);
  return {
    sourceExerciseId: exercise.exercise.id ?? exercise.exerciseId,
    slug: exercise.exercise.slug,
    isCustom: exercise.exercise.isCustom,
    name: draft.name,
    muscleGroup: draft.muscleGroup,
    secondaryMuscles: isComplete
      ? (rawSecondaryMuscles as MuscleGroup[])
      : draft.secondaryMuscles,
    equipment: draft.equipment,
    modality: draft.modality,
    isStructurallyComplete: isComplete,
  };
};

const buildImportedWorkoutExerciseIdentity = (
  parsed: ParsedWorkoutCsvRow,
  identityContract: WorkoutCsvIdentityContract,
): ImportedExerciseIdentity => {
  const muscleGroup = normalizeImportedMuscleGroup(parsed.muscle_group);
  const secondaryIdentity = parseImportedSecondaryMuscleIdentity(parsed.secondary_muscles_json);
  return {
    sourceExerciseId: parsed.exercise_id,
    slug: parsed.exercise_slug,
    isCustom: identityContract === 'versioned'
      ? parsed.exercise_is_custom === '1'
      : undefined,
    name: parsed.exercise_name,
    muscleGroup,
    secondaryMuscles: secondaryIdentity.valid
      ? secondaryIdentity.values
      : normalizeImportedSecondaryMuscles(secondaryIdentity.values, muscleGroup),
    equipment: normalizeImportedEquipment(parsed.equipment),
    modality: normalizeImportedModality(parsed.modality),
    isStructurallyComplete: identityContract !== 'invalid' && hasCompleteStructuralIdentity({
      name: parsed.exercise_name,
      muscleGroup: parsed.muscle_group,
      secondaryMuscles: secondaryIdentity.valid ? secondaryIdentity.values : null,
      equipment: parsed.equipment,
      modality: parsed.modality,
    }),
  };
};

const backupRowString = (row: Record<string, unknown>, key: string) => {
  const value = row[key];
  return typeof value === 'string' ? value : value == null ? '' : String(value);
};

const backupRowNumber = (row: Record<string, unknown>, key: string) => {
  const value = row[key];
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const buildImportedBackupExerciseDraft = (row: Record<string, unknown>): ImportedExercisePlaceholderDraft => {
  const muscleGroup = normalizeImportedMuscleGroup(backupRowString(row, 'muscle_group'));

  return {
    preferredId: backupRowString(row, 'id'),
    name: normalizeRoutineImportText(backupRowString(row, 'name')) || 'Exercício importado',
    muscleGroup,
    secondaryMuscles: normalizeImportedSecondaryMuscles(
      parseJsonStringArray(backupRowString(row, 'secondary_muscles_json')),
      muscleGroup,
    ),
    equipment: normalizeImportedEquipment(backupRowString(row, 'equipment')),
    modality: normalizeImportedModality(backupRowString(row, 'modality')),
    instructions: normalizeRoutineImportText(backupRowString(row, 'instructions')),
  };
};

const buildImportedBackupExerciseIdentity = (row: Record<string, unknown>): ImportedExerciseIdentity => {
  const draft = buildImportedBackupExerciseDraft(row);
  const secondaryIdentity = parseImportedSecondaryMuscleIdentity(
    Object.prototype.hasOwnProperty.call(row, 'secondary_muscles_json')
      ? backupRowString(row, 'secondary_muscles_json')
      : undefined,
  );
  const hasIsCustom = Object.prototype.hasOwnProperty.call(row, 'is_custom');
  const rawIsCustom = backupRowNumber(row, 'is_custom');
  return {
    sourceExerciseId: backupRowString(row, 'id') || undefined,
    slug: backupRowString(row, 'slug') || undefined,
    isCustom: hasIsCustom && (rawIsCustom === 0 || rawIsCustom === 1)
      ? rawIsCustom === 1
      : undefined,
    name: draft.name,
    muscleGroup: draft.muscleGroup,
    secondaryMuscles: secondaryIdentity.valid ? secondaryIdentity.values : draft.secondaryMuscles,
    equipment: draft.equipment,
    modality: draft.modality,
    isStructurallyComplete: hasCompleteStructuralIdentity({
      name: row.name,
      muscleGroup: row.muscle_group,
      secondaryMuscles: secondaryIdentity.valid ? secondaryIdentity.values : null,
      equipment: row.equipment,
      modality: row.modality,
    }),
  };
};

const findOrCreateImportedRoutineFolder = (folderName: string | null | undefined) => {
  const trimmedFolderName = normalizeRoutineImportText(folderName);
  if (!trimmedFolderName) {
    return { id: null, created: false };
  }

  const existingFolder = database.getFirstSync<{ id: string }>(
    'SELECT id FROM routine_folders WHERE lower(name) = lower(?) AND deleted_at IS NULL LIMIT 1',
    trimmedFolderName,
  );
  if (existingFolder) {
    return { id: existingFolder.id, created: false };
  }

  const folderBase = createEntityBase();
  const nextSortOrder =
    database.getFirstSync<{ next_sort_order: number }>(
      'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_sort_order FROM routine_folders WHERE deleted_at IS NULL',
    )?.next_sort_order ?? 0;

  database.runSync(
    `
      INSERT INTO routine_folders (
        id, created_at, updated_at, deleted_at, version, schema_version, remote_id, sync_state, last_exported_at, origin_device_id,
        name, color_token, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    folderBase.id,
    folderBase.createdAt,
    folderBase.updatedAt,
    null,
    folderBase.version,
    folderBase.schemaVersion,
    null,
    folderBase.syncState,
    null,
    folderBase.originDeviceId,
    trimmedFolderName,
    'blue',
    nextSortOrder,
  );

  return { id: folderBase.id, created: true };
};

const parseRoutineJsonImportRoutines = (content: string): RoutineJsonRoutine[] => {
  const parsedJson = JSON.parse(content) as { kind?: unknown };

  if (parsedJson.kind === 'frog_routines') {
    const parsedBatch = routinesJsonEnvelopeSchema.parse(parsedJson);
    if (parsedBatch.routines.length === 0) {
      throw new Error('empty routines batch');
    }
    return parsedBatch.routines;
  }

  const parsedSingle = routineJsonEnvelopeSchema.parse(parsedJson);
  return [parsedSingle.routine];
};

const assertRoutineExerciseSourceIdsConsistent = (routines: readonly RoutineJsonRoutine[]) => {
  routines.forEach((routine) => {
    routine.exercises.forEach((exercise) => {
      const outerExerciseId = normalizeRoutineImportText(exercise.exerciseId);
      const embeddedExerciseId = normalizeRoutineImportText(exercise.exercise.id);
      if (outerExerciseId && embeddedExerciseId && outerExerciseId !== embeddedExerciseId) {
        throw new Error('A rotina contém IDs contraditórios para o mesmo exercício.');
      }
    });
  });
};

const importRoutineJsonContent = (content: string, fileName: string): ImportJobResult => {
  const checksum = simpleChecksum(content);

  try {
    const routinesToImport = parseRoutineJsonImportRoutines(content);
    assertRoutineExerciseSourceIdsConsistent(routinesToImport);
    const importedRoutineIds: string[] = [];
    const importedRoutineExerciseIds: string[] = [];
    const createdRoutineFolderIds: string[] = [];
    const placeholderExerciseIds: string[] = [];
    const reviewGroupsByKey = new Map<string, ImportReviewGroupSummary>();
    const exerciseResolutionByReviewKey = new Map<string, { placeholderExerciseId: string; resolvedExerciseId: string }>();
    const auditItems: { routineId: string; originalRoutineId: string | null; exercises: number }[] = [];
    let exercisesCount = 0;
    let completedResult!: ImportJobResult;
    const exerciseCandidates = getExistingExerciseComparisonRows().map(toExerciseCandidate);

    assertConsistentImportedExerciseOccurrences(
      routinesToImport.flatMap((routine) => routine.exercises.map((exercise) => ({
        key: importedExerciseOccurrenceKey({
          exerciseName: exercise.exercise.name,
          sourceExerciseId: exercise.exercise.id ?? exercise.exerciseId,
          slug: exercise.exercise.slug,
        }),
        identity: buildImportedRoutineExerciseIdentity(exercise),
      }))),
    );

    runInTransaction({
      operation: 'dataTransfer.importRoutine',
      mode: 'immediate',
      errorCode: 'import_routine_failed',
    }, () => {
      routinesToImport.forEach((routine) => {
        const routineBase = createEntityBase();
        const folder = findOrCreateImportedRoutineFolder(routine.folderName);
        if (folder.id && folder.created) {
          createdRoutineFolderIds.push(folder.id);
        }

        const exercises = routine.exercises.map((exercise, index) => {
          const setTypes = normalizeRoutineSetTypes({
            setTypes: exercise.setTypes,
            targetSets: exercise.targetSets,
            warmupEnabled: exercise.warmupEnabled,
          });
          const importedName = normalizeRoutineImportText(exercise.exercise.name) || 'Exercício importado';
          const reviewKey = importReviewGroupKeyByIdentity({
            exerciseName: importedName,
            sourceExerciseId: exercise.exercise.id ?? exercise.exerciseId,
            slug: exercise.exercise.slug,
            isCustom: exercise.exercise.isCustom,
          });
          let resolution = exerciseResolutionByReviewKey.get(reviewKey);
          if (!resolution) {
            const draft = buildImportedRoutineExerciseDraft(exercise);
            const identityResolution = resolveImportedExercise({
              identity: buildImportedRoutineExerciseIdentity(exercise),
              candidates: exerciseCandidates,
            });
            if (identityResolution.status === 'resolved') {
              resolution = {
                placeholderExerciseId: identityResolution.exerciseId,
                resolvedExerciseId: identityResolution.exerciseId,
              };
            } else {
              const comparison = compareImportedExerciseWithExistingBase(draft);
              const placeholderExerciseId = createImportedExercisePlaceholder(draft);
              resolution = {
                placeholderExerciseId,
                resolvedExerciseId: placeholderExerciseId,
              };
              placeholderExerciseIds.push(placeholderExerciseId);
              reviewGroupsByKey.set(reviewKey, {
                key: reviewKey,
                importedName,
                placeholderExerciseId,
                workoutExerciseIds: [],
                routineExerciseIds: [],
                status: 'pending',
                differenceCount: comparison.differenceCount,
                matchedExerciseId: null,
                resolvedExerciseId: null,
              });
            }
            exerciseResolutionByReviewKey.set(reviewKey, resolution);
          }

          return {
            ...exercise,
            exerciseId: resolution.resolvedExerciseId,
            reviewKey: reviewGroupsByKey.has(reviewKey) ? reviewKey : null,
            sortOrder: index,
            setTypes,
          };
        });
        const routineHasReview = exercises.some((exercise) => Boolean(exercise.reviewKey));

        database.runSync(
          `
            INSERT INTO routines (
              id, created_at, updated_at, deleted_at, version, schema_version, remote_id, sync_state, last_exported_at, origin_device_id,
              folder_id, name, description, source, estimated_minutes, is_archived
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `,
          routineBase.id,
          routineBase.createdAt,
          routineBase.updatedAt,
          null,
          routineBase.version,
          routineBase.schemaVersion,
          null,
          routineBase.syncState,
          null,
          routineBase.originDeviceId,
          folder.id,
          routine.name.trim(),
          normalizeRoutineImportText(routine.description),
          'copied',
          Math.max(20, exercises.length * 9),
          routineHasReview ? 1 : 0,
        );

        exercises.forEach((exercise) => {
          const routineExerciseBase = createEntityBase();
          importedRoutineExerciseIds.push(routineExerciseBase.id);
          database.runSync(
            `
              INSERT INTO routine_exercises (
                id, created_at, updated_at, deleted_at, version, schema_version, remote_id, sync_state, last_exported_at, origin_device_id,
                routine_id, exercise_id, sort_order, target_sets, target_reps_label, rest_seconds, cardio_duration_seconds, cardio_distance_meters, cardio_speed, cardio_elevation,
                note, private_link, superset_group, warmup_enabled, set_type_sequence_json
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `,
            routineExerciseBase.id,
            routineExerciseBase.createdAt,
            routineExerciseBase.updatedAt,
            null,
            routineExerciseBase.version,
            routineExerciseBase.schemaVersion,
            null,
            routineExerciseBase.syncState,
            null,
            routineExerciseBase.originDeviceId,
            routineBase.id,
            exercise.exerciseId,
            exercise.sortOrder,
            countRoutineTargetSets(exercise.setTypes),
            exercise.targetRepsLabel.trim(),
            exercise.restSeconds,
            exercise.cardioDurationSeconds,
            exercise.cardioDistanceMeters,
            exercise.cardioSpeed,
            exercise.cardioElevation,
            normalizeRoutineImportText(exercise.note),
            normalizeRoutineImportText(exercise.privateLink),
            normalizeRoutineImportText(exercise.supersetGroup),
            hasRoutineWarmup(exercise.setTypes) ? 1 : 0,
            stringifyRoutineSetTypes(exercise.setTypes),
          );

          if (exercise.reviewKey) {
            reviewGroupsByKey.get(exercise.reviewKey)?.routineExerciseIds?.push(routineExerciseBase.id);
          }
        });

        importedRoutineIds.push(routineBase.id);
        exercisesCount += routine.exercises.length;
        auditItems.push({
          routineId: routineBase.id,
          originalRoutineId: routine.id ?? null,
          exercises: routine.exercises.length,
        });
      });

      const insertedCount = importedRoutineIds.length;
      const reviewSummary: ImportReviewSummary | undefined = reviewGroupsByKey.size > 0
        ? {
            insertedCount,
            skippedCount: 0,
            workoutIds: [],
            routineIds: importedRoutineIds,
            routineExerciseIds: importedRoutineExerciseIds,
            createdRoutineFolderIds,
            placeholderExerciseIds,
            exerciseGroups: [...reviewGroupsByKey.values()],
          }
        : undefined;
      completedResult = {
        sourceType: 'frog_routine_json',
        fileName,
        status: reviewSummary ? 'pending_review' : 'success',
        insertedCount,
        skippedCount: 0,
        errors: [],
      };
      const importJobId = recordImportJob(completedResult, checksum, fileName, reviewSummary ?? {
        insertedCount,
        skippedCount: 0,
        routineId: importedRoutineIds[0] ?? null,
        routineIds: importedRoutineIds,
        exercisesCount,
      });
      if (reviewSummary) {
        completedResult.reviewJobId = importJobId;
      }
      auditItems.forEach((item) => {
        writeAuditLog('routine', item.routineId, 'imported_json', {
          fileName,
          originalRoutineId: item.originalRoutineId,
          exercises: item.exercises,
          status: completedResult.status,
        });
      });
    });

    return completedResult;
  } catch {
    const result: ImportJobResult = {
      sourceType: 'frog_routine_json',
      fileName,
      status: 'failed',
      insertedCount: 0,
      skippedCount: 0,
      errors: ['Formato de JSON de rotina não reconhecido. Use um JSON de rotina exportado pelo Frogs.'],
    };
    recordImportJob(result, checksum, fileName);
    return result;
  }
};

const hasConsistentWorkoutCsvRelationships = (rows: readonly ParsedWorkoutCsvRow[]) => {
  const exerciseBlockOwnerById = new Map<string, { workoutId: string; sourceExerciseId: string }>();
  const setOwnerById = new Map<string, string>();

  for (const row of rows) {
    const exerciseBlockOwner = exerciseBlockOwnerById.get(row.workout_exercise_id);
    if (
      exerciseBlockOwner &&
      (
        exerciseBlockOwner.workoutId !== row.workout_id ||
        exerciseBlockOwner.sourceExerciseId !== row.exercise_id
      )
    ) {
      return false;
    }
    exerciseBlockOwnerById.set(row.workout_exercise_id, {
      workoutId: row.workout_id,
      sourceExerciseId: row.exercise_id,
    });

    const setOwner = setOwnerById.get(row.set_id);
    if (setOwner && setOwner !== row.workout_exercise_id) {
      return false;
    }
    setOwnerById.set(row.set_id, row.workout_exercise_id);
  }

  for (const [workoutExerciseId, owner] of exerciseBlockOwnerById) {
    const existing = database.getFirstSync<{ workout_id: string }>(
      'SELECT workout_id FROM workout_exercises WHERE id = ? LIMIT 1',
      workoutExerciseId,
    );
    if (existing && existing.workout_id !== owner.workoutId) {
      return false;
    }
  }

  for (const [setId, workoutExerciseId] of setOwnerById) {
    const existing = database.getFirstSync<{ workout_exercise_id: string }>(
      'SELECT workout_exercise_id FROM set_entries WHERE id = ? LIMIT 1',
      setId,
    );
    if (existing && existing.workout_exercise_id !== workoutExerciseId) {
      return false;
    }
  }

  return true;
};

const insertWorkoutCsvRows = (
  rows: Record<string, string>[],
  fileName: string,
  checksum: string,
  options: { reviewExercises?: boolean } = {},
): ImportJobResult => {
  const parsedRows = rows.map((row) => workoutRowSchema.parse(row));
  const identityContract = detectWorkoutCsvIdentityContract(parsedRows);
  const identityValidation = validateImportedExerciseOccurrenceSet(parsedRows.map((parsed) => ({
    key: importedExerciseOccurrenceKey({
      exerciseName: parsed.exercise_name,
      sourceExerciseId: parsed.exercise_id,
      slug: parsed.exercise_slug,
    }),
    identity: buildImportedWorkoutExerciseIdentity(parsed, identityContract),
  })));
  if (identityValidation.status === 'conflict') {
    const failedResult: ImportJobResult = {
      sourceType: 'frog_workouts_csv',
      fileName,
      status: 'failed',
      insertedCount: 0,
      skippedCount: 0,
      errors: ['O arquivo contém identidades contraditórias para o mesmo exercício.'],
    };
    recordImportJob(failedResult, checksum, fileName);
    return failedResult;
  }
  if (!hasConsistentWorkoutCsvRelationships(parsedRows)) {
    const failedResult: ImportJobResult = {
      sourceType: 'frog_workouts_csv',
      fileName,
      status: 'failed',
      insertedCount: 0,
      skippedCount: 0,
      errors: ['O arquivo contém relações contraditórias entre treinos, exercícios e séries.'],
    };
    recordImportJob(failedResult, checksum, fileName);
    return failedResult;
  }
  const result: ImportJobResult = {
    sourceType: 'frog_workouts_csv',
    fileName,
    status: 'success',
    insertedCount: 0,
    skippedCount: 0,
    errors: [],
  };

  const importedWorkoutIds: string[] = [];
  const placeholderExerciseIds: string[] = [];
  const reviewGroupsByKey = new Map<string, ImportReviewGroupSummary>();
  const exerciseResolutionByKey = new Map<string, string>();
  let reviewSummary: ImportReviewSummary | undefined;
  let importJobId: string | null = null;
  const existingWorkoutIds = new Set(
    database
      .getAllSync<{ id: string }>('SELECT id FROM workouts')
      .map((row) => row.id),
  );
  const insertedWorkoutIds = new Set<string>();
  const exerciseCandidates = getExistingExerciseComparisonRows().map(toExerciseCandidate);

  runInTransaction({
    operation: 'dataTransfer.importWorkouts',
    mode: 'immediate',
    errorCode: 'import_workouts_failed',
  }, () => {
    parsedRows.forEach((parsed) => {

      if (existingWorkoutIds.has(parsed.workout_id)) {
        result.skippedCount += 1;
        return;
      }

      const parsedIsCustom = identityContract === 'versioned'
        ? parsed.exercise_is_custom === '1'
        : undefined;
      const importedExerciseKey = importReviewGroupKeyByIdentity({
        exerciseName: parsed.exercise_name,
        sourceExerciseId: parsed.exercise_id,
        slug: parsed.exercise_slug,
        isCustom: parsedIsCustom,
      });

      if (!insertedWorkoutIds.has(parsed.workout_id)) {
        const base = createEntityBase();
        database.runSync(
          `
            INSERT INTO workouts (
              id, created_at, updated_at, deleted_at, version, schema_version, remote_id, sync_state, last_exported_at, origin_device_id,
              routine_id, title, status, source, started_at, ended_at, duration_seconds, general_note, total_volume, total_reps, total_distance_meters
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `,
          parsed.workout_id,
          base.createdAt,
          base.updatedAt,
          null,
          base.version,
          base.schemaVersion,
          null,
          base.syncState,
          null,
          base.originDeviceId,
          null,
          parsed.workout_title,
          parsed.workout_status,
          parsed.workout_source,
          parsed.workout_started_at,
          parsed.workout_ended_at || parsed.workout_started_at,
          parsed.workout_duration_seconds,
          parsed.workout_note,
          0,
          0,
          0,
        );

        importedWorkoutIds.push(parsed.workout_id);
        insertedWorkoutIds.add(parsed.workout_id);
      }

      const exerciseAlreadyInserted = database.getFirstSync<{ id: string }>(
        'SELECT id FROM workout_exercises WHERE id = ? LIMIT 1',
        parsed.workout_exercise_id,
      );

      if (!exerciseAlreadyInserted) {
        let resolvedExerciseId = parsed.exercise_id;

        if (options.reviewExercises) {
          let resolvedExerciseIdForKey = exerciseResolutionByKey.get(importedExerciseKey);

          if (!resolvedExerciseIdForKey) {
            const muscleGroup = normalizeImportedMuscleGroup(parsed.muscle_group);
            const secondaryIdentity = parseImportedSecondaryMuscleIdentity(parsed.secondary_muscles_json);
            const draft: ImportedExercisePlaceholderDraft = {
              preferredId: parsed.exercise_id,
              name: parsed.exercise_name,
              muscleGroup,
              secondaryMuscles: normalizeImportedSecondaryMuscles(
                secondaryIdentity.values,
                muscleGroup,
              ),
              equipment: normalizeImportedEquipment(parsed.equipment),
              modality: normalizeImportedModality(parsed.modality),
              instructions: normalizeRoutineImportText(parsed.instructions),
            };
            const identityResolution = resolveImportedExercise({
              identity: buildImportedWorkoutExerciseIdentity(parsed, identityContract),
              candidates: exerciseCandidates,
            });
            if (identityResolution.status === 'resolved') {
              resolvedExerciseIdForKey = identityResolution.exerciseId;
            } else {
              const comparison = compareImportedExerciseWithExistingBase(draft);
              const placeholderExerciseId = createImportedExercisePlaceholder(draft);
              placeholderExerciseIds.push(placeholderExerciseId);
              reviewGroupsByKey.set(importedExerciseKey, {
                key: importedExerciseKey,
                importedName: parsed.exercise_name,
                placeholderExerciseId,
                workoutExerciseIds: [],
                status: 'pending',
                differenceCount: comparison.differenceCount,
                matchedExerciseId: null,
                resolvedExerciseId: null,
              });
              resolvedExerciseIdForKey = placeholderExerciseId;
            }
            exerciseResolutionByKey.set(importedExerciseKey, resolvedExerciseIdForKey);
          }

          resolvedExerciseId = resolvedExerciseIdForKey;
        } else {
          resolvedExerciseId = ensureExerciseExists(
            parsed.exercise_id,
            parsed.exercise_name,
            normalizeImportedMuscleGroup(parsed.muscle_group),
          );
        }

        const base = createEntityBase();
        database.runSync(
          `
            INSERT INTO workout_exercises (
              id, created_at, updated_at, deleted_at, version, schema_version, remote_id, sync_state, last_exported_at, origin_device_id,
              workout_id, exercise_id, sort_order, note, rest_seconds, previous_performance, superset_group
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `,
          parsed.workout_exercise_id,
          base.createdAt,
          base.updatedAt,
          null,
          base.version,
          base.schemaVersion,
          null,
          base.syncState,
          null,
          base.originDeviceId,
          parsed.workout_id,
          resolvedExerciseId,
          parsed.exercise_sort_order,
          parsed.exercise_note,
          parsed.rest_seconds,
          parsed.previous_performance,
          parsed.superset_group,
        );

        if (options.reviewExercises && reviewGroupsByKey.has(importedExerciseKey)) {
          reviewGroupsByKey.get(importedExerciseKey)?.workoutExerciseIds.push(parsed.workout_exercise_id);
        }
      }

      const setExists = database.getFirstSync<{ id: string }>('SELECT id FROM set_entries WHERE id = ? LIMIT 1', parsed.set_id);
      if (setExists) {
        result.skippedCount += 1;
        return;
      }

      const base = createEntityBase();
      database.runSync(
        `
          INSERT INTO set_entries (
            id, created_at, updated_at, deleted_at, version, schema_version, remote_id, sync_state, last_exported_at, origin_device_id,
            workout_exercise_id, set_index, type, reps, weight_kg, duration_seconds, distance_meters, speed, elevation, rpe, completed_at, is_completed
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
        parsed.set_id,
        base.createdAt,
        base.updatedAt,
        null,
        base.version,
        base.schemaVersion,
        null,
        base.syncState,
        null,
        base.originDeviceId,
        parsed.workout_exercise_id,
        parsed.set_index,
        parsed.set_type,
        parsed.reps,
        parsed.weight_kg,
        parsed.duration_seconds,
        parsed.distance_meters,
        parsed.speed,
        parsed.elevation,
        parsed.rpe,
        parsed.is_completed === 1 ? parsed.workout_ended_at || parsed.workout_started_at : null,
        parsed.is_completed,
      );

      result.insertedCount += 1;
    });

    recomputeWorkoutTotals(importedWorkoutIds);
    reviewSummary = options.reviewExercises && reviewGroupsByKey.size > 0
      ? {
          insertedCount: result.insertedCount,
          skippedCount: result.skippedCount,
          workoutIds: importedWorkoutIds,
          placeholderExerciseIds,
          exerciseGroups: [...reviewGroupsByKey.values()],
        }
      : undefined;

    if (reviewSummary) {
      result.status = 'pending_review';
    }

    importJobId = recordImportJob(result, checksum, fileName, reviewSummary);
    if (result.status === 'pending_review') {
      result.reviewJobId = importJobId;
    }
  });

  refreshImportedWorkoutDerivedData(importedWorkoutIds);

  return result;
};

const insertMeasurementCsvRows = (rows: Record<string, string>[], fileName: string, checksum: string): ImportJobResult => {
  const result: ImportJobResult = {
    sourceType: 'frog_measurements_csv',
    fileName,
    status: 'success',
    insertedCount: 0,
    skippedCount: 0,
    errors: [],
  };

  const user = getAppUser();
  if (!user) {
    throw new Error('User not initialized');
  }

  runInTransaction({
    operation: 'dataTransfer.importMeasurements',
    mode: 'immediate',
    errorCode: 'import_measurements_failed',
  }, () => {
    rows.forEach((row) => {
      const parsed = measurementRowSchema.parse(row);
      const existing = database.getFirstSync<{ id: string }>(
        'SELECT id FROM body_measurements WHERE id = ? LIMIT 1',
        parsed.measurement_id,
      );

      if (existing) {
        result.skippedCount += 1;
        return;
      }

      const base = createEntityBase();
      database.runSync(
        `
          INSERT INTO body_measurements (
            id, created_at, updated_at, deleted_at, version, schema_version, remote_id, sync_state, last_exported_at, origin_device_id,
            user_id, recorded_at, weight_kg, chest_cm, waist_cm, hips_cm, left_biceps_cm, right_biceps_cm, thigh_cm, note
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
        parsed.measurement_id,
        base.createdAt,
        base.updatedAt,
        null,
        base.version,
        base.schemaVersion,
        null,
        base.syncState,
        null,
        base.originDeviceId,
        user.id,
        parsed.recorded_at,
        parsed.weight_kg,
        parsed.chest_cm,
        parsed.waist_cm,
        parsed.hips_cm,
        parsed.left_biceps_cm,
        parsed.right_biceps_cm ?? parsed.arm_cm,
        parsed.thigh_cm,
        parsed.note,
      );

      result.insertedCount += 1;
    });

    recordImportJob(result, checksum, fileName);
  });

  refreshAnalyticsCaches();
  return result;
};

const hevyMonthIndexes: Record<string, number> = {
  jan: 0,
  janeiro: 0,
  feb: 1,
  fev: 1,
  fevereiro: 1,
  mar: 2,
  marco: 2,
  apr: 3,
  abr: 3,
  abril: 3,
  may: 4,
  mai: 4,
  maio: 4,
  jun: 5,
  junho: 5,
  jul: 6,
  julho: 6,
  aug: 7,
  ago: 7,
  agosto: 7,
  sep: 8,
  set: 8,
  setembro: 8,
  oct: 9,
  out: 9,
  outubro: 9,
  nov: 10,
  novembro: 10,
  dec: 11,
  dez: 11,
  dezembro: 11,
};

const normalizeHevyMonth = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

const parseHevyDateTime = (value: string, rowNumber: number, fieldName: string) => {
  const match = value.trim().match(/^(\d{1,2})\s+([^\s]+)\s+(\d{4}),\s*(\d{1,2}):(\d{2})$/);
  if (!match) {
    throw new Error(`Linha ${rowNumber} do Hevy CSV tem ${fieldName} invalido.`);
  }

  const [, dayText, monthText, yearText, hourText, minuteText] = match;
  const monthIndex = hevyMonthIndexes[normalizeHevyMonth(monthText)];
  if (monthIndex == null) {
    throw new Error(`Linha ${rowNumber} do Hevy CSV tem ${fieldName} invalido.`);
  }

  const day = Number(dayText);
  const year = Number(yearText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const parsed = new Date(year, monthIndex, day, hour, minute);

  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== monthIndex ||
    parsed.getDate() !== day ||
    parsed.getHours() !== hour ||
    parsed.getMinutes() !== minute
  ) {
    throw new Error(`Linha ${rowNumber} do Hevy CSV tem ${fieldName} invalido.`);
  }

  return parsed;
};

const toDistanceMeters = (distanceKm: string | undefined) => {
  const parsed = parseNullableImportNumber(distanceKm);
  return parsed == null ? null : parsed * 1000;
};

const importReviewGroupKey = (exerciseName: string) => slugify(exerciseName) || `exercise-${simpleChecksum(exerciseName)}`;

const importReviewGroupKeyByIdentity = ({
  exerciseName,
  sourceExerciseId,
  slug,
  isCustom,
}: {
  exerciseName: string;
  sourceExerciseId?: string | null;
  slug?: string | null;
  isCustom?: boolean;
}) => {
  const normalizedSlug = normalizeRoutineImportText(slug);
  if (isCustom === false && normalizedSlug) {
    const canonicalSlug = canonicalExerciseSlug(normalizedSlug);
    return `standard-${slugify(canonicalSlug) || simpleChecksum(canonicalSlug)}`;
  }

  const normalizedSourceId = normalizeRoutineImportText(sourceExerciseId);
  if (normalizedSourceId) {
    const origin = isCustom === true ? 'custom' : 'unresolved';
    return `${origin}-${slugify(normalizedSourceId) || simpleChecksum(normalizedSourceId)}`;
  }

  if (normalizedSlug) {
    const origin = isCustom === true ? 'custom' : 'unresolved';
    return `${origin}-slug-${slugify(normalizedSlug) || simpleChecksum(normalizedSlug)}`;
  }

  const origin = isCustom === true ? 'custom' : 'unresolved';
  return `${origin}-name-${importReviewGroupKey(exerciseName)}`;
};

type ReviewableImportSourceType = Extract<
  ImportSourceType,
  'hevy_csv' | 'frog_workouts_csv' | 'frog_routine_json' | 'frog_backup_json'
>;

const isReviewableImportSourceType = (sourceType: ImportSourceType): sourceType is ReviewableImportSourceType =>
  sourceType === 'hevy_csv' ||
  sourceType === 'frog_workouts_csv' ||
  sourceType === 'frog_routine_json' ||
  sourceType === 'frog_backup_json';

type ImportJobRow = {
  id: string;
  source_type: ImportSourceType;
  file_name: string;
  status: ImportJobResult['status'];
  summary_json: string | null;
};

const normalizeImportReviewStatus = (status: unknown): ImportReviewGroupSummary['status'] =>
  status === 'matched' || status === 'auto_matched' || status === 'replaced' || status === 'edited'
    ? status
    : 'pending';

const normalizeImportReviewGroup = (group: Partial<ImportReviewGroupSummary>): ImportReviewGroupSummary => {
  const workoutExerciseIds = Array.isArray(group.workoutExerciseIds) ? group.workoutExerciseIds.map(String) : [];
  const routineExerciseIds = Array.isArray(group.routineExerciseIds) ? group.routineExerciseIds.map(String) : [];
  const parsedDifferenceCount = Number(group.differenceCount);

  return {
    key: String(group.key ?? ''),
    importedName: String(group.importedName ?? ''),
    placeholderExerciseId: String(group.placeholderExerciseId ?? ''),
    workoutExerciseIds,
    routineExerciseIds,
    status: normalizeImportReviewStatus(group.status),
    differenceCount: Number.isFinite(parsedDifferenceCount)
      ? parsedDifferenceCount
      : workoutExerciseIds.length + routineExerciseIds.length,
    matchedExerciseId: group.matchedExerciseId ? String(group.matchedExerciseId) : null,
    resolvedExerciseId: group.resolvedExerciseId ? String(group.resolvedExerciseId) : null,
  };
};

const normalizeBackupRestoreReviewSummary = (value: unknown): ImportReviewSummary['backupRestore'] => {
  if (!value || typeof value !== 'object') {
    return undefined;
  }

  const raw = value as {
    envelope?: unknown;
    exerciseIdsByGroupKey?: unknown;
  };
  const exerciseIdsByGroupKey =
    raw.exerciseIdsByGroupKey && typeof raw.exerciseIdsByGroupKey === 'object'
      ? Object.fromEntries(
          Object.entries(raw.exerciseIdsByGroupKey as Record<string, unknown>).map(([key, ids]) => [
            key,
            Array.isArray(ids) ? ids.map(String) : [],
          ]),
        )
      : {};

  return {
    envelope: parseBackupEnvelopeValue(raw.envelope),
    exerciseIdsByGroupKey,
  };
};

const parseImportReviewSummary = (summaryJson: string | null | undefined): ImportReviewSummary => {
  const parsed = summaryJson ? JSON.parse(summaryJson) : {};
  const raw = parsed && typeof parsed === 'object' ? parsed as Partial<ImportReviewSummary> : {};

  return {
    insertedCount: Number(raw.insertedCount ?? 0),
    skippedCount: Number(raw.skippedCount ?? 0),
    workoutIds: Array.isArray(raw.workoutIds) ? raw.workoutIds.map(String) : [],
    routineIds: Array.isArray(raw.routineIds) ? raw.routineIds.map(String) : [],
    routineExerciseIds: Array.isArray(raw.routineExerciseIds) ? raw.routineExerciseIds.map(String) : [],
    createdRoutineFolderIds: Array.isArray(raw.createdRoutineFolderIds) ? raw.createdRoutineFolderIds.map(String) : [],
    placeholderExerciseIds: Array.isArray(raw.placeholderExerciseIds) ? raw.placeholderExerciseIds.map(String) : [],
    exerciseGroups: Array.isArray(raw.exerciseGroups)
      ? raw.exerciseGroups.map((group) => normalizeImportReviewGroup(group as Partial<ImportReviewGroupSummary>))
      : [],
    backupRestore: normalizeBackupRestoreReviewSummary(raw.backupRestore),
  };
};

const getImportJobRow = (importJobId: string) =>
  database.getFirstSync<ImportJobRow>(
    `
      SELECT id, source_type, file_name, status, summary_json
      FROM import_jobs
      WHERE id = ?
      LIMIT 1
    `,
    importJobId,
  );

const updateImportJob = (
  importJobId: string,
  status: ImportJobResult['status'],
  summary: ImportReviewSummary,
) => {
  database.runSync(
    `
      UPDATE import_jobs
      SET status = ?, summary_json = ?, updated_at = ?
      WHERE id = ?
    `,
    status,
    JSON.stringify(summary),
    nowIso(),
    importJobId,
  );
};

const toImportReview = (row: ImportJobRow, summary: ImportReviewSummary): ImportReview => {
  const reviewExerciseIds = summary.exerciseGroups.flatMap((group) =>
    [group.placeholderExerciseId, group.resolvedExerciseId].filter(
      (exerciseId): exerciseId is string => Boolean(exerciseId),
    ),
  );
  const exercisesById = new Map(
    getExercisesByIds(reviewExerciseIds).map((exercise) => [exercise.id, exercise]),
  );
  const groups = summary.exerciseGroups
    .filter((group) => group.status !== 'auto_matched')
    .map((group) => ({
      ...group,
      placeholderExercise: exercisesById.get(group.placeholderExerciseId) ?? null,
      resolvedExercise: group.resolvedExerciseId ? exercisesById.get(group.resolvedExerciseId) ?? null : null,
    }));

  return {
    importJobId: row.id,
    sourceType: row.source_type as ReviewableImportSourceType,
    fileName: row.file_name,
    status: row.status,
    insertedCount: summary.insertedCount,
    skippedCount: summary.skippedCount,
    unresolvedCount: groups.filter((group) => group.status === 'pending').length,
    groups,
  };
};

const getPendingImportReview = (importJobId: string) => {
  const row = getImportJobRow(importJobId);

  if (!row || !isReviewableImportSourceType(row.source_type)) {
    throw new Error('Importação de exercícios não encontrada.');
  }

  if (row.status !== 'pending_review') {
    throw new Error('Esta importação de exercícios não está pendente de revisão.');
  }

  return {
    row,
    summary: parseImportReviewSummary(row.summary_json),
  };
};

const getImportReviewGroup = (summary: ImportReviewSummary, groupKey: string) => {
  const group = summary.exerciseGroups.find((item) => item.key === groupKey);
  if (!group) {
    throw new Error('Exercício importado não encontrado nesta revisão.');
  }

  return group;
};

const replaceImportReviewGroup = (
  summary: ImportReviewSummary,
  groupKey: string,
  updater: (group: ImportReviewGroupSummary) => ImportReviewGroupSummary,
) => ({
  ...summary,
  exerciseGroups: summary.exerciseGroups.map((group) => (group.key === groupKey ? updater(group) : group)),
});

const placeholdersFor = (values: unknown[]) => values.map(() => '?').join(', ');

const updateWorkoutExercisesForImportGroup = (group: ImportReviewGroupSummary, exerciseId: string) => {
  if (group.workoutExerciseIds.length === 0) {
    return;
  }

  database.runSync(
    `
      UPDATE workout_exercises
      SET exercise_id = ?, updated_at = ?
      WHERE id IN (${placeholdersFor(group.workoutExerciseIds)})
    `,
    exerciseId,
    nowIso(),
    ...group.workoutExerciseIds,
  );
};

const updateRoutineExercisesForImportGroup = (group: ImportReviewGroupSummary, exerciseId: string) => {
  const routineExerciseIds = group.routineExerciseIds ?? [];
  if (routineExerciseIds.length === 0) {
    return;
  }

  database.runSync(
    `
      UPDATE routine_exercises
      SET exercise_id = ?, updated_at = ?
      WHERE id IN (${placeholdersFor(routineExerciseIds)})
    `,
    exerciseId,
    nowIso(),
    ...routineExerciseIds,
  );
};

const updateImportedExerciseReferences = (group: ImportReviewGroupSummary, exerciseId: string) => {
  updateWorkoutExercisesForImportGroup(group, exerciseId);
  updateRoutineExercisesForImportGroup(group, exerciseId);
};

const deleteByIds = (sqlPrefix: string, ids: string[]) => {
  if (ids.length === 0) {
    return;
  }

  database.runSync(`${sqlPrefix} (${placeholdersFor(ids)})`, ...ids);
};

const deleteCustomExercisesByIds = (ids: string[]) => {
  if (ids.length === 0) {
    return;
  }

  database.runSync(`DELETE FROM exercises WHERE id IN (${placeholdersFor(ids)}) AND is_custom = 1`, ...ids);
};

const unarchiveImportedRoutines = (routineIds: string[] | undefined) => {
  if (!routineIds || routineIds.length === 0) {
    return;
  }

  database.runSync(
    `UPDATE routines SET is_archived = 0, updated_at = ? WHERE id IN (${placeholdersFor(routineIds)})`,
    nowIso(),
    ...routineIds,
  );
};

const importResultFromReview = (
  row: ImportJobRow,
  summary: ImportReviewSummary,
  status: ImportJobResult['status'] = row.status,
): ImportJobResult => ({
  sourceType: row.source_type as ReviewableImportSourceType,
  fileName: row.file_name,
  status,
  insertedCount: summary.insertedCount,
  skippedCount: summary.skippedCount,
  errors: [],
  reviewJobId: status === 'pending_review' ? row.id : undefined,
});

const reconcilePendingBackupReviewSummary = (summary: ImportReviewSummary) => {
  const backupRestore = summary.backupRestore;
  if (!backupRestore) {
    return { summary, changed: false };
  }

  const envelope = sanitizeBackupEnvelope(backupRestore.envelope);
  const exerciseRowsById = new Map(
    (envelope.tables.exercises ?? []).map((exerciseRow) => [
      backupRowString(exerciseRow, 'id'),
      exerciseRow,
    ]),
  );
  let changed = false;
  const exerciseGroups = summary.exerciseGroups.map((group) => {
    if (group.status !== 'pending') {
      return group;
    }

    const importedRows = (backupRestore.exerciseIdsByGroupKey[group.key] ?? [])
      .map((exerciseId) => exerciseRowsById.get(exerciseId))
      .filter((exerciseRow): exerciseRow is Record<string, unknown> => Boolean(exerciseRow));
    if (
      importedRows.length === 0 ||
      importedRows.some((exerciseRow) => backupRowNumber(exerciseRow, 'is_custom') !== 0)
    ) {
      return group;
    }

    const canonicalSlugs = new Set(
      importedRows
        .map((exerciseRow) => canonicalExerciseSlug(backupRowString(exerciseRow, 'slug')))
        .filter(Boolean),
    );
    if (canonicalSlugs.size !== 1) {
      return group;
    }

    const [canonicalSlug] = canonicalSlugs;
    const canonicalExercise = findCanonicalStandardExerciseBySlug(canonicalSlug, true);
    if (!canonicalExercise) {
      return group;
    }

    changed = true;
    return {
      ...group,
      status: 'auto_matched' as const,
      differenceCount: countImportedExerciseDifferences(
        buildImportedBackupExerciseDraft(importedRows[0]),
        canonicalExercise,
      ),
      matchedExerciseId: canonicalExercise.id,
      resolvedExerciseId: canonicalExercise.id,
    };
  });

  return {
    summary: changed
      ? {
          ...summary,
          exerciseGroups,
          backupRestore: {
            ...backupRestore,
            envelope,
          },
        }
      : summary,
    changed,
  };
};

const getImportReviewInternal = (importJobId: string) => {
  const row = getImportJobRow(importJobId);
  if (!row || !isReviewableImportSourceType(row.source_type)) {
    return null;
  }

  const parsedSummary = parseImportReviewSummary(row.summary_json);
  const reconciled = row.status === 'pending_review' && row.source_type === 'frog_backup_json'
    ? reconcilePendingBackupReviewSummary(parsedSummary)
    : { summary: parsedSummary, changed: false };

  if (reconciled.changed) {
    runInTransaction({
      operation: 'dataTransfer.reconcilePendingBackupReview',
      mode: 'immediate',
      errorCode: 'reconcile_pending_backup_review_failed',
    }, () => {
      updateImportJob(importJobId, 'pending_review', reconciled.summary);
    });
  }

  return toImportReview(row, reconciled.summary);
};

export const getImportReview = (importJobId: string) =>
  runDiagnosticOperation(
    {
      scope: 'service',
      operation: 'dataTransfer.loadImportReview',
      entity: { kind: 'importJob', id: importJobId },
      errorCode: 'load_import_review_failed',
      coalesce: true,
    },
    () => getImportReviewInternal(importJobId),
    (review) => ({ found: Boolean(review), unresolvedCount: review?.unresolvedCount ?? 0 }),
  );

const replaceImportExerciseInternal = (importJobId: string, groupKey: string, exerciseId: string) => {
  const { summary } = getPendingImportReview(importJobId);
  const group = getImportReviewGroup(summary, groupKey);
  if (summary.placeholderExerciseIds.includes(exerciseId)) {
    throw new Error('Escolha um exercício já existente no Frogs para substituir.');
  }

  let nextSummary = summary;

  runInTransaction({
    operation: 'dataTransfer.replaceImportExercise',
    mode: 'immediate',
    errorCode: 'replace_import_exercise_failed',
  }, () => {
    updateImportedExerciseReferences(group, exerciseId);
    nextSummary = replaceImportReviewGroup(summary, groupKey, (current) => ({
      ...current,
      status: 'replaced',
      resolvedExerciseId: exerciseId,
    }));
    updateImportJob(importJobId, 'pending_review', nextSummary);
  });

  refreshImportedWorkoutDerivedData(summary.workoutIds);
  return getImportReview(importJobId) ?? toImportReview(getImportJobRow(importJobId)!, nextSummary);
};

export const replaceImportExercise = (importJobId: string, groupKey: string, exerciseId: string) =>
  runDiagnosticOperation(
    {
      scope: 'service',
      operation: 'dataTransfer.replaceImportExercise',
      entity: { kind: 'importJob', id: importJobId },
      errorCode: 'replace_import_exercise_failed',
    },
    () => replaceImportExerciseInternal(importJobId, groupKey, exerciseId),
    (review) => ({ unresolvedCount: review.unresolvedCount }),
  );

const updateImportedExerciseInternal = (
  importJobId: string,
  groupKey: string,
  draft: CustomExerciseDraft,
) => {
  const { summary } = getPendingImportReview(importJobId);
  const group = getImportReviewGroup(summary, groupKey);
  let nextSummary = summary;

  runInTransaction({
    operation: 'dataTransfer.updateImportedExercise',
    mode: 'immediate',
    errorCode: 'update_imported_exercise_failed',
  }, () => {
    saveCustomExercise(draft, group.placeholderExerciseId);
    updateImportedExerciseReferences(group, group.placeholderExerciseId);
    nextSummary = replaceImportReviewGroup(summary, groupKey, (current) => ({
      ...current,
      status: 'edited',
      resolvedExerciseId: group.placeholderExerciseId,
    }));
    updateImportJob(importJobId, 'pending_review', nextSummary);
  });

  refreshImportedWorkoutDerivedData(summary.workoutIds);
  return getImportReview(importJobId) ?? toImportReview(getImportJobRow(importJobId)!, nextSummary);
};

export const updateImportedExercise = (
  importJobId: string,
  groupKey: string,
  draft: CustomExerciseDraft,
) =>
  runDiagnosticOperation(
    {
      scope: 'service',
      operation: 'dataTransfer.updateImportedExercise',
      entity: { kind: 'importJob', id: importJobId },
      errorCode: 'update_imported_exercise_failed',
    },
    () => updateImportedExerciseInternal(importJobId, groupKey, draft),
    (review) => ({ unresolvedCount: review.unresolvedCount }),
  );

const saveImportReviewInternal = (
  importJobId: string,
  { allowUnresolved = false }: { allowUnresolved?: boolean } = {},
) => {
  const { row, summary } = getPendingImportReview(importJobId);
  const unresolvedCount = summary.exerciseGroups.filter((group) => group.status === 'pending').length;

  if (unresolvedCount > 0 && !allowUnresolved) {
    throw new Error('Ainda existem exercicios sem ajuste.');
  }

  if (summary.backupRestore) {
    const effectiveSummary = allowUnresolved
      ? {
          ...summary,
          exerciseGroups: summary.exerciseGroups.map((group) => group.status === 'pending'
            ? {
                ...group,
                status: 'edited' as const,
                resolvedExerciseId: group.placeholderExerciseId,
              }
            : group),
        }
      : summary;
    const resolvedEnvelope = resolveReviewedBackupEnvelope(effectiveSummary);
    return applyBackupRestoreEnvelope(resolvedEnvelope, row.file_name);
  }

  runInTransaction({
    operation: 'dataTransfer.saveImportReview',
    mode: 'immediate',
    errorCode: 'save_import_review_failed',
  }, () => {
    const replacedPlaceholderIds = summary.exerciseGroups
      .filter((group) => group.status === 'replaced' || group.status === 'matched' || group.status === 'auto_matched')
      .map((group) => group.placeholderExerciseId)
      .filter((exerciseId) => summary.placeholderExerciseIds.includes(exerciseId));
    deleteCustomExercisesByIds(replacedPlaceholderIds);
    unarchiveImportedRoutines(summary.routineIds);
    updateImportJob(importJobId, 'success', summary);
  });

  refreshImportedWorkoutDerivedData(summary.workoutIds);
  return importResultFromReview(row, summary, 'success');
};

export const saveImportReview = (
  importJobId: string,
  options: { allowUnresolved?: boolean } = {},
) =>
  runDiagnosticOperation(
    {
      scope: 'service',
      operation: 'dataTransfer.saveImportReview',
      entity: { kind: 'importJob', id: importJobId },
      errorCode: 'save_import_review_failed',
      detail: { allowUnresolved: Boolean(options.allowUnresolved) },
    },
    () => saveImportReviewInternal(importJobId, options),
    (result) => ({ status: result.status }),
  );

const discardImportInternal = (importJobId: string) => {
  const { row, summary } = getPendingImportReview(importJobId);

  runInTransaction({
    operation: 'dataTransfer.discardImport',
    mode: 'immediate',
    errorCode: 'discard_import_failed',
  }, () => {
    if (summary.workoutIds.length > 0) {
      database.runSync(
        `DELETE FROM set_entries WHERE workout_exercise_id IN (SELECT id FROM workout_exercises WHERE workout_id IN (${placeholdersFor(summary.workoutIds)}))`,
        ...summary.workoutIds,
      );
      database.runSync(
        `DELETE FROM workout_exercises WHERE workout_id IN (${placeholdersFor(summary.workoutIds)})`,
        ...summary.workoutIds,
      );
    } else {
      const workoutExerciseIds = summary.exerciseGroups.flatMap((group) => group.workoutExerciseIds);
      deleteByIds('DELETE FROM set_entries WHERE workout_exercise_id IN', workoutExerciseIds);
      deleteByIds('DELETE FROM workout_exercises WHERE id IN', workoutExerciseIds);
    }

    const routineIds = summary.routineIds ?? [];
    if (routineIds.length > 0) {
      database.runSync(
        `DELETE FROM routine_exercises WHERE routine_id IN (${placeholdersFor(routineIds)})`,
        ...routineIds,
      );
      database.runSync(`DELETE FROM routines WHERE id IN (${placeholdersFor(routineIds)})`, ...routineIds);
    } else {
      deleteByIds('DELETE FROM routine_exercises WHERE id IN', summary.routineExerciseIds ?? []);
    }

    deleteByIds('DELETE FROM routine_folders WHERE id IN', summary.createdRoutineFolderIds ?? []);
    deleteByIds('DELETE FROM workouts WHERE id IN', summary.workoutIds);
    deleteCustomExercisesByIds(summary.placeholderExerciseIds);
    updateImportJob(importJobId, 'discarded', summary);
  });

  refreshImportedWorkoutDerivedData(summary.workoutIds);
  return importResultFromReview(row, summary, 'discarded');
};

export const discardImport = (importJobId: string) =>
  runDiagnosticOperation(
    {
      scope: 'service',
      operation: 'dataTransfer.discardImport',
      entity: { kind: 'importJob', id: importJobId },
      errorCode: 'discard_import_failed',
    },
    () => discardImportInternal(importJobId),
    (result) => ({ status: result.status }),
  );

const insertHevyCsvRows = (rows: Record<string, string>[], fileName: string, checksum: string): ImportJobResult => {
  if (getBlockingImportByChecksum(checksum)) {
    const duplicateResult: ImportJobResult = {
      sourceType: 'hevy_csv',
      fileName,
      status: 'blocked_duplicate',
      insertedCount: 0,
      skippedCount: rows.length,
      errors: ['Esse CSV do Hevy ja foi importado anteriormente neste aparelho.'],
    };
    recordImportJob(duplicateResult, checksum, fileName);
    return duplicateResult;
  }

  const result: ImportJobResult = {
    sourceType: 'hevy_csv',
    fileName,
    status: 'success',
    insertedCount: 0,
    skippedCount: 0,
    errors: [],
  };

  const importedWorkoutIds: string[] = [];
  const placeholderExerciseIds: string[] = [];
  const reviewGroupsByKey = new Map<string, ImportReviewGroupSummary>();

  runInTransaction({
    operation: 'dataTransfer.importHevy',
    mode: 'immediate',
    errorCode: 'import_hevy_failed',
  }, () => {
    const workoutIdByKey = new Map<string, string>();
    const workoutExerciseIdByKey = new Map<string, string>();
    const workoutExerciseCountByWorkoutKey = new Map<string, number>();
    const exerciseResolutionByKey = new Map<string, string>();

    rows.forEach((row, index) => {
      const rowNumber = index + 2;
      const workoutName = row.title?.trim();
      const startTime = row.start_time?.trim();
      const endTime = row.end_time?.trim();
      const exerciseName = row.exercise_title?.trim();

      if (!workoutName || !startTime || !endTime || !exerciseName) {
        throw new Error(`Linha ${rowNumber} do Hevy CSV esta incompleta.`);
      }

      const startedAt = parseHevyDateTime(startTime, rowNumber, 'start_time');
      const endedAt = parseHevyDateTime(endTime, rowNumber, 'end_time');
      const startedAtIso = startedAt.toISOString();
      const endedAtIso = endedAt.toISOString();
      const durationSeconds = Math.max(0, Math.round((endedAt.getTime() - startedAt.getTime()) / 1000));
      const workoutKey = `${workoutName}__${startedAtIso}__${endedAtIso}`;
      let workoutId = workoutIdByKey.get(workoutKey);

      if (!workoutId) {
        const base = createEntityBase();
        workoutId = base.id;
        workoutIdByKey.set(workoutKey, workoutId);
        importedWorkoutIds.push(workoutId);

        database.runSync(
          `
            INSERT INTO workouts (
              id, created_at, updated_at, deleted_at, version, schema_version, remote_id, sync_state, last_exported_at, origin_device_id,
              routine_id, title, status, source, started_at, ended_at, duration_seconds, general_note, total_volume, total_reps, total_distance_meters
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `,
          workoutId,
          base.createdAt,
          base.updatedAt,
          null,
          base.version,
          base.schemaVersion,
          null,
          base.syncState,
          null,
          base.originDeviceId,
          null,
          workoutName,
          'completed',
          'copied',
          startedAtIso,
          endedAtIso,
          durationSeconds,
          row.description?.trim() || '',
          0,
          0,
          0,
        );
      }

      const importedExerciseKey = importReviewGroupKey(exerciseName);
      let exerciseId = exerciseResolutionByKey.get(importedExerciseKey);

      if (!exerciseId) {
        const draft: ImportedExercisePlaceholderDraft = {
          name: exerciseName,
          muscleGroup: 'full_body',
          secondaryMuscles: [],
          equipment: 'other',
          modality: 'strength',
          instructions: 'Exercicio importado localmente.',
        };
        const comparison = compareImportedExerciseWithExistingBase(draft);
        const placeholderExerciseId = createImportedExercisePlaceholder(draft);
        exerciseId = placeholderExerciseId;
        placeholderExerciseIds.push(placeholderExerciseId);
        reviewGroupsByKey.set(importedExerciseKey, {
          key: importedExerciseKey,
          importedName: exerciseName,
          placeholderExerciseId,
          workoutExerciseIds: [],
          status: 'pending',
          differenceCount: comparison.differenceCount,
          matchedExerciseId: null,
          resolvedExerciseId: null,
        });
        exerciseResolutionByKey.set(importedExerciseKey, exerciseId);
      }

      const exerciseKey = `${workoutKey}__${exerciseName}`;
      let workoutExerciseId = workoutExerciseIdByKey.get(exerciseKey);

      if (!workoutExerciseId) {
        const base = createEntityBase();
        workoutExerciseId = base.id;
        workoutExerciseIdByKey.set(exerciseKey, workoutExerciseId);
        const nextSortOrder = workoutExerciseCountByWorkoutKey.get(workoutKey) ?? 0;
        workoutExerciseCountByWorkoutKey.set(workoutKey, nextSortOrder + 1);

        database.runSync(
          `
            INSERT INTO workout_exercises (
              id, created_at, updated_at, deleted_at, version, schema_version, remote_id, sync_state, last_exported_at, origin_device_id,
              workout_id, exercise_id, sort_order, note, rest_seconds, previous_performance, superset_group
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `,
          workoutExerciseId,
          base.createdAt,
          base.updatedAt,
          null,
          base.version,
          base.schemaVersion,
          null,
          base.syncState,
          null,
          base.originDeviceId,
          workoutId,
          exerciseId,
          nextSortOrder,
          row.exercise_notes?.trim() || '',
          90,
          '',
          row.superset_id?.trim() || '',
        );

        reviewGroupsByKey.get(importedExerciseKey)?.workoutExerciseIds.push(workoutExerciseId);
      }

      const setIndex = Number(row.set_index);
      const setBase = createEntityBase();
      database.runSync(
        `
          INSERT INTO set_entries (
            id, created_at, updated_at, deleted_at, version, schema_version, remote_id, sync_state, last_exported_at, origin_device_id,
            workout_exercise_id, set_index, type, reps, weight_kg, duration_seconds, distance_meters, speed, elevation, rpe, completed_at, is_completed
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
        setBase.id,
        setBase.createdAt,
        setBase.updatedAt,
        null,
        setBase.version,
        setBase.schemaVersion,
        null,
        setBase.syncState,
        null,
        setBase.originDeviceId,
        workoutExerciseId,
        Number.isNaN(setIndex) ? index : setIndex,
        inferHevySetType(row),
        parseNullableImportNumber(row.reps),
        parseNullableImportNumber(row.weight_kg),
        parseNullableImportNumber(row.duration_seconds),
        toDistanceMeters(row.distance_km),
        null,
        null,
        parseNullableImportNumber(row.rpe),
        endedAtIso,
        1,
      );

      result.insertedCount += 1;
    });

    recomputeWorkoutTotals(importedWorkoutIds);
    const reviewSummary: ImportReviewSummary = {
      insertedCount: result.insertedCount,
      skippedCount: result.skippedCount,
      workoutIds: importedWorkoutIds,
      placeholderExerciseIds,
      exerciseGroups: [...reviewGroupsByKey.values()],
    };

    if (reviewSummary.exerciseGroups.length > 0) {
      result.status = 'pending_review';
    }

    const importJobId = recordImportJob(result, checksum, fileName, reviewSummary);
    if (result.status === 'pending_review') {
      result.reviewJobId = importJobId;
    }
  });

  refreshImportedWorkoutDerivedData(importedWorkoutIds);

  return result;
};

const workoutOnlyImportError = 'Este atalho importa apenas CSVs de treinamento do Frogs ou do Hevy.';
const externalFileUnsupportedImportError =
  'Este arquivo não é um CSV de treino Frogs/Hevy, um JSON de rotina Frogs ou uma cópia de segurança do Frogs.';

const createFailedCsvImportResult = (fileName: string, errors: string[]): ImportJobResult => ({
  sourceType: 'frog_workouts_csv',
  fileName,
  status: 'failed',
  insertedCount: 0,
  skippedCount: 0,
  errors,
});

const createUnsupportedExternalImportResult = (fileName: string): ImportJobResult => ({
  sourceType: 'frog_workouts_csv',
  fileName,
  status: 'failed',
  insertedCount: 0,
  skippedCount: 0,
  errors: [externalFileUnsupportedImportError],
});

const inferImportFileNameFromUri = (uri: string) => {
  try {
    const url = new URL(uri);
    const lastSegment = url.pathname.split('/').filter(Boolean).pop();
    return lastSegment ? decodeURIComponent(lastSegment) : null;
  } catch {
    const lastSegment = uri.split('/').filter(Boolean).pop();
    return lastSegment ? decodeURIComponent(lastSegment.split('?')[0]) : null;
  }
};

const parseExternalJsonContent = (content: string) => {
  try {
    return JSON.parse(content) as unknown;
  } catch {
    return null;
  }
};

const isExternalRoutineJsonValue = (value: unknown) =>
  typeof value === 'object' &&
  value !== null &&
  ('kind' in value) &&
  ((value as { kind?: unknown }).kind === 'frog_routine' || (value as { kind?: unknown }).kind === 'frog_routines');

const isExternalBackupJsonValue = (value: unknown) => {
  const parsed = backupSchema.safeParse(value);
  return parsed.success && hasEssentialBackupTableData(parsed.data.tables);
};

const importExternalFileContent = (content: string, fileName: string): ImportJobResult => {
  const trimmedContent = content.trim();
  const lowerFileName = fileName.toLowerCase();
  const shouldTreatAsJson = lowerFileName.endsWith('.json') || trimmedContent.startsWith('{');

  if (shouldTreatAsJson) {
    const parsedJson = parseExternalJsonContent(content);
    if (isExternalRoutineJsonValue(parsedJson)) {
      return importRoutineJsonContent(content, fileName);
    }

    if (isExternalBackupJsonValue(parsedJson)) {
      return restoreBackupContent(content, fileName);
    }

    return createUnsupportedExternalImportResult(fileName);
  }

  try {
    const { headers } = parseCsv(content);
    const detectedKind = detectCsvImportKind(headers);
    if (detectedKind === 'frog_workouts' || detectedKind === 'hevy_workouts') {
      return importCsvContent(content, fileName, {
        workoutOnly: true,
        reviewWorkoutExercises: true,
      });
    }
  } catch {
    return createUnsupportedExternalImportResult(fileName);
  }

  return createUnsupportedExternalImportResult(fileName);
};

const importCsvContent = (
  content: string,
  fileName: string,
  options: { workoutOnly?: boolean; reviewWorkoutExercises?: boolean } = {},
): ImportJobResult => {
  const checksum = simpleChecksum(content);
  const { headers, rows } = parseCsv(content);

  if (rows.length === 0) {
    return createFailedCsvImportResult(fileName, ['O arquivo CSV está vazio.']);
  }

  const detectedKind = detectCsvImportKind(headers);

  if (options.workoutOnly && detectedKind !== 'frog_workouts' && detectedKind !== 'hevy_workouts') {
    return createFailedCsvImportResult(fileName, [workoutOnlyImportError]);
  }

  if (detectedKind === 'frog_workouts') {
    return insertWorkoutCsvRows(rows, fileName, checksum, {
      reviewExercises: options.reviewWorkoutExercises ?? true,
    });
  }

  if (detectedKind === 'frog_measurements') {
    return insertMeasurementCsvRows(rows, fileName, checksum);
  }

  if (detectedKind === 'hevy_workouts') {
    return insertHevyCsvRows(rows, fileName, checksum);
  }

  return {
    sourceType: 'frog_workouts_csv',
    fileName,
    status: 'failed',
    insertedCount: 0,
    skippedCount: 0,
    errors: ['Formato de CSV não reconhecido. Use um CSV do Frogs ou um CSV exportado pelo Hevy.'],
  };
};

const pickAndImportCsvDataInternal = async () => {
  const picked = await readPickedFile('*/*');
  if (!picked) {
    return null;
  }

  return importCsvContent(picked.content, picked.fileName);
};

export const pickAndImportCsvData = () =>
  runDiagnosticAsyncOperation(
    {
      scope: 'service',
      operation: 'dataTransfer.pickImportCsv',
      errorCode: 'pick_import_csv_failed',
    },
    pickAndImportCsvDataInternal,
    (result) => ({ selected: Boolean(result), status: result?.status ?? 'canceled' }),
  );

const pickAndImportWorkoutCsvDataInternal = async () => {
  const picked = await readPickedFile('*/*');
  if (!picked) {
    return null;
  }

  return importCsvContent(picked.content, picked.fileName, {
    workoutOnly: true,
    reviewWorkoutExercises: true,
  });
};

export const pickAndImportWorkoutCsvData = () =>
  runDiagnosticAsyncOperation(
    {
      scope: 'service',
      operation: 'dataTransfer.pickImportWorkout',
      errorCode: 'pick_import_workout_failed',
    },
    pickAndImportWorkoutCsvDataInternal,
    (result) => ({ selected: Boolean(result), status: result?.status ?? 'canceled' }),
  );

const pickAndImportRoutineJsonInternal = async () => {
  const picked = await readPickedFile(['application/json', 'text/json', '*/*']);
  if (!picked) {
    return null;
  }

  return importRoutineJsonContent(picked.content, picked.fileName);
};

export const pickAndImportRoutineJson = () =>
  runDiagnosticAsyncOperation(
    {
      scope: 'service',
      operation: 'dataTransfer.pickImportRoutine',
      errorCode: 'pick_import_routine_failed',
    },
    pickAndImportRoutineJsonInternal,
    (result) => ({ selected: Boolean(result), status: result?.status ?? 'canceled' }),
  );

const importExternalDataFileInternal = async ({
  uri,
  fileName,
}: {
  uri: string;
  fileName?: string | null;
}) => {
  const resolvedFileName = fileName?.trim() || inferImportFileNameFromUri(uri) || 'arquivo-importado';
  let content: string;

  try {
    content = await readExternalFileContent(uri, resolvedFileName);
  } catch (error) {
    recordDiagnosticError({
      scope: 'service',
      operation: 'dataTransfer.readExternalFile',
      code: 'external_file_read_failed',
      error,
    });
    return {
      sourceType: 'frog_workouts_csv',
      fileName: resolvedFileName,
      status: 'failed',
      insertedCount: 0,
      skippedCount: 0,
      errors: ['Não foi possível ler o arquivo selecionado.'],
    } satisfies ImportJobResult;
  }

  try {
    return importExternalFileContent(content, resolvedFileName);
  } catch (error) {
    recordDiagnosticError({
      scope: 'service',
      operation: 'dataTransfer.parseExternalFile',
      code: 'external_file_parse_failed',
      error,
    });
    return createUnsupportedExternalImportResult(resolvedFileName);
  }
};

export type ExternalDataFileInspection = {
  kind: 'frog_backup_json' | 'frog_routine_json' | 'frog_workouts_csv' | 'hevy_csv' | 'unsupported';
};

const inspectExternalDataFileInternal = async ({
  uri,
  fileName,
}: {
  uri: string;
  fileName?: string | null;
}): Promise<ExternalDataFileInspection> => {
  const resolvedFileName = fileName?.trim() || inferImportFileNameFromUri(uri) || 'arquivo-importado';
  try {
    const content = await readExternalFileContent(uri, resolvedFileName);
    const trimmedContent = content.trim();
    if (resolvedFileName.toLowerCase().endsWith('.json') || trimmedContent.startsWith('{')) {
      const parsedJson = parseExternalJsonContent(content);
      if (isExternalBackupJsonValue(parsedJson)) {
        return { kind: 'frog_backup_json' };
      }
      if (isExternalRoutineJsonValue(parsedJson)) {
        return { kind: 'frog_routine_json' };
      }
      return { kind: 'unsupported' };
    }

    const { headers } = parseCsv(content);
    const kind = detectCsvImportKind(headers);
    return kind === 'frog_workouts'
      ? { kind: 'frog_workouts_csv' }
      : kind === 'hevy_workouts'
        ? { kind: 'hevy_csv' }
        : { kind: 'unsupported' };
  } catch {
    return { kind: 'unsupported' };
  }
};

export const inspectExternalDataFile = (input: { uri: string; fileName?: string | null }) =>
  runDiagnosticAsyncOperation(
    {
      scope: 'service',
      operation: 'dataTransfer.inspectExternalFile',
      errorCode: 'inspect_external_file_failed',
    },
    () => inspectExternalDataFileInternal(input),
    (result) => ({ kind: result.kind }),
  );

export const importExternalDataFile = (input: { uri: string; fileName?: string | null }) =>
  runDiagnosticAsyncOperation(
    {
      scope: 'service',
      operation: 'dataTransfer.importExternalFile',
      errorCode: 'import_external_file_failed',
    },
    () => importExternalDataFileInternal(input),
    (result) => ({ status: result.status }),
  );

const countBackupRows = (envelope: BackupEnvelopeV1) =>
  BACKUP_TABLES.reduce((count, tableName) => count + (envelope.tables[tableName]?.length ?? 0), 0);

const hasBackupExercises = (envelope: BackupEnvelopeV1) => (envelope.tables.exercises ?? []).length > 0;

const getRawExerciseRowById = (exerciseId: string) =>
  database.getFirstSync<Record<string, unknown>>('SELECT * FROM exercises WHERE id = ? LIMIT 1', exerciseId);

const createBackupRestoreReview = (
  envelope: BackupEnvelopeV1,
  fileName: string,
  checksum: string,
): ImportJobResult => {
  const rawExerciseRows = envelope.tables.exercises ?? [];
  assertConsistentImportedExerciseOccurrences(rawExerciseRows.map((row) => ({
    key: importedExerciseOccurrenceKey({
      exerciseName: backupRowString(row, 'name'),
      sourceExerciseId: backupRowString(row, 'id'),
      slug: backupRowString(row, 'slug'),
    }),
    identity: buildImportedBackupExerciseIdentity(row),
  })));
  const sanitizedEnvelope = sanitizeBackupEnvelope(envelope);
  const exerciseRows = rawExerciseRows;
  const placeholderExerciseIds: string[] = [];
  const reviewGroupsByKey = new Map<string, ImportReviewGroupSummary>();
  const exerciseIdsByGroupKey: Record<string, string[]> = {};
  const exerciseCandidates = getExistingExerciseComparisonRows().map(toExerciseCandidate);
  let pendingResult: ImportJobResult | null = null;

  runInTransaction({
    operation: 'dataTransfer.stageBackupRestore',
    mode: 'immediate',
    errorCode: 'stage_backup_restore_failed',
  }, () => {
    exerciseRows.forEach((row) => {
      const draft = buildImportedBackupExerciseDraft(row);
      const originalExerciseId = backupRowString(row, 'id');
      const importedName = draft.name;
      const reviewKey = importReviewGroupKeyByIdentity({
        exerciseName: importedName,
        sourceExerciseId: originalExerciseId,
        slug: backupRowString(row, 'slug'),
        isCustom: backupRowNumber(row, 'is_custom') === 0
          ? false
          : backupRowNumber(row, 'is_custom') === 1
            ? true
            : undefined,
      });

      if (originalExerciseId) {
        exerciseIdsByGroupKey[reviewKey] = [...(exerciseIdsByGroupKey[reviewKey] ?? []), originalExerciseId];
      }

      if (reviewGroupsByKey.has(reviewKey)) {
        return;
      }

      const identityResolution = resolveImportedExercise({
        identity: buildImportedBackupExerciseIdentity(row),
        candidates: exerciseCandidates,
        materializeMissingStandard: false,
      });
      if (identityResolution.status === 'resolved') {
        reviewGroupsByKey.set(reviewKey, {
          key: reviewKey,
          importedName,
          placeholderExerciseId: identityResolution.exerciseId,
          workoutExerciseIds: [],
          routineExerciseIds: [],
          status: 'auto_matched',
          differenceCount: 0,
          matchedExerciseId: identityResolution.exerciseId,
          resolvedExerciseId: identityResolution.exerciseId,
        });
        return;
      }

      const comparison = compareImportedExerciseWithExistingBase(draft);
      const placeholderExerciseId = createImportedExercisePlaceholder(draft);
      placeholderExerciseIds.push(placeholderExerciseId);
      reviewGroupsByKey.set(reviewKey, {
        key: reviewKey,
        importedName,
        placeholderExerciseId,
        workoutExerciseIds: [],
        routineExerciseIds: [],
        status: 'pending',
        differenceCount: comparison.differenceCount,
        matchedExerciseId: null,
        resolvedExerciseId: null,
      });
    });

    const exerciseGroups = [...reviewGroupsByKey.values()];
    if (exerciseGroups.some((group) => group.status === 'pending')) {
      pendingResult = {
        sourceType: 'frog_backup_json',
        fileName,
        status: 'pending_review',
        insertedCount: countBackupRows(sanitizedEnvelope),
        skippedCount: 0,
        errors: [],
      };
      const importJobId = recordImportJob(pendingResult, checksum, fileName, {
        insertedCount: pendingResult.insertedCount,
        skippedCount: 0,
        workoutIds: [],
        routineIds: [],
        routineExerciseIds: [],
        placeholderExerciseIds,
        exerciseGroups,
        backupRestore: {
          envelope,
          exerciseIdsByGroupKey,
        },
      });
      pendingResult.reviewJobId = importJobId;
    }
  });

  const exerciseGroups = [...reviewGroupsByKey.values()];
  if (pendingResult) {
    return pendingResult;
  }

  const resolvedEnvelope = resolveReviewedBackupEnvelope({
    insertedCount: countBackupRows(sanitizedEnvelope),
    skippedCount: 0,
    workoutIds: [],
    routineIds: [],
    routineExerciseIds: [],
    placeholderExerciseIds: [],
    exerciseGroups,
    backupRestore: {
      envelope,
      exerciseIdsByGroupKey,
    },
  });
  return applyBackupRestoreEnvelope(resolvedEnvelope, fileName);
};

const mergeEditedBackupExerciseRow = (
  originalRow: Record<string, unknown>,
  placeholderRow: Record<string, unknown>,
) => ({
  ...originalRow,
  slug: backupRowString(placeholderRow, 'slug') || backupRowString(originalRow, 'slug'),
  name: backupRowString(placeholderRow, 'name') || backupRowString(originalRow, 'name'),
  muscle_group: backupRowString(placeholderRow, 'muscle_group') || backupRowString(originalRow, 'muscle_group'),
  secondary_muscles_json:
    backupRowString(placeholderRow, 'secondary_muscles_json') || backupRowString(originalRow, 'secondary_muscles_json') || '[]',
  equipment: backupRowString(placeholderRow, 'equipment') || backupRowString(originalRow, 'equipment') || 'other',
  modality: backupRowString(placeholderRow, 'modality') || backupRowString(originalRow, 'modality') || 'strength',
  is_custom: placeholderRow.is_custom ?? originalRow.is_custom ?? 1,
  instructions: backupRowString(placeholderRow, 'instructions') || backupRowString(originalRow, 'instructions'),
  updated_at: backupRowString(placeholderRow, 'updated_at') || backupRowString(originalRow, 'updated_at') || nowIso(),
});

const remapExerciseReferenceRows = (
  rows: Record<string, unknown>[] | undefined,
  exerciseIdResolution: Map<string, string>,
) =>
  (rows ?? []).map((row) => {
    const exerciseId = backupRowString(row, 'exercise_id');
    const resolvedExerciseId = exerciseIdResolution.get(exerciseId);
    return resolvedExerciseId ? { ...row, exercise_id: resolvedExerciseId } : row;
  });

const assertSafeBackupExerciseIdRemapping = (
  summary: ImportReviewSummary,
  backupExerciseRowsById: ReadonlyMap<string, Record<string, unknown>>,
) => {
  const groupKeyBySourceExerciseId = new Map<string, string>();
  Object.entries(summary.backupRestore?.exerciseIdsByGroupKey ?? {}).forEach(([groupKey, exerciseIds]) => {
    exerciseIds.forEach((exerciseId) => {
      const previousGroupKey = groupKeyBySourceExerciseId.get(exerciseId);
      if (previousGroupKey && previousGroupKey !== groupKey) {
        throw new Error('Conflito de IDs de exercícios na cópia de segurança.');
      }
      groupKeyBySourceExerciseId.set(exerciseId, groupKey);
    });
  });

  summary.exerciseGroups.forEach((group) => {
    if (group.status !== 'replaced' && group.status !== 'matched' && group.status !== 'auto_matched') {
      return;
    }
    const resolvedExerciseId = group.resolvedExerciseId;
    if (!resolvedExerciseId || !backupExerciseRowsById.has(resolvedExerciseId)) {
      return;
    }
    const sourceExerciseIds = summary.backupRestore?.exerciseIdsByGroupKey[group.key] ?? [];
    if (!sourceExerciseIds.includes(resolvedExerciseId)) {
      throw new Error('Conflito de IDs de exercícios na cópia de segurança.');
    }
  });
};

const resolveReviewedBackupEnvelope = (summary: ImportReviewSummary): BackupEnvelopeV1 => {
  const backupRestore = summary.backupRestore;
  if (!backupRestore) {
    throw new Error('Cópia de segurança pendente não encontrada.');
  }

  const envelope = sanitizeBackupEnvelope(backupRestore.envelope);
  const backupExerciseRows = envelope.tables.exercises ?? [];
  const backupExerciseRowsById = new Map<string, Record<string, unknown>>();
  backupExerciseRows.forEach((row) => {
    const exerciseId = backupRowString(row, 'id');
    if (exerciseId) {
      if (backupExerciseRowsById.has(exerciseId)) {
        throw new Error('Conflito de IDs de exercícios na cópia de segurança.');
      }
      backupExerciseRowsById.set(exerciseId, row);
    }
  });
  assertSafeBackupExerciseIdRemapping(summary, backupExerciseRowsById);
  const exerciseIdResolution = new Map<string, string>();
  const editedRowsByOriginalId = new Map<string, Record<string, unknown>>();
  const replacementRowsById = new Map<string, Record<string, unknown>>();

  summary.exerciseGroups.forEach((group) => {
    const originalExerciseIds = backupRestore.exerciseIdsByGroupKey[group.key] ?? [];

    if (group.status === 'replaced' || group.status === 'matched' || group.status === 'auto_matched') {
      const resolvedExerciseId = group.resolvedExerciseId;
      if (!resolvedExerciseId) {
        throw new Error('Exercício escolhido para a restauração não foi encontrado.');
      }

      const replacementRow = getRawExerciseRowById(resolvedExerciseId) ?? backupExerciseRowsById.get(resolvedExerciseId);
      if (!replacementRow) {
        throw new Error('Exercício escolhido para a restauração não foi encontrado.');
      }

      const sanitizedReplacementRow = sanitizeBackupRow('exercises', replacementRow);
      replacementRowsById.set(backupRowString(sanitizedReplacementRow, 'id'), sanitizedReplacementRow);
      originalExerciseIds.forEach((exerciseId) => {
        exerciseIdResolution.set(exerciseId, resolvedExerciseId);
      });
      return;
    }

    if (group.status === 'edited') {
      const placeholderRow = getRawExerciseRowById(group.placeholderExerciseId);
      if (!placeholderRow) {
        throw new Error('Exercício revisado não encontrado.');
      }

      originalExerciseIds.forEach((exerciseId) => {
        const originalRow = backupExerciseRowsById.get(exerciseId);
        if (!originalRow) {
          return;
        }

        exerciseIdResolution.set(exerciseId, exerciseId);
        editedRowsByOriginalId.set(
          exerciseId,
          sanitizeBackupRow('exercises', mergeEditedBackupExerciseRow(originalRow, placeholderRow)),
        );
      });
      return;
    }

    originalExerciseIds.forEach((exerciseId) => {
      exerciseIdResolution.set(exerciseId, exerciseId);
    });
  });

  const finalExerciseRows = backupExerciseRows.filter((row) => {
    const exerciseId = backupRowString(row, 'id');
    const resolvedExerciseId = exerciseIdResolution.get(exerciseId);
    return !resolvedExerciseId || resolvedExerciseId === exerciseId;
  }).map((row) => {
    const exerciseId = backupRowString(row, 'id');
    return editedRowsByOriginalId.get(exerciseId) ?? replacementRowsById.get(exerciseId) ?? row;
  });
  const existingFinalExerciseIds = new Set(finalExerciseRows.map((row) => backupRowString(row, 'id')));
  replacementRowsById.forEach((row, exerciseId) => {
    if (!existingFinalExerciseIds.has(exerciseId)) {
      finalExerciseRows.push(row);
    }
  });

  return {
    ...envelope,
    tables: {
      ...envelope.tables,
      exercises: finalExerciseRows,
      workout_exercises: remapExerciseReferenceRows(envelope.tables.workout_exercises, exerciseIdResolution),
      routine_exercises: remapExerciseReferenceRows(envelope.tables.routine_exercises, exerciseIdResolution),
      pr_records: remapExerciseReferenceRows(envelope.tables.pr_records, exerciseIdResolution),
    },
  };
};

const applyBackupRestoreEnvelope = (envelope: BackupEnvelopeV1, fileName: string): ImportJobResult => {
  const sanitizedEnvelope = sanitizeBackupEnvelope(envelope);

  runInTransaction({
    operation: 'dataTransfer.applyBackupRestore',
    mode: 'immediate',
    errorCode: 'apply_backup_restore_failed',
  }, () => {
    RESTORE_CLEAR_ORDER.forEach((tableName) => {
      clearTable(tableName);
    });

    BACKUP_TABLES.forEach((tableName) => {
      const rows = sanitizedEnvelope.tables[tableName] ?? [];
      rows.forEach((row) => {
        insertRow(tableName, row);
      });
    });

    syncExerciseCatalogWithinTransaction(getDeviceId());
    rebuildExerciseHistorySnapshotsWithinTransaction();
    writeAuditLog('backup_restore', fileName, 'restored', {
      version: sanitizedEnvelope.version,
      exportedAt: sanitizedEnvelope.exportedAt,
    });
  });

  try {
    refreshAnalyticsCaches();
  } catch (error) {
    recordDiagnosticError({
      scope: 'service',
      operation: 'dataTransfer.refreshAnalyticsAfterRestore',
      code: 'analytics_refresh_after_restore_failed',
      error,
    });
  }
  try {
    publishLocalDataReplacement({ source: 'backup_restore' });
  } catch (error) {
    recordDiagnosticError({
      scope: 'service',
      operation: 'dataTransfer.publishReplacementAfterRestore',
      code: 'runtime_publication_after_restore_failed',
      error,
    });
  }
  try {
    if (readAutoBackupStatus().enabled) {
      writeAutoBackupSnapshotSync();
    }
  } catch (error) {
    recordDiagnosticError({
      scope: 'service',
      operation: 'dataTransfer.refreshAutoBackupAfterRestore',
      code: 'auto_backup_refresh_after_restore_failed',
      error,
    });
  }

  const result: ImportJobResult = {
    sourceType: 'frog_backup_json',
    fileName,
    status: 'success',
    insertedCount: countBackupRows(sanitizedEnvelope),
    skippedCount: 0,
    errors: [],
  };

  return result;
};

const restoreBackupContent = (content: string, fileName: string): ImportJobResult => {
  const parsed = parseBackupEnvelope(content);
  const checksum = simpleChecksum(content);
  if (hasBackupExercises(parsed)) {
    return createBackupRestoreReview(parsed, fileName, checksum);
  }

  return applyBackupRestoreEnvelope(parsed, fileName);
};

const pickAndRestoreBackupInternal = async () => {
  const picked = await readPickedFile(['application/json', 'text/json']);
  if (!picked) {
    return null;
  }

  return restoreBackupContent(picked.content, picked.fileName);
};

export const pickAndRestoreBackup = () =>
  runDiagnosticAsyncOperation(
    {
      scope: 'service',
      operation: 'dataTransfer.pickRestoreBackup',
      errorCode: 'restore_backup_failed',
    },
    pickAndRestoreBackupInternal,
    (result) => ({ selected: Boolean(result), status: result?.status ?? 'canceled' }),
  );

const resetLocalAppDataInternal = async () => {
  deleteAutoBackupPayload();
  await clearAllWorkoutMediaFiles();
  resetSeededDatabase();
  try {
    refreshAnalyticsCaches();
  } catch (error) {
    recordDiagnosticError({
      scope: 'service',
      operation: 'dataTransfer.refreshAnalyticsAfterReset',
      code: 'analytics_refresh_after_reset_failed',
      error,
    });
  }
  publishLocalDataReplacement({ source: 'local_reset' });
  writeAuditLog('data_reset', 'local_only', 'reset_completed', {});
};

export const resetLocalAppData = () =>
  runDiagnosticAsyncOperation(
    {
      scope: 'service',
      operation: 'dataTransfer.resetLocalData',
      errorCode: 'reset_local_data_failed',
    },
    resetLocalAppDataInternal,
    () => ({ reset: true }),
  );

export const importCsvTextForTests = (content: string, fileName = 'test.csv') => importCsvContent(content, fileName);
export const decodeUtf8TextForTests = decodeUtf8Text;
export const repairUtf8MojibakeForTests = repairUtf8Mojibake;

export const restoreBackupTextForTests = (content: string, fileName = 'frog-backup-v1.json') =>
  restoreBackupContent(content, fileName);

export const createBackupEnvelopeForTests = (): BackupEnvelopeV1 => createBackupEnvelope(BACKUP_TABLES);
