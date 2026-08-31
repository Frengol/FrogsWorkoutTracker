import {
  ImportedExerciseCandidate,
  ImportedExerciseIdentity,
  resolveImportedExerciseIdentity,
  validateImportedExerciseOccurrences,
} from '@/src/modules/data-transfer/imported-exercise-identity';

const standard: ImportedExerciseCandidate = {
  id: 'standard-1',
  createdAt: '2026-01-02T00:00:00.000Z',
  slug: 'dumbbell-bench-press',
  isCustom: false,
  name: 'Supino reto com halteres',
  muscleGroup: 'chest',
  secondaryMuscles: ['triceps'],
  equipment: 'dumbbell',
  modality: 'strength',
};

const custom: ImportedExerciseCandidate = {
  ...standard,
  id: 'custom-2',
  createdAt: '2026-01-02T00:00:00.000Z',
  slug: 'custom-custom-2',
  isCustom: true,
  name: 'Minha remada',
  muscleGroup: 'back',
  secondaryMuscles: ['biceps'],
  equipment: 'machine',
};

const identity = (overrides: Partial<ImportedExerciseIdentity> = {}): ImportedExerciseIdentity => ({
  sourceExerciseId: 'source-1',
  slug: 'dumbbell-bench-press',
  isCustom: false,
  name: 'Supino reto com halteres',
  muscleGroup: 'chest',
  secondaryMuscles: ['triceps'],
  equipment: 'dumbbell',
  modality: 'strength',
  isStructurallyComplete: true,
  ...overrides,
});

describe('imported exercise identity', () => {
  it('uses the canonical standard supplied for an explicit standard slug', () => {
    expect(resolveImportedExerciseIdentity({
      imported: identity({ name: 'Nome antigo', equipment: 'other' }),
      canonicalStandard: standard,
      candidates: [],
    })).toEqual({ status: 'resolved', exerciseId: 'standard-1', strategy: 'canonical_slug' });
  });

  it('reuses an equivalent custom without comparing instructions or contextual notes', () => {
    expect(resolveImportedExerciseIdentity({
      imported: identity({
        sourceExerciseId: 'another-install-id',
        slug: 'custom-another-install-id',
        isCustom: true,
        name: '  minha RÉMADA ',
        muscleGroup: 'back',
        secondaryMuscles: ['biceps'],
        equipment: 'machine',
      }),
      canonicalStandard: null,
      candidates: [custom],
    })).toEqual({ status: 'resolved', exerciseId: 'custom-2', strategy: 'custom_structure' });
  });

  it('chooses the oldest equivalent custom and uses id as a stable tie breaker', () => {
    const oldestById: ImportedExerciseCandidate = {
      ...custom,
      id: 'custom-1',
      createdAt: custom.createdAt,
    };
    const newest: ImportedExerciseCandidate = {
      ...custom,
      id: 'custom-3',
      createdAt: '2026-02-01T00:00:00.000Z',
    };

    expect(resolveImportedExerciseIdentity({
      imported: identity({
        slug: 'custom-source-1',
        isCustom: true,
        name: custom.name,
        muscleGroup: custom.muscleGroup,
        secondaryMuscles: custom.secondaryMuscles,
        equipment: custom.equipment,
      }),
      canonicalStandard: null,
      candidates: [custom, newest, oldestById],
    })).toEqual({ status: 'resolved', exerciseId: 'custom-1', strategy: 'custom_structure' });
  });

  it('reuses an active custom by source id while preserving its current local fields', () => {
    expect(resolveImportedExerciseIdentity({
      imported: identity({
        sourceExerciseId: 'custom-2',
        slug: 'custom-custom-2',
        isCustom: true,
        name: 'Nome antigo antes de uma edição local',
        muscleGroup: 'chest',
        secondaryMuscles: [],
        equipment: 'other',
      }),
      canonicalStandard: null,
      candidates: [custom],
    })).toEqual({ status: 'resolved', exerciseId: 'custom-2', strategy: 'custom_source_id' });
  });

  it('does not accept a standard candidate as an explicit custom source id', () => {
    expect(resolveImportedExerciseIdentity({
      imported: identity({ sourceExerciseId: 'standard-1', slug: 'custom-standard-1', isCustom: true }),
      canonicalStandard: null,
      candidates: [standard],
    })).toEqual({ status: 'review', reason: 'custom_identity_conflict' });
  });

  it('keeps a new explicit custom pending even when an equivalent standard exists', () => {
    expect(resolveImportedExerciseIdentity({
      imported: identity({ slug: 'custom-source-1', isCustom: true }),
      canonicalStandard: null,
      candidates: [standard],
    })).toEqual({ status: 'review', reason: 'custom_not_found' });
  });

  it('requires review when an explicit custom structurally matches both a custom and a standard', () => {
    expect(resolveImportedExerciseIdentity({
      imported: identity({ sourceExerciseId: 'other-device', slug: 'custom-other-device', isCustom: true }),
      canonicalStandard: null,
      candidates: [standard, { ...standard, id: 'custom-copy', isCustom: true }],
    })).toEqual({ status: 'review', reason: 'custom_identity_conflict' });
  });

  it('resolves a legacy Frogs exercise when its structural identity has one candidate', () => {
    expect(resolveImportedExerciseIdentity({
      imported: identity({ slug: undefined, isCustom: undefined }),
      canonicalStandard: null,
      candidates: [standard],
    })).toEqual({ status: 'resolved', exerciseId: 'standard-1', strategy: 'legacy_structure' });
  });

  it('does not use instructions as part of the legacy structural identity', () => {
    expect(resolveImportedExerciseIdentity({
      imported: identity({ slug: undefined, isCustom: undefined }),
      canonicalStandard: null,
      candidates: [{ ...standard, instructions: 'Instrução atual completamente diferente.' }],
    })).toEqual({ status: 'resolved', exerciseId: 'standard-1', strategy: 'legacy_structure' });
  });

  it('requires review when a legacy identity matches a standard and a custom', () => {
    expect(resolveImportedExerciseIdentity({
      imported: identity({ slug: undefined, isCustom: undefined }),
      canonicalStandard: null,
      candidates: [{ ...standard }, { ...standard, id: 'custom-copy', isCustom: true }],
    })).toEqual({ status: 'review', reason: 'ambiguous_legacy_identity' });
  });

  it('requires review for an explicit standard with an unknown slug', () => {
    expect(resolveImportedExerciseIdentity({
      imported: identity({ slug: 'unknown-standard', isCustom: false }),
      canonicalStandard: null,
      candidates: [standard],
    })).toEqual({ status: 'review', reason: 'unknown_standard_slug' });
  });

  it('never resolves a partial legacy or custom structural identity', () => {
    expect(resolveImportedExerciseIdentity({
      imported: identity({ slug: undefined, isCustom: undefined, isStructurallyComplete: false }),
      canonicalStandard: null,
      candidates: [standard],
    })).toEqual({ status: 'review', reason: 'incomplete_structural_identity' });
    expect(resolveImportedExerciseIdentity({
      imported: identity({ sourceExerciseId: 'unknown', slug: 'custom-unknown', isCustom: true, isStructurallyComplete: false }),
      canonicalStandard: null,
      candidates: [custom],
    })).toEqual({ status: 'review', reason: 'incomplete_structural_identity' });
  });

  describe('repeated occurrence consistency', () => {
    it('accepts normalized equivalent occurrences with canonical slugs', () => {
      expect(validateImportedExerciseOccurrences([
        {
          key: 'exercise#1',
          identity: identity({
            slug: 'machine-high-row',
            name: '  REMADA   ARTICULADA ',
            muscleGroup: 'back',
            secondaryMuscles: ['shoulders', 'biceps', 'shoulders'],
            equipment: 'machine',
          }),
        },
        {
          key: 'exercise#1',
          identity: identity({
            slug: 'machine-row',
            name: 'remada articulada',
            muscleGroup: 'back',
            secondaryMuscles: ['biceps', 'shoulders'],
            equipment: 'machine',
          }),
        },
        {
          key: 'exercise#2',
          identity: identity({ sourceExerciseId: 'another-source' }),
        },
      ])).toEqual({ status: 'consistent' });
    });

    it.each([
      ['source id', { sourceExerciseId: 'different-source' }],
      ['canonical slug', { slug: 'different-slug' }],
      ['custom origin', { isCustom: true }],
    ] as const)('reports an origin conflict when repeated occurrences differ by %s', (_label, overrides) => {
      expect(validateImportedExerciseOccurrences([
        { key: 'exercise#1', identity: identity() },
        { key: 'exercise#1', identity: identity(overrides) },
      ])).toEqual({
        status: 'conflict',
        key: 'exercise#1',
        reason: 'origin_mismatch',
      });
    });

    it('reports a structural conflict after normalizing comparable fields', () => {
      expect(validateImportedExerciseOccurrences([
        { key: 'exercise#1', identity: identity({ name: 'Supino reto com halteres' }) },
        { key: 'exercise#1', identity: identity({ name: 'Supino inclinado com halteres' }) },
      ])).toEqual({
        status: 'conflict',
        key: 'exercise#1',
        reason: 'structural_identity_mismatch',
      });
    });

    it('compares only available partial values without inventing defaults', () => {
      const partial = (overrides: Partial<ImportedExerciseIdentity> = {}) => ({
        sourceExerciseId: 'partial-source',
        isStructurallyComplete: false,
        ...overrides,
      }) as ImportedExerciseIdentity;

      expect(validateImportedExerciseOccurrences([
        { key: 'partial#1', identity: partial() },
        { key: 'partial#1', identity: partial() },
      ])).toEqual({ status: 'consistent' });

      expect(validateImportedExerciseOccurrences([
        { key: 'partial#1', identity: partial() },
        { key: 'partial#1', identity: partial({ secondaryMuscles: [] }) },
      ])).toEqual({
        status: 'conflict',
        key: 'partial#1',
        reason: 'structural_identity_mismatch',
      });
    });
  });
});
