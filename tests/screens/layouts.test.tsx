import React from 'react';

jest.mock('@/src/shared/config/app-bootstrap', () => ({
  AppBootstrapProvider: ({ children }: any) => children,
}));

jest.mock('@/src/shared/config/rest-overlay-controller', () => ({
  RestOverlayController: () => null,
}));

jest.mock('@/src/shared/diagnostics/runtime', () => {
  const React = require('react');
  const { View } = require('react-native');

  return {
    DiagnosticRuntimeObserver: () => React.createElement(View, { testID: 'diagnostic-runtime-observer' }),
  };
});

jest.mock('@/src/shared/diagnostics/service', () => ({
  recordDiagnosticError: jest.fn(),
}));

import { router } from 'expo-router';

import RootLayout, { ErrorBoundary } from '@/app/_layout';
import TabsLayout from '@/app/(tabs)/_layout';
import { recordDiagnosticError } from '@/src/shared/diagnostics/service';
import { routes } from '@/src/shared/navigation/routes';
import { fireEvent, renderScreen } from '@/tests/utils/render';

const safeAreaMock = jest.requireMock('react-native-safe-area-context') as {
  __resetMockSafeAreaInsets: () => void;
  __setMockSafeAreaInsets: (nextInsets: Partial<{ top: number; bottom: number; left: number; right: number }>) => void;
};

describe('App layouts', () => {
  beforeEach(() => {
    safeAreaMock.__resetMockSafeAreaInsets();
  });

  it('renders the root layout stack shell', () => {
    const screen = renderScreen(<RootLayout />);

    expect(screen.getByTestId('stack-router')).toBeTruthy();
    expect(screen.getByTestId('diagnostic-runtime-observer')).toBeTruthy();
  });

  it('records React route errors while preserving the router retry boundary', () => {
    const error = new Error('Falha de renderização com conteúdo secreto');
    const retry = jest.fn();
    const screen = renderScreen(<ErrorBoundary error={error} retry={retry} />);

    expect(recordDiagnosticError).toHaveBeenCalledWith({
      scope: 'app',
      operation: 'app.reactError',
      code: 'react_render_error',
      error,
    });
    expect(screen.getByTestId('expo-router-error-boundary')).toBeTruthy();
  });

  it('renders the tabs layout and routes the floating workout button', () => {
    const screen = renderScreen(<TabsLayout />);

    fireEvent.press(screen.getByTestId('btn-tabs-fab-start-workout'));

    expect(screen.getByTestId('tabs-router')).toBeTruthy();
    expect(router.push).toHaveBeenCalledWith(routes.workout.start());
  });

  it('keeps the tabs shell stable with a bottom safe-area inset', () => {
    safeAreaMock.__setMockSafeAreaInsets({ bottom: 28 });

    const screen = renderScreen(<TabsLayout />);

    fireEvent.press(screen.getByTestId('btn-tabs-fab-start-workout'));

    expect(screen.getByTestId('tabs-router')).toBeTruthy();
    expect(router.push).toHaveBeenCalledWith(routes.workout.start());
  });
});
