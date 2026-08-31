export const FROGS_EXPORT_PRODUCER = 'frogs_workout_tracker' as const;
export const FROGS_EXPORT_VERSION = 1 as const;

export type FrogsExportKind =
  | 'frog_workouts'
  | 'frog_measurements'
  | 'frog_routine'
  | 'frog_routines'
  | 'frog_backup';

export type ManualExportKind = 'workouts' | 'routines' | 'measurements' | 'backup';
export type ManualExportExtension = 'csv' | 'json';

const padDatePart = (value: number) => String(value).padStart(2, '0');

export const createFrogsExportMetadata = (kind: FrogsExportKind, exportedAt: Date) => ({
  producer: FROGS_EXPORT_PRODUCER,
  kind,
  version: FROGS_EXPORT_VERSION,
  exportedAt: exportedAt.toISOString(),
});

export const formatLocalExportTimestamp = (date: Date) => [
  date.getFullYear(),
  padDatePart(date.getMonth() + 1),
  padDatePart(date.getDate()),
  padDatePart(date.getHours()),
  padDatePart(date.getMinutes()),
].join('-');

export const createManualExportFileName = (
  kind: ManualExportKind,
  extension: ManualExportExtension,
  exportedAt: Date,
  sequence = 1,
) => {
  const collisionSuffix = sequence > 1 ? `-${sequence}` : '';
  return `frogs-${kind}-${formatLocalExportTimestamp(exportedAt)}${collisionSuffix}.${extension}`;
};
