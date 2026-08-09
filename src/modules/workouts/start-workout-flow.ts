import { useCallback } from 'react';

import { cancelScheduledNotification } from '@/src/modules/notifications/service';
import {
  listActiveWorkouts,
  StartWorkoutOptions,
  startEmptyWorkout,
  startRoutineWorkout,
} from '@/src/modules/workouts/service';
import { useAppDialog } from '@/src/shared/design/app-dialog';
import { useWorkoutUiStore } from '@/src/store/use-workout-ui-store';

const startFailureMessage = 'Não foi possível iniciar o treino. Tente novamente.';

const getReplacementMessage = (activeWorkoutCount: number) =>
  activeWorkoutCount === 1
    ? 'Já existe um treino em andamento. Se você iniciar outro, o treino atual será descartado.'
    : `Já existem ${activeWorkoutCount} treinos em andamento. Se você iniciar outro, todos os treinos atuais serão descartados.`;

const clearReplacedWorkoutRuntimeState = async () => {
  const notificationId = useWorkoutUiStore.getState().restNotificationId;
  await cancelScheduledNotification(notificationId).catch(() => undefined);

  useWorkoutUiStore.getState().clearRest();
  useWorkoutUiStore.getState().pushPrMessage(null);
};

type WorkoutStarter = (options?: StartWorkoutOptions) => string | null;

export const useWorkoutStartFlow = () => {
  const dialog = useAppDialog();

  const showFailure = useCallback(
    () =>
      dialog.alert({
        title: 'Falha ao iniciar treino',
        message: startFailureMessage,
      }),
    [dialog],
  );

  const startWithActiveWorkoutGuard = useCallback(
    async (start: WorkoutStarter) => {
      try {
        const activeWorkouts = listActiveWorkouts();
        const shouldReplaceActive = activeWorkouts.length > 0;

        if (shouldReplaceActive) {
          const confirmed = await dialog.confirm({
            title: 'Treino em andamento',
            message: getReplacementMessage(activeWorkouts.length),
            cancelLabel: 'Cancelar',
            confirmLabel: 'Descartar e iniciar',
            tone: 'danger',
          });

          if (!confirmed) {
            return null;
          }
        }

        const workoutId = shouldReplaceActive ? start({ replaceActive: true }) : start();
        if (!workoutId) {
          await showFailure();
          return null;
        }

        if (shouldReplaceActive) {
          await clearReplacedWorkoutRuntimeState();
        }

        return workoutId;
      } catch {
        await showFailure();
        return null;
      }
    },
    [dialog, showFailure],
  );

  const startEmpty = useCallback(
    () => startWithActiveWorkoutGuard((options) => (options ? startEmptyWorkout(options) : startEmptyWorkout())),
    [startWithActiveWorkoutGuard],
  );

  const startRoutine = useCallback(
    (routineId: string) =>
      startWithActiveWorkoutGuard((options) =>
        options ? startRoutineWorkout(routineId, options) : startRoutineWorkout(routineId),
      ),
    [startWithActiveWorkoutGuard],
  );

  return {
    startEmpty,
    startRoutine,
  };
};
