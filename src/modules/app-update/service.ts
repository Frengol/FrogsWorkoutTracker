import { useEffect, useState } from 'react';
import { EmitterSubscription, NativeEventEmitter, NativeModules, Platform } from 'react-native';

import {
  recordDiagnosticError,
  recordDiagnosticEvent,
} from '@/src/shared/diagnostics/service';

const APP_UPDATE_EVENT = 'onAppUpdateStateChanged';
const FRIENDLY_UPDATE_ERROR = 'Não foi possível verificar agora.';

type NativeAppUpdateInfo = {
  supported?: boolean;
  updateAvailability?: string | null;
  installStatus?: string | null;
  availableVersionCode?: number | null;
  bytesDownloaded?: number | null;
  totalBytesToDownload?: number | null;
  message?: string | null;
};

type NativeAppUpdateModule = {
  checkForUpdate?: () => Promise<NativeAppUpdateInfo>;
  startFlexibleUpdate?: () => Promise<NativeAppUpdateInfo>;
  completeUpdate?: () => Promise<NativeAppUpdateInfo>;
  addListener?: (eventName: string) => void;
  removeListeners?: (count: number) => void;
};

export type AppUpdateState =
  | { status: 'unsupported' }
  | { status: 'unavailable' }
  | { status: 'checking' }
  | { status: 'upToDate' }
  | { status: 'available'; availableVersionCode?: number }
  | { status: 'downloading'; availableVersionCode?: number; bytesDownloaded?: number; totalBytesToDownload?: number }
  | { status: 'downloaded'; availableVersionCode?: number }
  | { status: 'installing'; availableVersionCode?: number }
  | { status: 'error'; message: string };

type VersionedAppUpdateState = Extract<AppUpdateState, { availableVersionCode?: number }>;
type AppUpdateSubscriber = (state: AppUpdateState) => void;

const getNativeModule = () => (NativeModules.FrogAppUpdate ?? null) as NativeAppUpdateModule | null;

const getInitialState = (): AppUpdateState =>
  Platform.OS === 'android' && getNativeModule() ? { status: 'unavailable' } : { status: 'unsupported' };

let currentState: AppUpdateState = getInitialState();
let nativeSubscription: EmitterSubscription | null = null;
let checkInFlight: Promise<AppUpdateState> | null = null;
const subscribers = new Set<AppUpdateSubscriber>();

const emitState = (nextState: AppUpdateState) => {
  currentState = nextState;
  subscribers.forEach((subscriber) => subscriber(nextState));
  recordDiagnosticEvent({
    scope: 'service',
    operation: 'appUpdate.state',
    phase: 'state',
    detail: { status: nextState.status },
  });
  return nextState;
};

const recordUpdateOperationSuccess = (operation: string, state: AppUpdateState) => {
  recordDiagnosticEvent({
    scope: 'service',
    operation,
    phase: 'success',
    detail: { status: state.status },
  });
  return state;
};

const withVersionCode = (state: VersionedAppUpdateState, info: NativeAppUpdateInfo): VersionedAppUpdateState => {
  if (typeof info.availableVersionCode !== 'number') {
    return state;
  }

  return {
    ...state,
    availableVersionCode: info.availableVersionCode,
  };
};

const getCurrentAvailableVersionCode = () =>
  'availableVersionCode' in currentState && typeof currentState.availableVersionCode === 'number'
    ? currentState.availableVersionCode
    : undefined;

const normalizeNativeUpdateInfo = (info: NativeAppUpdateInfo | null | undefined): AppUpdateState => {
  if (!info || info.supported === false) {
    return { status: 'unavailable' };
  }

  switch (info.installStatus) {
    case 'pending':
      return withVersionCode({ status: 'downloading' }, info);
    case 'downloading':
      return withVersionCode(
        {
          status: 'downloading',
          bytesDownloaded: typeof info.bytesDownloaded === 'number' ? info.bytesDownloaded : undefined,
          totalBytesToDownload: typeof info.totalBytesToDownload === 'number' ? info.totalBytesToDownload : undefined,
        },
        info,
      );
    case 'downloaded':
      return withVersionCode({ status: 'downloaded' }, info);
    case 'installing':
      return withVersionCode({ status: 'installing' }, info);
    case 'failed':
    case 'canceled':
      return { status: 'error', message: FRIENDLY_UPDATE_ERROR };
  }

  switch (info.updateAvailability) {
    case 'available':
    case 'developerTriggeredUpdateInProgress':
      return withVersionCode({ status: 'available' }, info);
    case 'notAvailable':
      return { status: 'upToDate' };
    case 'unavailable':
    case 'unknown':
    default:
      return { status: 'unavailable' };
  }
};

const ensureNativeEventSubscription = () => {
  const nativeModule = getNativeModule();
  if (Platform.OS !== 'android' || !nativeModule || nativeSubscription) {
    return;
  }

  const emitter = new NativeEventEmitter(nativeModule as any);
  nativeSubscription = emitter.addListener(APP_UPDATE_EVENT, (event: NativeAppUpdateInfo) => {
    emitState(normalizeNativeUpdateInfo(event));
  });
};

export const getAppUpdateState = () => currentState;

export const subscribeAppUpdateState = (subscriber: AppUpdateSubscriber) => {
  ensureNativeEventSubscription();
  subscribers.add(subscriber);
  subscriber(currentState);

  return () => {
    subscribers.delete(subscriber);
  };
};

const performUpdateCheck = async (): Promise<AppUpdateState> => {
  recordDiagnosticEvent({
    scope: 'service',
    operation: 'appUpdate.check',
    phase: 'start',
  });
  const nativeModule = getNativeModule();
  if (Platform.OS !== 'android' || !nativeModule?.checkForUpdate) {
    return recordUpdateOperationSuccess('appUpdate.check', emitState({ status: 'unsupported' }));
  }

  ensureNativeEventSubscription();
  emitState({ status: 'checking' });

  try {
    return recordUpdateOperationSuccess(
      'appUpdate.check',
      emitState(normalizeNativeUpdateInfo(await nativeModule.checkForUpdate())),
    );
  } catch (error) {
    recordDiagnosticError({
      scope: 'service',
      operation: 'appUpdate.check',
      code: 'app_update_check_failed',
      error,
    });
    return emitState({ status: 'error', message: FRIENDLY_UPDATE_ERROR });
  }
};

export const checkForUpdate = () => {
  if (checkInFlight) {
    return checkInFlight;
  }

  const request = performUpdateCheck().finally(() => {
    if (checkInFlight === request) {
      checkInFlight = null;
    }
  });
  checkInFlight = request;
  return request;
};

export const startAppUpdate = async () => {
  recordDiagnosticEvent({
    scope: 'service',
    operation: 'appUpdate.start',
    phase: 'start',
  });
  const nativeModule = getNativeModule();
  if (Platform.OS !== 'android' || !nativeModule?.startFlexibleUpdate) {
    return recordUpdateOperationSuccess('appUpdate.start', emitState({ status: 'unsupported' }));
  }

  ensureNativeEventSubscription();

  try {
    const availableVersionCode = getCurrentAvailableVersionCode();
    emitState(
      typeof availableVersionCode === 'number'
        ? { status: 'downloading', availableVersionCode }
        : { status: 'downloading' },
    );
    return recordUpdateOperationSuccess(
      'appUpdate.start',
      emitState(normalizeNativeUpdateInfo(await nativeModule.startFlexibleUpdate())),
    );
  } catch (error) {
    recordDiagnosticError({
      scope: 'service',
      operation: 'appUpdate.start',
      code: 'app_update_start_failed',
      error,
    });
    return emitState({ status: 'error', message: FRIENDLY_UPDATE_ERROR });
  }
};

export const completeAppUpdate = async () => {
  recordDiagnosticEvent({
    scope: 'service',
    operation: 'appUpdate.complete',
    phase: 'start',
  });
  const nativeModule = getNativeModule();
  if (Platform.OS !== 'android' || !nativeModule?.completeUpdate) {
    return recordUpdateOperationSuccess('appUpdate.complete', emitState({ status: 'unsupported' }));
  }

  ensureNativeEventSubscription();

  try {
    return recordUpdateOperationSuccess(
      'appUpdate.complete',
      emitState(normalizeNativeUpdateInfo(await nativeModule.completeUpdate())),
    );
  } catch (error) {
    recordDiagnosticError({
      scope: 'service',
      operation: 'appUpdate.complete',
      code: 'app_update_complete_failed',
      error,
    });
    return emitState({ status: 'error', message: FRIENDLY_UPDATE_ERROR });
  }
};

export const useAppUpdateStatus = ({ autoCheck = true }: { autoCheck?: boolean } = {}) => {
  const [state, setState] = useState(currentState);

  useEffect(() => subscribeAppUpdateState(setState), []);

  useEffect(() => {
    if (!autoCheck) {
      return;
    }

    checkForUpdate().catch(() => undefined);
  }, [autoCheck]);

  return {
    state,
    refresh: checkForUpdate,
    startUpdate: startAppUpdate,
    completeUpdate: completeAppUpdate,
  };
};

export const __resetAppUpdateStateForTests = () => {
  currentState = getInitialState();
  checkInFlight = null;
  nativeSubscription?.remove();
  nativeSubscription = null;
  subscribers.clear();
};
