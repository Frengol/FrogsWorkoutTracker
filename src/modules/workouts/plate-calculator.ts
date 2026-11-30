import { isCardioExercise } from '@/src/modules/workouts/cardio';
import type { Equipment, ExerciseModality, MuscleGroup } from '@/src/shared/types/domain';

/**
 * Domínio puro da calculadora de anilhas. Pesos circulam em gramas inteiras (até 3 casas e 9.999 kg),
 * o que mantém a conta exata sem ponto flutuante.
 */

export const PLATE_MAX_PAIRS = 20;
export const PLATE_SOLVER_MAX_CELLS = 200_000;

const DEFAULT_BAR_TEXT = '20';
const DEFAULT_PLATE_GRAMS = [25000, 20000, 15000, 10000, 5000, 2500, 1250];
const KG_PATTERN = /^(\d{1,4})(?:[.,](\d{1,3}))?$/;

export type PlateStock = { grams: number; pairs: number };
export type PlateSetup = { barText: string; plates: PlateStock[] };
export type PlateCount = { grams: number; count: number };
export type PlateResult =
  | { kind: 'empty' }
  | { kind: 'invalid'; field: 'total' | 'bar' }
  | { kind: 'below-bar' }
  | { kind: 'bar-only'; totalGrams: number }
  | { kind: 'exact'; totalGrams: number; barGrams: number; perSideGrams: number; plates: PlateCount[] }
  | { kind: 'impossible' }
  | { kind: 'capacity' };

export const parseKgToGrams = (text: string): number | null => {
  const match = KG_PATTERN.exec(text.trim());
  return match ? Number(match[1]) * 1000 + Number((match[2] ?? '').padEnd(3, '0')) : null;
};

export const formatKg = (grams: number, separator: ',' | '.' = ',') => {
  const fraction = String(grams % 1000).padStart(3, '0').replace(/0+$/, '');
  return fraction ? `${Math.floor(grams / 1000)}${separator}${fraction}` : String(grams / 1000);
};

export const isPlateCalculatorEligible = (exercise: {
  muscleGroup: MuscleGroup;
  modality: ExerciseModality;
  equipment: Equipment;
}) =>
  !isCardioExercise(exercise) &&
  exercise.modality === 'strength' &&
  (exercise.equipment === 'barbell' || exercise.equipment === 'ez_bar');

export const createDefaultPlateSetup = (): PlateSetup => ({
  barText: DEFAULT_BAR_TEXT,
  plates: DEFAULT_PLATE_GRAMS.map((grams) => ({ grams, pairs: 1 })),
});

export const changePlatePairs = (setup: PlateSetup, grams: number, delta: number): PlateSetup => ({
  ...setup,
  plates: setup.plates.map((plate) =>
    plate.grams === grams ? { grams, pairs: Math.min(PLATE_MAX_PAIRS, Math.max(0, plate.pairs + delta)) } : plate,
  ),
});

export const addCustomPlate = (setup: PlateSetup, text: string): PlateSetup | null => {
  const grams = parseKgToGrams(text);
  if (!grams) {
    return null;
  }
  if (setup.plates.some((plate) => plate.grams === grams)) {
    return changePlatePairs(setup, grams, 1);
  }
  return { ...setup, plates: [...setup.plates, { grams, pairs: 1 }].sort((left, right) => right.grams - left.grams) };
};

const gcd = (left: number, right: number): number => (right === 0 ? left : gcd(right, left % right));

/**
 * Troco mínimo com estoque limitado. As anilhas vão da mais leve para a mais pesada e cada célula
 * testa a maior quantidade primeiro, então empates ficam com as anilhas mais pesadas.
 */
const solveFewestPairs = (items: { step: number; limit: number }[], target: number) => {
  let best = new Array<number>(target + 1).fill(Infinity);
  best[0] = 0;
  const picks = items.map(() => new Uint8Array(target + 1));

  items.forEach(({ step, limit }, index) => {
    const next = new Array<number>(target + 1).fill(Infinity);
    for (let sum = 0; sum <= target; sum += 1) {
      for (let count = Math.min(limit, Math.floor(sum / step)); count >= 0; count -= 1) {
        const value = best[sum - count * step] + count;
        if (value < next[sum]) {
          next[sum] = value;
          picks[index][sum] = count;
        }
      }
    }
    best = next;
  });

  if (best[target] === Infinity) {
    return null;
  }
  const counts = new Array<number>(items.length).fill(0);
  let remaining = target;
  for (let index = items.length - 1; index >= 0; index -= 1) {
    counts[index] = picks[index][remaining];
    remaining -= counts[index] * items[index].step;
  }
  return counts;
};

export const calculatePlates = ({
  totalText,
  barText,
  plates,
}: {
  totalText: string;
  barText: string;
  plates: readonly PlateStock[];
}): PlateResult => {
  if (!totalText.trim()) {
    return { kind: 'empty' };
  }
  const totalGrams = parseKgToGrams(totalText);
  const barGrams = parseKgToGrams(barText);
  if (totalGrams == null) {
    return { kind: 'invalid', field: 'total' };
  }
  if (!barGrams) {
    return { kind: 'invalid', field: 'bar' };
  }
  if (totalGrams < barGrams) {
    return { kind: 'below-bar' };
  }
  if (totalGrams === barGrams) {
    return { kind: 'bar-only', totalGrams };
  }

  const difference = totalGrams - barGrams;
  const available = plates.filter((plate) => plate.pairs > 0).sort((left, right) => left.grams - right.grams);
  const divisor = available.reduce((acc, plate) => gcd(acc, plate.grams * 2), 0);
  const stock = available.reduce((sum, plate) => sum + plate.grams * 2 * plate.pairs, 0);
  if (!divisor || stock < difference || difference % divisor !== 0) {
    return { kind: 'impossible' };
  }

  const target = difference / divisor;
  const items = available.map((plate) => {
    const step = (plate.grams * 2) / divisor;
    return { grams: plate.grams, step, limit: Math.min(plate.pairs, Math.floor(target / step)) };
  });
  if (items.length * (target + 1) > PLATE_SOLVER_MAX_CELLS) {
    return { kind: 'capacity' };
  }

  const counts = solveFewestPairs(items, target);
  if (!counts) {
    return { kind: 'impossible' };
  }
  return {
    kind: 'exact',
    totalGrams,
    barGrams,
    perSideGrams: difference / 2,
    plates: items
      .map((item, index) => ({ grams: item.grams, count: counts[index] }))
      .filter((plate) => plate.count > 0)
      .reverse(),
  };
};
