import { useEffect, useRef } from 'react';
import { usePathname } from 'expo-router';
import { AppState, type AppStateStatus } from 'react-native';

import {
  isDiagnosticsEnabled,
  recordDiagnosticError,
  recordDiagnosticEvent,
} from '@/src/shared/diagnostics/service';

type GlobalErrorHandler = (error: unknown, isFatal?: boolean) => void;

type ErrorUtilsLike = {
  getGlobalHandler: () => GlobalErrorHandler;
  setGlobalHandler: (handler: GlobalErrorHandler) => void;
};

const getRuntimeErrorUtils = () =>
  (globalThis as typeof globalThis & { ErrorUtils?: ErrorUtilsLike }).ErrorUtils;

export const installDiagnosticGlobalErrorHandler = (
  errorUtils: ErrorUtilsLike | undefined = getRuntimeErrorUtils(),
) => {
  if (!isDiagnosticsEnabled() || !errorUtils) {
    return () => undefined;
  }

  const previousHandler = errorUtils.getGlobalHandler();
  const diagnosticHandler: GlobalErrorHandler = (error, isFatal) => {
    recordDiagnosticError({
      scope: 'app',
      operation: 'app.unhandledError',
      code: isFatal ? 'fatal_js_error' : 'uncaught_js_error',
      error,
      detail: { fatal: Boolean(isFatal) },
    });
    previousHandler(error, isFatal);
  };

  errorUtils.setGlobalHandler(diagnosticHandler);

  return () => {
    if (errorUtils.getGlobalHandler() === diagnosticHandler) {
      errorUtils.setGlobalHandler(previousHandler);
    }
  };
};

const getLifecycleOperation = (state: AppStateStatus) => {
  switch (state) {
    case 'active':
      return 'app.lifecycle.active';
    case 'background':
      return 'app.lifecycle.background';
    case 'inactive':
      return 'app.lifecycle.inactive';
    case 'unknown':
      return 'app.lifecycle.unknown';
    case 'extension':
      return 'app.lifecycle.extension';
    default:
      return 'app.lifecycle.unknown';
  }
};

export const DiagnosticRuntimeObserver = () => {
  const pathname = usePathname();
  const previousPathnameRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isDiagnosticsEnabled()) {
      return undefined;
    }

    recordDiagnosticEvent({
      scope: 'app',
      operation: 'app.runtime',
      phase: 'start',
    });
    const restoreGlobalErrorHandler = installDiagnosticGlobalErrorHandler();
    const appStateSubscription = AppState.addEventListener('change', (nextState) => {
      recordDiagnosticEvent({
        scope: 'app',
        operation: getLifecycleOperation(nextState),
        phase: 'state',
      });
    });

    return () => {
      appStateSubscription.remove();
      restoreGlobalErrorHandler();
    };
  }, []);

  useEffect(() => {
    if (!isDiagnosticsEnabled()) {
      return;
    }

    const previousPathname = previousPathnameRef.current;
    recordDiagnosticEvent({
      scope: 'navigation',
      operation: 'navigation.routeChanged',
      phase: 'state',
      route: pathname,
      ...(previousPathname ? { previousRoute: previousPathname } : {}),
    });
    previousPathnameRef.current = pathname;
  }, [pathname]);

  return null;
};
