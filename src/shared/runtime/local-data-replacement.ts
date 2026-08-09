export type LocalDataReplacementEvent = {
  source: 'backup_restore' | 'local_reset';
};

type LocalDataReplacementListener = (event: LocalDataReplacementEvent) => void;

const listeners = new Set<LocalDataReplacementListener>();

export const subscribeLocalDataReplacement = (listener: LocalDataReplacementListener) => {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

export const publishLocalDataReplacement = (event: LocalDataReplacementEvent) => {
  [...listeners].forEach((listener) => {
    try {
      listener(event);
    } catch {
      // A committed database replacement must not be reported as failed by a runtime consumer.
    }
  });
};
