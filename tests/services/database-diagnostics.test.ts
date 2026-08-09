jest.mock('expo-sqlite', () => {
  const database = {
    execSync: jest.fn(),
    runSync: jest.fn(),
    getFirstSync: jest.fn((sql: string) => {
      if (sql === 'PRAGMA user_version') {
        return { user_version: 15 };
      }

      if (sql === 'SELECT value FROM app_meta WHERE key = ?') {
        return { value: 'device-1' };
      }

      if (sql === 'SELECT COUNT(*) AS count FROM users') {
        return { count: 1 };
      }

      return null;
    }),
    getAllSync: jest.fn(() => []),
  };

  return {
    __mockDatabase: database,
    openDatabaseSync: jest.fn(() => database),
  };
});

jest.mock('@/src/shared/content/library-content', () => ({
  exerciseCatalog: [],
}));

jest.mock('@/src/modules/exercises/catalog-migration', () => ({
  migrateLegacyExerciseCatalog: jest.fn(),
}));

jest.mock('@/src/shared/utils/id', () => ({
  createDeviceId: jest.fn(() => 'device-1'),
  createId: jest.fn(() => 'audit-1'),
}));

jest.mock('@/src/shared/utils/date', () => ({
  nowIso: jest.fn(() => '2026-08-09T13:00:00.000Z'),
}));

jest.mock('@/src/shared/diagnostics/service', () => ({
  recordDiagnosticError: jest.fn(),
  recordDiagnosticEvent: jest.fn(),
  setDiagnosticContext: jest.fn(),
}));

import {
  initializeDatabase,
  runInTransaction,
  writeAuditLog,
} from '@/src/shared/db/database';
import {
  recordDiagnosticError,
  recordDiagnosticEvent,
  setDiagnosticContext,
} from '@/src/shared/diagnostics/service';

const { __mockDatabase: mockDatabase } = jest.requireMock('expo-sqlite') as {
  __mockDatabase: {
    execSync: jest.Mock;
    runSync: jest.Mock;
    getFirstSync: jest.Mock;
    getAllSync: jest.Mock;
  };
};

describe('database diagnostics', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('records named transaction begin and commit without SQL or bound values', () => {
    const result = runInTransaction(
      { operation: 'workouts.replaceActive', mode: 'deferred' },
      () => 2,
    );

    expect(result).toBe(2);
    expect(mockDatabase.execSync).toHaveBeenNthCalledWith(1, 'BEGIN TRANSACTION');
    expect(mockDatabase.execSync).toHaveBeenNthCalledWith(2, 'COMMIT');
    expect(recordDiagnosticEvent).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        scope: 'database',
        operation: 'workouts.replaceActive.begin',
        phase: 'start',
        detail: { immediate: false },
      }),
    );
    expect(recordDiagnosticEvent).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        scope: 'database',
        operation: 'workouts.replaceActive.commit',
        phase: 'success',
        detail: expect.objectContaining({ durationMs: expect.any(Number) }),
      }),
    );
    expect(JSON.stringify((recordDiagnosticEvent as jest.Mock).mock.calls)).not.toContain('BEGIN TRANSACTION');
  });

  it('records rollback and rethrows the original transaction failure', () => {
    const failure = new Error('Falha com conteúdo secreto');

    expect(() =>
      runInTransaction(
        { operation: 'workouts.updateSet', mode: 'immediate', errorCode: 'update_set_failed' },
        () => {
          throw failure;
        },
      ),
    ).toThrow(failure);

    expect(mockDatabase.execSync).toHaveBeenNthCalledWith(1, 'BEGIN IMMEDIATE TRANSACTION');
    expect(mockDatabase.execSync).toHaveBeenNthCalledWith(2, 'ROLLBACK');
    expect(recordDiagnosticError).toHaveBeenCalledWith({
      scope: 'database',
      operation: 'workouts.updateSet.rollback',
      code: 'update_set_failed',
      error: failure,
      detail: expect.objectContaining({ durationMs: expect.any(Number), immediate: true }),
    });
  });

  it('records initialization, schema context and catalog synchronization', () => {
    initializeDatabase();

    expect(recordDiagnosticEvent).toHaveBeenCalledWith({
      scope: 'database',
      operation: 'database.initialize',
      phase: 'start',
    });
    expect(setDiagnosticContext).toHaveBeenCalledWith({ schemaVersion: 15 });
    expect(recordDiagnosticEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: 'database',
        operation: 'database.catalogSync.commit',
        phase: 'success',
      }),
    );
    expect(recordDiagnosticEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: 'database',
        operation: 'database.initialize',
        phase: 'success',
        detail: expect.objectContaining({ schemaVersion: 15 }),
      }),
    );
  });

  it('mirrors audit actions without copying their potentially sensitive payload', () => {
    writeAuditLog('workout', 'workout-secret-id', 'finished', {
      title: 'Treino secreto',
      note: 'Nota secreta',
      weightKg: 100,
    });

    expect(recordDiagnosticEvent).toHaveBeenCalledWith({
      scope: 'database',
      operation: 'audit.workout.finished',
      phase: 'success',
      entity: { kind: 'workout', id: 'workout-secret-id' },
    });
    expect(JSON.stringify((recordDiagnosticEvent as jest.Mock).mock.calls)).not.toContain('Treino secreto');
    expect(JSON.stringify((recordDiagnosticEvent as jest.Mock).mock.calls)).not.toContain('Nota secreta');
    expect(JSON.stringify((recordDiagnosticEvent as jest.Mock).mock.calls)).not.toContain('weightKg');
  });
});
