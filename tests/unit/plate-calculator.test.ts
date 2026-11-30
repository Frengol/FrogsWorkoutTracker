import {
  addCustomPlate,
  calculatePlates,
  changePlatePairs,
  createDefaultPlateSetup,
  formatKg,
  isPlateCalculatorEligible,
  parseKgToGrams,
  PLATE_MAX_PAIRS,
  type PlateStock,
} from '@/src/modules/workouts/plate-calculator';

const stock = (...entries: [kg: number, pairs: number][]): PlateStock[] =>
  entries.map(([kg, pairs]) => ({ grams: Math.round(kg * 1000), pairs }));

const solve = (totalText: string, plates: PlateStock[], barText = '20') => calculatePlates({ totalText, barText, plates });

describe('plate calculator parsing and formatting', () => {
  it('parses kg with comma or dot and up to three decimals into exact grams', () => {
    expect(parseKgToGrams('80')).toBe(80000);
    expect(parseKgToGrams(' 2,5 ')).toBe(2500);
    expect(parseKgToGrams('1.25')).toBe(1250);
    expect(parseKgToGrams('0.001')).toBe(1);
    expect(parseKgToGrams('9999.999')).toBe(9999999);
  });

  it('rejects empty, malformed, too precise or too large values', () => {
    ['', '  ', 'abc', '-5', '1,2,3', '1.2345', '10000', '.5', '5.', '1e3'].forEach((text) =>
      expect(parseKgToGrams(text)).toBeNull(),
    );
  });

  it('formats grams without trailing zeros using the requested separator', () => {
    expect(formatKg(80000)).toBe('80');
    expect(formatKg(2500)).toBe('2,5');
    expect(formatKg(1250, '.')).toBe('1.25');
    expect(formatKg(82500, '.')).toBe('82.5');
    expect(formatKg(1)).toBe('0,001');
  });
});

describe('plate calculator eligibility', () => {
  const exercise = (equipment: string, modality = 'strength', muscleGroup = 'chest') =>
    ({ equipment, modality, muscleGroup }) as Parameters<typeof isPlateCalculatorEligible>[0];

  it('accepts only strength barbell and EZ bar exercises', () => {
    expect(isPlateCalculatorEligible(exercise('barbell'))).toBe(true);
    expect(isPlateCalculatorEligible(exercise('ez_bar'))).toBe(true);
    expect(isPlateCalculatorEligible(exercise('dumbbell'))).toBe(false);
    expect(isPlateCalculatorEligible(exercise('smith_machine'))).toBe(false);
    expect(isPlateCalculatorEligible(exercise('barbell', 'timed'))).toBe(false);
    expect(isPlateCalculatorEligible(exercise('barbell', 'strength', 'cardio'))).toBe(false);
  });
});

describe('plate setup', () => {
  it('starts with a 20 kg bar and one pair of each standard plate, heaviest first', () => {
    const setup = createDefaultPlateSetup();

    expect(setup.barText).toBe('20');
    expect(setup.plates).toEqual(stock([25, 1], [20, 1], [15, 1], [10, 1], [5, 1], [2.5, 1], [1.25, 1]));
  });

  it('keeps pairs between 0 and the maximum', () => {
    let setup = createDefaultPlateSetup();
    setup = changePlatePairs(changePlatePairs(setup, 25000, -1), 25000, -1);
    expect(setup.plates[0].pairs).toBe(0);

    for (let index = 0; index < PLATE_MAX_PAIRS + 3; index += 1) {
      setup = changePlatePairs(setup, 20000, 1);
    }
    expect(setup.plates[1].pairs).toBe(PLATE_MAX_PAIRS);
  });

  it('adds a custom plate in weight order or adds one pair when the weight already exists', () => {
    const setup = createDefaultPlateSetup();
    const withCustom = addCustomPlate(setup, '3');

    expect(withCustom?.plates.map((plate) => plate.grams)).toEqual([25000, 20000, 15000, 10000, 5000, 3000, 2500, 1250]);
    expect(withCustom?.plates[5].pairs).toBe(1);
    expect(addCustomPlate(setup, '2,5')?.plates[5]).toEqual({ grams: 2500, pairs: 2 });
    expect(addCustomPlate(setup, '0')).toBeNull();
    expect(addCustomPlate(setup, 'x')).toBeNull();
  });
});

describe('calculatePlates', () => {
  const defaults = createDefaultPlateSetup().plates;

  it('reports empty and invalid fields before calculating', () => {
    expect(solve('', defaults)).toEqual({ kind: 'empty' });
    expect(solve('8o', defaults)).toEqual({ kind: 'invalid', field: 'total' });
    expect(solve('80', defaults, '')).toEqual({ kind: 'invalid', field: 'bar' });
    expect(solve('80', defaults, '0')).toEqual({ kind: 'invalid', field: 'bar' });
  });

  it('handles totals below or equal to the bar', () => {
    expect(solve('15', defaults)).toEqual({ kind: 'below-bar' });
    expect(solve('20', defaults)).toEqual({ kind: 'bar-only', totalGrams: 20000 });
  });

  it('returns the exact per-side assembly with the fewest plates', () => {
    expect(solve('100', defaults)).toEqual({
      kind: 'exact',
      totalGrams: 100000,
      barGrams: 20000,
      perSideGrams: 40000,
      plates: [
        { grams: 25000, count: 1 },
        { grams: 15000, count: 1 },
      ],
    });
  });

  it('finds the optimum where a greedy choice fails', () => {
    const result = solve('80', stock([25, 1], [15, 2]));
    expect(result).toMatchObject({ kind: 'exact', plates: [{ grams: 15000, count: 2 }] });
  });

  it('prefers heavier plates when assemblies tie on plate count', () => {
    expect(solve('80', defaults)).toMatchObject({
      plates: [
        { grams: 25000, count: 1 },
        { grams: 5000, count: 1 },
      ],
    });
  });

  it('reports impossible totals by stock, by divisibility or without plates', () => {
    expect(solve('200', defaults)).toEqual({ kind: 'impossible' });
    expect(solve('21', defaults)).toEqual({ kind: 'impossible' });
    expect(solve('60', stock([20, 0]))).toEqual({ kind: 'impossible' });
    expect(solve('70', stock([20, 1], [10, 0]))).toEqual({ kind: 'impossible' });
  });

  it('reports capacity instead of freezing on extremely fine plates', () => {
    expect(solve('1020', stock([0.001, PLATE_MAX_PAIRS], [25, PLATE_MAX_PAIRS], [24.999, PLATE_MAX_PAIRS]))).toEqual({
      kind: 'capacity',
    });
  });

  it('matches a brute-force search on random small setups', () => {
    let seed = 12345;
    const random = (limit: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % limit;
    };
    const pool = [25000, 20000, 15000, 10000, 5000, 2500, 1250, 500, 750, 3000];
    const bruteForce = (difference: number, plates: PlateStock[], index = 0): number | null => {
      if (difference === 0) return 0;
      if (index >= plates.length || difference < 0) return null;
      let best: number | null = null;
      for (let count = 0; count <= plates[index].pairs; count += 1) {
        const rest = bruteForce(difference - 2 * plates[index].grams * count, plates, index + 1);
        if (rest != null && (best == null || rest + count < best)) best = rest + count;
      }
      return best;
    };

    for (let iteration = 0; iteration < 1500; iteration += 1) {
      const plates = Array.from({ length: 1 + random(5) }, () => ({ grams: pool[random(pool.length)], pairs: random(4) }));
      const barGrams = [20000, 10000, 15000, 7500][random(4)];
      const totalGrams = barGrams + 250 + 250 * random(800);
      const expected = bruteForce(totalGrams - barGrams, plates);
      const result = calculatePlates({ totalText: formatKg(totalGrams), barText: formatKg(barGrams), plates });

      if (expected == null) {
        expect(result).toEqual({ kind: 'impossible' });
      } else {
        expect(result.kind).toBe('exact');
        if (result.kind === 'exact') {
          expect(result.plates.reduce((sum, plate) => sum + plate.count, 0)).toBe(expected);
          expect(result.plates.reduce((sum, plate) => sum + plate.grams * plate.count, 0) * 2).toBe(totalGrams - barGrams);
        }
      }
    }
  });
});
