import React from 'react';
import { StyleSheet } from 'react-native';

jest.mock('@/src/modules/routines/service', () => ({
  listRoutines: jest.fn(),
}));

jest.mock('@/src/modules/workouts/service', () => ({
  listActiveWorkouts: jest.fn(),
  startEmptyWorkout: jest.fn(),
  startRoutineWorkout: jest.fn(),
}));

jest.mock('@/src/modules/notifications/service', () => ({
  cancelScheduledNotification: jest.fn(async () => undefined),
}));

import { router } from 'expo-router';

import WorkoutStartScreen from '@/app/workout/start';
import { listRoutines } from '@/src/modules/routines/service';
import { cancelScheduledNotification } from '@/src/modules/notifications/service';
import { colors } from '@/src/shared/design/tokens';
import { routes } from '@/src/shared/navigation/routes';
import { listActiveWorkouts, startEmptyWorkout, startRoutineWorkout } from '@/src/modules/workouts/service';
import { useWorkoutUiStore } from '@/src/store/use-workout-ui-store';
import { fireEvent, renderScreen, waitFor } from '@/tests/utils/render';

describe('WorkoutStartScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (listActiveWorkouts as jest.Mock).mockReturnValue([]);
    useWorkoutUiStore.getState().clearRest();
    useWorkoutUiStore.getState().pushPrMessage(null);
  });

  it('starts an empty workout and routes to live logging', async () => {
    (listRoutines as jest.Mock).mockReturnValue([]);
    (startEmptyWorkout as jest.Mock).mockReturnValue('workout-empty-1');

    const screen = renderScreen(<WorkoutStartScreen />);

    fireEvent.press(screen.getByTestId('btn-workout-start-empty'));

    await waitFor(() => expect(startEmptyWorkout).toHaveBeenCalledTimes(1));
    expect(startEmptyWorkout).toHaveBeenCalledWith();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(routes.workout.live('workout-empty-1')));
    expect(cancelScheduledNotification).not.toHaveBeenCalled();
  });

  it('keeps the start screen usable when there are no saved routines', () => {
    (listRoutines as jest.Mock).mockReturnValue([]);

    const screen = renderScreen(<WorkoutStartScreen />);

    expect(screen.queryByTestId('btn-workout-start-routine-routine-1')).toBeNull();
    fireEvent.press(screen.getByTestId('btn-workout-start-new-routine'));

    expect(router.push).toHaveBeenCalledWith(routes.routines.create());
    expect(listActiveWorkouts).not.toHaveBeenCalled();
  });

  it('starts a saved routine from the picker list', async () => {
    (listRoutines as jest.Mock).mockReturnValue([
      {
        id: 'routine-1',
        name: 'Push Day',
        folder_name: 'Push',
        exercises_count: 5,
      },
    ]);
    (startRoutineWorkout as jest.Mock).mockReturnValue('workout-routine-1');

    const screen = renderScreen(<WorkoutStartScreen />);
    const startButton = screen.getByTestId('btn-workout-start-routine-routine-1');
    const openButton = screen.getByTestId('btn-workout-start-open-routine-1');

    expect(startButton).toBeTruthy();
    expect(openButton).toBeTruthy();

    fireEvent.press(startButton);

    await waitFor(() => expect(startRoutineWorkout).toHaveBeenCalledWith('routine-1'));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(routes.workout.live('workout-routine-1')));
  });

  it('keeps the current workout and runtime state when quick-start replacement is cancelled', async () => {
    (listRoutines as jest.Mock).mockReturnValue([]);
    (listActiveWorkouts as jest.Mock).mockReturnValue([
      {
        id: 'workout-active',
        title: 'Treino atual',
        started_at: '2026-03-25T10:00:00.000Z',
        status: 'in_progress',
      },
    ]);
    (startEmptyWorkout as jest.Mock).mockReturnValue('workout-new');
    useWorkoutUiStore.getState().startRest(90, 'notification-old', 'set-old', 'workout-active');
    useWorkoutUiStore.getState().pushPrMessage('Novo recorde');

    const screen = renderScreen(<WorkoutStartScreen />);

    fireEvent.press(screen.getByTestId('btn-workout-start-empty'));

    await waitFor(() => expect(screen.getByTestId('modal-app-dialog')).toBeTruthy());
    expect(screen.getByText('Treino em andamento')).toBeTruthy();
    expect(
      screen.getByText(
        'Já existe um treino em andamento. Se você iniciar outro, o treino atual será descartado.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Cancelar')).toBeTruthy();
    expect(screen.getByText('Descartar e iniciar')).toBeTruthy();
    const confirmButton = screen.getByTestId('btn-app-dialog-confirm');
    const confirmButtonStyle = StyleSheet.flatten(
      typeof confirmButton.props.style === 'function'
        ? confirmButton.props.style({ pressed: false })
        : confirmButton.props.style,
    );
    expect(confirmButtonStyle.backgroundColor).toBe(colors.danger);

    fireEvent.press(screen.getByTestId('btn-app-dialog-cancel'));

    await waitFor(() => expect(screen.queryByTestId('modal-app-dialog')).toBeNull());
    expect(startEmptyWorkout).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
    expect(cancelScheduledNotification).not.toHaveBeenCalled();
    expect(useWorkoutUiStore.getState()).toEqual(
      expect.objectContaining({
        restNotificationId: 'notification-old',
        restWorkoutId: 'workout-active',
        latestPrMessage: 'Novo recorde',
      }),
    );
  });

  it('discards the active workout only after confirmation, then clears its runtime state and navigates', async () => {
    (listRoutines as jest.Mock).mockReturnValue([]);
    (listActiveWorkouts as jest.Mock).mockReturnValue([
      {
        id: 'workout-active',
        title: 'Treino atual',
        started_at: '2026-03-25T10:00:00.000Z',
        status: 'in_progress',
      },
    ]);
    (startEmptyWorkout as jest.Mock).mockReturnValue('workout-new');
    useWorkoutUiStore.getState().startRest(90, 'notification-old', 'set-old', 'workout-active');
    useWorkoutUiStore.getState().pushPrMessage('Novo recorde');

    const screen = renderScreen(<WorkoutStartScreen />);

    fireEvent.press(screen.getByTestId('btn-workout-start-empty'));
    await waitFor(() => expect(screen.getByTestId('modal-app-dialog')).toBeTruthy());
    fireEvent.press(screen.getByTestId('btn-app-dialog-confirm'));

    await waitFor(() => expect(startEmptyWorkout).toHaveBeenCalledWith({ replaceActive: true }));
    await waitFor(() => expect(cancelScheduledNotification).toHaveBeenCalledWith('notification-old'));
    expect(useWorkoutUiStore.getState()).toEqual(
      expect.objectContaining({
        restNotificationId: null,
        restWorkoutId: null,
        latestPrMessage: null,
      }),
    );
    expect(router.replace).toHaveBeenCalledWith(routes.workout.live('workout-new'));
  });

  it('preserves rest and PR runtime state when confirmed replacement fails', async () => {
    (listRoutines as jest.Mock).mockReturnValue([]);
    (listActiveWorkouts as jest.Mock).mockReturnValue([
      {
        id: 'workout-active',
        title: 'Treino atual',
        started_at: '2026-03-25T10:00:00.000Z',
        status: 'in_progress',
      },
    ]);
    (startEmptyWorkout as jest.Mock).mockImplementation(() => {
      throw new Error('database unavailable');
    });
    useWorkoutUiStore.getState().startRest(90, 'notification-old', 'set-old', 'workout-active');
    useWorkoutUiStore.getState().pushPrMessage('Novo recorde');

    const screen = renderScreen(<WorkoutStartScreen />);

    fireEvent.press(screen.getByTestId('btn-workout-start-empty'));
    await waitFor(() => expect(screen.getByTestId('modal-app-dialog')).toBeTruthy());
    fireEvent.press(screen.getByTestId('btn-app-dialog-confirm'));

    await waitFor(() =>
      expect(screen.getByText('Não foi possível iniciar o treino. Tente novamente.')).toBeTruthy(),
    );
    expect(cancelScheduledNotification).not.toHaveBeenCalled();
    expect(useWorkoutUiStore.getState()).toEqual(
      expect.objectContaining({
        restNotificationId: 'notification-old',
        restWorkoutId: 'workout-active',
        latestPrMessage: 'Novo recorde',
      }),
    );
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('warns with the legacy active-workout count and replaces all before starting a saved routine', async () => {
    (listRoutines as jest.Mock).mockReturnValue([
      {
        id: 'routine-1',
        name: 'Push Day',
        folder_name: 'Push',
        exercises_count: 5,
      },
    ]);
    (listActiveWorkouts as jest.Mock).mockReturnValue([
      { id: 'workout-1', title: 'A', started_at: '2026-03-25T10:00:00.000Z', status: 'draft' },
      { id: 'workout-2', title: 'B', started_at: '2026-03-25T11:00:00.000Z', status: 'in_progress' },
    ]);
    (startRoutineWorkout as jest.Mock).mockReturnValue('workout-routine-1');

    const screen = renderScreen(<WorkoutStartScreen />);

    fireEvent.press(screen.getByTestId('btn-workout-start-routine-routine-1'));

    await waitFor(() =>
      expect(
        screen.getByText(
          'Já existem 2 treinos em andamento. Se você iniciar outro, todos os treinos atuais serão descartados.',
        ),
      ).toBeTruthy(),
    );
    expect(startRoutineWorkout).not.toHaveBeenCalled();

    fireEvent.press(screen.getByTestId('btn-app-dialog-confirm'));

    await waitFor(() =>
      expect(startRoutineWorkout).toHaveBeenCalledWith('routine-1', { replaceActive: true }),
    );
    expect(router.replace).toHaveBeenCalledWith(routes.workout.live('workout-routine-1'));
  });

  it('opens saved workouts and creates a new saved workout route', () => {
    (listRoutines as jest.Mock).mockReturnValue([
      {
        id: 'routine-1',
        name: 'Push Day',
        folder_name: 'Push',
        exercises_count: 5,
      },
    ]);

    const screen = renderScreen(<WorkoutStartScreen />);

    fireEvent.press(screen.getByTestId('btn-workout-start-open-routine-1'));
    fireEvent.press(screen.getByTestId('btn-workout-start-new-routine'));

    expect(router.push).toHaveBeenCalledWith(routes.routines.detail('routine-1'));
    expect(router.push).toHaveBeenCalledWith(routes.routines.create());
    expect(listActiveWorkouts).not.toHaveBeenCalled();
  });

  it('stays on the current screen and reports when starting a saved workout fails', async () => {
    (listRoutines as jest.Mock).mockReturnValue([
      {
        id: 'routine-1',
        name: 'Push Day',
        folder_name: '',
        exercises_count: 5,
      },
    ]);
    (startRoutineWorkout as jest.Mock).mockReturnValue(null);

    const screen = renderScreen(<WorkoutStartScreen />);

    fireEvent.press(screen.getByTestId('btn-workout-start-routine-routine-1'));

    await waitFor(() => expect(startRoutineWorkout).toHaveBeenCalledWith('routine-1'));
    expect(router.replace).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.getByText('Não foi possível iniciar o treino. Tente novamente.')).toBeTruthy(),
    );
  });

  it('uses back navigation first and falls back to home when needed', () => {
    (listRoutines as jest.Mock).mockReturnValue([]);

    const screen = renderScreen(<WorkoutStartScreen />);

    fireEvent.press(screen.getByTestId('btn-workout-start-back'));
    expect(router.back).toHaveBeenCalled();

    (router.canGoBack as jest.Mock).mockReturnValue(false);
    fireEvent.press(screen.getByTestId('btn-workout-start-back'));

    expect(router.replace).toHaveBeenCalledWith(routes.home());
  });
});
