export type LiveWorkoutClockSummary = {
  clockState: 'invalid' | 'current' | 'past' | 'future';
  clockDeltaBand: 'unknown' | 'zero' | 'under_minute' | 'under_hour' | 'under_six_hours' | 'over_six_hours';
};

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

/**
 * Returns the elapsed wall-clock time for a workout that is still open.
 * The persisted duration is only a safe fallback for malformed legacy data;
 * an active session's source of truth is always its startedAt timestamp.
 */
export const getOngoingWorkoutElapsedSeconds = (
  startedAt: string,
  currentTimeMs = Date.now(),
  fallbackSeconds = 0,
) => {
  const startedAtMs = Date.parse(startedAt);
  const safeFallback = Number.isFinite(fallbackSeconds) ? Math.max(0, Math.round(fallbackSeconds)) : 0;

  if (!Number.isFinite(startedAtMs) || !Number.isFinite(currentTimeMs)) {
    return safeFallback;
  }

  return Math.max(0, Math.round((currentTimeMs - startedAtMs) / 1000));
};

export const summarizeLiveWorkoutClock = (
  startedAt: string,
  currentTime: string = new Date().toISOString(),
): LiveWorkoutClockSummary => {
  const startedAtMs = Date.parse(startedAt);
  const currentTimeMs = Date.parse(currentTime);

  if (!Number.isFinite(startedAtMs) || !Number.isFinite(currentTimeMs)) {
    return { clockState: 'invalid', clockDeltaBand: 'unknown' };
  }

  const deltaMs = currentTimeMs - startedAtMs;
  const absoluteDeltaMs = Math.abs(deltaMs);
  const clockState = absoluteDeltaMs < 1000 ? 'current' : deltaMs > 0 ? 'past' : 'future';
  const clockDeltaBand =
    absoluteDeltaMs < 1000
      ? 'zero'
      : absoluteDeltaMs < MINUTE_MS
        ? 'under_minute'
        : absoluteDeltaMs < HOUR_MS
          ? 'under_hour'
          : absoluteDeltaMs <= 6 * HOUR_MS
            ? 'under_six_hours'
            : 'over_six_hours';

  return { clockState, clockDeltaBand };
};
