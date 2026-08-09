import { RoutineSetType, SetType } from '@/src/shared/types/domain';

export const routineSetTypeCycle: RoutineSetType[] = ['warmup', 'normal', 'failure'];

export const isRoutineSetType = (value: unknown): value is RoutineSetType =>
  value === 'warmup' || value === 'normal' || value === 'failure';

export const normalizeSetTypeForRoutine = (type: SetType | RoutineSetType): RoutineSetType => {
  if (type === 'warmup' || type === 'failure') {
    return type;
  }

  return 'normal';
};

export const inheritLatestCompletedSetTypes = ({
  routineSetTypes,
  latestCompletedSetTypes,
}: {
  routineSetTypes: RoutineSetType[];
  latestCompletedSetTypes: SetType[];
}): RoutineSetType[] => {
  if (latestCompletedSetTypes.length === 0) {
    return [...routineSetTypes];
  }

  const routineWorkingSetTypes = routineSetTypes.filter((type) => type !== 'warmup');
  const targetWorkingSetCount = Math.max(1, routineWorkingSetTypes.length);
  const inheritedSetTypes: RoutineSetType[] = [];
  let inheritedWorkingSetCount = 0;

  latestCompletedSetTypes.forEach((setType) => {
    const normalizedSetType = normalizeSetTypeForRoutine(setType);

    if (normalizedSetType === 'warmup') {
      inheritedSetTypes.push(normalizedSetType);
      return;
    }

    if (inheritedWorkingSetCount >= targetWorkingSetCount) {
      return;
    }

    inheritedSetTypes.push(normalizedSetType);
    inheritedWorkingSetCount += 1;
  });

  while (inheritedWorkingSetCount < targetWorkingSetCount) {
    inheritedSetTypes.push(routineWorkingSetTypes[inheritedWorkingSetCount] ?? 'normal');
    inheritedWorkingSetCount += 1;
  }

  return inheritedSetTypes;
};

export const parseRoutineSetTypes = (value: unknown): RoutineSetType[] => {
  const parsedValue = typeof value === 'string'
    ? (() => {
        try {
          return JSON.parse(value);
        } catch {
          return [];
        }
      })()
    : value;

  return Array.isArray(parsedValue) ? parsedValue.filter(isRoutineSetType) : [];
};

export const buildDefaultRoutineSetTypes = (targetSets: number, warmupEnabled: boolean): RoutineSetType[] => {
  const normalSetCount = Math.max(1, Math.trunc(Number.isFinite(targetSets) ? targetSets : 1));
  return [
    ...(warmupEnabled ? (['warmup'] as RoutineSetType[]) : []),
    ...Array.from({ length: normalSetCount }, () => 'normal' as RoutineSetType),
  ];
};

export const normalizeRoutineSetTypes = ({
  setTypes,
  targetSets,
  warmupEnabled,
  isCardio = false,
}: {
  setTypes?: unknown;
  targetSets: number;
  warmupEnabled: boolean;
  isCardio?: boolean;
}): RoutineSetType[] => {
  if (isCardio) {
    return ['normal'];
  }

  const parsedSetTypes = parseRoutineSetTypes(setTypes);
  const sequence = parsedSetTypes.length > 0
    ? parsedSetTypes
    : buildDefaultRoutineSetTypes(targetSets, warmupEnabled);

  if (sequence.some((type) => type !== 'warmup')) {
    return sequence;
  }

  return [...sequence, 'normal'];
};

export const countRoutineTargetSets = (setTypes: RoutineSetType[]) =>
  Math.max(1, setTypes.filter((type) => type !== 'warmup').length);

export const hasRoutineWarmup = (setTypes: RoutineSetType[]) => setTypes.some((type) => type === 'warmup');

export const stringifyRoutineSetTypes = (setTypes: RoutineSetType[]) => JSON.stringify(setTypes);
