import { EmitterSubscription, NativeEventEmitter, NativeModules, Platform } from 'react-native';

import {
  recordDiagnosticError,
  recordDiagnosticEvent,
  runDiagnosticAsyncOperation,
  runDiagnosticOperation,
} from '@/src/shared/diagnostics/service';
import type { RestTimerDisplayFormat } from '@/src/shared/types/domain';

type RestOverlayPayload = {
  workoutId: string;
  sourceSetId?: string | null;
  endsAtMs: number;
  isFinished?: boolean;
  restTimerDisplayFormat: RestTimerDisplayFormat;
};

type RestOverlayPressedEvent = {
  workoutId: string | null;
  sourceSetId?: string | null;
};

type NativeRestOverlayModule = {
  isOverlayPermissionGranted?: () => boolean;
  openOverlayPermissionSettings?: () => Promise<void>;
  openAppDetailsSettings?: () => Promise<void>;
  showRestOverlay?: (payload: RestOverlayPayload) => Promise<void>;
  updateRestOverlay?: (payload: RestOverlayPayload) => Promise<void>;
  hideRestOverlay?: () => Promise<void>;
  startUserPresentListener?: () => Promise<void>;
  stopUserPresentListener?: () => Promise<void>;
};

const nativeModule = (NativeModules.FrogRestOverlay ?? null) as NativeRestOverlayModule | null;

const nativeEventEmitter =
  Platform.OS === 'android' && nativeModule ? new NativeEventEmitter(nativeModule as any) : null;

const createNoopSubscription = (): EmitterSubscription => ({
  remove: () => undefined,
} as EmitterSubscription);

export const isRestOverlaySupported = () => Platform.OS === 'android' && nativeModule != null;

export const isOverlayPermissionGranted = () => {
  if (!isRestOverlaySupported() || !nativeModule?.isOverlayPermissionGranted) {
    return false;
  }

  try {
    const granted = Boolean(nativeModule.isOverlayPermissionGranted());
    recordDiagnosticEvent({
      scope: 'service',
      operation: 'restOverlay.checkPermission',
      phase: 'state',
      detail: { granted },
      coalesce: true,
    });
    return granted;
  } catch (error) {
    recordDiagnosticError({
      scope: 'service',
      operation: 'restOverlay.checkPermission',
      code: 'rest_overlay_permission_check_failed',
      error,
    });
    return false;
  }
};

const runNativeOverlayOperation = (
  operation: string,
  errorCode: string,
  callback: (() => Promise<void>) | undefined,
  entity?: { kind: string; id: string },
) => {
  const supported = isRestOverlaySupported() && Boolean(callback);
  return runDiagnosticAsyncOperation(
    { scope: 'service', operation, entity, errorCode },
    async () => {
      if (supported) {
        await callback?.();
      }
    },
    () => ({ supported }),
  );
};

export const openOverlayPermissionSettings = () =>
  runNativeOverlayOperation(
    'restOverlay.openPermissionSettings',
    'rest_overlay_permission_settings_failed',
    nativeModule?.openOverlayPermissionSettings?.bind(nativeModule),
  );

export const openAppDetailsSettings = () =>
  runNativeOverlayOperation(
    'restOverlay.openAppSettings',
    'rest_overlay_app_settings_failed',
    nativeModule?.openAppDetailsSettings?.bind(nativeModule),
  );

export const showRestOverlay = (payload: RestOverlayPayload) =>
  runNativeOverlayOperation(
    'restOverlay.show',
    'rest_overlay_show_failed',
    nativeModule?.showRestOverlay ? () => nativeModule.showRestOverlay!(payload) : undefined,
    { kind: 'workout', id: payload.workoutId },
  );

export const updateRestOverlay = (payload: RestOverlayPayload) =>
  runNativeOverlayOperation(
    'restOverlay.update',
    'rest_overlay_update_failed',
    nativeModule?.updateRestOverlay ? () => nativeModule.updateRestOverlay!(payload) : undefined,
    { kind: 'workout', id: payload.workoutId },
  );

export const hideRestOverlay = () =>
  runNativeOverlayOperation(
    'restOverlay.hide',
    'rest_overlay_hide_failed',
    nativeModule?.hideRestOverlay?.bind(nativeModule),
  );

export const startUserPresentListener = () =>
  runNativeOverlayOperation(
    'restOverlay.startUserPresentListener',
    'rest_overlay_start_listener_failed',
    nativeModule?.startUserPresentListener?.bind(nativeModule),
  );

export const stopUserPresentListener = () =>
  runNativeOverlayOperation(
    'restOverlay.stopUserPresentListener',
    'rest_overlay_stop_listener_failed',
    nativeModule?.stopUserPresentListener?.bind(nativeModule),
  );

export const addOverlayDismissedListener = (listener: () => void) => {
  return runDiagnosticOperation(
    {
      scope: 'service',
      operation: 'restOverlay.listenDismissed',
      errorCode: 'rest_overlay_dismiss_listener_failed',
    },
    () => nativeEventEmitter?.addListener('onOverlayDismissed', listener) ?? createNoopSubscription(),
    () => ({ supported: Boolean(nativeEventEmitter) }),
  );
};

export const addOverlayPressedListener = (listener: (event: RestOverlayPressedEvent) => void) => {
  return runDiagnosticOperation(
    {
      scope: 'service',
      operation: 'restOverlay.listenPressed',
      errorCode: 'rest_overlay_pressed_listener_failed',
    },
    () => nativeEventEmitter?.addListener('onOverlayPressed', listener) ?? createNoopSubscription(),
    () => ({ supported: Boolean(nativeEventEmitter) }),
  );
};

export const addUserPresentListener = (listener: () => void) => {
  return runDiagnosticOperation(
    {
      scope: 'service',
      operation: 'restOverlay.listenUserPresent',
      errorCode: 'rest_overlay_user_present_listener_failed',
    },
    () => nativeEventEmitter?.addListener('onUserPresent', listener) ?? createNoopSubscription(),
    () => ({ supported: Boolean(nativeEventEmitter) }),
  );
};
