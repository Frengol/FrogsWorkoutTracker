import {
  __resetDiagnosticRuntimeForTests,
  clearDiagnosticLogs,
  getDiagnosticEvents,
  recordDiagnosticEvent,
} from '@/src/shared/diagnostics/service';
import {
  recordFeatureTourDiagnostic,
  type FeatureTourDiagnosticInput,
} from '@/src/modules/feature-tours/diagnostics';

describe('feature tour geometry diagnostics', () => {
  const originalDiagnosticsFlag = process.env.EXPO_PUBLIC_FROGS_DIAGNOSTICS;

  beforeEach(() => {
    process.env.EXPO_PUBLIC_FROGS_DIAGNOSTICS = '1';
    clearDiagnosticLogs();
    __resetDiagnosticRuntimeForTests();
  });

  afterAll(() => {
    if (originalDiagnosticsFlag === undefined) {
      delete process.env.EXPO_PUBLIC_FROGS_DIAGNOSTICS;
      return;
    }

    process.env.EXPO_PUBLIC_FROGS_DIAGNOSTICS = originalDiagnosticsFlag;
  });

  it('records only the typed feature-tour geometry allowlist', () => {
    const input: FeatureTourDiagnosticInput = {
      kind: 'targetMeasured',
      tourId: 'live',
      stepId: 'live-set-row',
      attempt: 2,
      measurementCycle: 7,
      measurementMethod: 'measure_in_window_pair',
      coordinateSpace: 'tour_host',
      targetRect: { x: 24, y: 470, width: 328, height: 72 },
      targetWindowRect: { x: 36, y: 506, width: 328, height: 72 },
      hostRect: { x: 12, y: 36, width: 360, height: 800 },
      windowMetrics: {
        width: 360,
        height: 800,
        screenWidth: 360,
        screenHeight: 824,
        pixelRatio: 3,
        fontScale: 1.3,
      },
      insets: { top: 24, right: 0, bottom: 24, left: 0 },
      scroll: { didScroll: true, requestedY: 312, settled: true, startY: 0, settledY: 312 },
      registrationGeneration: 4,
      stable: true,
      outsideViewport: false,
    };

    recordFeatureTourDiagnostic(input);

    expect(getDiagnosticEvents()).toEqual([
      expect.objectContaining({
        level: 'info',
        scope: 'app',
        operation: 'featureTour.targetMeasured',
        phase: 'success',
        detail: {
          tourKey: 'live',
          stepKey: 'live.set_row',
          attempt: 2,
          measurementCycle: 7,
          measurementMethod: 'measure_in_window_pair',
          coordinateSpace: 'tour_host',
          targetX: 24,
          targetY: 470,
          targetWidth: 328,
          targetHeight: 72,
          targetWindowX: 36,
          targetWindowY: 506,
          targetWindowWidth: 328,
          targetWindowHeight: 72,
          hostX: 12,
          hostY: 36,
          hostWidth: 360,
          hostHeight: 800,
          windowWidth: 360,
          windowHeight: 800,
          screenWidth: 360,
          screenHeight: 824,
          pixelRatio: 3,
          fontScale: 1.3,
          insetTop: 24,
          insetRight: 0,
          insetBottom: 24,
          insetLeft: 0,
          scrollStartY: 0,
          scrollRequestedY: 312,
          scrollSettledY: 312,
          didScroll: true,
          scrollSettled: true,
          registrationGeneration: 4,
          stable: true,
          outsideViewport: false,
        },
      }),
    ]);
  });

  it('does not relax the generic detail sanitizer', () => {
    recordDiagnosticEvent({
      scope: 'app',
      operation: 'featureTour.untypedProbe',
      phase: 'state',
      detail: {
        width: 360,
        targetWidth: 328,
        scrollOffset: 120,
        name: 'private',
        count: 1,
      },
    });

    expect(getDiagnosticEvents()[0]?.detail).toEqual({ count: 1 });
  });

  it('canonicalizes known steps and never persists dynamic target ids or content', () => {
    recordFeatureTourDiagnostic({
      kind: 'stepShown',
      tourId: 'live',
      stepId: 'live-previous-019c1234-5678-7abc-8def-0123456789ab',
      targetId: 'tour-live-previous-019c1234-5678-7abc-8def-0123456789ab',
      content: 'Treino secreto de Ana',
    } as FeatureTourDiagnosticInput & { targetId: string; content: string });
    recordFeatureTourDiagnostic({
      kind: 'stepShown',
      tourId: 'home',
      stepId: 'Treino secreto de Ana',
    });

    const serialized = JSON.stringify(getDiagnosticEvents());

    expect(getDiagnosticEvents()[0]?.detail).toEqual({
      tourKey: 'live',
      stepKey: 'live.unknown',
    });
    expect(getDiagnosticEvents()[1]?.detail).toEqual({
      tourKey: 'home',
      stepKey: 'home.unknown',
    });
    expect(serialized).not.toContain('019c1234');
    expect(serialized).not.toContain('Treino secreto');
    expect(serialized).not.toContain('targetId');
    expect(serialized).not.toContain('content');
  });

  it.each([
    {
      input: {
        kind: 'targetMeasureRetry',
        tourId: 'settings',
        stepId: 'settings-rest-alerts',
        attempt: 3,
        issue: 'unstable',
      } satisfies FeatureTourDiagnosticInput,
      operation: 'featureTour.targetMeasureRetry',
      phase: 'state',
    },
    {
      input: {
        kind: 'targetMeasureFailed',
        tourId: 'profile',
        stepId: 'profile-history',
        attempt: 8,
        issue: 'target_missing',
      } satisfies FeatureTourDiagnosticInput,
      operation: 'featureTour.targetMeasureFailed',
      phase: 'failure',
    },
    {
      input: {
        kind: 'targetMeasured',
        tourId: 'home',
        stepId: 'next-action',
        targetRect: { x: 12, y: 20, width: 0, height: 80 },
      } satisfies FeatureTourDiagnosticInput,
      operation: 'featureTour.targetMeasured',
      phase: 'success',
    },
    {
      input: {
        kind: 'cutoutCalculated',
        tourId: 'progress',
        stepId: 'progress-periods',
        cutoutRect: { x: -3, y: 120, width: 366, height: 72 },
        clipped: true,
        mismatchDp: 3,
      } satisfies FeatureTourDiagnosticInput,
      operation: 'featureTour.cutoutCalculated',
      phase: 'success',
    },
    {
      input: {
        kind: 'cardPlaced',
        tourId: 'live',
        stepId: 'live-overlay-preview',
        cardRect: { x: 20, y: 400, width: 320, height: 300 },
        overlapsTarget: true,
      } satisfies FeatureTourDiagnosticInput,
      operation: 'featureTour.cardPlaced',
      phase: 'success',
    },
  ])('warns for actionable geometry condition: $operation', ({ input, operation, phase }) => {
    recordFeatureTourDiagnostic(input);

    expect(getDiagnosticEvents()[0]).toEqual(
      expect.objectContaining({ level: 'warn', operation, phase }),
    );
  });

  it('records the canonical lifecycle operations and exits without collecting when disabled', () => {
    const events: FeatureTourDiagnosticInput[] = [
      { kind: 'stepShown', tourId: 'home', stepId: 'next-action' },
      { kind: 'targetPrepared', tourId: 'home', stepId: 'next-action' },
      {
        kind: 'targetMeasured',
        tourId: 'home',
        stepId: 'next-action',
        targetRect: { x: 20, y: 100, width: 320, height: 240 },
      },
      {
        kind: 'cutoutCalculated',
        tourId: 'home',
        stepId: 'next-action',
        cutoutRect: { x: 12, y: 92, width: 336, height: 256 },
        mismatchDp: 0,
      },
      {
        kind: 'cardPlaced',
        tourId: 'home',
        stepId: 'next-action',
        cardRect: { x: 20, y: 368, width: 320, height: 260 },
        overlapsTarget: false,
      },
      {
        kind: 'stepExited',
        tourId: 'home',
        stepId: 'next-action',
        exitReason: 'next',
      },
    ];

    events.forEach(recordFeatureTourDiagnostic);

    expect(getDiagnosticEvents().map((event) => event.operation)).toEqual([
      'featureTour.stepShown',
      'featureTour.targetPrepared',
      'featureTour.targetMeasured',
      'featureTour.cutoutCalculated',
      'featureTour.cardPlaced',
      'featureTour.stepExited',
    ]);

    clearDiagnosticLogs();
    delete process.env.EXPO_PUBLIC_FROGS_DIAGNOSTICS;
    recordFeatureTourDiagnostic(events[0]!);
    expect(getDiagnosticEvents()).toEqual([]);
  });
});
