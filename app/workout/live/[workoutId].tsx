import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  AppStateStatus,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import DraggableFlatList, { ScaleDecorator } from 'react-native-draggable-flatlist';
import { Swipeable } from 'react-native-gesture-handler';
import type { FlatList as GestureFlatList } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ExercisePickerModal } from '@/src/modules/exercises/exercise-picker-modal';
import { createLiveFeatureTour } from '@/src/modules/feature-tours/definitions';
import { useContextualFeatureTour } from '@/src/modules/feature-tours/use-contextual-feature-tour';
import { getIdentitySnapshot } from '@/src/modules/identity/service';
import {
  getRestAlertCapability,
  type RestAlertCapability,
} from '@/src/modules/notifications/access';
import {
  cancelScheduledNotification,
  scheduleRestTimerNotification,
  sendPrNotification,
} from '@/src/modules/notifications/service';
import { isRestOverlaySupported } from '@/src/modules/rest-overlay/service';
import {
  formatKilometersInputFromMeters,
  isCardioExercise,
  normalizeKilometersInput,
  normalizeKilometersInputOnBlur,
  parseKilometersInputToMeters,
  usesCardioMachineFields,
} from '@/src/modules/workouts/cardio';
import {
  addExerciseToWorkout,
  addSetToWorkoutExercise,
  applyPreviousValuesToSet,
  completeSetEntry,
  discardWorkout,
  finishWorkout,
  getWorkoutLiveModel,
  removeWorkoutExercise,
  removeSetFromWorkoutExercise,
  reorderWorkoutExercises,
  replaceWorkoutExerciseExercise,
  undoCompleteSetEntry,
  updateSetEntry,
  updateSetEntryFields,
  updateWorkoutExerciseNote,
  updateWorkoutNote,
} from '@/src/modules/workouts/service';
import {
  formatCardioDurationFromDigits,
  formatWorkoutDurationInput,
  normalizeCardioDurationDigits,
  parseCardioDurationInput,
} from '@/src/modules/workouts/session-meta';
import { getOngoingWorkoutElapsedSeconds } from '@/src/modules/workouts/live-workout-clock';
import { SeriesNumberInput } from '@/src/modules/workouts/series-number-input';
import { createDefaultPlateSetup, isPlateCalculatorEligible } from '@/src/modules/workouts/plate-calculator';
import { PlateCalculatorSheet } from '@/src/modules/workouts/plate-calculator-sheet';
import { PreviousValuesButton } from '@/src/modules/workouts/previous-values-button';
import {
  LiveWorkoutAutosaveController,
  type LiveWorkoutMutation,
  type LiveWorkoutSetField,
} from '@/src/modules/workouts/live-workout-autosave';
import { formatRestTimerCountdown } from '@/src/modules/workouts/rest-timer-display';
import { useAppBootstrap } from '@/src/shared/config/app-bootstrap';
import { getEquipmentLabel, getMuscleGroupLabel, getWorkoutTitleLabel } from '@/src/shared/copy/labels';
import { recordDiagnosticAction } from '@/src/shared/diagnostics/service';
import { useAppDialog } from '@/src/shared/design/app-dialog';
import { FeatureTourTarget } from '@/src/shared/design/feature-tour';
import { MeasuredFocusProvider } from '@/src/shared/design/measured-focus';
import {
  AppScreen,
  Card,
  EmptyState,
  Field,
  MeasuredTextInput,
  PrimaryButton,
  ScreenHeader,
  SecondaryButton,
} from '@/src/shared/design/ui';
import { colors, radii, shadows, spacing, typography } from '@/src/shared/design/tokens';
import { routes } from '@/src/shared/navigation/routes';
import { formatDuration } from '@/src/shared/utils/date';
import {
  KEYBOARD_SUGGESTION_GUARD_HEIGHT,
  useKeyboardHeight,
  useMeasuredListFocus,
} from '@/src/shared/utils/keyboard';
import { useWorkoutUiStore } from '@/src/store/use-workout-ui-store';
import { HistoryEditWorkoutScreen } from '@/src/modules/workouts/history-edit-screen';
import { acknowledgeExpiredRestVisual, markExpiredRestIfNeeded } from '@/src/modules/workouts/rest-recovery';

const liveSetTypeCycle = ['warmup', 'normal', 'failure'] as const;
const REST_TIMER_LIST_GUARD_HEIGHT = 260;
const PR_FEEDBACK_TIMEOUT_MS = 10000;
const PLATE_BUTTON_WIDTH = 36;

const normalizeDecimalInput = (value: string) => {
  const normalized = value.replace(',', '.').replace(/[^0-9.]/g, '');
  const [integerPart, ...decimalParts] = normalized.split('.');
  return decimalParts.length > 0 ? `${integerPart}.${decimalParts.join('')}` : integerPart;
};

type ExercisePickerMode =
  | null
  | { kind: 'add' }
  | { kind: 'replace'; workoutExerciseId: string; currentExerciseId: string };

type ExerciseRow = NonNullable<ReturnType<typeof getWorkoutLiveModel>>['exercises'][number];
type SetInputDraft = {
  weightInput: string;
  repsInput: string;
};
type CardioInputDraft = {
  durationInput: string;
  speedInput: string;
  distanceInput: string;
  elevationInput: string;
};
type RestScheduleDisposition = 'cancel' | 'ignore';
type PrFeedbackDiagnosticDetail = {
  hasActiveRest: boolean;
};

const isVisibleAppState = (state: AppStateStatus | null | undefined) => state !== 'background' && state !== 'inactive';

const PrFeedbackToast = ({
  getDiagnosticDetail,
}: {
  getDiagnosticDetail: () => PrFeedbackDiagnosticDetail;
}) => {
  const latestPrMessage = useWorkoutUiStore((state) => state.latestPrMessage);
  const pushPrMessage = useWorkoutUiStore((state) => state.pushPrMessage);
  const previousMessageRef = useRef<string | null>(null);

  useEffect(() => {
    if (!latestPrMessage) {
      return;
    }

    recordDiagnosticAction('workout-live', 'pr-feedback-show', getDiagnosticDetail());
    const timeout = setTimeout(() => {
      pushPrMessage(null);
    }, PR_FEEDBACK_TIMEOUT_MS);

    return () => {
      clearTimeout(timeout);
    };
  }, [getDiagnosticDetail, latestPrMessage, pushPrMessage]);

  useEffect(() => {
    if (previousMessageRef.current && !latestPrMessage) {
      recordDiagnosticAction('workout-live', 'pr-feedback-hide', getDiagnosticDetail());
    }

    previousMessageRef.current = latestPrMessage;
  }, [getDiagnosticDetail, latestPrMessage]);

  if (!latestPrMessage) {
    return null;
  }

  return (
    <View pointerEvents="none" style={styles.prFeedbackOverlay} testID="card-workout-live-pr-feedback">
      <Card style={styles.prBanner}>
        <Text style={styles.prTitle}>Parabéns pelo novo recorde!</Text>
        <Text style={styles.prSubtitle}>{latestPrMessage}</Text>
      </Card>
    </View>
  );
};

const createEmptyCardioInputDraft = (): CardioInputDraft => ({
  durationInput: '',
  speedInput: '',
  distanceInput: '',
  elevationInput: '',
});

const createSetInputDraft = (set: ExerciseRow['sets'][number]): SetInputDraft => ({
  weightInput: set.weightKg != null ? String(set.weightKg) : '',
  repsInput: set.reps != null ? String(set.reps) : '',
});

const createCardioInputDraft = (set: ExerciseRow['sets'][number]): CardioInputDraft => ({
  durationInput: set.durationSeconds != null ? formatWorkoutDurationInput(set.durationSeconds) : '',
  speedInput: set.speed != null ? String(set.speed) : '',
  distanceInput: formatKilometersInputFromMeters(set.distanceMeters),
  elevationInput: set.elevation != null ? String(set.elevation) : '',
});

const buildCardioInputState = (model: ReturnType<typeof getWorkoutLiveModel>) => {
  const nextState: Record<string, CardioInputDraft> = {};

  model?.exercises.forEach((exercise) => {
    if (!isCardioExercise(exercise.exercise) || !exercise.sets[0]) {
      return;
    }

    nextState[exercise.sets[0].id] = createCardioInputDraft(exercise.sets[0]);
  });

  return nextState;
};

const buildSetInputState = (model: ReturnType<typeof getWorkoutLiveModel>) => {
  const nextState: Record<string, SetInputDraft> = {};

  model?.exercises.forEach((exercise) => {
    if (isCardioExercise(exercise.exercise)) {
      return;
    }

    exercise.sets.forEach((set) => {
      nextState[set.id] = createSetInputDraft(set);
    });
  });

  return nextState;
};

const buildExerciseNoteInputState = (model: ReturnType<typeof getWorkoutLiveModel>) => {
  const nextState: Record<string, string> = {};

  model?.exercises.forEach((exercise) => {
    nextState[exercise.workoutExercise.id] = exercise.workoutExercise.note ?? '';
  });

  return nextState;
};

const parseOptionalDecimalInput = (rawValue: string) => {
  const normalizedValue = normalizeDecimalInput(rawValue);

  if (!normalizedValue || normalizedValue === '.') {
    return null;
  }

  const parsedValue = Number(normalizedValue);
  return Number.isFinite(parsedValue) ? parsedValue : null;
};

const parseOptionalIntegerInput = (rawValue: string) => {
  const normalizedValue = rawValue.replace(/\D+/g, '');

  if (!normalizedValue) {
    return null;
  }

  const parsedValue = Number(normalizedValue);
  return Number.isFinite(parsedValue) ? parsedValue : null;
};

export default function LiveWorkoutScreen() {
  const { workoutId, mode, focusSetId } = useLocalSearchParams<{ workoutId: string; mode?: string; focusSetId?: string }>();

  if (mode === 'history-edit') {
    return <HistoryEditWorkoutScreen workoutId={workoutId} />;
  }

  return <ActiveLiveWorkoutScreen workoutId={workoutId} focusSetId={focusSetId} />;
}

function ActiveLiveWorkoutScreen({ workoutId, focusSetId }: { workoutId: string; focusSetId?: string }) {
  const dialog = useAppDialog();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { restTimerDisplayFormat } = useAppBootstrap();
  const { height: viewportHeight } = useWindowDimensions();
  const [model, setModel] = useState(() => getWorkoutLiveModel(workoutId));
  const [setInputs, setSetInputs] = useState<Record<string, SetInputDraft>>(() => buildSetInputState(model));
  const [exerciseNoteInputs, setExerciseNoteInputs] = useState<Record<string, string>>(() => buildExerciseNoteInputState(model));
  const [workoutNoteInput, setWorkoutNoteInput] = useState(() => model?.workout.generalNote ?? '');
  const [cardioInputs, setCardioInputs] = useState<Record<string, CardioInputDraft>>(() => buildCardioInputState(model));
  const [exercisePickerMode, setExercisePickerMode] = useState<ExercisePickerMode>(null);
  const [plateTarget, setPlateTarget] = useState<{
    setId: string;
    exerciseName: string;
    seriesLabel: string;
    initialKg: string;
  } | null>(null);
  const [plateSetup, setPlateSetup] = useState(createDefaultPlateSetup);
  const [isAppActive, setIsAppActive] = useState(() => isVisibleAppState(AppState.currentState));
  const [hasAutosaveError, setHasAutosaveError] = useState(false);
  const keyboardHeight = useKeyboardHeight(true);
  const exerciseListRef = useRef<GestureFlatList<ExerciseRow> | null>(null);
  const currentExerciseScrollOffsetRef = useRef(0);
  const tourInitialScrollOffsetRef = useRef(0);
  const setInputsRef = useRef(setInputs);
  const exerciseNoteInputsRef = useRef(exerciseNoteInputs);
  const workoutNoteInputRef = useRef(workoutNoteInput);
  const cardioInputsRef = useRef(cardioInputs);
  const flushLiveInputsRef = useRef<() => boolean>(() => true);
  const autosaveControllerRef = useRef<LiveWorkoutAutosaveController | null>(null);
  if (!autosaveControllerRef.current) {
    autosaveControllerRef.current = new LiveWorkoutAutosaveController((mutation: LiveWorkoutMutation) => {
      switch (mutation.kind) {
        case 'set-fields':
          updateSetEntryFields({ setId: mutation.setId, values: mutation.values });
          return;
        case 'exercise-note':
          updateWorkoutExerciseNote(mutation.workoutExerciseId, mutation.note);
          return;
        case 'workout-note':
          updateWorkoutNote(mutation.workoutId, mutation.note);
      }
    });
  }
  const restScheduleGenerationRef = useRef(0);
  const staleRestScheduleDispositionsRef = useRef(new Map<number, RestScheduleDisposition>());
  const [clockNowMs, setClockNowMs] = useState(Date.now);
  const elapsedSeconds = model
    ? getOngoingWorkoutElapsedSeconds(model.workout.startedAt, clockNowMs, model.workout.durationSeconds)
    : 0;
  const [keepAwakeEnabled, setKeepAwakeEnabled] = useState(() => getIdentitySnapshot().preferences?.keepAwake ?? true);
  const [restAlertCapability, setRestAlertCapability] = useState<RestAlertCapability | null>(null);
  const [restTimerNotificationsEnabled, setRestTimerNotificationsEnabled] = useState(
    () => getIdentitySnapshot().notifications?.restTimerNotificationEnabled ?? true,
  );
  const pushPrMessage = useWorkoutUiStore((state) => state.pushPrMessage);
  const restEndsAt = useWorkoutUiStore((state) => state.restEndsAt);
  const restFinishedAt = useWorkoutUiStore((state) => state.restFinishedAt);
  const startRest = useWorkoutUiStore((state) => state.startRest);
  const setRestNotificationId = useWorkoutUiStore((state) => state.setRestNotificationId);
  const clearRest = useWorkoutUiStore((state) => state.clearRest);
  const keepAwakeTag = useMemo(() => `live-workout-${workoutId}`, [workoutId]);
  const remainingRest = restEndsAt ? Math.max(0, Math.ceil((restEndsAt - Date.now()) / 1000)) : 0;
  const isRestFinished = Boolean(restEndsAt && restFinishedAt);
  const restTimerBottom = spacing.xl + insets.bottom;
  const restListGuard = remainingRest > 0 || isRestFinished ? REST_TIMER_LIST_GUARD_HEIGHT : 0;
  const keyboardListGuard = keyboardHeight > 0 ? keyboardHeight + KEYBOARD_SUGGESTION_GUARD_HEIGHT : 0;
  const exerciseListBottomPadding = 180 + insets.bottom + Math.max(restListGuard, keyboardListGuard);
  const measuredListFocus = useMeasuredListFocus({
    listRef: exerciseListRef,
    viewportHeight,
    keyboardHeight,
    safeAreaBottom: insets.bottom,
    bottomOverlayHeight: restListGuard,
  });
  const {
    cancelMeasuredFocusReveal,
    handleListScrollOffset,
    registerFocusable,
    registerFocusableLayout,
    revealFocusable,
  } = measuredListFocus;
  const handleExerciseListScrollOffset = useCallback(
    (offset: number) => {
      currentExerciseScrollOffsetRef.current = offset;
      handleListScrollOffset(offset);
    },
    [handleListScrollOffset],
  );
  const getPrFeedbackDiagnosticDetail = useCallback(
    () => ({
      hasActiveRest: Boolean(useWorkoutUiStore.getState().restEndsAt),
    }),
    [],
  );
  const reload = useCallback(() => {
    const next = getWorkoutLiveModel(workoutId);
    setModel(next);
    setKeepAwakeEnabled(getIdentitySnapshot().preferences?.keepAwake ?? true);
    setClockNowMs(Date.now());
  }, [workoutId]);

  const focusSetInExerciseList = useCallback(
    (setId: string | null | undefined) => {
      if (!setId) {
        return;
      }

      revealFocusable(`live-set-${setId}`);
    },
    [revealFocusable],
  );
  const focusSetInExerciseListRef = useRef(focusSetInExerciseList);
  const consumedRouteFocusKeyRef = useRef<string | null>(null);

  useEffect(() => {
    focusSetInExerciseListRef.current = focusSetInExerciseList;
  }, [focusSetInExerciseList]);

  useEffect(() => {
    if (!focusSetId) {
      return;
    }

    const routeFocusKey = `${workoutId}:${focusSetId}`;
    if (consumedRouteFocusKeyRef.current === routeFocusKey) {
      return;
    }

    consumedRouteFocusKeyRef.current = routeFocusKey;
    focusSetInExerciseListRef.current(focusSetId);
  }, [focusSetId, workoutId]);

  useFocusEffect(reload);

  const refreshRestAlertCapability = useCallback(async () => {
    if (!restTimerNotificationsEnabled) {
      return null;
    }

    const capability = await getRestAlertCapability();
    setRestAlertCapability(capability);
    return capability;
  }, [restTimerNotificationsEnabled]);

  const handleLiveTourExit = useCallback(async () => {
    exerciseListRef.current?.scrollToOffset({
      offset: tourInitialScrollOffsetRef.current,
      animated: false,
    });
    // Keep the database-backed permission coordinator lazy until the live tour exits.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { presentRestAlertSetup } = require(
      '@/src/modules/notifications/rest-alert-setup'
    ) as typeof import('@/src/modules/notifications/rest-alert-setup');
    await presentRestAlertSetup({
      dialog,
      onRestTimerEnabled: () => setRestTimerNotificationsEnabled(true),
      onConfigured: async () => {
        await refreshRestAlertCapability();
      },
    });
  }, [dialog, refreshRestAlertCapability]);

  const firstStrengthExercise = useMemo(
    () => model?.exercises.find((exercise) => !isCardioExercise(exercise.exercise)) ?? null,
    [model],
  );
  const firstStrengthSet = firstStrengthExercise?.sets[0] ?? null;
  const firstStrengthSetId = firstStrengthSet?.id;
  const firstLiveExerciseId =
    firstStrengthExercise?.workoutExercise.id ?? model?.exercises[0]?.workoutExercise.id;
  const isLiveWorkoutEmpty = (model?.exercises.length ?? 0) === 0;
  const ensureWorkoutExerciseVisible = useCallback(
    (workoutExerciseId: string) => {
      const index = model?.exercises.findIndex(
        (entry) => entry.workoutExercise.id === workoutExerciseId,
      ) ?? -1;

      if (index < 0) {
        return;
      }

      exerciseListRef.current?.scrollToIndex({
        index,
        animated: false,
        viewPosition: 0.08,
      });
    },
    [model],
  );
  const liveFeatureTour = useMemo(
    () => ({
      ...createLiveFeatureTour({
        hasStrengthSet: Boolean(firstStrengthSetId),
        isEmpty: isLiveWorkoutEmpty,
        firstSetId: firstStrengthSetId,
        firstExerciseId: firstLiveExerciseId,
        restTimerDisplayFormat,
        supportsRestOverlay: Platform.OS === 'android' && isRestOverlaySupported(),
        onExit: handleLiveTourExit,
      }),
      onStart: () => {
        tourInitialScrollOffsetRef.current = currentExerciseScrollOffsetRef.current;
      },
    }),
    [
      firstLiveExerciseId,
      firstStrengthSetId,
      handleLiveTourExit,
      isLiveWorkoutEmpty,
      restTimerDisplayFormat,
    ],
  );
  useContextualFeatureTour(liveFeatureTour, Boolean(model));

  useEffect(() => {
    const timer = setInterval(() => {
      const nowMs = Date.now();
      setClockNowMs(nowMs);
    }, 1000);
    return () => clearInterval(timer);
  }, [model]);

  useEffect(() => {
    const nextSetInputs = buildSetInputState(model);
    const nextExerciseNoteInputs = buildExerciseNoteInputState(model);
    const nextWorkoutNoteInput = model?.workout.generalNote ?? '';
    const nextCardioInputs = buildCardioInputState(model);

    setInputsRef.current = nextSetInputs;
    exerciseNoteInputsRef.current = nextExerciseNoteInputs;
    workoutNoteInputRef.current = nextWorkoutNoteInput;
    cardioInputsRef.current = nextCardioInputs;

    setSetInputs(nextSetInputs);
    setExerciseNoteInputs(nextExerciseNoteInputs);
    setWorkoutNoteInput(nextWorkoutNoteInput);
    setCardioInputs(nextCardioInputs);
  }, [model]);

  useEffect(() => {
    if (!keepAwakeEnabled) {
      deactivateKeepAwake(keepAwakeTag).catch(() => undefined);
      return;
    }

    activateKeepAwakeAsync(keepAwakeTag).catch(() => undefined);
    return () => {
      deactivateKeepAwake(keepAwakeTag).catch(() => undefined);
    };
  }, [keepAwakeEnabled, keepAwakeTag]);

  const invalidateRestSchedule = useCallback((disposition: RestScheduleDisposition) => {
    const currentGeneration = restScheduleGenerationRef.current;
    if (currentGeneration > 0) {
      staleRestScheduleDispositionsRef.current.set(currentGeneration, disposition);
    }
    restScheduleGenerationRef.current += 1;
    return restScheduleGenerationRef.current;
  }, []);

  const attachScheduledRestNotification = useCallback(
    (generation: number, notificationId: string | null) => {
      if (restScheduleGenerationRef.current !== generation) {
        const disposition = staleRestScheduleDispositionsRef.current.get(generation) ?? 'cancel';
        staleRestScheduleDispositionsRef.current.delete(generation);
        if (disposition === 'cancel') {
          cancelScheduledNotification(notificationId).catch(() => undefined);
        }
        return;
      }

      setRestNotificationId(notificationId);
    },
    [setRestNotificationId],
  );

  const startLatestRestTimer = useCallback(
    (seconds: number, sourceSetId: string | null, targetWorkoutId: string) => {
      recordDiagnosticAction('workout-live', 'start-rest', { seconds });
      const generation = invalidateRestSchedule('cancel');
      const previousNotificationId = useWorkoutUiStore.getState().restNotificationId;
      cancelScheduledNotification(previousNotificationId).catch(() => undefined);

      const endsAtMs = Date.now() + Math.max(0, seconds) * 1000;
      startRest(seconds, null, sourceSetId, targetWorkoutId, endsAtMs);
      scheduleRestTimerNotification({
        endsAtMs,
        target: {
          routeKey: 'workoutLive',
          params: { workoutId: targetWorkoutId },
        },
      })
        .then((notificationId) => {
          attachScheduledRestNotification(generation, notificationId);
        })
        .catch(() => {
          if (restScheduleGenerationRef.current === generation) {
            setRestNotificationId(null);
          }
        });
    },
    [attachScheduledRestNotification, invalidateRestSchedule, setRestNotificationId, startRest],
  );

  const cancelAndClearRest = useCallback(async () => {
    invalidateRestSchedule('cancel');
    const notificationId = useWorkoutUiStore.getState().restNotificationId;
    await cancelScheduledNotification(notificationId);
    clearRest();
  }, [clearRest, invalidateRestSchedule]);

  const markCurrentExpiredRest = useCallback(() => {
    if (!markExpiredRestIfNeeded()) {
      return;
    }

    invalidateRestSchedule('cancel');
  }, [invalidateRestSchedule]);

  useEffect(() => {
    if (remainingRest === 0 && restEndsAt) {
      markCurrentExpiredRest();
    }
  }, [markCurrentExpiredRest, remainingRest, restEndsAt]);

  useEffect(() => {
    if (!isRestFinished || !isAppActive) {
      return;
    }

    acknowledgeExpiredRestVisual().catch(() => undefined);
    const timeout = setTimeout(() => {
      acknowledgeExpiredRestVisual({ clearVisual: true }).catch(() => undefined);
    }, 10000);

    return () => {
      clearTimeout(timeout);
    };
  }, [isAppActive, isRestFinished, restEndsAt]);

  useEffect(
    () => () => {
      pushPrMessage(null);
    },
    [pushPrMessage],
  );

  const handleAdjustRest = async (deltaSeconds: number) => {
    const nextSeconds = Math.max(0, remainingRest + deltaSeconds);
    recordDiagnosticAction('workout-live', 'adjust-rest', { deltaSeconds, nextSeconds });

    if (nextSeconds === 0) {
      await cancelAndClearRest();
      return;
    }

    const { restSourceSetId, restWorkoutId } = useWorkoutUiStore.getState();
    startLatestRestTimer(nextSeconds, restSourceSetId, restWorkoutId ?? workoutId);
  };

  const handleSkipRest = async () => {
    recordDiagnosticAction('workout-live', 'skip-rest');
    await cancelAndClearRest();
  };

  const handleOpenEndedRest = () => {
    recordDiagnosticAction('workout-live', 'open-ended-rest');
    const targetSetId = useWorkoutUiStore.getState().restSourceSetId;
    acknowledgeExpiredRestVisual({ clearVisual: true }).catch(() => undefined);
    focusSetInExerciseList(targetSetId);
  };

  const updateAutosaveErrorState = useCallback(() => {
    const hasPendingChanges = autosaveControllerRef.current?.hasPendingChanges() ?? false;
    setHasAutosaveError(hasPendingChanges);
    return !hasPendingChanges;
  }, []);

  const persistLiveMutation = useCallback(
    (mutation: LiveWorkoutMutation) => {
      autosaveControllerRef.current?.persist(mutation);
      return updateAutosaveErrorState();
    },
    [updateAutosaveErrorState],
  );

  const clearProvisionalPrForCompletedSet = useCallback(
    (setId: string) => {
      const isCompleted = model?.exercises.some((exercise) =>
        exercise.sets.some((set) => set.id === setId && set.isCompleted),
      );
      if (isCompleted) {
        pushPrMessage(null);
      }
    },
    [model, pushPrMessage],
  );

  const flushLiveInputs = useCallback(() => {
    autosaveControllerRef.current?.retryPendingChanges();
    return updateAutosaveErrorState();
  }, [updateAutosaveErrorState]);
  flushLiveInputsRef.current = flushLiveInputs;

  const handleGoBack = () => {
    if (!flushLiveInputs()) {
      return;
    }

    if (router.canGoBack()) {
      router.back();
      return;
    }

    router.replace(routes.home());
  };

  const clearRestForSetIfNeeded = async (setId: string) => {
    if (useWorkoutUiStore.getState().restSourceSetId !== setId) {
      return;
    }

    await cancelAndClearRest();
  };

  const clearRestForExerciseIfNeeded = async (setIds: string[]) => {
    const currentSourceSetId = useWorkoutUiStore.getState().restSourceSetId;
    if (!currentSourceSetId || !setIds.includes(currentSourceSetId)) {
      return;
    }

    await cancelAndClearRest();
  };

  const handleRemoveSet = async (setId: string) => {
    const confirmed = await dialog.confirm({
      title: 'Remover série',
      message: 'Deseja remover esta série do treino?',
      confirmLabel: 'Remover',
      tone: 'danger',
    });

    if (!confirmed) {
      return;
    }

    if (!flushLiveInputs()) {
      return;
    }
    await clearRestForSetIfNeeded(setId);
    removeSetFromWorkoutExercise(setId);
    pushPrMessage(null);
    reload();
  };

  const handleRemoveExercise = async (exercise: ExerciseRow) => {
    const confirmed = await dialog.confirm({
      title: 'Remover exercício',
      message: 'Deseja remover este exercício e todas as séries dele do treino atual?',
      confirmLabel: 'Remover',
      tone: 'danger',
    });

    if (!confirmed) {
      return;
    }

    if (!flushLiveInputs()) {
      return;
    }
    await clearRestForExerciseIfNeeded(exercise.sets.map((set) => set.id));
    removeWorkoutExercise(exercise.workoutExercise.id);
    pushPrMessage(null);
    reload();
  };

  const updateSetInput = (setId: string, field: keyof SetInputDraft, value: string) => {
    const nextDraft = {
      ...(setInputsRef.current[setId] ?? { weightInput: '', repsInput: '' }),
      [field]: value,
    };
    const nextState = {
      ...setInputsRef.current,
      [setId]: nextDraft,
    };

    setInputsRef.current = nextState;
    setSetInputs(nextState);
    clearProvisionalPrForCompletedSet(setId);
    persistLiveMutation({
      kind: 'set-fields',
      setId,
      values: {
        [field === 'weightInput' ? 'weight_kg' : 'reps']:
          field === 'weightInput' ? parseOptionalDecimalInput(value) : parseOptionalIntegerInput(value),
      },
    });
  };

  const updateExerciseNoteInput = (workoutExerciseId: string, value: string) => {
    const nextState = {
      ...exerciseNoteInputsRef.current,
      [workoutExerciseId]: value,
    };

    exerciseNoteInputsRef.current = nextState;
    setExerciseNoteInputs(nextState);
    persistLiveMutation({ kind: 'exercise-note', workoutExerciseId, note: value });
  };

  const updateWorkoutNoteInput = (value: string) => {
    workoutNoteInputRef.current = value;
    setWorkoutNoteInput(value);
    persistLiveMutation({ kind: 'workout-note', workoutId, note: value });
  };

  const persistCardioDraft = (
    setId: string,
    draft: CardioInputDraft | undefined,
    changedField: keyof CardioInputDraft,
    options: { normalizeDistanceInput?: boolean } = {},
  ) => {
    const nextDraft = draft ?? createEmptyCardioInputDraft();
    const parsedDuration = parseCardioDurationInput(nextDraft.durationInput);
    const parsedSpeedValue = normalizeDecimalInput(nextDraft.speedInput);
    const normalizedDistanceInput = options.normalizeDistanceInput
      ? normalizeKilometersInputOnBlur(nextDraft.distanceInput)
      : nextDraft.distanceInput;
    const parsedDistance = parseKilometersInputToMeters(nextDraft.distanceInput);
    const parsedElevationValue = normalizeDecimalInput(nextDraft.elevationInput);
    const parsedSpeed = Number(parsedSpeedValue);
    const parsedElevation = Number(parsedElevationValue);

    if (options.normalizeDistanceInput && nextDraft.distanceInput !== normalizedDistanceInput) {
      const nextState = {
        ...cardioInputsRef.current,
        [setId]: {
          ...(cardioInputsRef.current[setId] ?? createEmptyCardioInputDraft()),
          ...nextDraft,
          distanceInput: normalizedDistanceInput,
        },
      };

      cardioInputsRef.current = nextState;
      setCardioInputs(nextState);
    }

    const fieldValues: Record<keyof CardioInputDraft, [LiveWorkoutSetField, number | null]> = {
      durationInput: ['duration_seconds', parsedDuration],
      speedInput: ['speed', parsedSpeedValue && Number.isFinite(parsedSpeed) ? parsedSpeed : null],
      distanceInput: [
        'distance_meters',
        parsedDistance != null && Number.isFinite(parsedDistance) ? parsedDistance : null,
      ],
      elevationInput: [
        'elevation',
        parsedElevationValue && Number.isFinite(parsedElevation) ? parsedElevation : null,
      ],
    };
    const [field, value] = fieldValues[changedField];
    persistLiveMutation({ kind: 'set-fields', setId, values: { [field]: value } });
  };

  const updateCardioInput = (setId: string, field: keyof CardioInputDraft, value: string) => {
    const nextDraft = {
      ...(cardioInputsRef.current[setId] ?? createEmptyCardioInputDraft()),
      [field]: value,
    };
    const nextState = {
      ...cardioInputsRef.current,
      [setId]: nextDraft,
    };

    cardioInputsRef.current = nextState;
    setCardioInputs(nextState);
    clearProvisionalPrForCompletedSet(setId);
    persistCardioDraft(setId, nextDraft, field);
  };

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      setIsAppActive(isVisibleAppState(nextState));
      if (nextState === 'active') {
        setClockNowMs(Date.now());
        markCurrentExpiredRest();
        refreshRestAlertCapability().catch(() => undefined);
        return;
      }

      flushLiveInputsRef.current();
    });

    return () => {
      subscription.remove();
    };
  }, [markCurrentExpiredRest, refreshRestAlertCapability]);

  useEffect(
    () =>
      navigation.addListener('beforeRemove', (event) => {
        if (!(autosaveControllerRef.current?.hasPendingChanges() ?? false)) {
          return;
        }

        event.preventDefault();
        if (flushLiveInputs()) {
          navigation.dispatch(event.data.action);
        }
      }),
    [flushLiveInputs, navigation],
  );

  const handleToggleSetCompletion = (setId: string, isCompleted: boolean) => {
    recordDiagnosticAction('workout-live', isCompleted ? 'undo-set' : 'complete-set');
    cancelMeasuredFocusReveal();
    if (!flushLiveInputs()) {
      return;
    }

    if (isCompleted) {
      clearRestForSetIfNeeded(setId)
        .then(() => {
          undoCompleteSetEntry(setId);
          pushPrMessage(null);
          reload();
        })
        .catch(() => undefined);
      return;
    }

    const result = completeSetEntry(setId);
    if (result.prMessage) {
      pushPrMessage(result.prMessage);
      sendPrNotification(result.prMessage, { routeKey: 'progress' }).catch(() => undefined);
    }
    if (result.restSeconds <= 0) {
      cancelAndClearRest().catch(() => undefined);
      reload();
      return;
    }
    startLatestRestTimer(result.restSeconds, setId, workoutId);
    reload();
  };

  const handleDiscardWorkout = async () => {
    recordDiagnosticAction('workout-live', 'discard-workout');
    await cancelAndClearRest();
    pushPrMessage(null);
    discardWorkout(workoutId);
    router.replace(routes.home());
  };

  const confirmDiscardWorkout = async () => {
    const confirmed = await dialog.confirm({
      title: 'Descartar treino',
      message: 'Isso vai encerrar o treino em andamento.',
      confirmLabel: 'Descartar',
      tone: 'danger',
    });

    if (!confirmed) {
      return;
    }

    await handleDiscardWorkout();
  };

  const handleFinishWorkout = async () => {
    recordDiagnosticAction('workout-live', 'finish-workout');
    if (!flushLiveInputs()) {
      return;
    }
    try {
      finishWorkout(workoutId);
    } catch {
      await dialog.alert({
        title: 'Não foi possível finalizar',
        message: 'O treino continua em andamento e suas alterações foram preservadas. Tente novamente.',
      });
      return;
    }
    await cancelAndClearRest();
    pushPrMessage(null);
    router.replace(routes.workout.finish(workoutId));
  };

  const pickerExcludedExerciseIds = useMemo(
    () => (exercisePickerMode?.kind === 'replace' ? [exercisePickerMode.currentExerciseId] : []),
    [exercisePickerMode],
  );

  const closeExercisePicker = () => {
    setExercisePickerMode(null);
  };

  const applyPlateTotal = (kgText: string) => {
    const setId = plateTarget?.setId;
    setPlateTarget(null);
    if (setId && setInputsRef.current[setId]) {
      updateSetInput(setId, 'weightInput', kgText);
      focusSetInExerciseList(setId);
    }
  };

  const selectExercise = (exerciseId: string) => {
    if (!flushLiveInputs()) {
      return;
    }

    if (exercisePickerMode?.kind === 'replace') {
      replaceWorkoutExerciseExercise(exercisePickerMode.workoutExerciseId, exerciseId);
    } else {
      addExerciseToWorkout(workoutId, exerciseId);
    }
    closeExercisePicker();
    reload();
  };

  if (!model) {
    return (
      <AppScreen testID="screen-workout-live-missing">
        <ScreenHeader
          title="Treino não encontrado"
          subtitle="Ele pode ter sido concluído ou descartado."
          backAction={handleGoBack}
          backTestID="btn-workout-live-back"
        />
      </AppScreen>
    );
  }

  const renderExerciseCard = ({ item, drag, isActive }: { item: ExerciseRow; drag: () => void; isActive: boolean }) => {
    const cardioExercise = isCardioExercise(item.exercise);
    const cardioMachine = usesCardioMachineFields(item.exercise);
    const plateCalculatorEligible = isPlateCalculatorEligible(item.exercise);
    const cardioSet = cardioExercise ? item.sets[0] : null;
    const cardioDraft = cardioSet ? cardioInputs[cardioSet.id] ?? createCardioInputDraft(cardioSet) : null;
    const activeSetId = item.sets.find((set) => !set.isCompleted)?.id ?? null;
    const exerciseNoteFieldId = `live-exercise-note-${item.workoutExercise.id}`;
    const getCardioFieldId = (field: keyof CardioInputDraft) => `live-cardio-${field}-${cardioSet?.id ?? item.workoutExercise.id}`;
    const getSetFieldId = (setId: string, field: keyof SetInputDraft) => `live-set-${setId}-${field}`;
    const getSetAnchorId = (setId: string) => `live-set-${setId}`;

    return (
    <ScaleDecorator>
      <Card
        style={[
          styles.exerciseCard,
          activeSetId ? styles.exerciseCardActive : null,
          isActive ? styles.exerciseCardDragging : null,
        ]}
        testID={`card-workout-live-exercise-${item.workoutExercise.id}`}>
        <View style={styles.exerciseHeader}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Trocar exercício ${item.exercise.name}`}
            onPress={() => {
              if (!flushLiveInputs()) {
                return;
              }
              setExercisePickerMode({
                kind: 'replace',
                workoutExerciseId: item.workoutExercise.id,
                currentExerciseId: item.exercise.id,
              });
            }}
            style={styles.exerciseHeaderMain}
            testID={`btn-workout-live-change-exercise-${item.workoutExercise.id}`}>
            <Text style={styles.exerciseTitle}>{item.exercise.name}</Text>
            <Text style={styles.exerciseSubtitle}>
              {getMuscleGroupLabel(item.exercise.muscleGroup)} · {getEquipmentLabel(item.exercise.equipment)}
            </Text>
          </Pressable>
          <FeatureTourTarget
            id={`tour-live-exercise-controls-${item.workoutExercise.id}`}
            ensureVisible={() => ensureWorkoutExerciseVisible(item.workoutExercise.id)}
            style={styles.exerciseHeaderActions}
            testID={`tour-target-live-exercise-controls-${item.workoutExercise.id}`}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remover exercício ${item.exercise.name}`}
              onPress={() => {
                handleRemoveExercise(item).catch(() => undefined);
              }}
              style={styles.iconActionButton}
              testID={`btn-workout-live-remove-exercise-${item.workoutExercise.id}`}>
              <Ionicons color={colors.textMuted} name="trash-outline" size={18} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Reordenar ${item.exercise.name}`}
              onLongPress={drag}
              delayLongPress={120}
              style={styles.iconActionButton}
              testID={`btn-workout-live-drag-${item.workoutExercise.id}`}>
              <Ionicons color={colors.textMuted} name="reorder-three-outline" size={20} />
            </Pressable>
          </FeatureTourTarget>
        </View>

        <View style={styles.exerciseNoteRow}>
          <MeasuredTextInput
            accessibilityLabel={`Nota do exercício ${item.exercise.name}`}
            measuredFocusId={exerciseNoteFieldId}
            value={exerciseNoteInputs[item.workoutExercise.id] ?? ''}
            onChangeText={(value) => updateExerciseNoteInput(item.workoutExercise.id, value)}
            placeholder="Nota rápida do exercício"
            placeholderTextColor={colors.textMuted}
            style={styles.exerciseNoteInput}
            testID={`input-workout-live-note-${item.workoutExercise.id}`}
          />
          {!cardioExercise ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Adicionar série ao exercício ${item.exercise.name}`}
              onPress={() => {
                if (!flushLiveInputs()) {
                  return;
                }
                addSetToWorkoutExercise(item.workoutExercise.id);
                reload();
              }}
              style={styles.addSetInlineButton}
              testID={`btn-workout-live-add-set-${item.workoutExercise.id}`}>
              <Text style={styles.addSetInlineButtonText}>+S</Text>
            </Pressable>
          ) : null}
        </View>

        {cardioExercise && cardioSet ? (
          <>
            <View style={styles.cardioFieldsRow}>
              {cardioMachine ? (
                <Field
                  label="Velocidade"
                  measuredFocusId={getCardioFieldId('speedInput')}
                  value={cardioDraft?.speedInput ?? ''}
                  keyboardType="decimal-pad"
                  onChangeText={(value) => updateCardioInput(cardioSet.id, 'speedInput', value)}
                  onEndEditing={(event) => {
                    updateCardioInput(cardioSet.id, 'speedInput', event.nativeEvent.text);
                  }}
                  placeholder="Ex.: 12"
                  style={{ flex: 1 }}
                  testID={`input-workout-live-cardio-speed-${cardioSet.id}`}
                />
              ) : null}
              <Field
                label="Duração (HH:MM)"
                measuredFocusId={getCardioFieldId('durationInput')}
                value={cardioDraft?.durationInput ?? ''}
                onChangeText={(value) => updateCardioInput(cardioSet.id, 'durationInput', normalizeCardioDurationDigits(value))}
                onEndEditing={(event) => {
                  const formattedValue = formatCardioDurationFromDigits(event.nativeEvent.text);
                  updateCardioInput(cardioSet.id, 'durationInput', formattedValue);
                }}
                placeholder="00:30"
                style={{ flex: 1 }}
                testID={`input-workout-live-cardio-duration-${cardioSet.id}`}
              />
              {!cardioMachine ? (
                <Field
                  label="Velocidade"
                  measuredFocusId={getCardioFieldId('speedInput')}
                  value={cardioDraft?.speedInput ?? ''}
                  keyboardType="decimal-pad"
                  onChangeText={(value) => updateCardioInput(cardioSet.id, 'speedInput', value)}
                  onEndEditing={(event) => {
                    updateCardioInput(cardioSet.id, 'speedInput', event.nativeEvent.text);
                  }}
                  placeholder="Ex.: 5.2"
                  style={{ flex: 1 }}
                  testID={`input-workout-live-cardio-speed-${cardioSet.id}`}
                />
              ) : null}
            </View>

            <View style={styles.cardioFieldsRow}>
              <Field
                label="Distância (km)"
                measuredFocusId={getCardioFieldId('distanceInput')}
                value={cardioDraft?.distanceInput ?? ''}
                keyboardType="decimal-pad"
                onChangeText={(value) => updateCardioInput(cardioSet.id, 'distanceInput', normalizeKilometersInput(value))}
                onEndEditing={(event) => {
                  const formattedValue = normalizeKilometersInputOnBlur(event.nativeEvent.text);
                  updateCardioInput(cardioSet.id, 'distanceInput', formattedValue);
                }}
                placeholder="Ex.: 3,5"
                style={{ flex: 1 }}
                testID={`input-workout-live-cardio-distance-${cardioSet.id}`}
              />
              {cardioMachine ? (
                <Field
                  label="Elevação / nível"
                  measuredFocusId={getCardioFieldId('elevationInput')}
                  value={cardioDraft?.elevationInput ?? ''}
                  keyboardType="decimal-pad"
                  onChangeText={(value) => updateCardioInput(cardioSet.id, 'elevationInput', value)}
                  onEndEditing={(event) => {
                    updateCardioInput(cardioSet.id, 'elevationInput', event.nativeEvent.text);
                  }}
                  placeholder="Ex.: 8"
                  style={{ flex: 1 }}
                  testID={`input-workout-live-cardio-elevation-${cardioSet.id}`}
                />
              ) : null}
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={cardioSet.isCompleted ? `Desmarcar cardio ${item.exercise.name}` : `Concluir cardio ${item.exercise.name}`}
              onPress={() => handleToggleSetCompletion(cardioSet.id, cardioSet.isCompleted)}
              style={[
                styles.cardioCompleteButton,
                cardioSet.isCompleted ? styles.completeButtonDone : styles.cardioCompleteButtonReady,
              ]}
              testID={`btn-workout-live-complete-cardio-${cardioSet.id}`}>
              <Text style={[styles.cardioCompleteButtonText, cardioSet.isCompleted ? styles.completeButtonTextDone : null]}>
                {cardioSet.isCompleted ? 'Desmarcar cardio' : 'Concluir cardio'}
              </Text>
            </Pressable>
          </>
        ) : (
          <>
            <View style={styles.tableHeader}>
              <Text style={[styles.tableHeaderText, styles.seriesColumn]}>Série</Text>
              <Text style={[styles.tableHeaderText, styles.previousColumn]}>Anterior</Text>
              <Text
                style={[
                  styles.tableHeaderText,
                  styles.valueColumn,
                  plateCalculatorEligible ? styles.plateHeaderOffset : null,
                ]}>
                Kg
              </Text>
              <Text style={[styles.tableHeaderText, styles.valueColumn]}>Reps</Text>
              <Text style={[styles.tableHeaderText, styles.completeColumn]}>✓</Text>
            </View>

            <View style={styles.tableBody}>
              {item.sets.map((set) => (
                <Swipeable
                  key={set.id}
                  overshootRight={false}
                  renderRightActions={() => (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Excluir série ${set.seriesLabel}`}
                      onPress={() => {
                        handleRemoveSet(set.id).catch(() => undefined);
                      }}
                      style={styles.deleteSetAction}
                      testID={`btn-workout-live-delete-set-${set.id}`}>
                      <Ionicons color="#FFFFFF" name="trash-outline" size={18} />
                    </Pressable>
                  )}
                  testID={`swipe-workout-live-set-${set.id}`}>
                  <FeatureTourTarget
                    id={`tour-live-set-row-${set.id}`}
                    ensureVisible={() => ensureWorkoutExerciseVisible(item.workoutExercise.id)}
                    testID={`tour-target-live-set-row-${set.id}`}>
                  <View
                    ref={registerFocusable(getSetAnchorId(set.id))}
                    onLayout={registerFocusableLayout(getSetAnchorId(set.id))}
                    style={[
                      styles.setRow,
                      set.id === activeSetId ? styles.setRowActive : null,
                      set.isCompleted ? styles.setRowCompleted : null,
                    ]}
                    testID={`row-workout-live-set-${set.id}`}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Alterar tipo da série ${set.seriesLabel}`}
                      onPress={() => {
                        if (!flushLiveInputs()) {
                          return;
                        }
                        const nextType = liveSetTypeCycle[(liveSetTypeCycle.indexOf(set.supportedType) + 1) % liveSetTypeCycle.length];
                        updateSetEntry({ setId: set.id, field: 'type', value: nextType });
                        reload();
                      }}
                      style={[
                        styles.seriesCell,
                        set.id === activeSetId ? styles.seriesCellActive : null,
                        set.isCompleted ? styles.seriesCellCompleted : null,
                      ]}
                      testID={`btn-workout-live-set-type-${set.id}`}>
                      <Text style={styles.seriesCellText}>{set.seriesLabel}</Text>
                    </Pressable>

                    <FeatureTourTarget
                      id={`tour-live-previous-${set.id}`}
                      ensureVisible={() => ensureWorkoutExerciseVisible(item.workoutExercise.id)}
                      style={styles.previousTourTarget}
                      testID={`tour-target-live-previous-${set.id}`}>
                      <PreviousValuesButton
                        active={set.id === activeSetId}
                        disabled={!set.previousMatch}
                        label={set.previousMatchLabel}
                        onPress={() => {
                          if (!flushLiveInputs()) {
                            return;
                          }
                          clearProvisionalPrForCompletedSet(set.id);
                          applyPreviousValuesToSet(set.id);
                          reload();
                        }}
                        seriesLabel={set.seriesLabel}
                        style={styles.previousCellInsideTour}
                        testID={`btn-workout-live-previous-${set.id}`}
                      />
                    </FeatureTourTarget>

                    <SeriesNumberInput
                      accessibilityLabel={`Kg da série ${set.seriesLabel}`}
                      value={setInputs[set.id]?.weightInput ?? ''}
                      keyboardType="decimal-pad"
                      measuredFocusId={getSetFieldId(set.id, 'weightInput')}
                      onChangeText={(value) => updateSetInput(set.id, 'weightInput', value)}
                      placeholder="-"
                      placeholderTextColor={colors.textMuted}
                      style={[styles.cellInput, set.id === activeSetId ? styles.cellInputActive : null]}
                      testID={`input-workout-live-weight-${set.id}`}
                    />

                    {plateCalculatorEligible ? (
                      <Pressable
                        accessibilityLabel={`Calculadora de anilhas da série ${set.seriesLabel}`}
                        accessibilityRole="button"
                        onPress={() =>
                          setPlateTarget({
                            setId: set.id,
                            exerciseName: item.exercise.name,
                            seriesLabel: set.seriesLabel,
                            initialKg: setInputsRef.current[set.id]?.weightInput ?? '',
                          })
                        }
                        style={styles.plateButton}
                        testID={`btn-workout-live-plate-calculator-${set.id}`}>
                        <Ionicons color={colors.primary} name="calculator-outline" size={20} />
                      </Pressable>
                    ) : null}

                    <SeriesNumberInput
                      accessibilityLabel={`Repetições da série ${set.seriesLabel}`}
                      value={setInputs[set.id]?.repsInput ?? ''}
                      keyboardType="number-pad"
                      measuredFocusId={getSetFieldId(set.id, 'repsInput')}
                      onChangeText={(value) => updateSetInput(set.id, 'repsInput', value)}
                      placeholder="-"
                      placeholderTextColor={colors.textMuted}
                      style={[styles.cellInput, set.id === activeSetId ? styles.cellInputActive : null]}
                      testID={`input-workout-live-reps-${set.id}`}
                    />

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={set.isCompleted ? `Desmarcar série ${set.seriesLabel}` : `Concluir série ${set.seriesLabel}`}
                      onPress={() => {
                        handleToggleSetCompletion(set.id, set.isCompleted);
                      }}
                      style={[
                        styles.completeButton,
                        set.id === activeSetId && !set.isCompleted ? styles.completeButtonReady : null,
                        set.isCompleted ? styles.completeButtonDone : null,
                      ]}
                      testID={`btn-workout-live-complete-set-${set.id}`}>
                      <Text style={[styles.completeButtonText, set.isCompleted ? styles.completeButtonTextDone : null]}>
                        ✓
                      </Text>
                    </Pressable>
                  </View>
                  </FeatureTourTarget>
                </Swipeable>
              ))}
            </View>
          </>
        )}
      </Card>
    </ScaleDecorator>
    );
  };

  return (
    <AppScreen style={styles.screen} contentContainerStyle={styles.screenContent} testID="screen-workout-live">
      <ScreenHeader
        eyebrow="Treino ao vivo"
        title={getWorkoutTitleLabel(model.workout.title, model.workout.source)}
        subtitle={`Em andamento há ${formatDuration(elapsedSeconds)} · ${model.exercises.length} exercícios`}
        backAction={handleGoBack}
        backTestID="btn-workout-live-back"
      />

      <View style={styles.exerciseListFrame}>
        <MeasuredFocusProvider controller={measuredListFocus}>
          <DraggableFlatList
            activationDistance={18}
            autoscrollThreshold={80}
            containerStyle={styles.exerciseList}
            contentContainerStyle={[styles.exerciseListContent, { paddingBottom: exerciseListBottomPadding }]}
            data={model.exercises}
            keyExtractor={(item) => item.workoutExercise.id}
            keyboardDismissMode="on-drag"
            keyboardShouldPersistTaps="handled"
            onDragEnd={({ data }) => {
              if (!flushLiveInputs()) {
                return;
              }
              reorderWorkoutExercises(
                workoutId,
                data.map((entry) => entry.workoutExercise.id),
              );
              reload();
            }}
            onScrollOffsetChange={handleExerciseListScrollOffset}
            ref={exerciseListRef}
            renderItem={renderExerciseCard}
            scrollEventThrottle={16}
            testID="list-workout-live-exercises"
            ListEmptyComponent={
              <FeatureTourTarget
                id="tour-live-add-exercise"
                testID="tour-target-live-add-exercise">
              <EmptyState
                title="Adicione o primeiro exercício"
                subtitle="Monte o treino com exercícios em sequência e registre cada série na tabela."
                actionLabel="Adicionar exercício"
                onAction={() => {
                  if (!flushLiveInputs()) {
                    return;
                  }
                  setExercisePickerMode({ kind: 'add' });
                }}
                testID="empty-workout-live-exercises"
                actionTestID="btn-workout-live-open-picker-empty"
              />
              </FeatureTourTarget>
            }
            ListFooterComponent={
              <View style={styles.footerContent}>
                {hasAutosaveError ? (
                  <Card style={styles.autosaveErrorCard} testID="card-workout-live-save-error">
                    <View style={styles.autosaveErrorCopy}>
                      <Text style={styles.autosaveErrorTitle}>Alterações não salvas</Text>
                      <Text style={styles.autosaveErrorMessage}>
                        Seus dados continuam nesta tela. Tente salvar novamente antes de sair ou alterar o treino.
                      </Text>
                    </View>
                    <SecondaryButton
                      label="Tentar novamente"
                      onPress={flushLiveInputs}
                      testID="btn-workout-live-retry-save"
                    />
                  </Card>
                ) : null}

                <SecondaryButton
                  label="Adicionar exercício"
                  onPress={() => {
                    if (!flushLiveInputs()) {
                      return;
                    }
                    setExercisePickerMode({ kind: 'add' });
                  }}
                  testID="btn-workout-live-open-picker"
                />

                <Card variant="muted">
                  <Field
                    label="Notas gerais do treino"
                    measuredFocusId="live-workout-note"
                    value={workoutNoteInput}
                    onChangeText={updateWorkoutNoteInput}
                    placeholder="Como foi o treino? Algum ajuste geral?"
                    multiline
                  />
                </Card>

                <View style={styles.bottomRow}>
                  <SecondaryButton
                    label="Descartar"
                    onPress={() => {
                      confirmDiscardWorkout().catch(() => undefined);
                    }}
                    style={{ flex: 1 }}
                    testID="btn-workout-live-discard"
                  />
                  <PrimaryButton
                    label="Finalizar treino"
                    onPress={() => {
                      handleFinishWorkout().catch(() => undefined);
                    }}
                    style={{ flex: 1 }}
                    testID="btn-workout-live-finish"
                  />
                </View>
              </View>
            }
          />
        </MeasuredFocusProvider>

        <PrFeedbackToast getDiagnosticDetail={getPrFeedbackDiagnosticDetail} />
      </View>

      {isRestFinished ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Descanso encerrado, toque para fechar"
          onPress={handleOpenEndedRest}
          style={[styles.restTimer, { bottom: restTimerBottom }]}
          testID="card-workout-live-rest-ended">
          <Text style={styles.restLabel}>Descanso</Text>
          <Text style={styles.restEndedValue}>Encerrado, toque para fechar</Text>
        </Pressable>
      ) : remainingRest > 0 ? (
        <View style={[styles.restTimer, { bottom: restTimerBottom }]}>
          <Text style={styles.restLabel}>Descanso</Text>
          <Text style={styles.restValue}>{formatRestTimerCountdown(remainingRest, restTimerDisplayFormat)}</Text>
          {restAlertCapability === 'best_effort' ? (
            <Text style={styles.restAlertHint}>O alerta do sistema pode atrasar.</Text>
          ) : restAlertCapability === 'blocked' ? (
            <Text style={styles.restAlertHint}>Notificações do sistema bloqueadas.</Text>
          ) : null}
          <View style={styles.restActions}>
            <SecondaryButton label="-15s" onPress={() => { handleAdjustRest(-15).catch(() => undefined); }} style={{ flex: 1 }} />
            <SecondaryButton label="+15s" onPress={() => { handleAdjustRest(15).catch(() => undefined); }} style={{ flex: 1 }} />
            <PrimaryButton label="Pular" onPress={() => { handleSkipRest().catch(() => undefined); }} style={{ flex: 1 }} />
          </View>
        </View>
      ) : null}

      <ExercisePickerModal
        backdropTestID="modal-workout-live-exercise-picker-backdrop"
        excludedExerciseIds={pickerExcludedExerciseIds}
        modalTestID="modal-workout-live-exercise-picker"
        onClose={closeExercisePicker}
        onCreateCustom={(initialName) => {
          if (!flushLiveInputs()) {
            return;
          }
          closeExercisePicker();
          router.push(
            routes.exercises.custom({
              ...(initialName ? { initialName } : {}),
              returnTo: 'workoutLive',
              workoutId,
            }),
          );
        }}
        onSelectExercise={(exercise) => selectExercise(exercise.id)}
        testIDPrefix="workout-live-picker"
        title={exercisePickerMode?.kind === 'replace' ? 'Trocar exercício' : 'Adicionar exercício'}
        visible={exercisePickerMode != null}
      />

      <PlateCalculatorSheet
        exerciseName={plateTarget?.exerciseName ?? ''}
        initialKg={plateTarget?.initialKg ?? ''}
        onApply={applyPlateTotal}
        onClose={() => setPlateTarget(null)}
        onSetupChange={setPlateSetup}
        setLabel={plateTarget?.seriesLabel ?? ''}
        setup={plateSetup}
        visible={plateTarget != null}
      />
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  screen: {
    paddingBottom: 0,
  },
  screenContent: {
    flex: 1,
    gap: spacing.lg,
  },
  exerciseListFrame: {
    flex: 1,
    position: 'relative',
  },
  prFeedbackOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    elevation: 20,
  },
  prBanner: {
    backgroundColor: colors.surfaceElevated,
    borderColor: colors.borderStrong,
  },
  prTitle: {
    fontFamily: typography.heading,
    color: colors.text,
    fontSize: 18,
  },
  prSubtitle: {
    fontFamily: typography.body,
    color: colors.textMuted,
    fontSize: 14,
  },
  exerciseList: {
    flex: 1,
  },
  exerciseListContent: {
    gap: spacing.md,
    paddingBottom: 180,
  },
  exerciseCard: {
    gap: spacing.md,
    padding: spacing.lg,
    backgroundColor: colors.surfaceAlt,
    borderColor: colors.borderStrong,
  },
  exerciseCardActive: {
    borderColor: colors.primary,
  },
  exerciseCardDragging: {
    borderColor: colors.primary,
    shadowOpacity: 0.3,
  },
  exerciseHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  exerciseHeaderMain: {
    flex: 1,
    gap: spacing.xs,
  },
  exerciseHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  iconActionButton: {
    width: 40,
    height: 40,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.panel,
    alignItems: 'center',
    justifyContent: 'center',
  },
  exerciseTitle: {
    fontFamily: typography.heading,
    fontSize: 18,
    color: colors.text,
  },
  exerciseSubtitle: {
    fontFamily: typography.body,
    fontSize: 13,
    color: colors.textMuted,
  },
  exerciseNoteRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: spacing.sm,
  },
  cardioFieldsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  exerciseNoteInput: {
    flex: 1,
    minHeight: 46,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontFamily: typography.body,
    color: colors.text,
    backgroundColor: colors.input,
  },
  addSetInlineButton: {
    width: 48,
    minHeight: 46,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.primarySurface,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'stretch',
  },
  addSetInlineButtonText: {
    fontFamily: typography.bodyStrong,
    color: colors.primary,
    fontSize: 13,
    letterSpacing: 0.3,
    includeFontPadding: false,
    textAlign: 'center',
    textAlignVertical: 'center',
  },
  cardioCompleteButton: {
    minHeight: 48,
    borderRadius: radii.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  cardioCompleteButtonReady: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySurface,
  },
  cardioCompleteButtonText: {
    fontFamily: typography.bodyStrong,
    fontSize: 15,
    color: colors.text,
    textAlign: 'center',
  },
  tableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingBottom: spacing.xs,
    gap: spacing.sm,
  },
  tableHeaderText: {
    fontFamily: typography.bodySemi,
    fontSize: 12,
    color: colors.textTertiary,
    textTransform: 'uppercase',
    letterSpacing: 0.7,
    textAlign: 'center',
  },
  tableBody: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    overflow: 'hidden',
    backgroundColor: colors.panel,
  },
  setRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  setRowActive: {
    backgroundColor: colors.surfaceElevated,
  },
  setRowCompleted: {
    backgroundColor: colors.panel,
  },
  deleteSetAction: {
    width: 52,
    marginLeft: spacing.sm,
    borderRadius: radii.md,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  seriesColumn: {
    width: 42,
  },
  previousColumn: {
    flex: 1.6,
  },
  valueColumn: {
    flex: 1,
  },
  completeColumn: {
    width: 42,
    textAlign: 'center',
  },
  plateHeaderOffset: {
    marginRight: PLATE_BUTTON_WIDTH + spacing.sm,
  },
  plateButton: {
    width: PLATE_BUTTON_WIDTH,
    height: 40,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.panel,
    alignItems: 'center',
    justifyContent: 'center',
  },
  seriesCell: {
    width: 42,
    height: 36,
    borderRadius: radii.sm,
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  seriesCellActive: {
    backgroundColor: colors.primarySurface,
    borderColor: colors.primary,
  },
  seriesCellCompleted: {
    backgroundColor: colors.indigo,
    borderColor: colors.indigo,
  },
  seriesCellText: {
    fontFamily: typography.bodyStrong,
    fontSize: 14,
    color: colors.text,
  },
  previousTourTarget: {
    flex: 1.6,
  },
  previousCellInsideTour: {
    flex: 0,
    width: '100%',
  },
  cellInput: {
    flex: 1,
    minHeight: 40,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.sm,
    backgroundColor: colors.input,
    textAlign: 'center',
    fontFamily: typography.bodySemi,
    color: colors.text,
    paddingHorizontal: spacing.xs,
  },
  cellInputActive: {
    borderColor: colors.primary,
    backgroundColor: colors.panel,
  },
  completeButton: {
    width: 42,
    height: 40,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.panel,
    alignItems: 'center',
    justifyContent: 'center',
  },
  completeButtonReady: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySurface,
  },
  completeButtonDone: {
    backgroundColor: colors.success,
    borderColor: colors.success,
  },
  completeButtonText: {
    fontFamily: typography.bodyStrong,
    fontSize: 16,
    color: colors.textMuted,
  },
  completeButtonTextDone: {
    color: '#FFFFFF',
  },
  footerContent: {
    gap: spacing.md,
  },
  autosaveErrorCard: {
    borderColor: colors.danger,
    backgroundColor: colors.surfaceElevated,
    gap: spacing.md,
  },
  autosaveErrorCopy: {
    gap: spacing.xs,
  },
  autosaveErrorTitle: {
    fontFamily: typography.bodyStrong,
    fontSize: 15,
    color: colors.danger,
  },
  autosaveErrorMessage: {
    fontFamily: typography.body,
    fontSize: 13,
    color: colors.textMuted,
  },
  bottomRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  restTimer: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    bottom: spacing.xl,
    backgroundColor: colors.surfaceElevated,
    borderRadius: radii.lg,
    padding: spacing.lg,
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.primary,
    ...shadows.card,
  },
  restLabel: {
    fontFamily: typography.bodySemi,
    color: colors.accent,
    textTransform: 'uppercase',
    fontSize: 12,
    letterSpacing: 1.1,
    width: '100%',
    textAlign: 'center',
  },
  restValue: {
    fontFamily: typography.display,
    color: colors.text,
    fontSize: 32,
    width: '100%',
    textAlign: 'center',
  },
  restAlertHint: {
    color: colors.textMuted,
    fontFamily: typography.body,
    fontSize: 12,
    textAlign: 'center',
  },
  restEndedValue: {
    fontFamily: typography.bodySemi,
    color: colors.text,
    fontSize: 16,
    width: '100%',
    textAlign: 'center',
  },
  restActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
});
