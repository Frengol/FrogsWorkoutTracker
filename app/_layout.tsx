import { ThemeProvider } from '@react-navigation/native';
import { ErrorBoundary as ExpoRouterErrorBoundary, Stack, type ErrorBoundaryProps } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import 'react-native-reanimated';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { AppBootstrapProvider } from '@/src/shared/config/app-bootstrap';
import { RestOverlayController } from '@/src/shared/config/rest-overlay-controller';
import { AppDialogProvider } from '@/src/shared/design/app-dialog';
import { FeatureTourProvider } from '@/src/shared/design/feature-tour';
import { navigationTheme } from '@/src/shared/design/theme';
import { DiagnosticRuntimeObserver } from '@/src/shared/diagnostics/runtime';
import { recordDiagnosticError } from '@/src/shared/diagnostics/service';

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => {
    recordDiagnosticError({
      scope: 'app',
      operation: 'app.reactError',
      code: 'react_render_error',
      error,
    });
  }, [error]);

  return <ExpoRouterErrorBoundary error={error} retry={retry} />;
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AppBootstrapProvider>
        <ThemeProvider value={navigationTheme}>
          <AppDialogProvider>
            <FeatureTourProvider>
              <Stack screenOptions={{ headerShown: false }}>
                <Stack.Screen name="workout/start" options={{ presentation: 'modal' }} />
                <Stack.Screen name="workout/live/[workoutId]" />
                <Stack.Screen name="workout/finish/[workoutId]" options={{ presentation: 'modal' }} />
                <Stack.Screen name="routines/new" options={{ presentation: 'modal' }} />
                <Stack.Screen name="routines/[routineId]" />
                <Stack.Screen name="exercises/custom" options={{ presentation: 'modal' }} />
                <Stack.Screen name="exercises/[exerciseId]" />
                <Stack.Screen name="settings/index" options={{ presentation: 'modal' }} />
                <Stack.Screen name="settings/data" />
                <Stack.Screen name="settings/import-file" />
                <Stack.Screen name="settings/import-review" />
                <Stack.Screen name="workout/details/[workoutId]" />
                <Stack.Screen name="progress/measurements/[measurementId]" options={{ presentation: 'modal' }} />
                <Stack.Screen name="reports/monthly" />
                <Stack.Screen name="reports/yearly" />
              </Stack>
              <DiagnosticRuntimeObserver />
              <RestOverlayController />
              <StatusBar style="light" />
            </FeatureTourProvider>
          </AppDialogProvider>
        </ThemeProvider>
      </AppBootstrapProvider>
    </GestureHandlerRootView>
  );
}
