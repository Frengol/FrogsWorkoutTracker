import { router } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { getNotificationPreferences, writeAuditLog } from '@/src/shared/db/database';
import { hasNotificationPermission } from '@/src/modules/notifications/access';
import {
  recordDiagnosticError,
  recordDiagnosticEvent,
  runDiagnosticAsyncOperation,
  runDiagnosticOperation,
} from '@/src/shared/diagnostics/service';
import { NotificationTarget, isNotificationTarget, resolveNotificationTarget } from '@/src/shared/navigation/routes';

const CHANNEL_ID = 'frog-local';
const REST_CHANNEL_ID = 'frog-rest-ended-v1';
const REMINDER_KIND = 'workout_reminder';
const REST_KIND = 'rest_timer';
const PR_KIND = 'pr_local';
const REMINDER_BODY = 'Abra o Frogs, já está na hora do seu próximo treino!';
const REST_TITLE = 'Descanso encerrado';
const REST_BODY = 'Volte para a próxima série no Frogs.';

let responseListener: Notifications.EventSubscription | null = null;
let initialized = false;
const REST_PRESENTED_RETENTION = 2;
const REST_FALLBACK_IDENTIFIER = 'frog-rest-ended-fallback';
let restNotificationMutationQueue: Promise<void> = Promise.resolve();

const normalizeReminderDays = (value: unknown) => {
  if (!Array.isArray(value)) {
    return [];
  }

  return Array.from(
    new Set(
      value
        .map((item) => Number(item))
        .filter((item) => Number.isInteger(item) && item >= 1 && item <= 7),
    ),
  ).sort((a, b) => a - b);
};

const parseReminderDays = (value: string | null) => {
  if (!value) {
    return [];
  }

  try {
    return normalizeReminderDays(JSON.parse(value) as unknown);
  } catch {
    return [];
  }
};

const getNotificationSnapshot = () => {
  const row = getNotificationPreferences();
  if (!row) {
    return null;
  }

  return {
    restTimerNotificationEnabled: row.rest_timer_enabled === 1,
    prNotificationEnabled: row.pr_enabled === 1,
    remindersEnabled: row.reminders_enabled === 1,
    reportsEnabled: row.reports_enabled === 1,
    reminderTimeLocal: row.reminder_time_local ?? '19:00',
    reminderDays: parseReminderDays(row.reminder_days_json),
  };
};

const ensureChannel = async () => {
  if (Platform.OS !== 'android') {
    return;
  }

  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: 'Frogs Local',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 180, 120, 180],
    lightColor: '#1C74F4',
  });
};

const ensureRestChannel = async () => {
  if (Platform.OS !== 'android') {
    return;
  }

  await Notifications.setNotificationChannelAsync(REST_CHANNEL_ID, {
    name: 'Fim do descanso',
    importance: Notifications.AndroidImportance.HIGH,
    sound: 'default',
    vibrationPattern: [0, 240, 120, 240],
    lightColor: '#1C74F4',
  });
};

const parseReminderTime = (value: string) => {
  const [hours, minutes] = value.split(':').map(Number);
  return {
    hour: Number.isFinite(hours) ? Math.max(0, Math.min(23, hours)) : 19,
    minute: Number.isFinite(minutes) ? Math.max(0, Math.min(59, minutes)) : 0,
  };
};

const serializeNotificationTarget = (target: NotificationTarget) => JSON.stringify(target);

const createRestTimerContent = (target: NotificationTarget) => ({
  title: REST_TITLE,
  body: REST_BODY,
  ...(Platform.OS === 'android'
    ? { priority: Notifications.AndroidNotificationPriority.MAX }
    : {}),
  data: {
    kind: REST_KIND,
    target: serializeNotificationTarget(target),
  },
});

const parseNotificationTarget = (value: unknown) => {
  if (isNotificationTarget(value)) {
    return value;
  }

  if (typeof value !== 'string') {
    return null;
  }

  try {
    const parsed = JSON.parse(value) as unknown;
    return isNotificationTarget(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const getScheduledRequests = async () => Notifications.getAllScheduledNotificationsAsync();

type PresentedRestNotification = Awaited<ReturnType<typeof Notifications.getPresentedNotificationsAsync>>[number];

const getPresentedNotifications = async () => Notifications.getPresentedNotificationsAsync();

const getPresentedRestNotifications = (
  notifications: Awaited<ReturnType<typeof Notifications.getPresentedNotificationsAsync>>,
) =>
  notifications
    .filter((notification) => notification.request.content.data?.kind === REST_KIND)
    .sort((left, right) => {
      const dateDifference = Number(right.date ?? 0) - Number(left.date ?? 0);
      if (dateDifference !== 0) {
        return dateDifference;
      }

      return left.request.identifier.localeCompare(right.request.identifier);
    });

const enqueueRestNotificationMutation = <T>(operation: () => Promise<T>) => {
  const next = restNotificationMutationQueue.then(operation, operation);
  restNotificationMutationQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
};

const dismissPresentedRestNotifications = async (
  notifications: PresentedRestNotification[],
  operation: string,
) => {
  const results = await Promise.allSettled(
    notifications.map((notification) => Notifications.dismissNotificationAsync(notification.request.identifier)),
  );
  const dismissedCount = results.filter((result) => result.status === 'fulfilled').length;
  const failedCount = results.length - dismissedCount;
  if (failedCount > 0) {
    recordDiagnosticEvent({
      scope: 'service',
      operation,
      phase: 'state',
      level: 'warn',
      detail: { requestedCount: notifications.length, dismissedCount, failedCount },
    });
  }
  return { dismissedCount, failedCount };
};

type RestRetentionResult = {
  foundCount: number;
  keptCount: number;
  dismissedCount: number;
  failedCount: number;
  readFailed?: boolean;
};

const reconcilePresentedRestNotificationsInternal = async (
  retainCount = REST_PRESENTED_RETENTION,
): Promise<RestRetentionResult> => {
  let presented: Awaited<ReturnType<typeof getPresentedNotifications>>;
  try {
    presented = await getPresentedNotifications();
  } catch (error) {
    recordDiagnosticError({
      scope: 'service',
      operation: 'notifications.reconcilePresentedRest',
      code: 'presented_rest_read_failed',
      error,
    });
    return { foundCount: 0, keptCount: 0, dismissedCount: 0, failedCount: 0, readFailed: true };
  }

  const rests = getPresentedRestNotifications(presented);
  const excess = rests.slice(Math.max(0, retainCount));
  const { dismissedCount, failedCount } = await dismissPresentedRestNotifications(
    excess,
    'notifications.reconcilePresentedRest',
  );

  return {
    foundCount: rests.length,
    keptCount: Math.min(rests.length, retainCount),
    dismissedCount,
    failedCount,
  };
};

export const reconcilePresentedRestNotifications = (retainCount = REST_PRESENTED_RETENTION) =>
  runDiagnosticAsyncOperation(
    {
      scope: 'service',
      operation: 'notifications.reconcilePresentedRest',
      errorCode: 'presented_rest_reconcile_failed',
    },
    () => enqueueRestNotificationMutation(() => reconcilePresentedRestNotificationsInternal(retainCount)),
    (result) => result,
  );

const prepareRestNotificationPublication = async () => {
  let rests: PresentedRestNotification[];
  try {
    const presented = await getPresentedNotifications();
    rests = getPresentedRestNotifications(presented);
  } catch (error) {
    recordDiagnosticError({
      scope: 'service',
      operation: 'notifications.prepareRestPublication',
      code: 'presented_rest_read_failed',
      error,
    });
    return Platform.OS === 'android' ? REST_FALLBACK_IDENTIFIER : undefined;
  }

  const retained = rests.slice(0, REST_PRESENTED_RETENTION);
  const excess = rests.slice(REST_PRESENTED_RETENTION);
  if (excess.length > 0) {
    await dismissPresentedRestNotifications(excess, 'notifications.prepareRestPublication');
  }

  if (Platform.OS === 'android') {
    // Expo uses the request identifier as the Android notification tag. Reusing
    // the oldest retained slot keeps the active panel bounded after delivery.
    return retained.length >= REST_PRESENTED_RETENTION
      ? retained[REST_PRESENTED_RETENTION - 1].request.identifier
      : undefined;
  }

  // iOS does not expose the same replacement guarantee, so leave one slot for
  // the new alert by dismissing the older currently presented rest alert.
  const olderPresented = retained.slice(1);
  await dismissPresentedRestNotifications(olderPresented, 'notifications.prepareRestPublication');
  return undefined;
};

const cancelByKind = async (kind: string) => {
  try {
    const scheduled = await getScheduledRequests();
    const cancelResults = await Promise.allSettled(
      scheduled
        .filter((request) => request.content.data?.kind === kind)
        .map((request) => Notifications.cancelScheduledNotificationAsync(request.identifier)),
    );

    const failedCancels = cancelResults.filter((result) => result.status === 'rejected');
    if (failedCancels.length > 0) {
      throw new Error('Não foi possível cancelar todos os agendamentos antigos.');
    }
  } catch (error) {
    recordDiagnosticError({
      scope: 'service',
      operation: 'notifications.resetScheduledQueue',
      code: 'scheduled_queue_read_or_cancel_failed',
      error,
    });
    await Notifications.cancelAllScheduledNotificationsAsync();
    writeAuditLog('notifications', kind, 'scheduled_notifications_reset', {
      reason: error instanceof Error ? error.message : 'unknown',
    });
  }
};

const initializeLocalNotificationsInternal = async () => {
  if (initialized) {
    return;
  }

  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });

  await ensureChannel();
  await ensureRestChannel();
  initialized = true;
};

export const initializeLocalNotifications = () =>
  runDiagnosticAsyncOperation(
    {
      scope: 'service',
      operation: 'notifications.initialize',
      errorCode: 'notifications_initialize_failed',
    },
    initializeLocalNotificationsInternal,
    () => ({ initialized: true }),
  );

const registerNotificationResponseListenerInternal = () => {
  if (responseListener) {
    return () => undefined;
  }

  responseListener = Notifications.addNotificationResponseReceivedListener((response) => {
    const target = parseNotificationTarget(response.notification.request.content.data?.target);
    if (target) {
      router.push(resolveNotificationTarget(target));
    }
  });

  return () => {
    responseListener?.remove();
    responseListener = null;
  };
};

export const registerNotificationResponseListener = () =>
  runDiagnosticOperation(
    {
      scope: 'service',
      operation: 'notifications.registerResponseListener',
      errorCode: 'notification_response_listener_failed',
    },
    registerNotificationResponseListenerInternal,
    () => ({ registered: true }),
  );

const syncWorkoutReminderNotificationsInternal = async () => {
  await initializeLocalNotifications();
  await cancelByKind(REMINDER_KIND);

  const snapshot = getNotificationSnapshot();
  if (!snapshot?.remindersEnabled || snapshot.reminderDays.length === 0) {
    return 0;
  }

  const hasPermission = await hasNotificationPermission();
  if (!hasPermission) {
    return 0;
  }

  const { hour, minute } = parseReminderTime(snapshot.reminderTimeLocal);

  const scheduledIds: string[] = [];
  const failedWeekdays: number[] = [];

  for (const weekday of snapshot.reminderDays) {
    try {
      const identifier = await Notifications.scheduleNotificationAsync({
        content: {
          title: 'Hora de treinar',
          body: REMINDER_BODY,
          data: {
            kind: REMINDER_KIND,
            target: serializeNotificationTarget({ routeKey: 'workoutStart' }),
          },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
          weekday,
          hour,
          minute,
          channelId: CHANNEL_ID,
        },
      });
      scheduledIds.push(identifier);
    } catch {
      failedWeekdays.push(weekday);
    }
  }

  if (scheduledIds.length === 0) {
    writeAuditLog('notifications', REMINDER_KIND, 'reminders_failed', {
      reminderDays: snapshot.reminderDays,
      failedWeekdays,
    });
    throw new Error('Não foi possível agendar os lembretes.');
  }

  if (failedWeekdays.length > 0) {
    recordDiagnosticEvent({
      scope: 'service',
      operation: 'notifications.syncReminders.partial',
      phase: 'state',
      level: 'warn',
      detail: { failedCount: failedWeekdays.length, scheduledCount: scheduledIds.length },
    });
  }

  writeAuditLog('notifications', REMINDER_KIND, 'reminders_synced', {
    scheduledIds,
    reminderDays: snapshot.reminderDays,
    failedWeekdays,
  });
  return scheduledIds.length;
};

export const syncWorkoutReminderNotifications = () =>
  runDiagnosticAsyncOperation(
    {
      scope: 'service',
      operation: 'notifications.syncReminders',
      errorCode: 'notification_reminder_sync_failed',
    },
    syncWorkoutReminderNotificationsInternal,
    (scheduledCount) => ({ scheduledCount }),
  );

export type RestTimerNotificationInput = {
  endsAtMs: number;
  target?: NotificationTarget;
};

const scheduleRestTimerNotificationInternal = async ({ endsAtMs, target = { routeKey: 'workoutStart' } }: RestTimerNotificationInput) => {
  await initializeLocalNotifications();
  await ensureRestChannel();
  const snapshot = getNotificationSnapshot();
  if (!snapshot?.restTimerNotificationEnabled) {
    return null;
  }

  const hasPermission = await hasNotificationPermission();
  if (!hasPermission) {
    return null;
  }

  if (!Number.isFinite(endsAtMs)) {
    return null;
  }

  return enqueueRestNotificationMutation(async () => {
    const reuseIdentifier = await prepareRestNotificationPublication();
    const trigger =
      endsAtMs <= Date.now()
        ? Platform.OS === 'android'
          ? { channelId: REST_CHANNEL_ID }
          : null
        : {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: endsAtMs,
            channelId: REST_CHANNEL_ID,
          };

    return Notifications.scheduleNotificationAsync({
      ...(reuseIdentifier ? { identifier: reuseIdentifier } : {}),
      content: createRestTimerContent(target),
      trigger,
    });
  });
};

export const scheduleRestTimerNotification = (input: RestTimerNotificationInput) =>
  runDiagnosticAsyncOperation(
    {
      scope: 'service',
      operation: 'notifications.scheduleRest',
      errorCode: 'schedule_rest_notification_failed',
    },
    () => scheduleRestTimerNotificationInternal(input),
    (identifier) => ({ scheduled: identifier !== null }),
  );

const dismissLatestRestTimerEndedNotificationInternal = async () => {
  try {
    const presented = await getPresentedNotifications();
    const latest = getPresentedRestNotifications(presented)[0];
    if (latest) {
      await Notifications.dismissNotificationAsync(latest.request.identifier);
    }
  } catch (error) {
    recordDiagnosticError({
      scope: 'service',
      operation: 'notifications.dismissDeliveredRest',
      code: 'dismiss_delivered_rest_failed',
      error,
    });
    // Best-effort cleanup: stale delivered notifications must not block the next rest alert.
  }
};

export const dismissLatestRestTimerEndedNotification = () =>
  runDiagnosticAsyncOperation(
    {
      scope: 'service',
      operation: 'notifications.dismissDeliveredRest',
      errorCode: 'dismiss_delivered_rest_failed',
    },
    () => enqueueRestNotificationMutation(dismissLatestRestTimerEndedNotificationInternal),
    () => ({ completed: true }),
  );

const sendRestTimerEndedNotificationInternal = async (
  target: NotificationTarget = { routeKey: 'workoutStart' },
) => {
  await initializeLocalNotifications();
  const snapshot = getNotificationSnapshot();
  if (!snapshot?.restTimerNotificationEnabled) {
    return null;
  }

  const hasPermission = await hasNotificationPermission();
  if (!hasPermission) {
    return null;
  }

  return enqueueRestNotificationMutation(async () => {
    const reuseIdentifier = await prepareRestNotificationPublication();
    return Notifications.scheduleNotificationAsync({
      ...(reuseIdentifier ? { identifier: reuseIdentifier } : {}),
      content: createRestTimerContent(target),
      trigger: Platform.OS === 'android' ? { channelId: REST_CHANNEL_ID } : null,
    });
  });
};

export const sendRestTimerEndedNotification = (
  target: NotificationTarget = { routeKey: 'workoutStart' },
) =>
  runDiagnosticAsyncOperation(
    {
      scope: 'service',
      operation: 'notifications.sendRestEnded',
      errorCode: 'send_rest_ended_notification_failed',
    },
    () => sendRestTimerEndedNotificationInternal(target),
    (identifier) => ({ sent: identifier !== null }),
  );

const cancelScheduledNotificationInternal = async (identifier: string | null | undefined) => {
  if (!identifier) {
    return;
  }

  await Notifications.cancelScheduledNotificationAsync(identifier);
};

export const cancelScheduledNotification = (identifier: string | null | undefined) =>
  runDiagnosticAsyncOperation(
    {
      scope: 'service',
      operation: 'notifications.cancelScheduled',
      errorCode: 'cancel_scheduled_notification_failed',
    },
    () => cancelScheduledNotificationInternal(identifier),
    () => ({ canceled: Boolean(identifier) }),
  );

const sendPrNotificationInternal = async (
  message: string,
  target: NotificationTarget = { routeKey: 'progress' },
) => {
  await initializeLocalNotifications();
  const snapshot = getNotificationSnapshot();
  if (!snapshot?.prNotificationEnabled) {
    return null;
  }

  const hasPermission = await hasNotificationPermission();
  if (!hasPermission) {
    return null;
  }

  return Notifications.scheduleNotificationAsync({
    content: {
      title: 'Novo recorde no Frogs',
      body: message,
      data: {
        kind: PR_KIND,
        target: serializeNotificationTarget(target),
      },
    },
    trigger: null,
  });
};

export const sendPrNotification = (
  message: string,
  target: NotificationTarget = { routeKey: 'progress' },
) =>
  runDiagnosticAsyncOperation(
    {
      scope: 'service',
      operation: 'notifications.sendPr',
      errorCode: 'send_pr_notification_failed',
    },
    () => sendPrNotificationInternal(message, target),
    (identifier) => ({ sent: identifier !== null }),
  );
