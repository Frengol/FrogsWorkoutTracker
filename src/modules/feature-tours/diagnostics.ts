import type { FeatureTourId } from '@/src/modules/feature-tours/state';
import {
  recordAllowlistedFeatureTourDiagnosticEvent,
  type FeatureTourDiagnosticDetail,
  type FeatureTourDiagnosticOperation,
  type FeatureTourDiagnosticStepKey,
} from '@/src/shared/diagnostics/service';

export type FeatureTourDiagnosticRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type FeatureTourDiagnosticInsets = {
  top: number;
  right: number;
  bottom: number;
  left: number;
};

export type FeatureTourDiagnosticWindowMetrics = {
  width: number;
  height: number;
  screenWidth?: number;
  screenHeight?: number;
  pixelRatio?: number;
  fontScale?: number;
};

export type FeatureTourDiagnosticKind =
  | 'stepShown'
  | 'stepExited'
  | 'targetPrepared'
  | 'targetMeasured'
  | 'targetMeasureRetry'
  | 'targetMeasureFailed'
  | 'cutoutCalculated'
  | 'cardPlaced';

export type FeatureTourDiagnosticInput = {
  kind: FeatureTourDiagnosticKind;
  tourId: FeatureTourId;
  stepId: string;
  attempt?: number;
  measurementCycle?: number;
  measurementMethod?: 'measure_in_window_pair';
  coordinateSpace?: 'tour_host';
  targetKind?: 'registered' | 'preview';
  issue?: FeatureTourDiagnosticDetail['issue'];
  exitReason?: FeatureTourDiagnosticDetail['exitReason'];
  placement?: FeatureTourDiagnosticDetail['placement'];
  targetRect?: FeatureTourDiagnosticRect;
  targetWindowRect?: FeatureTourDiagnosticRect;
  hostRect?: FeatureTourDiagnosticRect;
  cutoutRect?: FeatureTourDiagnosticRect;
  cardRect?: FeatureTourDiagnosticRect;
  windowMetrics?: FeatureTourDiagnosticWindowMetrics;
  insets?: FeatureTourDiagnosticInsets;
  scroll?: {
    didScroll?: boolean;
    requestedY?: number;
    settled?: boolean;
    startY?: number;
    settledY?: number;
  };
  registrationGeneration?: number;
  mismatchDp?: number;
  stable?: boolean;
  outsideViewport?: boolean;
  clipped?: boolean;
  overlapsTarget?: boolean;
};

const featureTourDiagnosticOperations: Record<FeatureTourDiagnosticKind, FeatureTourDiagnosticOperation> = {
  stepShown: 'featureTour.stepShown',
  stepExited: 'featureTour.stepExited',
  targetPrepared: 'featureTour.targetPrepared',
  targetMeasured: 'featureTour.targetMeasured',
  targetMeasureRetry: 'featureTour.targetMeasureRetry',
  targetMeasureFailed: 'featureTour.targetMeasureFailed',
  cutoutCalculated: 'featureTour.cutoutCalculated',
  cardPlaced: 'featureTour.cardPlaced',
};

const featureTourDiagnosticPhases = {
  stepShown: 'state',
  stepExited: 'state',
  targetPrepared: 'success',
  targetMeasured: 'success',
  targetMeasureRetry: 'state',
  targetMeasureFailed: 'failure',
  cutoutCalculated: 'success',
  cardPlaced: 'success',
} as const;

const featureTourStepKeys: Record<FeatureTourId, Record<string, FeatureTourDiagnosticStepKey>> = {
  home: {
    'next-action': 'home.next_action',
    'workout-shortcut': 'home.workout_shortcut',
  },
  library: {
    'library-modes': 'library.modes',
    'library-search': 'library.search',
    'library-filters': 'library.filters',
    'library-create': 'library.create',
    'library-share': 'library.share',
  },
  progress: {
    'progress-views': 'progress.views',
    'progress-periods': 'progress.periods',
  },
  profile: {
    'profile-settings': 'profile.settings',
    'profile-history': 'profile.history',
    'profile-history-menu': 'profile.history_menu',
  },
  live: {
    'live-add-exercise': 'live.add_exercise',
    'live-previous-demo': 'live.previous_demo',
    'live-set-demo': 'live.set_demo',
    'live-exercise-demo': 'live.exercise_demo',
    'live-previous': 'live.previous',
    'live-set-row': 'live.set_row',
    'live-exercise-controls': 'live.exercise_controls',
    'live-overlay-preview': 'live.overlay_preview',
    'live-overlay-settings': 'live.overlay_settings',
  },
  settings: {
    'settings-rest-format': 'settings.rest_format',
    'settings-rest-alerts': 'settings.rest_alerts',
  },
  finish: {
    'finish-share': 'finish.share',
    'finish-save': 'finish.save',
    'finish-update-routine': 'finish.update_routine',
  },
};

const getStepKey = (tourId: FeatureTourId, stepId: string): FeatureTourDiagnosticStepKey =>
  featureTourStepKeys[tourId][stepId] ?? `${tourId}.unknown`;

const rectDetail = (
  prefix: 'target' | 'targetWindow' | 'host' | 'cutout' | 'card',
  rect: FeatureTourDiagnosticRect | undefined,
) => {
  if (!rect) {
    return {};
  }

  const xKey = `${prefix}X` as keyof FeatureTourDiagnosticDetail;
  const yKey = `${prefix}Y` as keyof FeatureTourDiagnosticDetail;
  const widthKey = `${prefix}Width` as keyof FeatureTourDiagnosticDetail;
  const heightKey = `${prefix}Height` as keyof FeatureTourDiagnosticDetail;

  return {
    [xKey]: rect.x,
    [yKey]: rect.y,
    [widthKey]: rect.width,
    [heightKey]: rect.height,
  };
};

const hasInvalidSize = (rect: FeatureTourDiagnosticRect | undefined) =>
  rect != null && (rect.width <= 0 || rect.height <= 0);

const shouldWarn = (input: FeatureTourDiagnosticInput) =>
  input.kind === 'targetMeasureRetry' ||
  input.kind === 'targetMeasureFailed' ||
  input.issue != null ||
  hasInvalidSize(input.targetRect) ||
  hasInvalidSize(input.cutoutRect) ||
  hasInvalidSize(input.cardRect) ||
  input.outsideViewport === true ||
  input.clipped === true ||
  input.overlapsTarget === true ||
  input.scroll?.settled === false ||
  (input.mismatchDp != null && input.mismatchDp > 2);

export const recordFeatureTourDiagnostic = (input: FeatureTourDiagnosticInput) => {
  const detail: FeatureTourDiagnosticDetail = {
    tourKey: input.tourId,
    stepKey: getStepKey(input.tourId, input.stepId),
    attempt: input.attempt,
    measurementCycle: input.measurementCycle,
    measurementMethod: input.measurementMethod,
    coordinateSpace: input.coordinateSpace,
    targetKind: input.targetKind,
    issue: input.issue,
    exitReason: input.exitReason,
    placement: input.placement,
    ...rectDetail('target', input.targetRect),
    ...rectDetail('targetWindow', input.targetWindowRect),
    ...rectDetail('host', input.hostRect),
    ...rectDetail('cutout', input.cutoutRect),
    ...rectDetail('card', input.cardRect),
    windowWidth: input.windowMetrics?.width,
    windowHeight: input.windowMetrics?.height,
    screenWidth: input.windowMetrics?.screenWidth,
    screenHeight: input.windowMetrics?.screenHeight,
    pixelRatio: input.windowMetrics?.pixelRatio,
    fontScale: input.windowMetrics?.fontScale,
    insetTop: input.insets?.top,
    insetRight: input.insets?.right,
    insetBottom: input.insets?.bottom,
    insetLeft: input.insets?.left,
    scrollStartY: input.scroll?.startY,
    scrollRequestedY: input.scroll?.requestedY,
    scrollSettledY: input.scroll?.settledY,
    didScroll: input.scroll?.didScroll,
    scrollSettled: input.scroll?.settled,
    registrationGeneration: input.registrationGeneration,
    mismatchDp: input.mismatchDp,
    stable: input.stable,
    outsideViewport: input.outsideViewport,
    clipped: input.clipped,
    overlapsTarget: input.overlapsTarget,
  };

  return recordAllowlistedFeatureTourDiagnosticEvent({
    operation: featureTourDiagnosticOperations[input.kind],
    phase: featureTourDiagnosticPhases[input.kind],
    level: shouldWarn(input) ? 'warn' : 'info',
    detail,
  });
};
