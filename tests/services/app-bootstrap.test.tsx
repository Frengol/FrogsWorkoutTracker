import React from 'react';

jest.mock('@/src/modules/identity/service', () => ({
  bootstrapIdentity: jest.fn(),
  getIdentitySnapshot: jest.fn(),
}));

jest.mock('@/src/modules/notifications/service', () => ({
  cancelScheduledNotification: jest.fn(async () => undefined),
  initializeLocalNotifications: jest.fn(async () => undefined),
  reconcilePresentedRestNotifications: jest.fn(async () => ({
    foundCount: 0,
    keptCount: 0,
    dismissedCount: 0,
    failedCount: 0,
  })),
  registerNotificationResponseListener: jest.fn(() => jest.fn()),
  syncWorkoutReminderNotifications: jest.fn(async () => 0),
}));

jest.mock('@/src/modules/data-transfer/service', () => ({
  syncAutoBackupSnapshotIfEnabled: jest.fn(async () => ({
    enabled: true,
    lastUpdatedAt: '2026-03-27T10:00:00.000Z',
    fileSizeBytes: 42,
  })),
}));

jest.mock('@/src/shared/diagnostics/service', () => ({
  recordDiagnosticError: jest.fn(),
  recordDiagnosticEvent: jest.fn(),
}));

import { AppState, AppStateStatus, Text, Pressable } from 'react-native';

import { bootstrapIdentity, getIdentitySnapshot } from '@/src/modules/identity/service';
import { syncAutoBackupSnapshotIfEnabled } from '@/src/modules/data-transfer/service';
import {
  cancelScheduledNotification,
  initializeLocalNotifications,
  reconcilePresentedRestNotifications,
  registerNotificationResponseListener,
  syncWorkoutReminderNotifications,
} from '@/src/modules/notifications/service';
import { AppBootstrapProvider, useAppBootstrap } from '@/src/shared/config/app-bootstrap';
import {
  recordDiagnosticError,
  recordDiagnosticEvent,
} from '@/src/shared/diagnostics/service';
import { publishLocalDataReplacement } from '@/src/shared/runtime/local-data-replacement';
import { useWorkoutUiStore } from '@/src/store/use-workout-ui-store';
import { act, fireEvent, renderScreen, waitFor } from '@/tests/utils/render';

const Consumer = () => {
  const bootstrap = useAppBootstrap();

  return (
    <>
      <Text testID="bootstrap-ready">{String(bootstrap.ready)}</Text>
      <Text testID="bootstrap-name">{bootstrap.displayName}</Text>
      <Text testID="bootstrap-onboarding">{String(bootstrap.onboardingCompleted)}</Text>
      <Text testID="bootstrap-rest-format">{bootstrap.restTimerDisplayFormat}</Text>
      <Pressable testID="btn-bootstrap-refresh" onPress={bootstrap.refresh}>
        <Text>refresh</Text>
      </Pressable>
    </>
  );
};

describe('AppBootstrapProvider', () => {
  let appStateListener: ((state: AppStateStatus) => void) | null = null;

  beforeEach(() => {
    appStateListener = null;
    jest.spyOn(AppState, 'addEventListener').mockImplementation((type, listener) => {
      if (type === 'change') {
        appStateListener = listener;
      }

      return {
        remove: jest.fn(),
      } as unknown as ReturnType<typeof AppState.addEventListener>;
    });
    (getIdentitySnapshot as jest.Mock).mockReturnValue({
      user: {
        displayName: 'Ana Local',
        onboardingCompleted: true,
      },
      preferences: {
        restTimerDisplayFormat: 'minutes_seconds',
      },
    });
    (initializeLocalNotifications as jest.Mock).mockResolvedValue(undefined);
    (reconcilePresentedRestNotifications as jest.Mock).mockResolvedValue({
      foundCount: 0,
      keptCount: 0,
      dismissedCount: 0,
      failedCount: 0,
    });
    (syncWorkoutReminderNotifications as jest.Mock).mockResolvedValue(0);
    (syncAutoBackupSnapshotIfEnabled as jest.Mock).mockResolvedValue({
      enabled: true,
      lastUpdatedAt: '2026-03-27T10:00:00.000Z',
      fileSizeBytes: 42,
    });
    act(() => {
      useWorkoutUiStore.getState().clearRest();
      useWorkoutUiStore.getState().pushPrMessage(null);
    });
  });

  it('bootstraps the local app state and registers notifications', async () => {
    const screen = renderScreen(
      <AppBootstrapProvider>
        <Consumer />
      </AppBootstrapProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('bootstrap-ready').props.children).toBe('true'));
    expect(screen.getByTestId('bootstrap-name').props.children).toBe('Ana Local');
    expect(screen.getByTestId('bootstrap-onboarding').props.children).toBe('true');
    expect(screen.getByTestId('bootstrap-rest-format').props.children).toBe('minutes_seconds');
    expect(bootstrapIdentity).toHaveBeenCalledTimes(1);
    expect(initializeLocalNotifications).toHaveBeenCalledTimes(1);
    expect(reconcilePresentedRestNotifications).toHaveBeenCalledTimes(1);
    expect(syncWorkoutReminderNotifications).toHaveBeenCalledTimes(1);
    expect(registerNotificationResponseListener).toHaveBeenCalledTimes(1);
    expect(recordDiagnosticEvent).toHaveBeenCalledWith({
      scope: 'app',
      operation: 'app.bootstrap',
      phase: 'start',
    });
    expect(recordDiagnosticEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: 'app',
        operation: 'app.bootstrap',
        phase: 'success',
        detail: expect.objectContaining({ durationMs: expect.any(Number) }),
      }),
    );
  });

  it('records notification bootstrap failures while keeping the app ready', async () => {
    const failure = new Error('notification setup failed');
    (initializeLocalNotifications as jest.Mock).mockRejectedValueOnce(failure);

    const screen = renderScreen(
      <AppBootstrapProvider>
        <Consumer />
      </AppBootstrapProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('bootstrap-ready').props.children).toBe('true'));
    await waitFor(() =>
      expect(recordDiagnosticError).toHaveBeenCalledWith({
        scope: 'service',
        operation: 'notifications.bootstrap',
        code: 'notifications_bootstrap_failed',
        error: failure,
      }),
    );
  });

  it('syncs the Android auto backup payload when the app goes to background', async () => {
    const screen = renderScreen(
      <AppBootstrapProvider>
        <Consumer />
      </AppBootstrapProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('bootstrap-ready').props.children).toBe('true'));

    appStateListener?.('background');

    await waitFor(() => expect(syncAutoBackupSnapshotIfEnabled).toHaveBeenCalledTimes(1));
  });

  it('reconciles presented rest alerts whenever the app returns to foreground', async () => {
    const screen = renderScreen(
      <AppBootstrapProvider>
        <Consumer />
      </AppBootstrapProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('bootstrap-ready').props.children).toBe('true'));
    (reconcilePresentedRestNotifications as jest.Mock).mockClear();

    appStateListener?.('active');

    await waitFor(() => expect(reconcilePresentedRestNotifications).toHaveBeenCalledTimes(1));
  });

  it('records background auto-backup failures without changing lifecycle behavior', async () => {
    const failure = new Error('backup failed');
    (syncAutoBackupSnapshotIfEnabled as jest.Mock).mockRejectedValueOnce(failure);
    const screen = renderScreen(
      <AppBootstrapProvider>
        <Consumer />
      </AppBootstrapProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('bootstrap-ready').props.children).toBe('true'));
    appStateListener?.('background');

    await waitFor(() =>
      expect(recordDiagnosticError).toHaveBeenCalledWith({
        scope: 'service',
        operation: 'dataTransfer.autoBackupSync',
        code: 'auto_backup_sync_failed',
        error: failure,
      }),
    );
  });

  it('refreshes the displayed bootstrap state', async () => {
    const screen = renderScreen(
      <AppBootstrapProvider>
        <Consumer />
      </AppBootstrapProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('bootstrap-name').props.children).toBe('Ana Local'));

    (getIdentitySnapshot as jest.Mock).mockReturnValue({
      user: {
        displayName: 'Bruno',
        onboardingCompleted: false,
      },
      preferences: {
        restTimerDisplayFormat: 'seconds',
      },
    });

    fireEvent.press(screen.getByTestId('btn-bootstrap-refresh'));

    await waitFor(() => expect(screen.getByTestId('bootstrap-name').props.children).toBe('Bruno'));
    expect(screen.getByTestId('bootstrap-onboarding').props.children).toBe('false');
    expect(screen.getByTestId('bootstrap-rest-format').props.children).toBe('seconds');
  });

  it('rehydrates preferences and clears stale workout runtime state after replacing local data', async () => {
    const screen = renderScreen(
      <AppBootstrapProvider>
        <Consumer />
      </AppBootstrapProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('bootstrap-rest-format').props.children).toBe('minutes_seconds'));
    (getIdentitySnapshot as jest.Mock).mockReturnValue({
      user: {
        displayName: 'Backup restaurado',
        onboardingCompleted: true,
      },
      preferences: {
        restTimerDisplayFormat: 'seconds',
      },
    });
    act(() => {
      useWorkoutUiStore.getState().startRest(90, 'old-notification', 'old-set', 'old-workout');
      useWorkoutUiStore.getState().pushPrMessage('Recorde antigo');
      publishLocalDataReplacement({ source: 'backup_restore' });
    });

    await waitFor(() => expect(screen.getByTestId('bootstrap-rest-format').props.children).toBe('seconds'));
    expect(screen.getByTestId('bootstrap-name').props.children).toBe('Backup restaurado');
    expect(cancelScheduledNotification).toHaveBeenCalledWith('old-notification');
    expect(useWorkoutUiStore.getState().restEndsAt).toBeNull();
    expect(useWorkoutUiStore.getState().latestPrMessage).toBeNull();
    expect(recordDiagnosticEvent).toHaveBeenCalledWith({
      scope: 'app',
      operation: 'app.runtimeRehydrated',
      phase: 'success',
      detail: {
        source: 'backup_restore',
        restTimerDisplayFormat: 'seconds',
        hadActiveRest: true,
      },
    });
  });
});
