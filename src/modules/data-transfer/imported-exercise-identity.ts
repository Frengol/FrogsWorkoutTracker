import { Equipment, ExerciseModality, MuscleGroup } from '@/src/shared/types/domain';
import { canonicalExerciseSlug } from '@/src/modules/exercises/catalog-migration';

export type ImportedExerciseIdentity = {
  sourceExerciseId?: string;
  slug?: string;
  isCustom?: boolean;
  name: string;
  muscleGroup: MuscleGroup;
  secondaryMuscles: readonly MuscleGroup[];
  equipment: Equipment;
  modality: ExerciseModality;
  isStructurallyComplete?: boolean;
};

export type ImportedExerciseCandidate = ImportedExerciseIdentity & {
  id: string;
  createdAt: string;
  slug: string;
  isCustom: boolean;
  instructions?: string | null;
};

export type ImportedExerciseResolution =
  | {
      status: 'resolved';
      exerciseId: string;
      strategy: 'canonical_slug' | 'custom_source_id' | 'custom_structure' | 'legacy_structure';
    }
  | {
      status: 'review';
      reason:
        | 'unknown_standard_slug'
        | 'custom_identity_conflict'
        | 'custom_not_found'
        | 'legacy_identity_not_found'
        | 'ambiguous_legacy_identity'
        | 'incomplete_structural_identity';
    };

export type ImportedExerciseOccurrence = {
  key: string;
  identity: ImportedExerciseIdentity;
};

export type ImportedExerciseOccurrencesValidation =
  | { status: 'consistent' }
  | {
      status: 'conflict';
      key: string;
      reason: 'origin_mismatch' | 'structural_identity_mismatch';
    };

const normalizeIdentityText = (value: string) => value
  .trim()
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/\s+/g, ' ');

const structuralIdentityKey = (identity: ImportedExerciseIdentity) => JSON.stringify({
  name: typeof identity.name === 'string' ? normalizeIdentityText(identity.name) : undefined,
  muscleGroup: identity.muscleGroup,
  secondaryMuscles: Array.isArray(identity.secondaryMuscles)
    ? [...new Set(identity.secondaryMuscles)].sort()
    : undefined,
  equipment: identity.equipment,
  modality: identity.modality,
});

const originIdentityKey = (identity: ImportedExerciseIdentity) => JSON.stringify({
  sourceExerciseId: identity.sourceExerciseId,
  slug: typeof identity.slug === 'string'
    ? canonicalExerciseSlug(normalizeIdentityText(identity.slug))
    : undefined,
  isCustom: identity.isCustom,
});

export const validateImportedExerciseOccurrences = (
  occurrences: readonly ImportedExerciseOccurrence[],
): ImportedExerciseOccurrencesValidation => {
  const identityByKey = new Map<string, { origin: string; structure: string }>();

  for (const occurrence of occurrences) {
    const current = {
      origin: originIdentityKey(occurrence.identity),
      structure: structuralIdentityKey(occurrence.identity),
    };
    const previous = identityByKey.get(occurrence.key);
    if (!previous) {
      identityByKey.set(occurrence.key, current);
      continue;
    }
    if (previous.origin !== current.origin) {
      return { status: 'conflict', key: occurrence.key, reason: 'origin_mismatch' };
    }
    if (previous.structure !== current.structure) {
      return { status: 'conflict', key: occurrence.key, reason: 'structural_identity_mismatch' };
    }
  }

  return { status: 'consistent' };
};

const isStructurallyEquivalent = (
  imported: ImportedExerciseIdentity,
  candidate: ImportedExerciseCandidate,
) => structuralIdentityKey(imported) === structuralIdentityKey(candidate);

const oldestCandidate = (candidates: ImportedExerciseCandidate[]) => [...candidates].sort(
  (left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id),
)[0];

export const resolveImportedExerciseIdentity = ({
  imported,
  canonicalStandard,
  candidates,
}: {
  imported: ImportedExerciseIdentity;
  canonicalStandard: ImportedExerciseCandidate | null;
  candidates: ImportedExerciseCandidate[];
}): ImportedExerciseResolution => {
  if (imported.isCustom === false) {
    return canonicalStandard
      ? { status: 'resolved', exerciseId: canonicalStandard.id, strategy: 'canonical_slug' }
      : { status: 'review', reason: 'unknown_standard_slug' };
  }

  if (imported.isCustom === true) {
    const anySourceIdMatch = imported.sourceExerciseId
      ? candidates.find((candidate) => candidate.id === imported.sourceExerciseId)
      : null;
    if (anySourceIdMatch) {
      return anySourceIdMatch.isCustom
        ? { status: 'resolved', exerciseId: anySourceIdMatch.id, strategy: 'custom_source_id' }
        : { status: 'review', reason: 'custom_identity_conflict' };
    }

    if (imported.isStructurallyComplete === false) {
      return { status: 'review', reason: 'incomplete_structural_identity' };
    }

    const structuralMatches = candidates.filter((candidate) => isStructurallyEquivalent(imported, candidate));
    const customMatches = structuralMatches.filter((candidate) => candidate.isCustom);
    const standardMatches = structuralMatches.filter((candidate) => !candidate.isCustom);
    if (customMatches.length > 0 && standardMatches.length > 0) {
      return { status: 'review', reason: 'custom_identity_conflict' };
    }
    const selected = oldestCandidate(customMatches);
    return selected
      ? { status: 'resolved', exerciseId: selected.id, strategy: 'custom_structure' }
      : { status: 'review', reason: 'custom_not_found' };
  }

  if (imported.isStructurallyComplete === false) {
    return { status: 'review', reason: 'incomplete_structural_identity' };
  }

  const structuralMatches = candidates.filter((candidate) =>
    isStructurallyEquivalent(imported, candidate));
  if (structuralMatches.length === 0) {
    return { status: 'review', reason: 'legacy_identity_not_found' };
  }

  const standardMatches = structuralMatches.filter((candidate) => !candidate.isCustom);
  const customMatches = structuralMatches.filter((candidate) => candidate.isCustom);
  if (standardMatches.length === 1 && customMatches.length === 0) {
    return { status: 'resolved', exerciseId: standardMatches[0].id, strategy: 'legacy_structure' };
  }
  if (standardMatches.length === 0 && customMatches.length > 0) {
    const selected = oldestCandidate(customMatches);
    return { status: 'resolved', exerciseId: selected.id, strategy: 'legacy_structure' };
  }

  return { status: 'review', reason: 'ambiguous_legacy_identity' };
};
