import { Platform } from 'react-native';

import {
  markRestAlertSetupPresented,
  shouldPresentRestAlertSetup,
} from '@/src/modules/feature-tours/service';
import { database, getNotificationPreferences } from '@/src/shared/db/database';
import { nowIso } from '@/src/shared/utils/date';

import {
  canScheduleExactAlarms,
  hasExactAlarmAccessBridge,
  openExactAlarmSettings,
  requestNotificationPermission,
} from './access';
import { initializeLocalNotifications } from './service';

type RestAlertSetupDialog = {
  choose: (options: {
    title: string;
    message: string;
    cancelLabel: string;
    actions: {
      label: string;
      value: string;
      tone: 'primary';
      testID: string;
    }[];
  }) => Promise<string | null>;
};

export type RestAlertSetupResult = {
  notificationGranted: boolean;
  exactAlarmSettingsOpened: boolean;
};

const enableRestTimerNotifications = () => {
  const preferences = getNotificationPreferences();
  if (!preferences || preferences.rest_timer_enabled === 1) {
    return false;
  }

  database.runSync(
    `UPDATE notification_preferences
     SET rest_timer_enabled = 1, updated_at = ?
     WHERE id = ?`,
    nowIso(),
    preferences.id,
  );
  return true;
};

export const configureRestAlertAccess = async (): Promise<RestAlertSetupResult> => {
  await initializeLocalNotifications();
  const notificationGranted = await requestNotificationPermission();
  let exactAlarmSettingsOpened = false;

  if (
    Platform.OS === 'android' &&
    hasExactAlarmAccessBridge() &&
    !canScheduleExactAlarms()
  ) {
    await openExactAlarmSettings();
    exactAlarmSettingsOpened = true;
  }

  return { notificationGranted, exactAlarmSettingsOpened };
};

export const presentRestAlertSetup = async ({
  dialog,
  force = false,
  onRestTimerEnabled,
  onConfigured,
}: {
  dialog: RestAlertSetupDialog;
  force?: boolean;
  onRestTimerEnabled?: () => void;
  onConfigured?: (result: RestAlertSetupResult) => void | Promise<void>;
}) => {
  if (!force && !shouldPresentRestAlertSetup()) {
    return false;
  }

  const restTimerIsEnabled = getNotificationPreferences()?.rest_timer_enabled === 1;
  markRestAlertSetupPresented();
  const choice = await dialog.choose({
    title: 'Ative os avisos de descanso',
    message:
      'Notificações: mostram o alerta com som e vibração quando o descanso terminar.\n\n' +
      'Alarmes e lembretes: ajudam o Frogs a entregar o alerta no horário mesmo com a tela bloqueada.',
    cancelLabel: 'Agora não',
    actions: [
      {
        label: restTimerIsEnabled ? 'Configurar alertas' : 'Ativar e configurar alertas',
        value: 'configure',
        tone: 'primary',
        testID: 'btn-rest-alert-setup-configure',
      },
    ],
  });

  if (choice !== 'configure') {
    return true;
  }

  if (enableRestTimerNotifications()) {
    onRestTimerEnabled?.();
  }
  const result = await configureRestAlertAccess();
  await onConfigured?.(result);
  return true;
};
