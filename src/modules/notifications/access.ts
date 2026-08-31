import { Linking, NativeModules, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

export type RestAlertCapability = 'exact' | 'best_effort' | 'blocked';

const REST_CHANNEL_ID = 'frog-rest-ended-v1';

type FrogNotificationAccessModule = {
  canScheduleExactAlarms?: () => boolean;
  openExactAlarmSettings?: () => Promise<void>;
};

const getNativeModule = () =>
  (NativeModules.FrogNotificationAccess ?? null) as FrogNotificationAccessModule | null;

const isBlockedChannel = (channel: { importance?: unknown } | null | undefined) => {
  if (!channel) {
    return false;
  }

  return channel.importance === 'none' || channel.importance === Notifications.AndroidImportance?.NONE;
};

export const hasNotificationPermission = async () => {
  const permission = await Notifications.getPermissionsAsync();
  return permission.granted;
};

export const requestNotificationPermission = async () => {
  if (await hasNotificationPermission()) {
    return true;
  }

  const permission = await Notifications.requestPermissionsAsync();
  return permission.granted;
};

export const hasExactAlarmAccessBridge = () =>
  Platform.OS === 'android' && typeof getNativeModule()?.canScheduleExactAlarms === 'function';

export const canScheduleExactAlarms = () => {
  if (Platform.OS !== 'android') {
    return true;
  }

  const nativeModule = getNativeModule();
  if (!nativeModule?.canScheduleExactAlarms) {
    return false;
  }

  try {
    return nativeModule.canScheduleExactAlarms();
  } catch {
    return false;
  }
};

export const getRestAlertCapability = async (): Promise<RestAlertCapability> => {
  if (!(await hasNotificationPermission())) {
    return 'blocked';
  }

  if (Platform.OS !== 'android') {
    return 'exact';
  }

  const channel = await Notifications.getNotificationChannelAsync?.(REST_CHANNEL_ID);
  if (isBlockedChannel(channel)) {
    return 'blocked';
  }

  return canScheduleExactAlarms() ? 'exact' : 'best_effort';
};

export const openExactAlarmSettings = async () => {
  const nativeModule = getNativeModule();
  if (nativeModule?.openExactAlarmSettings) {
    await nativeModule.openExactAlarmSettings();
    return;
  }

  await Linking.openSettings();
};

export const openNotificationSettings = async () => {
  await Linking.openSettings();
};
