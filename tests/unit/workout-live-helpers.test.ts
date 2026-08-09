import { buildLiveSetRows, formatPreviousMatchLabel, normalizeLiveSetType } from '@/src/modules/workouts/live-helpers';

describe('workout live helpers', () => {
  it('normalizes unsupported set types as normal in the live table', () => {
    expect(normalizeLiveSetType('normal')).toBe('normal');
    expect(normalizeLiveSetType('warmup')).toBe('warmup');
    expect(normalizeLiveSetType('failure')).toBe('failure');
    expect(normalizeLiveSetType('drop')).toBe('normal');
    expect(normalizeLiveSetType('timed')).toBe('normal');
  });

  it('builds live rows with compact labels and previous-match by type occurrence', () => {
    const rows = buildLiveSetRows(
      [
        { id: 'set-1', type: 'warmup' },
        { id: 'set-2', type: 'normal' },
        { id: 'set-3', type: 'normal' },
        { id: 'set-4', type: 'failure' },
      ],
      [
        { type: 'warmup', weightKg: 20, reps: 10 },
        { type: 'normal', weightKg: 60, reps: 8 },
        { type: 'normal', weightKg: 65, reps: 6 },
        { type: 'failure', weightKg: 70, reps: 5 },
      ],
    );

    expect(rows.map((row) => row.seriesLabel)).toEqual(['A', '1', '2', 'F']);
    expect(rows.map((row) => row.previousMatchLabel)).toEqual(['20 kg x 10', '60 kg x 8', '65 kg x 6', '70 kg x 5']);
  });

  it('keeps inherited warmups and failure rows aligned with the completed previous values', () => {
    const rows = buildLiveSetRows(
      [
        { id: 'set-a-1', type: 'warmup' },
        { id: 'set-a-2', type: 'warmup' },
        { id: 'set-1', type: 'normal' },
        { id: 'set-f-1', type: 'failure' },
        { id: 'set-f-2', type: 'failure' },
      ],
      [
        { type: 'warmup', weightKg: 30, reps: 12 },
        { type: 'warmup', weightKg: 40, reps: 10 },
        { type: 'normal', weightKg: 73, reps: 8 },
        { type: 'failure', weightKg: 79.8, reps: 8 },
        { type: 'failure', weightKg: 86.6, reps: 6 },
      ],
    );

    expect(rows.map((row) => row.seriesLabel)).toEqual(['A', 'A', '1', 'F', 'F']);
    expect(rows.map((row) => row.previousMatchLabel)).toEqual([
      '30 kg x 12',
      '40 kg x 10',
      '73 kg x 8',
      '79.8 kg x 8',
      '86.6 kg x 6',
    ]);
  });

  it('shows placeholder when there is no matching previous set', () => {
    const rows = buildLiveSetRows(
      [{ id: 'set-1', type: 'failure' }],
      [{ type: 'normal', weightKg: 40, reps: 12 }],
    );

    expect(rows[0].previousMatch).toBeNull();
    expect(rows[0].previousMatchLabel).toBe('--');
  });

  it('formats previous labels defensively', () => {
    expect(formatPreviousMatchLabel({ weightKg: 45, reps: 8 })).toBe('45 kg x 8');
    expect(formatPreviousMatchLabel({ weightKg: 45 })).toBe('45 kg');
    expect(formatPreviousMatchLabel({ reps: 12 })).toBe('12 reps');
    expect(formatPreviousMatchLabel(null)).toBe('--');
  });
});
