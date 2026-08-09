import {
  LiveWorkoutAutosaveController,
  LiveWorkoutMutation,
} from '@/src/modules/workouts/live-workout-autosave';

describe('LiveWorkoutAutosaveController', () => {
  it('keeps the latest failed set fields and retries them together', () => {
    const persisted: LiveWorkoutMutation[] = [];
    let shouldFail = true;
    const controller = new LiveWorkoutAutosaveController((mutation) => {
      persisted.push(mutation);
      if (shouldFail) {
        throw new Error('disk unavailable');
      }
    });

    expect(
      controller.persist({
        kind: 'set-fields',
        setId: 'set-1',
        values: { weight_kg: 72 },
      }),
    ).toBe(false);
    expect(controller.hasPendingChanges()).toBe(true);

    expect(
      controller.persist({
        kind: 'set-fields',
        setId: 'set-1',
        values: { reps: 8 },
      }),
    ).toBe(false);
    expect(persisted.at(-1)).toEqual({
      kind: 'set-fields',
      setId: 'set-1',
      values: { weight_kg: 72, reps: 8 },
    });

    shouldFail = false;
    expect(controller.retryPendingChanges()).toBe(true);
    expect(controller.hasPendingChanges()).toBe(false);
    expect(persisted.at(-1)).toEqual({
      kind: 'set-fields',
      setId: 'set-1',
      values: { weight_kg: 72, reps: 8 },
    });
  });

  it('replaces an older pending note with the latest visible value', () => {
    const persisted: LiveWorkoutMutation[] = [];
    let shouldFail = true;
    const controller = new LiveWorkoutAutosaveController((mutation) => {
      persisted.push(mutation);
      if (shouldFail) {
        throw new Error('disk unavailable');
      }
    });

    controller.persist({ kind: 'exercise-note', workoutExerciseId: 'we-1', note: 'Primeira' });
    controller.persist({ kind: 'exercise-note', workoutExerciseId: 'we-1', note: 'Corrigida' });

    shouldFail = false;
    expect(controller.retryPendingChanges()).toBe(true);
    expect(persisted.at(-1)).toEqual({
      kind: 'exercise-note',
      workoutExerciseId: 'we-1',
      note: 'Corrigida',
    });
  });

  it('removes a pending mutation when a later combined write succeeds', () => {
    let calls = 0;
    const controller = new LiveWorkoutAutosaveController(() => {
      calls += 1;
      if (calls === 1) {
        throw new Error('first write failed');
      }
    });

    controller.persist({ kind: 'set-fields', setId: 'set-1', values: { weight_kg: 60 } });

    expect(
      controller.persist({ kind: 'set-fields', setId: 'set-1', values: { reps: 10 } }),
    ).toBe(true);
    expect(controller.hasPendingChanges()).toBe(false);
  });

  it('retains failed entries when retrying more than one pending mutation', () => {
    const controller = new LiveWorkoutAutosaveController((mutation) => {
      if (mutation.kind === 'workout-note') {
        throw new Error('workout note still failed');
      }
    });

    controller.persist({ kind: 'workout-note', workoutId: 'workout-1', note: 'Nota' });
    controller.persist({ kind: 'exercise-note', workoutExerciseId: 'we-1', note: 'Exercício' });

    expect(controller.retryPendingChanges()).toBe(false);
    expect(controller.hasPendingChanges()).toBe(true);
    expect(controller.getPendingChanges()).toEqual([
      { kind: 'workout-note', workoutId: 'workout-1', note: 'Nota' },
    ]);
  });
});
