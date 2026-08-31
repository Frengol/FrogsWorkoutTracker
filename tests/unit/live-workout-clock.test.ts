import {
  getOngoingWorkoutElapsedSeconds,
  summarizeLiveWorkoutClock,
} from '@/src/modules/workouts/live-workout-clock';

describe('live workout clock diagnostics', () => {
  const now = '2026-08-09T17:42:10.000Z';

  it.each([
    ['invalid', 'invalid', 'unknown'],
    [now, 'current', 'zero'],
    ['2026-08-09T17:41:40.000Z', 'past', 'under_minute'],
    ['2026-08-09T16:42:10.000Z', 'past', 'under_six_hours'],
    ['2026-08-09T17:42:40.000Z', 'future', 'under_minute'],
    ['2026-08-08T17:42:10.000Z', 'past', 'over_six_hours'],
  ])('summarizes %s without exposing the timestamp', (startedAt, clockState, clockDeltaBand) => {
    expect(summarizeLiveWorkoutClock(startedAt, now)).toEqual({
      clockState,
      clockDeltaBand,
    });
  });

  it.each([
    ['2026-08-09T17:30:00.000Z', 1786297330000, 730],
    ['2026-08-09T17:42:10.000Z', 1786297330000, 0],
    ['2026-08-09T17:50:00.000Z', 1786297330000, 0],
  ])('calculates the same ongoing duration from startedAt (%s)', (startedAt, nowMs, expected) => {
    expect(getOngoingWorkoutElapsedSeconds(startedAt, nowMs)).toBe(expected);
  });

  it('uses a finite persisted fallback only when startedAt is invalid', () => {
    expect(getOngoingWorkoutElapsedSeconds('not-a-date', 1786297330000, 42)).toBe(42);
    expect(getOngoingWorkoutElapsedSeconds('not-a-date', 1786297330000, Number.NaN)).toBe(0);
  });
});
