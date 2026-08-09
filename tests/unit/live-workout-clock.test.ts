import { summarizeLiveWorkoutClock } from '@/src/modules/workouts/live-workout-clock';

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
});
