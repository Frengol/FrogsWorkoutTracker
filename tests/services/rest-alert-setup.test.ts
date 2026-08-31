jest.mock('@/src/modules/notifications/access', () => ({
  canScheduleExactAlarms: jest.fn(),
  hasExactAlarmAccessBridge: jest.fn(),
  openExactAlarmSettings: jest.fn(async () => undefined),
  requestNotificationPermission: jest.fn(),
}));

jest.mock('@/src/modules/notifications/service', () => ({
  initializeLocalNotifications: jest.fn(async () => undefined),
}));

jest.mock('@/src/modules/feature-tours/service', () => ({
  markRestAlertSetupPresented: jest.fn(),
  shouldPresentRestAlertSetup: jest.fn(),
}));

jest.mock('@/src/shared/db/database', () => ({
  database: { runSync: jest.fn() },
  getNotificationPreferences: jest.fn(),
}));

import { Platform } from 'react-native';

import {
  configureRestAlertAccess,
  presentRestAlertSetup,
} from '@/src/modules/notifications/rest-alert-setup';
import {
  canScheduleExactAlarms,
  hasExactAlarmAccessBridge,
  openExactAlarmSettings,
  requestNotificationPermission,
} from '@/src/modules/notifications/access';
import { initializeLocalNotifications } from '@/src/modules/notifications/service';
import {
  markRestAlertSetupPresented,
  shouldPresentRestAlertSetup,
} from '@/src/modules/feature-tours/service';
import { database, getNotificationPreferences } from '@/src/shared/db/database';

describe('rest alert setup', () => {
  const originalPlatform = Platform.OS;

  beforeEach(() => {
    jest.clearAllMocks();
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    (requestNotificationPermission as jest.Mock).mockResolvedValue(true);
    (hasExactAlarmAccessBridge as jest.Mock).mockReturnValue(true);
    (canScheduleExactAlarms as jest.Mock).mockReturnValue(false);
    (shouldPresentRestAlertSetup as jest.Mock).mockReturnValue(true);
    (getNotificationPreferences as jest.Mock).mockReturnValue({
      id: 'notifications-1',
      rest_timer_enabled: 1,
    });
  });

  afterAll(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatform });
  });

  it('configures POST notifications before opening exact alarm settings', async () => {
    const calls: string[] = [];
    (requestNotificationPermission as jest.Mock).mockImplementation(async () => {
      calls.push('notifications');
      return false;
    });
    (openExactAlarmSettings as jest.Mock).mockImplementation(async () => {
      calls.push('exact-alarm');
    });

    await expect(configureRestAlertAccess()).resolves.toEqual({
      notificationGranted: false,
      exactAlarmSettingsOpened: true,
    });
    expect(initializeLocalNotifications).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(['notifications', 'exact-alarm']);
  });

  it('skips native steps that are already granted or unavailable', async () => {
    (canScheduleExactAlarms as jest.Mock).mockReturnValue(true);
    await expect(configureRestAlertAccess()).resolves.toEqual({
      notificationGranted: true,
      exactAlarmSettingsOpened: false,
    });
    expect(openExactAlarmSettings).not.toHaveBeenCalled();

    jest.clearAllMocks();
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
    (requestNotificationPermission as jest.Mock).mockResolvedValue(true);
    await configureRestAlertAccess();
    expect(openExactAlarmSettings).not.toHaveBeenCalled();
  });

  it('marks the joint explanation and does nothing when the user chooses Agora não', async () => {
    const dialog = {
      choose: jest.fn(async () => null),
    };

    await presentRestAlertSetup({ dialog });

    expect(markRestAlertSetupPresented).toHaveBeenCalledTimes(1);
    expect(dialog.choose).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Ative os avisos de descanso',
      message: expect.stringContaining('Notificações:'),
      cancelLabel: 'Agora não',
    }));
    expect(requestNotificationPermission).not.toHaveBeenCalled();
    expect(openExactAlarmSettings).not.toHaveBeenCalled();
  });

  it('enables automatic rest only from the explicit CTA before configuring access', async () => {
    (getNotificationPreferences as jest.Mock).mockReturnValue({
      id: 'notifications-1',
      rest_timer_enabled: 0,
    });
    const dialog = {
      choose: jest.fn(async () => 'configure'),
    };

    await presentRestAlertSetup({ dialog });

    expect(dialog.choose).toHaveBeenCalledWith(expect.objectContaining({
      actions: [expect.objectContaining({ label: 'Ativar e configurar alertas' })],
    }));
    expect(database.runSync).toHaveBeenCalledWith(
      expect.stringContaining('rest_timer_enabled = 1'),
      expect.any(String),
      'notifications-1',
    );
    expect(requestNotificationPermission).toHaveBeenCalledTimes(1);
    expect(openExactAlarmSettings).toHaveBeenCalledTimes(1);
  });

  it('does not repeat automatically after the explanation version is consumed', async () => {
    (shouldPresentRestAlertSetup as jest.Mock).mockReturnValue(false);
    const dialog = { choose: jest.fn(async () => 'configure') };

    await expect(presentRestAlertSetup({ dialog })).resolves.toBe(false);

    expect(dialog.choose).not.toHaveBeenCalled();
    expect(markRestAlertSetupPresented).not.toHaveBeenCalled();
  });
});
