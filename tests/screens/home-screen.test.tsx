import React from 'react';

jest.mock('@/src/modules/progress/service', () => ({
  getDashboardSnapshot: jest.fn(),
}));

jest.mock('@/src/modules/app-update/service', () => ({
  useAppUpdateStatus: jest.fn(),
}));

import { router } from 'expo-router';
import { AppState, StyleSheet } from 'react-native';

import HomeScreen from '@/app/(tabs)/home';
import { useAppUpdateStatus } from '@/src/modules/app-update/service';
import { getDashboardSnapshot } from '@/src/modules/progress/service';
import { clearHomeSuccessNotice, setHomeSuccessNotice } from '@/src/shared/config/home-success-notice';
import { routes } from '@/src/shared/navigation/routes';
import { act, fireEvent, renderScreen } from '@/tests/utils/render';

const startUpdate = jest.fn(async () => undefined);
const completeUpdate = jest.fn(async () => undefined);
const refreshUpdate = jest.fn(async () => undefined);

const createSnapshot = (overrides: Record<string, unknown> = {}) => ({
  activeWorkout: null,
  totals: {
    completedWorkouts: 8,
    last7Days: 3,
    streak: 5,
    totalVolume: 4820,
  },
  weeklyFrequency: [{ count: 1 }, { count: 0 }, { count: 2 }, { count: 1 }, { count: 0 }, { count: 1 }, { count: 0 }],
  recentRecords: [],
  topExercises: [
    {
      exerciseName: 'Bench Press',
      sessions: 3,
      totalVolume: 1200,
    },
  ],
  ...overrides,
});

describe('HomeScreen', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  beforeEach(() => {
    clearHomeSuccessNotice();
    jest.clearAllMocks();
    (useAppUpdateStatus as jest.Mock).mockReturnValue({
      state: { status: 'upToDate' },
      refresh: refreshUpdate,
      startUpdate,
      completeUpdate,
    });
  });

  it('renders the empty home state and routes quick actions', () => {
    (getDashboardSnapshot as jest.Mock).mockReturnValue(createSnapshot());

    const screen = renderScreen(<HomeScreen />);

    fireEvent.press(screen.getByTestId('btn-home-empty-workout'));
    fireEvent.press(screen.getByTestId('btn-home-quick-weight'));
    fireEvent.press(screen.getByTestId('btn-home-data'));

    expect(screen.getByTestId('screen-home')).toBeTruthy();
    expect(screen.getByText('Pronto para o próximo treino?')).toBeTruthy();
    expect(router.push).toHaveBeenNthCalledWith(1, routes.workout.start());
    expect(router.push).toHaveBeenNthCalledWith(2, routes.progress({ view: 'body', quick: 'weight' }));
    expect(router.push).toHaveBeenNthCalledWith(3, routes.settingsData());
  });

  it('shows a compact update notice above the next action and starts the Play update flow', () => {
    (useAppUpdateStatus as jest.Mock).mockReturnValue({
      state: { status: 'available', availableVersionCode: 6 },
      refresh: refreshUpdate,
      startUpdate,
      completeUpdate,
    });
    (getDashboardSnapshot as jest.Mock).mockReturnValue(createSnapshot());

    const screen = renderScreen(<HomeScreen />);
    const renderedTree = JSON.stringify(screen.toJSON());
    const updateIndex = renderedTree.indexOf('card-home-app-update');
    const nextActionIndex = renderedTree.indexOf('card-home-next-action');

    expect(updateIndex >= 0 && nextActionIndex >= 0 && updateIndex < nextActionIndex).toBe(true);
    expect(screen.getByText('Nova versão disponível')).toBeTruthy();
    expect(screen.queryByText(/Google Play/i)).toBeNull();

    fireEvent.press(screen.getByTestId('btn-home-app-update-start'));

    expect(startUpdate).toHaveBeenCalledTimes(1);
  });

  it('keeps the update notice visible as downloading after the user starts the update', async () => {
    let setAppUpdateState: ((state: { status: string; availableVersionCode: number }) => void) | null = null;
    const startMutableUpdate = jest.fn(async () => {
      setAppUpdateState?.({ status: 'downloading', availableVersionCode: 6 });
    });
    const HomeWithMutableUpdateState = () => {
      const [state, setState] = React.useState({ status: 'available', availableVersionCode: 6 });
      setAppUpdateState = setState;
      (useAppUpdateStatus as jest.Mock).mockReturnValue({
        state,
        refresh: refreshUpdate,
        startUpdate: startMutableUpdate,
        completeUpdate,
      });

      return <HomeScreen />;
    };
    (getDashboardSnapshot as jest.Mock).mockReturnValue(createSnapshot());

    const screen = renderScreen(<HomeWithMutableUpdateState />);

    await act(async () => {
      fireEvent.press(screen.getByTestId('btn-home-app-update-start'));
    });

    expect(startMutableUpdate).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('card-home-app-update')).toBeTruthy();
    expect(screen.getByText('Baixando...')).toBeTruthy();
    expect(screen.queryByTestId('btn-home-app-update-start')).toBeNull();
    expect(screen.queryByTestId('btn-home-app-update-complete')).toBeNull();
  });

  it('shows download percent and progress bar when Play Core reports bytes', () => {
    (useAppUpdateStatus as jest.Mock).mockReturnValue({
      state: {
        status: 'downloading',
        availableVersionCode: 6,
        bytesDownloaded: 1200,
        totalBytesToDownload: 2400,
      },
      refresh: refreshUpdate,
      startUpdate,
      completeUpdate,
    });
    (getDashboardSnapshot as jest.Mock).mockReturnValue(createSnapshot());

    const screen = renderScreen(<HomeScreen />);
    const progressFillStyle = StyleSheet.flatten(screen.getByTestId('bar-home-app-update-download-fill').props.style);

    expect(screen.getByText('Baixando...')).toBeTruthy();
    expect(screen.getByText('50%')).toBeTruthy();
    expect(screen.getByTestId('bar-home-app-update-download')).toBeTruthy();
    expect(progressFillStyle.width).toBe('50%');
    expect(screen.queryByTestId('btn-home-app-update-dismiss')).toBeNull();
  });

  it('shows only downloading text when Play Core does not report a download total', () => {
    (useAppUpdateStatus as jest.Mock).mockReturnValue({
      state: { status: 'downloading', availableVersionCode: 6 },
      refresh: refreshUpdate,
      startUpdate,
      completeUpdate,
    });
    (getDashboardSnapshot as jest.Mock).mockReturnValue(createSnapshot());

    const screen = renderScreen(<HomeScreen />);

    expect(screen.getByText('Baixando...')).toBeTruthy();
    expect(screen.queryByTestId('bar-home-app-update-download')).toBeNull();
    expect(screen.queryByTestId('btn-home-app-update-dismiss')).toBeNull();
  });

  it('keeps the update notice visible while the update is installing', () => {
    (useAppUpdateStatus as jest.Mock).mockReturnValue({
      state: { status: 'installing', availableVersionCode: 6 },
      refresh: refreshUpdate,
      startUpdate,
      completeUpdate,
    });
    (getDashboardSnapshot as jest.Mock).mockReturnValue(createSnapshot());

    const screen = renderScreen(<HomeScreen />);

    expect(screen.getByText('Instalando...')).toBeTruthy();
    expect(screen.queryByTestId('btn-home-app-update-start')).toBeNull();
    expect(screen.queryByTestId('btn-home-app-update-complete')).toBeNull();
    expect(screen.queryByTestId('btn-home-app-update-dismiss')).toBeNull();
  });

  it('keeps the update notice text and actions vertically centered in a stable row', () => {
    (useAppUpdateStatus as jest.Mock).mockReturnValue({
      state: { status: 'available', availableVersionCode: 6 },
      refresh: refreshUpdate,
      startUpdate,
      completeUpdate,
    });
    (getDashboardSnapshot as jest.Mock).mockReturnValue(createSnapshot());

    const screen = renderScreen(<HomeScreen />);
    const rowStyle = StyleSheet.flatten(screen.getByTestId('row-home-app-update').props.style);
    const titleContainerStyle = StyleSheet.flatten(screen.getByTestId('view-home-app-update-title').props.style);
    const actionsStyle = StyleSheet.flatten(screen.getByTestId('view-home-app-update-actions').props.style);
    const buttonStyleProp = screen.getByTestId('btn-home-app-update-start').props.style;
    const buttonStyle = StyleSheet.flatten(
      typeof buttonStyleProp === 'function' ? buttonStyleProp({ pressed: false }) : buttonStyleProp,
    );

    expect(rowStyle).toMatchObject({
      flexDirection: 'row',
      alignItems: 'center',
    });
    expect(rowStyle.flexWrap).toBeUndefined();
    expect(titleContainerStyle).toMatchObject({
      flex: 1,
      justifyContent: 'center',
    });
    expect(actionsStyle).toMatchObject({
      flexDirection: 'row',
      alignItems: 'center',
      flexShrink: 0,
    });
    expect(buttonStyle).toMatchObject({
      alignItems: 'center',
      justifyContent: 'center',
    });
  });

  it('lets the user dismiss the update notice only from the home session', () => {
    (useAppUpdateStatus as jest.Mock).mockReturnValue({
      state: { status: 'available', availableVersionCode: 6 },
      refresh: refreshUpdate,
      startUpdate,
      completeUpdate,
    });
    (getDashboardSnapshot as jest.Mock).mockReturnValue(createSnapshot());

    const screen = renderScreen(<HomeScreen />);

    fireEvent.press(screen.getByTestId('btn-home-app-update-dismiss'));

    expect(screen.queryByTestId('card-home-app-update')).toBeNull();
  });

  it('shows the update notice again when a newer available version arrives after dismissal', () => {
    let setAvailableVersionCode: ((versionCode: number) => void) | null = null;
    const HomeWithMutableUpdateVersion = () => {
      const [availableVersionCode, setVersionCode] = React.useState(6);
      setAvailableVersionCode = setVersionCode;
      (useAppUpdateStatus as jest.Mock).mockReturnValue({
        state: { status: 'available', availableVersionCode },
        refresh: refreshUpdate,
        startUpdate,
        completeUpdate,
      });

      return <HomeScreen />;
    };
    (getDashboardSnapshot as jest.Mock).mockReturnValue(createSnapshot());

    const screen = renderScreen(<HomeWithMutableUpdateVersion />);
    fireEvent.press(screen.getByTestId('btn-home-app-update-dismiss'));
    expect(screen.queryByTestId('card-home-app-update')).toBeNull();

    act(() => {
      setAvailableVersionCode?.(7);
    });

    expect(screen.getByTestId('card-home-app-update')).toBeTruthy();
    expect(screen.getByText('Nova versão disponível')).toBeTruthy();
  });

  it.each(['upToDate', 'unsupported', 'unavailable', 'error'])(
    'does not show the compact update notice for %s status',
    (status) => {
      (useAppUpdateStatus as jest.Mock).mockReturnValue({
        state: { status },
        refresh: refreshUpdate,
        startUpdate,
        completeUpdate,
      });
      (getDashboardSnapshot as jest.Mock).mockReturnValue(createSnapshot());

      const screen = renderScreen(<HomeScreen />);

      expect(screen.queryByTestId('card-home-app-update')).toBeNull();
    },
  );

  it('offers to install when a flexible update has already downloaded', () => {
    (useAppUpdateStatus as jest.Mock).mockReturnValue({
      state: { status: 'downloaded', availableVersionCode: 6 },
      refresh: refreshUpdate,
      startUpdate,
      completeUpdate,
    });
    (getDashboardSnapshot as jest.Mock).mockReturnValue(createSnapshot());

    const screen = renderScreen(<HomeScreen />);

    fireEvent.press(screen.getByTestId('btn-home-app-update-complete'));

    expect(screen.getByText('Atualização pronta para instalar')).toBeTruthy();
    expect(screen.getByText('Instalar agora')).toBeTruthy();
    expect(completeUpdate).toHaveBeenCalledTimes(1);
  });

  it('keeps the home screen stable when starting the update flow fails', async () => {
    startUpdate.mockRejectedValueOnce(new Error('Play Store indisponível'));
    (useAppUpdateStatus as jest.Mock).mockReturnValue({
      state: { status: 'available', availableVersionCode: 6 },
      refresh: refreshUpdate,
      startUpdate,
      completeUpdate,
    });
    (getDashboardSnapshot as jest.Mock).mockReturnValue(createSnapshot());

    const screen = renderScreen(<HomeScreen />);

    await act(async () => {
      fireEvent.press(screen.getByTestId('btn-home-app-update-start'));
    });

    expect(startUpdate).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('screen-home')).toBeTruthy();
    expect(screen.getByTestId('card-home-app-update')).toBeTruthy();
  });

  it('keeps the home screen stable when completing a downloaded update fails', async () => {
    completeUpdate.mockRejectedValueOnce(new Error('Instalação indisponível'));
    (useAppUpdateStatus as jest.Mock).mockReturnValue({
      state: { status: 'downloaded', availableVersionCode: 6 },
      refresh: refreshUpdate,
      startUpdate,
      completeUpdate,
    });
    (getDashboardSnapshot as jest.Mock).mockReturnValue(createSnapshot());

    const screen = renderScreen(<HomeScreen />);

    await act(async () => {
      fireEvent.press(screen.getByTestId('btn-home-app-update-complete'));
    });

    expect(completeUpdate).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('screen-home')).toBeTruthy();
    expect(screen.getByTestId('card-home-app-update')).toBeTruthy();
  });

  it('surfaces an active workout and routes to resume', () => {
    (getDashboardSnapshot as jest.Mock).mockReturnValue(
      createSnapshot({
        activeWorkout: {
          id: 'workout-1',
          title: 'Upper Blue',
          startedAt: '2026-08-09T17:30:00.000Z',
          durationSeconds: 900,
        },
      }),
    );

    const screen = renderScreen(<HomeScreen />);

    fireEvent.press(screen.getByTestId('btn-home-resume-workout'));

    expect(screen.getByText('Treino em andamento encontrado')).toBeTruthy();
    expect(router.push).toHaveBeenCalledWith(routes.workout.live('workout-1'));
  });

  it('shows the ongoing duration from startedAt instead of the persisted zero', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-08-09T17:42:10.000Z'));
    (getDashboardSnapshot as jest.Mock).mockReturnValue(
      createSnapshot({
        activeWorkout: {
          id: 'workout-1',
          title: 'Upper Blue',
          startedAt: '2026-08-09T17:30:00.000Z',
          durationSeconds: 0,
        },
      }),
    );

    const screen = renderScreen(<HomeScreen />);

    expect(screen.getByText('Upper Blue aberto há 12m 10s')).toBeTruthy();

    act(() => {
      jest.advanceTimersByTime(1_000);
    });

    expect(screen.getByText('Upper Blue aberto há 12m 11s')).toBeTruthy();
  });

  it('recalculates the active duration immediately when the app returns to the foreground', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-08-09T17:42:10.000Z'));
    let appStateListener: ((state: 'active' | 'background') => void) | null = null;
    const remove = jest.fn();
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      appStateListener = listener as (state: 'active' | 'background') => void;
      return { remove } as ReturnType<typeof AppState.addEventListener>;
    });
    (getDashboardSnapshot as jest.Mock).mockReturnValue(
      createSnapshot({
        activeWorkout: {
          id: 'workout-1',
          title: 'Upper Blue',
          startedAt: '2026-08-09T17:30:00.000Z',
          durationSeconds: 0,
        },
      }),
    );

    const screen = renderScreen(<HomeScreen />);
    expect(screen.getByText('Upper Blue aberto há 12m 10s')).toBeTruthy();

    act(() => {
      jest.setSystemTime(new Date('2026-08-09T17:47:10.000Z'));
      appStateListener?.('active');
    });

    expect(screen.getByText('Upper Blue aberto há 17m 10s')).toBeTruthy();
    expect(remove).not.toHaveBeenCalled();

    screen.unmount();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('shows and auto-dismisses the routine save success notice', () => {
    jest.useFakeTimers();
    setHomeSuccessNotice('Sessão salva com sucesso.');
    (getDashboardSnapshot as jest.Mock).mockReturnValue(createSnapshot());

    const screen = renderScreen(<HomeScreen />);

    expect(screen.getByTestId('card-home-success-notice')).toBeTruthy();
    expect(screen.getByText('Sessão salva com sucesso.')).toBeTruthy();
    expect(screen.queryByText('Você já pode seguir para o próximo passo do treino quando quiser.')).toBeNull();

    act(() => {
      jest.advanceTimersByTime(10_000);
    });

    expect(screen.queryByTestId('card-home-success-notice')).toBeNull();
    jest.useRealTimers();
  });
});
