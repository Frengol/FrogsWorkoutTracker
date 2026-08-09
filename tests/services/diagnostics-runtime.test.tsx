import React from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { usePathname } from 'expo-router';

import {
  DiagnosticRuntimeObserver,
  installDiagnosticGlobalErrorHandler,
} from '@/src/shared/diagnostics/runtime';
import {
  __resetDiagnosticRuntimeForTests,
  clearDiagnosticLogs,
  getDiagnosticEvents,
} from '@/src/shared/diagnostics/service';
import { act, render } from '@/tests/utils/render';

describe('diagnostics runtime', () => {
  const originalDiagnosticsFlag = process.env.EXPO_PUBLIC_FROGS_DIAGNOSTICS;
  let appStateListener: ((state: AppStateStatus) => void) | null = null;

  beforeEach(() => {
    process.env.EXPO_PUBLIC_FROGS_DIAGNOSTICS = '1';
    clearDiagnosticLogs();
    __resetDiagnosticRuntimeForTests();
    appStateListener = null;
    (usePathname as jest.Mock).mockReturnValue('/home');
    jest.spyOn(AppState, 'addEventListener').mockImplementation((type, listener) => {
      if (type === 'change') {
        appStateListener = listener;
      }

      return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>;
    });
  });

  afterAll(() => {
    if (originalDiagnosticsFlag === undefined) {
      delete process.env.EXPO_PUBLIC_FROGS_DIAGNOSTICS;
      return;
    }

    process.env.EXPO_PUBLIC_FROGS_DIAGNOSTICS = originalDiagnosticsFlag;
  });

  it('records app startup, sanitized route changes and lifecycle transitions', () => {
    const screen = render(<DiagnosticRuntimeObserver />);

    expect(getDiagnosticEvents()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ scope: 'app', operation: 'app.runtime', phase: 'start' }),
        expect.objectContaining({
          scope: 'navigation',
          operation: 'navigation.routeChanged',
          phase: 'state',
          route: '/home',
        }),
      ]),
    );

    (usePathname as jest.Mock).mockReturnValue(
      '/workout/live/019c1234-5678-7abc-8def-0123456789ab?focusSetId=secret',
    );
    screen.rerender(<DiagnosticRuntimeObserver />);

    expect(getDiagnosticEvents()).toContainEqual(
      expect.objectContaining({
        scope: 'navigation',
        operation: 'navigation.routeChanged',
        phase: 'state',
        previousRoute: '/home',
        route: '/workout/live/[workoutId]',
      }),
    );

    act(() => appStateListener?.('background'));
    act(() => appStateListener?.('active'));

    expect(getDiagnosticEvents()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ scope: 'app', operation: 'app.lifecycle.background', phase: 'state' }),
        expect.objectContaining({ scope: 'app', operation: 'app.lifecycle.active', phase: 'state' }),
      ]),
    );
    expect(JSON.stringify(getDiagnosticEvents())).not.toContain('019c1234');
    expect(JSON.stringify(getDiagnosticEvents())).not.toContain('focusSetId');
  });

  it('captures a global JS error and delegates to the existing handler', () => {
    const previousHandler = jest.fn();
    let installedHandler: ((error: unknown, isFatal?: boolean) => void) | null = null;
    const errorUtils = {
      getGlobalHandler: jest.fn(() => installedHandler ?? previousHandler),
      setGlobalHandler: jest.fn((handler: (error: unknown, isFatal?: boolean) => void) => {
        installedHandler = handler;
      }),
    };

    const cleanup = installDiagnosticGlobalErrorHandler(errorUtils);
    const activeHandler = installedHandler as ((error: unknown, isFatal?: boolean) => void) | null;
    activeHandler?.(new Error('Falha com Ana Secreta em /data/user/private'), true);

    expect(previousHandler).toHaveBeenCalledWith(expect.any(Error), true);
    expect(getDiagnosticEvents()).toContainEqual(
      expect.objectContaining({
        scope: 'app',
        operation: 'app.unhandledError',
        phase: 'failure',
        detail: { fatal: true },
        error: expect.objectContaining({ name: 'Error', fingerprint: expect.any(String) }),
      }),
    );
    expect(JSON.stringify(getDiagnosticEvents())).not.toContain('Ana Secreta');
    expect(JSON.stringify(getDiagnosticEvents())).not.toContain('/data/user');

    cleanup();
    expect(errorUtils.setGlobalHandler).toHaveBeenLastCalledWith(previousHandler);
  });

  it('does not replace the global handler when diagnostics are disabled', () => {
    delete process.env.EXPO_PUBLIC_FROGS_DIAGNOSTICS;
    const errorUtils = {
      getGlobalHandler: jest.fn(),
      setGlobalHandler: jest.fn(),
    };

    const cleanup = installDiagnosticGlobalErrorHandler(errorUtils);

    expect(errorUtils.getGlobalHandler).not.toHaveBeenCalled();
    expect(errorUtils.setGlobalHandler).not.toHaveBeenCalled();
    expect(cleanup()).toBeUndefined();
  });
});
