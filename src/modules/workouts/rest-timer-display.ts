import type { RestTimerDisplayFormat } from '@/src/shared/types/domain';

export const DEFAULT_REST_TIMER_DISPLAY_FORMAT: RestTimerDisplayFormat = 'seconds';
const DEFAULT_REST_INPUT_SECONDS = 90;
const MIN_REST_INPUT_SECONDS = 15;
const MAX_REST_INPUT_SECONDS = 600;

export const restTimerDisplayFormatOptions = [
  { value: 'seconds', label: '90s' },
  { value: 'minutes_seconds', label: '01:30' },
] as const satisfies readonly { value: RestTimerDisplayFormat; label: string }[];

export const normalizeRestTimerDisplayFormat = (value: unknown): RestTimerDisplayFormat =>
  value === 'minutes_seconds' ? 'minutes_seconds' : DEFAULT_REST_TIMER_DISPLAY_FORMAT;

const normalizeRestInputDigits = (rawValue: string) => rawValue.replace(/\D+/g, '');

const clampRestInputSeconds = (seconds: number, fallbackSeconds = DEFAULT_REST_INPUT_SECONDS) => {
  const fallback = Number.isFinite(fallbackSeconds) && fallbackSeconds > 0
    ? Math.trunc(fallbackSeconds)
    : DEFAULT_REST_INPUT_SECONDS;

  if (!Number.isFinite(seconds) || seconds <= 0) {
    return Math.min(MAX_REST_INPUT_SECONDS, Math.max(MIN_REST_INPUT_SECONDS, fallback));
  }

  return Math.min(MAX_REST_INPUT_SECONDS, Math.max(MIN_REST_INPUT_SECONDS, Math.trunc(seconds)));
};

const parseMinutesSecondsDigits = (digits: string) => {
  if (!digits || Number(digits) === 0) {
    return null;
  }

  const paddedDigits = digits.padStart(2, '0');
  const secondDigits = paddedDigits.slice(-2);
  const minuteDigits = paddedDigits.slice(0, -2) || '0';
  const totalSeconds = Number(minuteDigits) * 60 + Number(secondDigits);

  return Number.isFinite(totalSeconds) && totalSeconds > 0 ? totalSeconds : null;
};

export const formatRestTimerCountdown = (remainingSeconds: number, format: RestTimerDisplayFormat) => {
  const normalizedSeconds = Number.isFinite(remainingSeconds)
    ? Math.max(0, Math.ceil(remainingSeconds))
    : 0;

  if (format === 'seconds') {
    return `${normalizedSeconds}s`;
  }

  const minutes = Math.floor(normalizedSeconds / 60);
  const seconds = normalizedSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
};

export const formatRestTimerInput = (seconds: number, format: RestTimerDisplayFormat) => {
  const normalizedSeconds = clampRestInputSeconds(seconds);

  if (format === 'seconds') {
    return String(normalizedSeconds);
  }

  return formatRestTimerCountdown(normalizedSeconds, 'minutes_seconds');
};

export const normalizeRestTimerInput = (rawValue: string, format: RestTimerDisplayFormat) => {
  const digits = normalizeRestInputDigits(rawValue);

  if (format === 'seconds') {
    return digits;
  }

  const totalSeconds = parseMinutesSecondsDigits(digits);
  if (totalSeconds == null) {
    return '';
  }

  return formatRestTimerCountdown(Math.min(totalSeconds, MAX_REST_INPUT_SECONDS), 'minutes_seconds');
};

export const parseRestTimerInputSeconds = (
  rawValue: string,
  format: RestTimerDisplayFormat,
  fallbackSeconds = DEFAULT_REST_INPUT_SECONDS,
) => {
  const digits = normalizeRestInputDigits(rawValue);
  const parsedSeconds = format === 'seconds'
    ? digits && Number(digits) > 0
      ? Number(digits)
      : null
    : parseMinutesSecondsDigits(digits);

  return clampRestInputSeconds(parsedSeconds ?? fallbackSeconds, fallbackSeconds);
};
