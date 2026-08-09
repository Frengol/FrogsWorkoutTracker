export type LiveWorkoutClockSummary = {
  clockState: 'invalid' | 'current' | 'past' | 'future';
  clockDeltaBand: 'unknown' | 'zero' | 'under_minute' | 'under_hour' | 'under_six_hours' | 'over_six_hours';
};

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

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
