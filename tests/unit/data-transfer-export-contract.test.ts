import {
  createFrogsExportMetadata,
  createManualExportFileName,
} from '@/src/modules/data-transfer/export-contract';

describe('data transfer export contract', () => {
  const localDate = new Date(2026, 7, 12, 2, 5, 42);

  it('creates versioned Frogs metadata from one export instant', () => {
    expect(createFrogsExportMetadata('frog_workouts', localDate)).toEqual({
      producer: 'frogs_workout_tracker',
      kind: 'frog_workouts',
      version: 1,
      exportedAt: localDate.toISOString(),
    });
  });

  it.each([
    ['workouts', 'csv', 'frogs-workouts-2026-08-12-02-05.csv'],
    ['routines', 'json', 'frogs-routines-2026-08-12-02-05.json'],
    ['measurements', 'csv', 'frogs-measurements-2026-08-12-02-05.csv'],
    ['backup', 'json', 'frogs-backup-2026-08-12-02-05.json'],
  ] as const)('creates the local-time %s export file name', (kind, extension, expected) => {
    expect(createManualExportFileName(kind, extension, localDate)).toBe(expected);
  });

  it.each([
    ['workouts', 'csv', 'frogs-workouts-2026-08-12-02-05-2.csv'],
    ['routines', 'json', 'frogs-routines-2026-08-12-02-05-2.json'],
    ['measurements', 'csv', 'frogs-measurements-2026-08-12-02-05-2.csv'],
    ['backup', 'json', 'frogs-backup-2026-08-12-02-05-2.json'],
  ] as const)('adds a numeric suffix to a colliding %s export', (kind, extension, expected) => {
    expect(createManualExportFileName(kind, extension, localDate, 2)).toBe(expected);
  });
});
