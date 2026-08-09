export type LiveWorkoutSetField =
  | 'reps'
  | 'weight_kg'
  | 'duration_seconds'
  | 'distance_meters'
  | 'speed'
  | 'elevation'
  | 'rpe'
  | 'type';

export type LiveWorkoutSetFieldValue = number | string | null;

export type LiveWorkoutMutation =
  | {
      kind: 'set-fields';
      setId: string;
      values: Partial<Record<LiveWorkoutSetField, LiveWorkoutSetFieldValue>>;
    }
  | {
      kind: 'exercise-note';
      workoutExerciseId: string;
      note: string;
    }
  | {
      kind: 'workout-note';
      workoutId: string;
      note: string;
    };

export type PersistLiveWorkoutMutation = (mutation: LiveWorkoutMutation) => void;

const mutationKey = (mutation: LiveWorkoutMutation) => {
  switch (mutation.kind) {
    case 'set-fields':
      return `set:${mutation.setId}`;
    case 'exercise-note':
      return `exercise-note:${mutation.workoutExerciseId}`;
    case 'workout-note':
      return `workout-note:${mutation.workoutId}`;
  }
};

const mergeMutations = (
  current: LiveWorkoutMutation | undefined,
  incoming: LiveWorkoutMutation,
): LiveWorkoutMutation => {
  if (current?.kind === 'set-fields' && incoming.kind === 'set-fields') {
    return {
      ...incoming,
      values: {
        ...current.values,
        ...incoming.values,
      },
    };
  }

  return incoming;
};

export class LiveWorkoutAutosaveController {
  private readonly pendingChanges = new Map<string, LiveWorkoutMutation>();

  constructor(private readonly persistMutation: PersistLiveWorkoutMutation) {}

  persist(mutation: LiveWorkoutMutation) {
    const key = mutationKey(mutation);
    const nextMutation = mergeMutations(this.pendingChanges.get(key), mutation);

    try {
      this.persistMutation(nextMutation);
      this.pendingChanges.delete(key);
      return true;
    } catch {
      this.pendingChanges.set(key, nextMutation);
      return false;
    }
  }

  retryPendingChanges() {
    const pendingEntries = [...this.pendingChanges.entries()];
    let allPersisted = true;

    pendingEntries.forEach(([key, mutation]) => {
      try {
        this.persistMutation(mutation);
        this.pendingChanges.delete(key);
      } catch {
        allPersisted = false;
      }
    });

    return allPersisted && this.pendingChanges.size === 0;
  }

  hasPendingChanges() {
    return this.pendingChanges.size > 0;
  }

  getPendingChanges() {
    return [...this.pendingChanges.values()];
  }
}
