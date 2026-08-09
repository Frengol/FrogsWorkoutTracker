import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import {
  DIAGNOSTIC_CHUNK_MAX_BYTES,
  DIAGNOSTIC_MAX_CHUNKS,
  __resetDiagnosticRuntimeForTests,
  clearDiagnosticLogs,
  exportDiagnosticLogs,
  getDiagnosticEvents,
  isDiagnosticsEnabled,
  recordDiagnosticError,
  recordDiagnosticEvent,
  runDiagnosticAsyncOperation,
  runDiagnosticOperation,
  sanitizeDiagnosticRoute,
  setDiagnosticContext,
} from '@/src/shared/diagnostics/service';

describe('diagnostics service', () => {
  const originalDiagnosticsFlag = process.env.EXPO_PUBLIC_FROGS_DIAGNOSTICS;

  beforeEach(() => {
    process.env.EXPO_PUBLIC_FROGS_DIAGNOSTICS = '1';
    clearDiagnosticLogs();
    __resetDiagnosticRuntimeForTests();
    jest.useRealTimers();
  });

  afterAll(() => {
    if (originalDiagnosticsFlag === undefined) {
      delete process.env.EXPO_PUBLIC_FROGS_DIAGNOSTICS;
      return;
    }

    process.env.EXPO_PUBLIC_FROGS_DIAGNOSTICS = originalDiagnosticsFlag;
  });

  it('does not collect or create files outside the diagnostics APK', () => {
    delete process.env.EXPO_PUBLIC_FROGS_DIAGNOSTICS;

    expect(isDiagnosticsEnabled()).toBe(false);
    recordDiagnosticEvent({
      scope: 'service',
      operation: 'workouts.startRoutine',
      phase: 'success',
    });

    expect(getDiagnosticEvents()).toEqual([]);
    expect(new Directory(Paths.document, 'frog-diagnostics').exists).toBe(false);
  });

  it('stores structured events with anonymous entity aliases and only safe details', () => {
    const rawWorkoutId = '019c1234-5678-7abc-8def-0123456789ab';

    recordDiagnosticEvent({
      scope: 'service',
      operation: 'workouts.startRoutine',
      phase: 'success',
      entity: { kind: 'workout', id: rawWorkoutId },
      detail: {
        count: 3,
        replaced: true,
        empty: null,
        status: 'downloading',
        unsafeEnum: 'AnaSecreta',
        name: 'Treino secreto',
        note: 'Nota secreta',
        weightKg: 88,
        reps: 12,
        distanceMeters: 5000,
        uri: 'content://private/file.json',
      },
    });
    recordDiagnosticEvent({
      scope: 'database',
      operation: 'workouts.finish',
      phase: 'success',
      entity: { kind: 'workout', id: rawWorkoutId },
    });

    const serialized = JSON.stringify(getDiagnosticEvents());
    const [first, second] = getDiagnosticEvents();

    expect(first).toEqual(
      expect.objectContaining({
        level: 'info',
        scope: 'service',
        operation: 'workouts.startRoutine',
        phase: 'success',
        entity: { kind: 'workout', alias: 'workout#1' },
        detail: { count: 3, replaced: true, empty: null, status: 'downloading' },
      }),
    );
    expect(second).toEqual(expect.objectContaining({ entity: { kind: 'workout', alias: 'workout#1' } }));
    expect(serialized).not.toContain(rawWorkoutId);
    expect(serialized).not.toContain('Treino secreto');
    expect(serialized).not.toContain('Nota secreta');
    expect(serialized).not.toContain('AnaSecreta');
    expect(serialized).not.toContain('weightKg');
    expect(serialized).not.toContain('reps');
    expect(serialized).not.toContain('distanceMeters');
    expect(serialized).not.toContain('content://');
  });

  it('keeps only controlled runtime restoration and workout clock states', () => {
    recordDiagnosticEvent({
      scope: 'app',
      operation: 'app.runtimeRehydrated',
      phase: 'success',
      detail: {
        source: 'backup_restore',
        restTimerDisplayFormat: 'minutes_seconds',
        workoutStatus: 'in_progress',
        clockState: 'future',
        clockDeltaBand: 'under_minute',
        hadActiveRest: true,
        startedAtMs: 1786297330000,
      },
    });

    expect(getDiagnosticEvents()[0]?.detail).toEqual({
      source: 'backup_restore',
      restTimerDisplayFormat: 'minutes_seconds',
      workoutStatus: 'in_progress',
      clockState: 'future',
      clockDeltaBand: 'under_minute',
      hadActiveRest: true,
    });
    expect(JSON.stringify(getDiagnosticEvents())).not.toContain('1786297330000');
  });

  it('records correlated synchronous and asynchronous operation outcomes and rethrows failures', async () => {
    const syncResult = runDiagnosticOperation(
      { scope: 'database', operation: 'workouts.replaceActive' },
      () => 2,
      (affected) => ({ affected }),
    );

    expect(syncResult).toBe(2);
    await expect(
      runDiagnosticAsyncOperation(
        { scope: 'service', operation: 'notifications.scheduleRest', errorCode: 'schedule_failed' },
        async () => {
          throw new Error('Falhou para Ana Secreta em content://private/rest');
        },
      ),
    ).rejects.toThrow('Falhou para Ana Secreta');

    const events = getDiagnosticEvents();
    const syncEvents = events.filter((event) => event.operation === 'workouts.replaceActive');
    const asyncEvents = events.filter((event) => event.operation === 'notifications.scheduleRest');

    expect(syncEvents.map((event) => event.phase)).toEqual(['start', 'success']);
    expect(syncEvents[0]?.operationId).toBe(syncEvents[1]?.operationId);
    expect(syncEvents[1]).toEqual(expect.objectContaining({ detail: expect.objectContaining({ affected: 2 }) }));
    expect(asyncEvents.map((event) => event.phase)).toEqual(['start', 'failure']);
    expect(asyncEvents[0]?.operationId).toBe(asyncEvents[1]?.operationId);
    expect(asyncEvents[1]).toEqual(
      expect.objectContaining({
        level: 'error',
        error: expect.objectContaining({ name: 'Error', code: 'schedule_failed' }),
      }),
    );
    expect(JSON.stringify(events)).not.toContain('Ana Secreta');
    expect(JSON.stringify(events)).not.toContain('content://private/rest');
  });

  it('keeps navigation, service and nested database events ordered and correlated', () => {
    recordDiagnosticEvent({
      scope: 'navigation',
      operation: 'navigation.routeChanged',
      phase: 'state',
      route: '/workout/live/workout-secret',
      previousRoute: '/home',
    });

    runDiagnosticOperation(
      { scope: 'service', operation: 'workouts.finish' },
      () => {
        recordDiagnosticEvent({
          scope: 'database',
          operation: 'workouts.finish.commit',
          phase: 'success',
        });
      },
    );

    const events = getDiagnosticEvents();
    const serviceStart = events.find(
      (event) => event.scope === 'service' && event.operation === 'workouts.finish' && event.phase === 'start',
    );
    const databaseCommit = events.find((event) => event.scope === 'database');

    expect(events.map((event) => `${event.scope}:${event.phase}`)).toEqual([
      'navigation:state',
      'service:start',
      'database:success',
      'service:success',
    ]);
    expect(databaseCommit?.operationId).toBe(serviceStart?.operationId);
  });

  it('coalesces only repeated read successes inside one second', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-08-09T13:00:00.000Z'));

    const readEvent = {
      scope: 'database' as const,
      operation: 'workouts.loadLiveModel',
      phase: 'success' as const,
      coalesce: true,
      detail: { count: 6 },
    };
    recordDiagnosticEvent(readEvent);
    recordDiagnosticEvent(readEvent);
    recordDiagnosticEvent({ ...readEvent, phase: 'failure', error: new Error('read failed') });
    jest.advanceTimersByTime(1001);
    recordDiagnosticEvent(readEvent);

    expect(getDiagnosticEvents().map((event) => event.phase)).toEqual(['success', 'failure', 'success']);
  });

  it('sanitizes dynamic routes and drops query parameters', () => {
    expect(sanitizeDiagnosticRoute('/workout/live/019c1234-5678-7abc-8def-0123456789ab?focusSetId=secret')).toBe(
      '/workout/live/[workoutId]',
    );
    expect(sanitizeDiagnosticRoute('/settings/import-review/job-secret?returnTo=profile')).toBe(
      '/settings/import-review/[importJobId]',
    );
    expect(sanitizeDiagnosticRoute('/library?search=puxada-secreta')).toBe('/library');
  });

  it('persists sessions, ignores a truncated line and exports a readable chronological TXT', async () => {
    setDiagnosticContext({ schemaVersion: 15 });
    recordDiagnosticEvent({
      scope: 'app',
      operation: 'app.bootstrap',
      phase: 'success',
      detail: { count: 1 },
    });

    const directory = new Directory(Paths.document, 'frog-diagnostics');
    const firstChunk = directory.list().find((entry) => entry instanceof File && entry.uri.endsWith('.jsonl')) as File & {
      __getContentForTests(): string;
    };
    firstChunk.write(`${firstChunk.__getContentForTests()}\n{"truncated":`);

    __resetDiagnosticRuntimeForTests();
    recordDiagnosticEvent({
      scope: 'navigation',
      operation: 'navigation.routeChanged',
      phase: 'state',
      route: '/workout/live/workout-secret?focusSetId=set-secret',
      previousRoute: '/home',
    });

    const uri = await exportDiagnosticLogs();
    const content = await new File(uri).text();

    expect(uri).toMatch(/frog-diagnostics-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}\.txt$/);
    expect(uri).not.toContain('diagnostics-export');
    expect(content).toContain('FROGS WORKOUT TRACKER — DIAGNÓSTICO');
    expect(content).toContain('Schema SQLite: 15');
    expect(content).toContain('Linhas corrompidas ignoradas: 1');
    expect(content).toContain('APP');
    expect(content).toContain('app.bootstrap');
    expect(content).toContain('NAVIGATION');
    expect(content).toContain('to=/workout/live/[workoutId]');
    expect(content).not.toContain('workout-secret');
    expect(content).not.toContain('focusSetId');
    expect(Sharing.shareAsync).toHaveBeenCalledWith(
      uri,
      expect.objectContaining({
        mimeType: 'text/plain',
        dialogTitle: 'Exportar logs de diagnóstico',
        UTI: 'public.plain-text',
      }),
    );
  });

  it('retains only the newest four chunks and clears all persisted diagnostics', () => {
    for (let index = 0; index < DIAGNOSTIC_MAX_CHUNKS + 2; index += 1) {
      __resetDiagnosticRuntimeForTests();
      recordDiagnosticEvent({
        scope: 'app',
        operation: 'app.session',
        phase: 'state',
        detail: { count: index },
      });
    }

    const directory = new Directory(Paths.document, 'frog-diagnostics');
    expect(directory.list().filter((entry) => entry instanceof File && entry.uri.endsWith('.jsonl'))).toHaveLength(
      DIAGNOSTIC_MAX_CHUNKS,
    );

    clearDiagnosticLogs();

    expect(getDiagnosticEvents()).toEqual([]);
    expect(directory.exists).toBe(false);
  });

  it('rotates the current session at 512 KiB and removes the legacy buffer on first write', () => {
    const directory = new Directory(Paths.document, 'frog-diagnostics');
    directory.create({ idempotent: true, intermediates: true });
    const legacyBuffer = new File(directory, 'frog-diagnostics-buffer.json');
    legacyBuffer.write('{"legacy":true}');

    recordDiagnosticEvent({ scope: 'app', operation: 'app.session', phase: 'state' });

    const firstChunk = directory.list().find((entry) => entry instanceof File && entry.uri.endsWith('.jsonl')) as File;
    firstChunk.write('x'.repeat(DIAGNOSTIC_CHUNK_MAX_BYTES));
    recordDiagnosticEvent({ scope: 'app', operation: 'app.lifecycle.active', phase: 'state' });

    expect(legacyBuffer.exists).toBe(false);
    expect(directory.list().filter((entry) => entry instanceof File && entry.uri.endsWith('.jsonl'))).toHaveLength(2);
  });

  it('starts clean aliases and a new session after clearing logs', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-08-09T13:00:00.000Z'));
    recordDiagnosticEvent({
      scope: 'service',
      operation: 'workouts.finish',
      phase: 'success',
      entity: { kind: 'workout', id: 'same-private-id' },
    });
    const previousSessionId = getDiagnosticEvents()[0]?.sessionId;

    clearDiagnosticLogs();
    recordDiagnosticEvent({
      scope: 'service',
      operation: 'workouts.finish',
      phase: 'success',
      entity: { kind: 'workout', id: 'same-private-id' },
    });

    expect(getDiagnosticEvents()).toEqual([
      expect.objectContaining({
        sessionId: expect.not.stringMatching(previousSessionId ?? ''),
        sequence: 1,
        entity: { kind: 'workout', alias: 'workout#1' },
      }),
    ]);
  });

  it('drops an event when persistence fails without affecting the app flow', async () => {
    const openSpy = jest.spyOn(File.prototype, 'open').mockImplementationOnce(() => {
      throw new Error('storage unavailable');
    });

    expect(() =>
      recordDiagnosticEvent({
        scope: 'service',
        operation: 'workouts.finish',
        phase: 'success',
      }),
    ).not.toThrow();
    openSpy.mockRestore();

    const exportUri = await exportDiagnosticLogs();
    expect(await new File(exportUri).text()).toContain('Eventos descartados: 1');
  });

  it('records sanitized errors without leaking messages, ids, paths or URIs', () => {
    recordDiagnosticError({
      scope: 'service',
      operation: 'dataTransfer.restoreBackup',
      code: 'restore_failed',
      error: new Error(
        'Backup de Ana Secreta falhou em /data/user/0/private/file.json para 019c1234-5678-7abc-8def-0123456789ab',
      ),
    });

    const serialized = JSON.stringify(getDiagnosticEvents());
    expect(serialized).toContain('restore_failed');
    expect(serialized).toContain('fingerprint');
    expect(serialized).not.toContain('Ana Secreta');
    expect(serialized).not.toContain('/data/user');
    expect(serialized).not.toContain('019c1234');
    expect(serialized).not.toContain('file.json');
  });
});
