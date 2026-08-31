import { NativeModules, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

import {
  canScheduleExactAlarms,
  getRestAlertCapability,
  hasExactAlarmAccessBridge,
  hasNotificationPermission,
  requestNotificationPermission,
} from '@/src/modules/notifications/access';

describe('notification access', () => {
  const originalPlatform = Platform.OS;

  beforeEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    jest.requireMock('expo-notifications').__setPermissionsGranted(true);
    Object.defineProperty(NativeModules, 'FrogNotificationAccess', {
      configurable: true,
      value: { canScheduleExactAlarms: jest.fn(() => true) },
    });
  });

  afterAll(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatform });
    delete (NativeModules as Record<string, unknown>).FrogNotificationAccess;
  });

  it('reports exact access when notifications and exact alarms are available', async () => {
    expect(hasExactAlarmAccessBridge()).toBe(true);
    await expect(getRestAlertCapability()).resolves.toBe('exact');
  });

  it('reports best effort when Android exact alarm access is missing', async () => {
    (NativeModules.FrogNotificationAccess.canScheduleExactAlarms as jest.Mock).mockReturnValue(false);

    await expect(getRestAlertCapability()).resolves.toBe('best_effort');
  });

  it('reports blocked when notification permission is denied', async () => {
    jest.requireMock('expo-notifications').__setPermissionsGranted(false);

    await expect(getRestAlertCapability()).resolves.toBe('blocked');
  });

  it('checks notification access without opening the system permission prompt', async () => {
    jest.requireMock('expo-notifications').__setPermissionsGranted(false);

    await expect(hasNotificationPermission()).resolves.toBe(false);
    expect(Notifications.getPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it('requests notification access only from the explicit request function', async () => {
    jest.requireMock('expo-notifications').__setPermissionsGranted(false);

    await expect(requestNotificationPermission()).resolves.toBe(false);
    expect(Notifications.getPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
  });

  it('does not reopen the notification prompt after access is already granted', async () => {
    await expect(requestNotificationPermission()).resolves.toBe(true);

    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it('fails closed when the exact-alarm bridge throws', () => {
    (NativeModules.FrogNotificationAccess.canScheduleExactAlarms as jest.Mock).mockImplementation(
      () => {
        throw new Error('native bridge unavailable');
      },
    );

    expect(canScheduleExactAlarms()).toBe(false);
  });
});
