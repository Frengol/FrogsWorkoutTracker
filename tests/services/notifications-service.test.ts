jest.mock('@/src/shared/db/database', () => ({
  getNotificationPreferences: jest.fn(),
  writeAuditLog: jest.fn(),
}));

jest.mock('@/src/shared/diagnostics/service', () => ({
  recordDiagnosticError: jest.fn(),
  recordDiagnosticEvent: jest.fn(),
  runDiagnosticAsyncOperation: jest.fn((_input, callback) => callback()),
  runDiagnosticOperation: jest.fn((_input, callback) => callback()),
}));

import { router } from 'expo-router';
import { Platform } from 'react-native';

import {
  cancelScheduledNotification,
  dismissLatestRestTimerEndedNotification,
  initializeLocalNotifications,
  reconcilePresentedRestNotifications,
  registerNotificationResponseListener,
  scheduleRestTimerNotification,
  sendRestTimerEndedNotification,
  sendPrNotification,
  syncWorkoutReminderNotifications,
} from '@/src/modules/notifications/service';
import { routes } from '@/src/shared/navigation/routes';
import { getNotificationPreferences, writeAuditLog } from '@/src/shared/db/database';
import {
  recordDiagnosticError,
  recordDiagnosticEvent,
  runDiagnosticAsyncOperation,
} from '@/src/shared/diagnostics/service';

describe('notifications service', () => {
  const expectNotificationDataToBePrimitive = (data: Record<string, unknown>) => {
    Object.values(data).forEach((value) => {
      expect(['string', 'number', 'boolean']).toContain(typeof value);
    });
  };

  it('schedules weekly reminders based on local preferences', async () => {
    (getNotificationPreferences as jest.Mock).mockReturnValue({
      rest_timer_enabled: 1,
      pr_enabled: 1,
      reminders_enabled: 1,
      reports_enabled: 1,
      reminder_time_local: '18:45',
      reminder_days_json: '[2,4,6]',
    });

    const notifications = jest.requireMock('expo-notifications');

    await initializeLocalNotifications();
    const scheduled = await syncWorkoutReminderNotifications();

    expect(scheduled).toBe(3);
    expect(notifications.__getScheduledRequests()).toHaveLength(3);
    expect(notifications.__getScheduledRequests()[0].content.body).toBe(
      'Abra o Frogs, já está na hora do seu próximo treino!',
    );
    expect(notifications.__getScheduledRequests()[0].content.data).toEqual({
      kind: 'workout_reminder',
      target: JSON.stringify({ routeKey: 'workoutStart' }),
    });
    expectNotificationDataToBePrimitive(notifications.__getScheduledRequests()[0].content.data);
    expect(runDiagnosticAsyncOperation).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: 'service',
        operation: 'notifications.syncReminders',
      }),
      expect.any(Function),
      expect.any(Function),
    );
  });

  it('recovers from a broken native scheduled notification queue before syncing reminders', async () => {
    (getNotificationPreferences as jest.Mock).mockReturnValue({
      rest_timer_enabled: 1,
      pr_enabled: 1,
      reminders_enabled: 1,
      reports_enabled: 1,
      reminder_time_local: '08:15',
      reminder_days_json: '[2,4]',
    });

    const notifications = jest.requireMock('expo-notifications');
    notifications.__failNextScheduledRead();

    const scheduled = await syncWorkoutReminderNotifications();

    expect(scheduled).toBe(2);
    expect(notifications.cancelAllScheduledNotificationsAsync).toHaveBeenCalledTimes(1);
    expect(notifications.__getScheduledRequests().map((request: { trigger: { weekday: number } }) => request.trigger.weekday)).toEqual([
      2,
      4,
    ]);
  });

  it('normalizes reminder days and keeps syncing when one weekday fails', async () => {
    (getNotificationPreferences as jest.Mock).mockReturnValue({
      rest_timer_enabled: 1,
      pr_enabled: 1,
      reminders_enabled: 1,
      reports_enabled: 1,
      reminder_time_local: '18:45',
      reminder_days_json: '[4,2,2,0,8,"6",3.5]',
    });

    const notifications = jest.requireMock('expo-notifications');
    notifications.__failScheduleForWeekdays([4]);

    const scheduled = await syncWorkoutReminderNotifications();

    expect(scheduled).toBe(2);
    expect(notifications.__getScheduledRequests().map((request: { trigger: { weekday: number } }) => request.trigger.weekday)).toEqual([
      2,
      6,
    ]);
    expect(writeAuditLog).toHaveBeenCalledWith(
      'notifications',
      'workout_reminder',
      'reminders_synced',
      expect.objectContaining({ reminderDays: [2, 4, 6], failedWeekdays: [4] }),
    );
    expect(recordDiagnosticEvent).toHaveBeenCalledWith({
      scope: 'service',
      operation: 'notifications.syncReminders.partial',
      phase: 'state',
      level: 'warn',
      detail: { failedCount: 1, scheduledCount: 2 },
    });
  });

  it('rejects reminder sync only when every selected weekday fails', async () => {
    (getNotificationPreferences as jest.Mock).mockReturnValue({
      rest_timer_enabled: 1,
      pr_enabled: 1,
      reminders_enabled: 1,
      reports_enabled: 1,
      reminder_time_local: '18:45',
      reminder_days_json: '[2,4]',
    });

    const notifications = jest.requireMock('expo-notifications');
    notifications.__failScheduleForWeekdays([2, 4]);

    await expect(syncWorkoutReminderNotifications()).rejects.toThrow('Não foi possível agendar os lembretes.');
    expect(notifications.__getScheduledRequests()).toHaveLength(0);
  });

  it('keeps the two latest delivered rest-ended notifications', async () => {
    (getNotificationPreferences as jest.Mock).mockReturnValue({
      rest_timer_enabled: 1,
      pr_enabled: 1,
      reminders_enabled: 0,
      reports_enabled: 1,
      reminder_time_local: '19:00',
      reminder_days_json: '[]',
    });

    const notifications = jest.requireMock('expo-notifications');

    const firstId = await sendRestTimerEndedNotification({
      routeKey: 'workoutLive',
      params: { workoutId: 'first-workout' },
    });
    const secondId = await sendRestTimerEndedNotification({
      routeKey: 'workoutLive',
      params: { workoutId: 'second-workout' },
    });

    expect(firstId).toBe('notification-1');
    expect(secondId).toBe('notification-2');
    expect(notifications.dismissNotificationAsync).not.toHaveBeenCalled();
    expect(notifications.cancelAllScheduledNotificationsAsync).not.toHaveBeenCalled();
    expect(notifications.__getPresentedNotifications()).toEqual([
      expect.objectContaining({
        request: expect.objectContaining({
          identifier: 'notification-1',
          content: expect.objectContaining({ title: 'Descanso encerrado' }),
        }),
      }),
      expect.objectContaining({
        request: expect.objectContaining({
          identifier: 'notification-2',
          content: expect.objectContaining({
            data: expect.objectContaining({
              target: JSON.stringify({ routeKey: 'workoutLive', params: { workoutId: 'second-workout' } }),
            }),
          }),
        }),
      }),
    ]);
  });

  it('does not block the next rest-ended notification when dismissing the previous one fails', async () => {
    (getNotificationPreferences as jest.Mock).mockReturnValue({
      rest_timer_enabled: 1,
      pr_enabled: 1,
      reminders_enabled: 0,
      reports_enabled: 1,
      reminder_time_local: '19:00',
      reminder_days_json: '[]',
    });

    const notifications = jest.requireMock('expo-notifications');
    const originalOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'ios' });

    notifications.__setPresentedNotifications([
      {
        identifier: 'seed-old',
        date: Date.now() - 2_000,
        content: { data: { kind: 'rest_timer' } },
        trigger: null,
      },
      {
        identifier: 'seed-new',
        date: Date.now() - 1_000,
        content: { data: { kind: 'rest_timer' } },
        trigger: null,
      },
    ]);
    const firstId = 'seed-old';
    notifications.__failNextDismiss();
    const secondId = await sendRestTimerEndedNotification();

    expect(secondId).toBe('notification-1');
    expect(notifications.dismissNotificationAsync).toHaveBeenCalledWith('seed-old');
    expect(notifications.__getPresentedNotifications()).toEqual(expect.arrayContaining([
      expect.objectContaining({ request: expect.objectContaining({ identifier: firstId }) }),
      expect.objectContaining({ request: expect.objectContaining({ identifier: 'seed-new' }) }),
        expect.objectContaining({ request: expect.objectContaining({ identifier: secondId }) }),
    ]));
    expect(recordDiagnosticEvent).toHaveBeenCalledWith(expect.objectContaining({
      operation: 'notifications.prepareRestPublication',
      level: 'warn',
      detail: expect.objectContaining({ requestedCount: 1, failedCount: 1 }),
    }));
    Object.defineProperty(Platform, 'OS', { value: originalOs });
  });

  it('respects notification toggles and deep-links responses', async () => {
    (getNotificationPreferences as jest.Mock).mockReturnValue({
      rest_timer_enabled: 1,
      pr_enabled: 1,
      reminders_enabled: 0,
      reports_enabled: 1,
      reminder_time_local: '19:00',
      reminder_days_json: '[]',
    });

    const notifications = jest.requireMock('expo-notifications');
    const cleanup = registerNotificationResponseListener();

    const restId = await scheduleRestTimerNotification({
      endsAtMs: Date.now() + 45_000,
      target: {
        routeKey: 'workoutLive',
        params: { workoutId: 'abc' },
      },
    });
    const endedId = await sendRestTimerEndedNotification({
      routeKey: 'workoutLive',
      params: { workoutId: 'abc' },
    });
    const prId = await sendPrNotification('Novo recorde local', { routeKey: 'progress' });

    expect(restId).toBeTruthy();
    expect(endedId).toBeTruthy();
    expect(prId).toBeTruthy();
    expect(notifications.__getScheduledRequests()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          content: expect.objectContaining({
            body: 'Volte para a próxima série no Frogs.',
            data: expect.objectContaining({
              kind: 'rest_timer',
              target: JSON.stringify({ routeKey: 'workoutLive', params: { workoutId: 'abc' } }),
            }),
          }),
        }),
      ]),
    );
    expect(notifications.__getPresentedNotifications()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          request: expect.objectContaining({
            content: expect.objectContaining({
              title: 'Descanso encerrado',
              body: 'Volte para a próxima série no Frogs.',
              data: expect.objectContaining({ kind: 'rest_timer' }),
            }),
          }),
        }),
        expect.objectContaining({
          request: expect.objectContaining({
            content: expect.objectContaining({
              title: 'Novo recorde no Frogs',
              data: expect.objectContaining({ kind: 'pr_local' }),
            }),
          }),
        }),
      ]),
    );
    [...notifications.__getScheduledRequests(), ...notifications.__getPresentedNotifications().map((item: any) => item.request)].forEach((request: { content: { data: Record<string, unknown> } }) => {
      expectNotificationDataToBePrimitive(request.content.data);
    });

    notifications.__emitResponse(JSON.stringify({ routeKey: 'workoutLive', params: { workoutId: 'abc' } }));
    expect(router.push).toHaveBeenCalledWith(routes.workout.live('abc'));

    notifications.__emitResponse({ routeKey: 'progress' });
    expect(router.push).toHaveBeenCalledWith(routes.progress());

    expect(router.push).toHaveBeenCalledTimes(2);
    notifications.__emitResponse('{"routeKey":"desconhecido"}');
    notifications.__emitResponse('{json quebrado');
    expect(router.push).toHaveBeenCalledTimes(2);

    cleanup();
  });

  it('schedules the rest alert at the absolute deadline and uses its dedicated high-priority channel', async () => {
    (getNotificationPreferences as jest.Mock).mockReturnValue({
      rest_timer_enabled: 1,
      pr_enabled: 1,
      reminders_enabled: 0,
      reports_enabled: 1,
      reminder_time_local: '19:00',
      reminder_days_json: '[]',
    });

    const notifications = jest.requireMock('expo-notifications');
    const originalOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'android' });
    const endsAtMs = Date.now() + 45_000;

    const notificationId = await scheduleRestTimerNotification({
      endsAtMs,
      target: { routeKey: 'workoutLive', params: { workoutId: 'absolute-workout' } },
    });

    expect(notificationId).toBeTruthy();
    expect(notifications.__getScheduledRequests()).toEqual([
      expect.objectContaining({
        content: expect.objectContaining({
          priority: 'max',
          data: expect.objectContaining({ kind: 'rest_timer' }),
        }),
        trigger: {
          type: 'date',
          date: endsAtMs,
          channelId: 'frog-rest-ended-v1',
        },
      }),
    ]);
    expect(notifications.setNotificationChannelAsync).toHaveBeenCalledWith(
      'frog-rest-ended-v1',
      expect.objectContaining({
        name: 'Fim do descanso',
        importance: 'high',
        sound: 'default',
      }),
    );
    Object.defineProperty(Platform, 'OS', { value: originalOs });
  });

  it('delivers immediately when the absolute rest deadline has already elapsed', async () => {
    (getNotificationPreferences as jest.Mock).mockReturnValue({
      rest_timer_enabled: 1,
      pr_enabled: 1,
      reminders_enabled: 0,
      reports_enabled: 1,
      reminder_time_local: '19:00',
      reminder_days_json: '[]',
    });

    const notifications = jest.requireMock('expo-notifications');
    const originalOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'android' });

    try {
      await scheduleRestTimerNotification({
        endsAtMs: Date.now() - 1,
        target: { routeKey: 'workoutLive', params: { workoutId: 'expired-workout' } },
      });

      expect(notifications.__getPresentedNotifications()).toEqual([
        expect.objectContaining({ request: expect.objectContaining({ trigger: { channelId: 'frog-rest-ended-v1' } }) }),
      ]);
    } finally {
      Object.defineProperty(Platform, 'OS', { value: originalOs });
    }
  });

  it('skips scheduling when toggles are off, permissions fail or the target is invalid', async () => {
    const notifications = jest.requireMock('expo-notifications');
    notifications.__setPermissionsGranted(false);

    (getNotificationPreferences as jest.Mock).mockReturnValue({
      rest_timer_enabled: 0,
      pr_enabled: 0,
      reminders_enabled: 1,
      reports_enabled: 1,
      reminder_time_local: '99:88',
      reminder_days_json: 'not-json',
    });

    expect(await syncWorkoutReminderNotifications()).toBe(0);
    expect(await scheduleRestTimerNotification({ endsAtMs: Date.now() + 10_000 })).toBeNull();
    expect(await sendRestTimerEndedNotification()).toBeNull();
    expect(await sendPrNotification('PR local')).toBeNull();

    const cleanup = registerNotificationResponseListener();
    notifications.__emitResponse({ routeKey: 'desconhecido' });
    expect(router.push).not.toHaveBeenCalled();
    cleanup();
  });

  it('avoids duplicate initialization and can cancel scheduled notifications safely', async () => {
    const notifications = jest.requireMock('expo-notifications');

    (getNotificationPreferences as jest.Mock).mockReturnValue({
      rest_timer_enabled: 1,
      pr_enabled: 1,
      reminders_enabled: 0,
      reports_enabled: 1,
      reminder_time_local: '19:00',
      reminder_days_json: '[]',
    });

    await initializeLocalNotifications();
    await initializeLocalNotifications();
    await cancelScheduledNotification(null);
    await cancelScheduledNotification('notification-1');

    expect(notifications.setNotificationHandler.mock.calls.length).toBeLessThanOrEqual(1);
    expect(notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('notification-1');

    const cleanup = registerNotificationResponseListener();
    const noopCleanup = registerNotificationResponseListener();
    expect(typeof noopCleanup).toBe('function');
    cleanup();
  });

  it('never requests permission automatically, configures the Android channel and uses default reminder time parsing', async () => {
    const notifications = jest.requireMock('expo-notifications');
    const originalOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'android' });
    notifications.__resetMockNotifications();

    let freshService!: typeof import('@/src/modules/notifications/service');
    jest.isolateModules(() => {
      freshService = require('@/src/modules/notifications/service');
    });

    notifications.getPermissionsAsync.mockResolvedValueOnce({ granted: false });
    (getNotificationPreferences as jest.Mock).mockReturnValue({
      rest_timer_enabled: 1,
      pr_enabled: 1,
      reminders_enabled: 1,
      reports_enabled: 1,
      reminder_time_local: 'ab:cd',
      reminder_days_json: '[1]',
    });

    await freshService.initializeLocalNotifications();
    const handler = notifications.setNotificationHandler.mock.calls[0][0];
    expect(await handler.handleNotification()).toEqual({
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    });

    const blockedSchedule = await freshService.syncWorkoutReminderNotifications();

    expect(blockedSchedule).toBe(0);
    expect(notifications.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(notifications.setNotificationChannelAsync).toHaveBeenCalledWith(
      'frog-local',
      expect.objectContaining({ name: 'Frogs Local' }),
    );

    notifications.getPermissionsAsync.mockResolvedValueOnce({ granted: true });
    const scheduled = await freshService.syncWorkoutReminderNotifications();

    expect(scheduled).toBe(1);
    expect(notifications.__getScheduledRequests()[0].trigger).toEqual(
      expect.objectContaining({
        weekday: 1,
        hour: 19,
        minute: 0,
        channelId: 'frog-local',
      }),
    );
    expect(writeAuditLog).toHaveBeenCalledWith(
      'notifications',
      'workout_reminder',
      'reminders_synced',
      expect.objectContaining({ reminderDays: [1] }),
    );

    Object.defineProperty(Platform, 'OS', { value: originalOs });
  });

  it('returns null or zero when notification preferences are missing', async () => {
    (getNotificationPreferences as jest.Mock).mockReturnValue(null);

    await expect(syncWorkoutReminderNotifications()).resolves.toBe(0);
    await expect(scheduleRestTimerNotification({ endsAtMs: Date.now() + 30_000 })).resolves.toBeNull();
    await expect(sendRestTimerEndedNotification()).resolves.toBeNull();
    await expect(sendPrNotification('PR local')).resolves.toBeNull();
  });

  it('parses invalid reminder payloads and cancels only matching kinds', async () => {
    const notifications = jest.requireMock('expo-notifications');

    await notifications.scheduleNotificationAsync({
      content: { data: { kind: 'workout_reminder' } },
      trigger: null,
    });
    await notifications.scheduleNotificationAsync({
      content: { data: { kind: 'rest_timer' } },
      trigger: { type: 'date', date: Date.now() + 30_000 },
    });

    (getNotificationPreferences as jest.Mock).mockReturnValue({
      rest_timer_enabled: 1,
      pr_enabled: 1,
      reminders_enabled: 1,
      reports_enabled: 1,
      reminder_time_local: '18:10',
      reminder_days_json: '{"invalid":true}',
    });

    const scheduled = await syncWorkoutReminderNotifications();

    expect(scheduled).toBe(0);
    expect(notifications.__getScheduledRequests()).toEqual([
      expect.objectContaining({
        content: expect.objectContaining({
          data: expect.objectContaining({ kind: 'rest_timer' }),
        }),
      }),
    ]);
  });

  it('reconciles only presented rest alerts and preserves records and reminders', async () => {
    const notifications = jest.requireMock('expo-notifications');
    const now = Date.now();
    notifications.__setPresentedNotifications([
      ...Array.from({ length: 7 }, (_, index) => ({
        identifier: `rest-${index + 1}`,
        date: now - index * 1_000,
        content: { data: { kind: 'rest_timer' } },
        trigger: null,
      })),
      {
        identifier: 'pr-1',
        date: now - 10_000,
        content: { data: { kind: 'pr_local' } },
        trigger: null,
      },
      {
        identifier: 'reminder-1',
        date: now - 11_000,
        content: { data: { kind: 'workout_reminder' } },
        trigger: null,
      },
    ]);

    const result = await reconcilePresentedRestNotifications();

    expect(result).toEqual(expect.objectContaining({ foundCount: 7, keptCount: 2, dismissedCount: 5 }));
    expect(notifications.__getPresentedNotifications().map((item: any) => item.request.identifier)).toEqual([
      'rest-1',
      'rest-2',
      'pr-1',
      'reminder-1',
    ]);
    expect(notifications.dismissNotificationAsync).toHaveBeenCalledTimes(5);
    expect(notifications.cancelAllScheduledNotificationsAsync).not.toHaveBeenCalled();
  });

  it('reuses the oldest Android rest identifier when two alerts are already presented', async () => {
    const notifications = jest.requireMock('expo-notifications');
    const originalOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'android' });
    notifications.__setPresentedNotifications([
      {
        identifier: 'rest-old',
        date: Date.now() - 2_000,
        content: { data: { kind: 'rest_timer' } },
        trigger: null,
      },
      {
        identifier: 'rest-new',
        date: Date.now() - 1_000,
        content: { data: { kind: 'rest_timer' } },
        trigger: null,
      },
    ]);
    (getNotificationPreferences as jest.Mock).mockReturnValue({
      rest_timer_enabled: 1,
      pr_enabled: 1,
      reminders_enabled: 0,
      reports_enabled: 1,
      reminder_time_local: '19:00',
      reminder_days_json: '[]',
    });

    try {
      const id = await scheduleRestTimerNotification({ endsAtMs: Date.now() + 30_000 });
      expect(id).toBe('rest-old');
      expect(notifications.scheduleNotificationAsync).toHaveBeenLastCalledWith(
        expect.objectContaining({
          identifier: 'rest-old',
          trigger: expect.objectContaining({ type: 'date', channelId: 'frog-rest-ended-v1' }),
        }),
      );

      notifications.__deliverScheduledNotification('rest-old');
      expect(notifications.__getPresentedNotifications().map((item: any) => item.request.identifier)).toEqual([
        'rest-new',
        'rest-old',
      ]);
    } finally {
      Object.defineProperty(Platform, 'OS', { value: originalOs });
    }
  });

  it('leaves two iOS rest alerts after publishing a new delivered alert', async () => {
    const notifications = jest.requireMock('expo-notifications');
    const originalOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'ios' });
    notifications.__setPresentedNotifications([
      {
        identifier: 'ios-old',
        date: Date.now() - 2_000,
        content: { data: { kind: 'rest_timer' } },
        trigger: null,
      },
      {
        identifier: 'ios-new',
        date: Date.now() - 1_000,
        content: { data: { kind: 'rest_timer' } },
        trigger: null,
      },
    ]);
    (getNotificationPreferences as jest.Mock).mockReturnValue({
      rest_timer_enabled: 1,
      pr_enabled: 1,
      reminders_enabled: 0,
      reports_enabled: 1,
      reminder_time_local: '19:00',
      reminder_days_json: '[]',
    });

    try {
      const id = await sendRestTimerEndedNotification();
      expect(id).toBe('notification-1');
      expect(notifications.dismissNotificationAsync).toHaveBeenCalledWith('ios-old');
      expect(notifications.__getPresentedNotifications().map((item: any) => item.request.identifier)).toEqual([
        'ios-new',
        'notification-1',
      ]);
    } finally {
      Object.defineProperty(Platform, 'OS', { value: originalOs });
    }
  });

  it('uses a stable Android fallback slot when presented notification reads fail', async () => {
    const notifications = jest.requireMock('expo-notifications');
    const originalOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'android' });
    notifications.__failNextPresentedRead();
    (getNotificationPreferences as jest.Mock).mockReturnValue({
      rest_timer_enabled: 1,
      pr_enabled: 1,
      reminders_enabled: 0,
      reports_enabled: 1,
      reminder_time_local: '19:00',
      reminder_days_json: '[]',
    });

    try {
      const id = await sendRestTimerEndedNotification();
      expect(id).toBe('frog-rest-ended-fallback');
      expect(notifications.cancelAllScheduledNotificationsAsync).not.toHaveBeenCalled();
      expect(recordDiagnosticError).toHaveBeenCalledWith(expect.objectContaining({
        operation: 'notifications.prepareRestPublication',
        code: 'presented_rest_read_failed',
      }));
    } finally {
      Object.defineProperty(Platform, 'OS', { value: originalOs });
    }
  });

  it('serializes concurrent rest publications and bounds presented alerts to two', async () => {
    const notifications = jest.requireMock('expo-notifications');
    const originalOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'android' });
    (getNotificationPreferences as jest.Mock).mockReturnValue({
      rest_timer_enabled: 1,
      pr_enabled: 1,
      reminders_enabled: 0,
      reports_enabled: 1,
      reminder_time_local: '19:00',
      reminder_days_json: '[]',
    });

    try {
      await Promise.all([
        sendRestTimerEndedNotification(),
        sendRestTimerEndedNotification(),
        sendRestTimerEndedNotification(),
      ]);
      expect(notifications.__getPresentedNotifications()).toHaveLength(2);
    } finally {
      Object.defineProperty(Platform, 'OS', { value: originalOs });
    }
  });

  it('dismisses the newest presented rest alert after a process restart', async () => {
    const notifications = jest.requireMock('expo-notifications');
    notifications.__setPresentedNotifications([
      {
        identifier: 'rest-old',
        date: Date.now() - 2_000,
        content: { data: { kind: 'rest_timer' } },
        trigger: null,
      },
      {
        identifier: 'rest-new',
        date: Date.now() - 1_000,
        content: { data: { kind: 'rest_timer' } },
        trigger: null,
      },
    ]);

    await dismissLatestRestTimerEndedNotification();

    expect(notifications.dismissNotificationAsync).toHaveBeenCalledWith('rest-new');
    expect(notifications.__getPresentedNotifications().map((item: any) => item.request.identifier)).toEqual(['rest-old']);
  });

  it('does not remove presented alerts when cancelling a pending rest timer', async () => {
    const notifications = jest.requireMock('expo-notifications');
    notifications.__setPresentedNotifications([
      {
        identifier: 'rest-presented',
        date: Date.now(),
        content: { data: { kind: 'rest_timer' } },
        trigger: null,
      },
    ]);
    await notifications.scheduleNotificationAsync({
      content: { data: { kind: 'rest_timer' } },
      trigger: { type: 'date', date: Date.now() + 30_000 },
    });
    await cancelScheduledNotification('notification-1');

    expect(notifications.__getPresentedNotifications()).toHaveLength(1);
    expect(notifications.__getPresentedNotifications()[0].request.identifier).toBe('rest-presented');
  });
});
