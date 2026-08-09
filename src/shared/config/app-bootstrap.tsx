import { createContext, PropsWithChildren, useContext, useEffect, useMemo, useState } from 'react';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts } from 'expo-font';
import { AppState } from 'react-native';
import {
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
} from '@expo-google-fonts/plus-jakarta-sans';
import { Sora_600SemiBold, Sora_700Bold } from '@expo-google-fonts/sora';

import { bootstrapIdentity, getIdentitySnapshot } from '@/src/modules/identity/service';
import {
  initializeLocalNotifications,
  registerNotificationResponseListener,
  syncWorkoutReminderNotifications,
} from '@/src/modules/notifications/service';
import { syncAutoBackupSnapshotIfEnabled } from '@/src/modules/data-transfer/service';
import {
  DEFAULT_REST_TIMER_DISPLAY_FORMAT,
  normalizeRestTimerDisplayFormat,
} from '@/src/modules/workouts/rest-timer-display';
import {
  recordDiagnosticError,
  recordDiagnosticEvent,
} from '@/src/shared/diagnostics/service';
import type { RestTimerDisplayFormat } from '@/src/shared/types/domain';

SplashScreen.preventAutoHideAsync().catch((error) => {
  recordDiagnosticError({
    scope: 'app',
    operation: 'app.splash.preventAutoHide',
    code: 'splash_prevent_auto_hide_failed',
    error,
  });
});

type BootstrapContextValue = {
  ready: boolean;
  onboardingCompleted: boolean;
  displayName: string;
  restOverlayEnabled: boolean;
  restTimerDisplayFormat: RestTimerDisplayFormat;
  refresh: () => void;
};

const BootstrapContext = createContext<BootstrapContextValue | null>(null);

export const AppBootstrapProvider = ({ children }: PropsWithChildren) => {
  const [state, setState] = useState(() => ({
    ready: false,
    onboardingCompleted: false,
    displayName: 'Frog Athlete',
    restOverlayEnabled: false,
    restTimerDisplayFormat: DEFAULT_REST_TIMER_DISPLAY_FORMAT,
  }));

  const [fontsLoaded] = useFonts({
    Sora_700Bold,
    Sora_600SemiBold,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
  });

  const refresh = () => {
    const snapshot = getIdentitySnapshot();
    setState({
      ready: true,
      onboardingCompleted: snapshot.user?.onboardingCompleted ?? false,
      displayName: snapshot.user?.displayName ?? 'Frog Athlete',
      restOverlayEnabled: snapshot.preferences?.restOverlayEnabled ?? false,
      restTimerDisplayFormat: normalizeRestTimerDisplayFormat(snapshot.preferences?.restTimerDisplayFormat),
    });
  };

  useEffect(() => {
    if (!fontsLoaded) {
      return;
    }

    const startedAt = Date.now();
    recordDiagnosticEvent({
      scope: 'app',
      operation: 'app.bootstrap',
      phase: 'start',
    });

    try {
      bootstrapIdentity();
      refresh();
      recordDiagnosticEvent({
        scope: 'app',
        operation: 'app.bootstrap',
        phase: 'success',
        detail: { durationMs: Math.max(0, Date.now() - startedAt) },
      });
    } catch (error) {
      recordDiagnosticError({
        scope: 'app',
        operation: 'app.bootstrap',
        code: 'app_bootstrap_failed',
        error,
        detail: { durationMs: Math.max(0, Date.now() - startedAt) },
      });
      throw error;
    }

    recordDiagnosticEvent({
      scope: 'service',
      operation: 'notifications.bootstrap',
      phase: 'start',
    });
    initializeLocalNotifications()
      .then(() => syncWorkoutReminderNotifications())
      .then((scheduledCount) => {
        recordDiagnosticEvent({
          scope: 'service',
          operation: 'notifications.bootstrap',
          phase: 'success',
          detail: { scheduledCount },
        });
      })
      .catch((error) => {
        recordDiagnosticError({
          scope: 'service',
          operation: 'notifications.bootstrap',
          code: 'notifications_bootstrap_failed',
          error,
        });
      });
  }, [fontsLoaded]);

  useEffect(() => {
    try {
      const cleanup = registerNotificationResponseListener();
      recordDiagnosticEvent({
        scope: 'service',
        operation: 'notifications.responseListener',
        phase: 'success',
      });
      return cleanup;
    } catch (error) {
      recordDiagnosticError({
        scope: 'service',
        operation: 'notifications.responseListener',
        code: 'notification_listener_failed',
        error,
      });
      throw error;
    }
  }, []);

  useEffect(() => {
    if (!state.ready) {
      return undefined;
    }

    const appStateSubscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        recordDiagnosticEvent({
          scope: 'service',
          operation: 'dataTransfer.autoBackupSync',
          phase: 'start',
        });
        syncAutoBackupSnapshotIfEnabled()
          .then((status) => {
            recordDiagnosticEvent({
              scope: 'service',
              operation: 'dataTransfer.autoBackupSync',
              phase: 'success',
              detail: { enabled: status.enabled },
            });
          })
          .catch((error) => {
            recordDiagnosticError({
              scope: 'service',
              operation: 'dataTransfer.autoBackupSync',
              code: 'auto_backup_sync_failed',
              error,
            });
          });
      }
    });

    return () => {
      appStateSubscription.remove();
    };
  }, [state.ready]);

  useEffect(() => {
    if (state.ready) {
      SplashScreen.hideAsync().catch((error) => {
        recordDiagnosticError({
          scope: 'app',
          operation: 'app.splash.hide',
          code: 'splash_hide_failed',
          error,
        });
      });
    }
  }, [state.ready]);

  const value = useMemo(
    () => ({
      ready: state.ready,
      onboardingCompleted: state.onboardingCompleted,
      displayName: state.displayName,
      restOverlayEnabled: state.restOverlayEnabled,
      restTimerDisplayFormat: state.restTimerDisplayFormat,
      refresh,
    }),
    [state],
  );

  return (
    <BootstrapContext.Provider value={value}>{children}</BootstrapContext.Provider>
  );
};

export const useAppBootstrap = () => {
  const context = useContext(BootstrapContext);
  if (!context) {
    throw new Error('useAppBootstrap must be used within AppBootstrapProvider');
  }

  return context;
};
