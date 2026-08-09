const mockNativeOverlay = {
  isOverlayPermissionGranted: jest.fn(() => true),
  openOverlayPermissionSettings: jest.fn(async () => undefined),
  openAppDetailsSettings: jest.fn(async () => undefined),
  showRestOverlay: jest.fn(async () => undefined),
  updateRestOverlay: jest.fn(async () => undefined),
  hideRestOverlay: jest.fn(async () => undefined),
  startUserPresentListener: jest.fn(async () => undefined),
  stopUserPresentListener: jest.fn(async () => undefined),
};

jest.mock('@/src/shared/diagnostics/service', () => ({
  recordDiagnosticError: jest.fn(),
  runDiagnosticAsyncOperation: jest.fn((_input, callback) => callback()),
  runDiagnosticOperation: jest.fn((_input, callback) => callback()),
}));

import { NativeModules, Platform } from 'react-native';

import {
  recordDiagnosticError,
  runDiagnosticAsyncOperation,
} from '@/src/shared/diagnostics/service';

describe('rest overlay service diagnostics', () => {
  const originalPlatform = Platform.OS;

  beforeEach(() => {
    jest.clearAllMocks();
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    (NativeModules as any).FrogRestOverlay = mockNativeOverlay;
  });

  afterAll(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatform });
    delete (NativeModules as any).FrogRestOverlay;
  });

  const loadService = () => {
    let service!: typeof import('@/src/modules/rest-overlay/service');
    jest.isolateModules(() => {
      service = require('@/src/modules/rest-overlay/service');
    });
    return service;
  };

  it('records native overlay operations using only an aliased workout entity', async () => {
    const service = loadService();
    const payload = {
      workoutId: 'secret-workout-id',
      sourceSetId: 'secret-set-id',
      endsAtMs: 123456,
      isFinished: false,
      restTimerDisplayFormat: 'seconds' as const,
    };

    await service.showRestOverlay(payload);

    expect(mockNativeOverlay.showRestOverlay).toHaveBeenCalledWith(payload);
    expect(runDiagnosticAsyncOperation).toHaveBeenCalledWith(
      {
        scope: 'service',
        operation: 'restOverlay.show',
        entity: { kind: 'workout', id: 'secret-workout-id' },
        errorCode: 'rest_overlay_show_failed',
      },
      expect.any(Function),
      expect.any(Function),
    );
    expect(JSON.stringify((runDiagnosticAsyncOperation as jest.Mock).mock.calls[0][0])).not.toContain('secret-set-id');
  });

  it('records permission check failures and preserves the false fallback', () => {
    const failure = new Error('native permission failure');
    mockNativeOverlay.isOverlayPermissionGranted.mockImplementationOnce(() => {
      throw failure;
    });
    const service = loadService();

    expect(service.isOverlayPermissionGranted()).toBe(false);
    expect(recordDiagnosticError).toHaveBeenCalledWith({
      scope: 'service',
      operation: 'restOverlay.checkPermission',
      code: 'rest_overlay_permission_check_failed',
      error: failure,
    });
  });
});
