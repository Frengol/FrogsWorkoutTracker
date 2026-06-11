import {
  formatRestTimerInput,
  formatRestTimerCountdown,
  normalizeRestTimerDisplayFormat,
  normalizeRestTimerInput,
  parseRestTimerInputSeconds,
} from '@/src/modules/workouts/rest-timer-display';

describe('rest timer display', () => {
  it('keeps seconds as the conservative fallback', () => {
    expect(normalizeRestTimerDisplayFormat(undefined)).toBe('seconds');
    expect(normalizeRestTimerDisplayFormat('unexpected')).toBe('seconds');
    expect(formatRestTimerCountdown(119, 'seconds')).toBe('119s');
  });

  it('formats the countdown as minutes and seconds without truncating long rests', () => {
    expect(formatRestTimerCountdown(119, 'minutes_seconds')).toBe('01:59');
    expect(formatRestTimerCountdown(59, 'minutes_seconds')).toBe('00:59');
    expect(formatRestTimerCountdown(0, 'minutes_seconds')).toBe('00:00');
    expect(formatRestTimerCountdown(600, 'minutes_seconds')).toBe('10:00');
    expect(formatRestTimerCountdown(6_000, 'minutes_seconds')).toBe('100:00');
  });

  it('normalizes valid persisted formats and clamps invalid remaining seconds', () => {
    expect(normalizeRestTimerDisplayFormat('minutes_seconds')).toBe('minutes_seconds');
    expect(normalizeRestTimerDisplayFormat('seconds')).toBe('seconds');
    expect(formatRestTimerCountdown(-1, 'seconds')).toBe('0s');
    expect(formatRestTimerCountdown(Number.NaN, 'minutes_seconds')).toBe('00:00');
  });

  it('formats default rest inputs according to the selected display format', () => {
    expect(formatRestTimerInput(90, 'seconds')).toBe('90');
    expect(formatRestTimerInput(90, 'minutes_seconds')).toBe('01:30');
    expect(formatRestTimerInput(600, 'minutes_seconds')).toBe('10:00');
  });

  it('masks minutes and seconds rest input from digits and parses it back to seconds', () => {
    expect(normalizeRestTimerInput('5', 'minutes_seconds')).toBe('00:05');
    expect(normalizeRestTimerInput('37', 'minutes_seconds')).toBe('00:37');
    expect(normalizeRestTimerInput('90', 'minutes_seconds')).toBe('01:30');
    expect(normalizeRestTimerInput('130', 'minutes_seconds')).toBe('01:30');
    expect(normalizeRestTimerInput('1000', 'minutes_seconds')).toBe('10:00');
    expect(parseRestTimerInputSeconds('01:30', 'minutes_seconds')).toBe(90);
    expect(parseRestTimerInputSeconds('90', 'minutes_seconds')).toBe(90);
  });

  it('keeps seconds input simple and falls back to the safe default on empty or zero values', () => {
    expect(normalizeRestTimerInput('1m30', 'seconds')).toBe('130');
    expect(parseRestTimerInputSeconds('', 'seconds')).toBe(90);
    expect(parseRestTimerInputSeconds('0', 'minutes_seconds')).toBe(90);
    expect(parseRestTimerInputSeconds('5', 'seconds')).toBe(15);
    expect(parseRestTimerInputSeconds('999', 'seconds')).toBe(600);
  });
});
