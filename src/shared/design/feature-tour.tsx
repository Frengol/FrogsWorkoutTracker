import { Ionicons } from '@expo/vector-icons';
import {
  createContext,
  type PropsWithChildren,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AccessibilityInfo,
  Animated,
  BackHandler,
  Dimensions,
  type LayoutChangeEvent,
  Pressable,
  ScrollView,
  type StyleProp,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, Mask, Rect } from 'react-native-svg';

import type { FeatureTourId } from '@/src/modules/feature-tours/state';
import type { FeatureTourRevealResult } from '@/src/modules/feature-tours/target-reveal';
import { formatRestTimerCountdown } from '@/src/modules/workouts/rest-timer-display';
import type { RestTimerDisplayFormat } from '@/src/shared/types/domain';
import {
  recordFeatureTourDiagnostic,
  type FeatureTourDiagnosticInput,
} from '@/src/modules/feature-tours/diagnostics';

import { colors, radii, shadows, spacing, typography } from './tokens';
import { useAppDialog } from './app-dialog';

type TourRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type Insets = {
  top: number;
  right: number;
  bottom: number;
  left: number;
};

export type FeatureTourExitReason = 'closed' | 'completed';
export type FeatureTourPreview = 'rest-overlay' | 'set-table';
export type FeatureTourPreviewTarget = 'previous' | 'set-row' | 'exercise-controls' | 'overlay';
type FeatureTourPreparationResult = void | FeatureTourRevealResult;
export type FeatureTourEnsureVisible = (
  target: View | null,
) => FeatureTourPreparationResult | Promise<FeatureTourPreparationResult>;

export type FeatureTourStep = {
  id: string;
  title: string;
  body: string;
  targetId?: string;
  preview?: FeatureTourPreview;
  previewTarget?: FeatureTourPreviewTarget;
  cutoutPadding?: number;
  ensureVisible?: () => FeatureTourPreparationResult | Promise<FeatureTourPreparationResult>;
};

export type FeatureTourDefinition = {
  id: FeatureTourId;
  steps: FeatureTourStep[];
  /** The live-tour preview mirrors the user's selected timer format. */
  restTimerDisplayFormat?: RestTimerDisplayFormat;
  onStart?: () => void | Promise<void>;
  onExit?: (reason: FeatureTourExitReason) => void | Promise<void>;
};

type TargetEntry = {
  ensureVisible?: () => FeatureTourPreparationResult | Promise<FeatureTourPreparationResult>;
  getNode: () => View | null;
};

type RegisteredTarget = TargetEntry & {
  generation: number;
};

type MeasuredTourTarget = {
  hostWindowRect: TourRect;
  rect: TourRect;
  targetWindowRect: TourRect;
};

const getCurrentRegisteredTarget = (
  registry: Map<string, RegisteredTarget[]>,
  id: string | undefined,
) => id ? registry.get(id)?.at(-1) : undefined;

type FeatureTourContextValue = {
  registerTarget: (id: string, target: TargetEntry) => () => void;
  notifyTargetLayout: (id: string) => void;
  startTour: (definition: FeatureTourDefinition) => boolean;
  isProviderAvailable: boolean;
  isTourVisible: boolean;
};

const FeatureTourContext = createContext<FeatureTourContextValue | null>(null);
const noopFeatureTour: FeatureTourContextValue = {
  registerTarget: () => () => undefined,
  notifyTargetLayout: () => undefined,
  startTour: () => false,
  isProviderAvailable: false,
  isTourVisible: false,
};

const getFeatureTourPersistence = () => {
  // Keep the database-backed persistence out of isolated screen/test bundles until a tour starts.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('@/src/modules/feature-tours/service') as typeof import('@/src/modules/feature-tours/service');
};

const CUTOUT_MARGIN = 8;
const SCREEN_MARGIN = 16;
const TOOLTIP_GAP = 18;
const DEFAULT_CARD_HEIGHT = 252;
const STACKED_FOOTER_MAX_WIDTH = 320;
const STACKED_FOOTER_FONT_SCALE = 1.3;
const TARGET_MEASUREMENT_ATTEMPTS = 8;
const TARGET_MEASUREMENT_TIMEOUT_MS = 150;
const TARGET_MEASUREMENT_RETRY_MS = 32;
const TARGET_MEASUREMENT_DEADLINE_MS = 1500;
const TARGET_STABILITY_TOLERANCE = 1;

const PREVIEW_TARGET_IDS: Record<FeatureTourPreviewTarget, string> = {
  previous: '__feature-tour-preview-previous',
  'set-row': '__feature-tour-preview-set-row',
  'exercise-controls': '__feature-tour-preview-exercise-controls',
  overlay: '__feature-tour-preview-overlay',
};

const clamp = (value: number, minimum: number, maximum: number) =>
  Math.min(Math.max(value, minimum), Math.max(minimum, maximum));

export const calculateTourCardPlacement = ({
  window,
  target,
  card,
  insets,
}: {
  window: { width: number; height: number };
  target: TourRect;
  card: { width: number; height: number };
  insets: Insets;
}) => {
  const minimumTop = insets.top + SCREEN_MARGIN;
  const maximumBottom = window.height - insets.bottom - SCREEN_MARGIN;
  const belowTop = target.y + target.height + TOOLTIP_GAP;
  const aboveBottom = target.y - TOOLTIP_GAP;
  const availableBelow = Math.max(0, maximumBottom - belowTop);
  const availableAbove = Math.max(0, aboveBottom - minimumTop);
  const side = availableBelow >= card.height + TOOLTIP_GAP || availableBelow >= availableAbove
    ? 'below'
    : 'above';
  const availableHeight = side === 'below' ? availableBelow : availableAbove;
  const maxHeight = Math.max(1, Math.min(card.height, availableHeight));
  const preferredTop = side === 'below' ? belowTop : aboveBottom - maxHeight;

  return {
    side,
    top: clamp(preferredTop, minimumTop, maximumBottom - maxHeight),
    left: clamp(
      target.x + target.width / 2 - card.width / 2,
      insets.left + SCREEN_MARGIN,
      window.width - insets.right - SCREEN_MARGIN - card.width,
    ),
    maxHeight,
  } as const;
};

export const calculateTourCardMaxHeight = ({
  windowHeight,
  insets,
}: {
  windowHeight: number;
  insets: Insets;
}) => Math.max(
  1,
  windowHeight - insets.top - insets.bottom - SCREEN_MARGIN * 2,
);

export const shouldStackTourFooter = ({
  cardWidth,
  fontScale,
}: {
  cardWidth: number;
  fontScale: number;
}) => cardWidth <= STACKED_FOOTER_MAX_WIDTH || fontScale >= STACKED_FOOTER_FONT_SCALE;

const expandRect = (rect: TourRect, padding: number, width: number, height: number): TourRect => {
  const left = clamp(rect.x - padding, 0, width);
  const top = clamp(rect.y - padding, 0, height);
  const right = clamp(rect.x + rect.width + padding, left, width);
  const bottom = clamp(rect.y + rect.height + padding, top, height);
  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  };
};

const tourRectsOverlap = (first: TourRect, second: TourRect) =>
  first.x < second.x + second.width &&
  first.x + first.width > second.x &&
  first.y < second.y + second.height &&
  first.y + first.height > second.y;

const isValidTourRect = (rect: TourRect) =>
  [rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) &&
  rect.width > 0 &&
  rect.height > 0;

const areTourRectsStable = (first: TourRect, second: TourRect) =>
  Math.abs(first.x - second.x) <= TARGET_STABILITY_TOLERANCE &&
  Math.abs(first.y - second.y) <= TARGET_STABILITY_TOLERANCE &&
  Math.abs(first.width - second.width) <= TARGET_STABILITY_TOLERANCE &&
  Math.abs(first.height - second.height) <= TARGET_STABILITY_TOLERANCE;

const getTourRectMismatch = (first: TourRect, second: TourRect) => Math.max(
  Math.abs(first.x - second.x),
  Math.abs(first.y - second.y),
  Math.abs(first.width - second.width),
  Math.abs(first.height - second.height),
);

const isFeatureTourRevealResult = (
  value: FeatureTourPreparationResult,
): value is FeatureTourRevealResult => Boolean(
  value && typeof value === 'object' && 'settledY' in value,
);

const waitForMeasurementRetry = (deadline: number, attemptsRemaining: number) => {
  const remaining = Math.max(0, deadline - Date.now());
  const distributedDelay = attemptsRemaining > 0 ? remaining / attemptsRemaining : remaining;
  return new Promise<void>((resolve) => setTimeout(
    resolve,
    Math.min(200, Math.max(TARGET_MEASUREMENT_RETRY_MS, distributedDelay)),
  ));
};

const measureViewInWindow = (
  node: View,
  timeoutMs: number,
) => new Promise<TourRect | null>((resolve) => {
  let settled = false;
  const finish = (rect: TourRect | null) => {
    if (settled) {
      return;
    }
    settled = true;
    clearTimeout(timeout);
    resolve(rect && isValidTourRect(rect) ? rect : null);
  };
  const timeout = setTimeout(() => finish(null), timeoutMs);

  try {
    node.measureInWindow((x, y, width, height) => finish({ x, y, width, height }));
  } catch {
    finish(null);
  }
});

export const measureTargetInTourHost = async (
  node: View,
  host: View,
  timeoutMs: number,
): Promise<MeasuredTourTarget | null> => {
  const [targetWindowRect, hostWindowRect] = await Promise.all([
    measureViewInWindow(node, timeoutMs),
    measureViewInWindow(host, timeoutMs),
  ]);
  if (!targetWindowRect || !hostWindowRect) {
    return null;
  }

  const rect = {
    x: targetWindowRect.x - hostWindowRect.x,
    y: targetWindowRect.y - hostWindowRect.y,
    width: targetWindowRect.width,
    height: targetWindowRect.height,
  };
  if (!isValidTourRect(rect)) {
    return null;
  }

  return { hostWindowRect, rect, targetWindowRect };
};

const getPreviewTargetId = (step: FeatureTourStep) => {
  if (!step.preview) {
    return undefined;
  }
  if (step.preview === 'rest-overlay') {
    return PREVIEW_TARGET_IDS.overlay;
  }
  return PREVIEW_TARGET_IDS[step.previewTarget ?? 'set-row'];
};

const getTourDiagnosticEnvironment = (
  window: { width: number; height: number; fontScale: number; scale: number },
  insets: Insets,
  hostRect?: TourRect,
): Pick<FeatureTourDiagnosticInput, 'hostRect' | 'windowMetrics' | 'insets'> => {
  const screen = Dimensions.get('screen');
  return {
    hostRect,
    windowMetrics: {
      width: window.width,
      height: window.height,
      screenWidth: screen.width,
      screenHeight: screen.height,
      pixelRatio: window.scale,
      fontScale: window.fontScale,
    },
    insets,
  };
};

const getHostInsets = (
  window: { width: number; height: number },
  insets: Insets,
  hostWindowRect: TourRect,
): Insets => {
  const safeLeft = clamp(insets.left - hostWindowRect.x, 0, hostWindowRect.width);
  const safeTop = clamp(insets.top - hostWindowRect.y, 0, hostWindowRect.height);
  const safeRightEdge = clamp(
    window.width - insets.right - hostWindowRect.x,
    safeLeft,
    hostWindowRect.width,
  );
  const safeBottomEdge = clamp(
    window.height - insets.bottom - hostWindowRect.y,
    safeTop,
    hostWindowRect.height,
  );
  return {
    left: safeLeft,
    top: safeTop,
    right: hostWindowRect.width - safeRightEdge,
    bottom: hostWindowRect.height - safeBottomEdge,
  };
};

const isOutsideViewport = (
  rect: TourRect,
  window: { width: number; height: number },
) => rect.x + rect.width <= 0 || rect.y + rect.height <= 0 || rect.x >= window.width || rect.y >= window.height;

const isClippedByViewport = (
  rect: TourRect,
  window: { width: number; height: number },
) => rect.x < 0 || rect.y < 0 || rect.x + rect.width > window.width || rect.y + rect.height > window.height;

const RestOverlayPreview = ({ format }: { format: RestTimerDisplayFormat }) => (
  <View pointerEvents="none" style={styles.restOverlayCard} testID="preview-rest-overlay">
    <View style={styles.restOverlayContent}>
      <Text style={styles.restOverlayLabel} testID="preview-rest-overlay-label">Descanso</Text>
      <Text style={styles.restOverlayTimer} testID="preview-rest-overlay-timer">
        {formatRestTimerCountdown(28, format)}
      </Text>
    </View>
    <View style={styles.restOverlayActions}>
      <View style={[styles.restOverlayAction, styles.restOverlayExpandAction]} testID="preview-rest-overlay-action-expand">
        <Text style={styles.restOverlayActionText}>↑</Text>
      </View>
      <View style={[styles.restOverlayAction, styles.restOverlayCloseAction]} testID="preview-rest-overlay-action-close">
        <Text style={[styles.restOverlayActionText, styles.restOverlayCloseActionText]}>X</Text>
      </View>
    </View>
  </View>
);

const PreviewScreen = ({
  preview,
  restTimerDisplayFormat = 'seconds',
}: {
  preview: FeatureTourPreview;
  restTimerDisplayFormat?: RestTimerDisplayFormat;
}) => {
  const insets = useSafeAreaInsets();

  if (preview === 'rest-overlay') {
    return (
      <View style={styles.previewScreen} testID="feature-tour-preview-screen">
        <Text style={styles.previewEyebrow}>Prévia fora do treino</Text>
        <FeatureTourTarget
          id={PREVIEW_TARGET_IDS.overlay}
          style={[styles.restOverlayPreview, {
            right: Math.max(spacing.lg, insets.right + spacing.lg),
            top: insets.top + 72,
          }]}
          testID="feature-tour-preview-target-rest-overlay">
          <RestOverlayPreview format={restTimerDisplayFormat} />
        </FeatureTourTarget>
        <Text style={styles.readOnlyHint}>Demonstração somente visual</Text>
      </View>
    );
  }

  return (
    <View style={styles.previewScreen} testID="feature-tour-preview-screen">
      <Text style={styles.previewEyebrow}>Exemplo somente leitura</Text>
      <View pointerEvents="none" style={styles.setTablePreview} testID="preview-live-set-table">
        <View style={styles.setTableHeader}>
          <Text style={styles.setTableExercise}>Supino com halteres</Text>
          <FeatureTourTarget
            id={PREVIEW_TARGET_IDS['exercise-controls']}
            style={styles.setTableHeaderActions}
            testID="feature-tour-preview-target-exercise-controls">
            <Ionicons color={colors.textMuted} name="swap-horizontal-outline" size={18} />
            <Ionicons color={colors.textMuted} name="reorder-three-outline" size={18} />
          </FeatureTourTarget>
        </View>
        <FeatureTourTarget
          id={PREVIEW_TARGET_IDS['set-row']}
          style={styles.setTableRow}
          testID="feature-tour-preview-target-set-row">
          <FeatureTourTarget
            id={PREVIEW_TARGET_IDS.previous}
            style={styles.previousTarget}
            testID="feature-tour-preview-target-previous">
            <Text style={[styles.setTableCell, styles.previousCell]}>Anterior</Text>
          </FeatureTourTarget>
          <Text style={styles.setTableCell}>Kg</Text>
          <Text style={styles.setTableCell}>Reps</Text>
          <Text style={styles.setTableCheck}>✓</Text>
        </FeatureTourTarget>
      </View>
      <Text style={styles.readOnlyHint}>Nenhum valor será salvo no treino</Text>
    </View>
  );
};

export const FeatureTourTarget = ({
  id,
  children,
  style,
  testID,
  ensureVisible,
}: PropsWithChildren<{
  id: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  ensureVisible?: FeatureTourEnsureVisible;
}>) => {
  const context = useContext(FeatureTourContext);
  const registerTarget = context?.registerTarget;
  const notifyTargetLayout = context?.notifyTargetLayout;
  const viewRef = useRef<View | null>(null);
  const ensureVisibleRef = useRef(ensureVisible);
  ensureVisibleRef.current = ensureVisible;

  const handleLayout = useCallback((_event: LayoutChangeEvent) => {
    notifyTargetLayout?.(id);
  }, [id, notifyTargetLayout]);

  useEffect(() => {
    if (!registerTarget) {
      return undefined;
    }

    return registerTarget(id, {
      ensureVisible: () => ensureVisibleRef.current?.(viewRef.current),
      getNode: () => viewRef.current,
    });
  }, [id, registerTarget]);

  return (
    <View collapsable={false} onLayout={handleLayout} ref={viewRef} style={style} testID={testID}>
      {children}
    </View>
  );
};

const TourOverlay = ({
  definition,
  stepIndex,
  target,
  targetWindowRect,
  hostWindowRect,
  reduceTransparency,
  reduceMotion,
  checked,
  onCheckedChange,
  onBack,
  onNext,
  onClose,
}: {
  definition: FeatureTourDefinition;
  stepIndex: number;
  target: TourRect | null;
  targetWindowRect: TourRect | null;
  hostWindowRect: TourRect | null;
  reduceTransparency: boolean;
  reduceMotion: boolean;
  checked: boolean;
  onCheckedChange: () => void;
  onBack: () => void;
  onNext: () => void;
  onClose: () => void;
}) => {
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [cardHeight, setCardHeight] = useState<number | null>(null);
  const fade = useRef(new Animated.Value(0)).current;
  const closingRef = useRef(false);
  const announcedStepRef = useRef<string | null>(null);
  const step = definition.steps[stepIndex];
  const viewport = useMemo(
    () => hostWindowRect
      ? { width: hostWindowRect.width, height: hostWindowRect.height }
      : { width: window.width, height: window.height },
    [hostWindowRect, window.height, window.width],
  );
  const hostInsets = useMemo(
    () => hostWindowRect ? getHostInsets(window, insets, hostWindowRect) : insets,
    [hostWindowRect, insets, window],
  );
  const cardWidth = Math.min(390, viewport.width - (hostInsets.left + hostInsets.right + SCREEN_MARGIN * 2));
  const maximumCardHeight = calculateTourCardMaxHeight({
    windowHeight: viewport.height,
    insets: hostInsets,
  });
  const effectiveCardHeight = Math.min(cardHeight ?? DEFAULT_CARD_HEIGHT, maximumCardHeight);
  const stackFooter = shouldStackTourFooter({ cardWidth, fontScale: window.fontScale });
  const isLast = stepIndex === definition.steps.length - 1;
  const placement = target
      ? calculateTourCardPlacement({
        window: viewport,
        target: expandRect(
          target,
          step.cutoutPadding ?? CUTOUT_MARGIN,
          viewport.width,
          viewport.height,
        ),
        card: { width: cardWidth, height: effectiveCardHeight },
        insets: hostInsets,
      })
    : null;
  const cutout = target
    ? expandRect(
        target,
        step.cutoutPadding ?? CUTOUT_MARGIN,
        viewport.width,
        viewport.height,
      )
    : null;
  const diagnosticEnvironment = useMemo(
    () => getTourDiagnosticEnvironment(window, insets, hostWindowRect ?? undefined),
    [hostWindowRect, insets, window],
  );

  useLayoutEffect(() => {
    setCardHeight(null);
    fade.setValue(0);
  }, [fade, step.id]);

  useEffect(() => {
    closingRef.current = false;
    if (!target || cardHeight == null) {
      fade.setValue(0);
      return;
    }
    if (reduceMotion) {
      fade.setValue(1);
      return;
    }

    fade.setValue(0);
    const animation = Animated.timing(fade, {
      duration: 160,
      toValue: 1,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [cardHeight, fade, reduceMotion, step.id, target]);

  const finishAfterFade = useCallback((callback: () => void) => {
    if (closingRef.current) {
      return;
    }
    closingRef.current = true;
    if (reduceMotion) {
      callback();
      return;
    }

    Animated.timing(fade, {
      duration: 120,
      toValue: 0,
      useNativeDriver: true,
    }).start(() => callback());
  }, [fade, reduceMotion]);

  const requestClose = useCallback(() => finishAfterFade(onClose), [finishAfterFade, onClose]);
  const requestNext = useCallback(() => {
    if (isLast) {
      finishAfterFade(onNext);
      return;
    }
    onNext();
  }, [finishAfterFade, isLast, onNext]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      requestClose();
      return true;
    });
    return () => subscription.remove();
  }, [requestClose]);

  useEffect(() => {
    if (!target) {
      return;
    }
    const announcementKey = `${definition.id}:${stepIndex}:${step.id}`;
    recordFeatureTourDiagnostic({
      kind: 'stepShown',
      tourId: definition.id,
      stepId: step.id,
      targetKind: step.preview ? 'preview' : 'registered',
      targetRect: target,
      targetWindowRect: targetWindowRect ?? undefined,
      outsideViewport: isOutsideViewport(target, viewport),
      ...diagnosticEnvironment,
    });
    if (announcedStepRef.current !== announcementKey) {
      announcedStepRef.current = announcementKey;
      AccessibilityInfo.announceForAccessibility(
        `Dica ${stepIndex + 1} de ${definition.steps.length}. ${step.title} ${step.body}`,
      );
    }
  }, [
    definition.id,
    definition.steps.length,
    diagnosticEnvironment,
    step.body,
    step.id,
    step.preview,
    step.title,
    stepIndex,
    target,
    targetWindowRect,
    viewport,
    window,
  ]);

  useEffect(() => {
    if (!target || !cutout) {
      return;
    }

    const padding = step.cutoutPadding ?? CUTOUT_MARGIN;
    const clipped = target.x - padding < 0 ||
      target.y - padding < 0 ||
      target.x + target.width + padding > viewport.width ||
      target.y + target.height + padding > viewport.height;
    recordFeatureTourDiagnostic({
      kind: 'cutoutCalculated',
      tourId: definition.id,
      stepId: step.id,
      targetKind: step.preview ? 'preview' : 'registered',
      targetRect: target,
      targetWindowRect: targetWindowRect ?? undefined,
      cutoutRect: cutout,
      outsideViewport: isOutsideViewport(target, viewport),
      clipped,
      mismatchDp: 0,
      ...diagnosticEnvironment,
    });
  }, [
    cutout,
    definition.id,
    diagnosticEnvironment,
    step.cutoutPadding,
    step.id,
    step.preview,
    target,
    targetWindowRect,
    viewport,
    window,
  ]);

  return (
    <Animated.View
      accessibilityViewIsModal
      onAccessibilityEscape={requestClose}
      pointerEvents="auto"
      style={[styles.overlayRoot, { opacity: fade }]}
      testID="feature-tour-overlay">
      {step.preview ? (
        <PreviewScreen
          preview={step.preview}
          restTimerDisplayFormat={definition.restTimerDisplayFormat}
        />
      ) : null}

      {cutout && placement ? (
        <>
        <Svg height="100%" pointerEvents="none" style={StyleSheet.absoluteFill} width="100%">
          <Defs>
            <Mask id="feature-tour-spotlight-mask" maskUnits="userSpaceOnUse">
              <Rect fill="white" height="100%" width="100%" x="0" y="0" />
              <Rect
                fill="black"
                height={cutout.height}
                rx={radii.md}
                testID="feature-tour-cutout"
                width={cutout.width}
                x={cutout.x}
                y={cutout.y}
              />
            </Mask>
          </Defs>
          <Rect
            fill="#071426"
            fillOpacity={reduceTransparency ? 0.96 : 0.86}
            height="100%"
            mask="url(#feature-tour-spotlight-mask)"
            testID="feature-tour-mask"
            width="100%"
          />
          <Rect
            fill="transparent"
            height={cutout.height}
            rx={radii.md}
            stroke={colors.primary}
            strokeWidth={2}
            testID="feature-tour-cutout-outline"
            width={cutout.width}
            x={cutout.x}
            y={cutout.y}
          />
        </Svg>

        <Pressable
          accessibilityHint={checked
            ? 'Fecha as dicas e desativa todos os tours guiados.'
            : 'Fecha esta dica sem marcar a seção como concluída.'}
          accessibilityLabel="Fechar dicas guiadas"
          accessibilityRole="button"
          hitSlop={12}
          onPress={requestClose}
          style={[styles.closeButton, { top: hostInsets.top + spacing.md, right: hostInsets.right + spacing.lg }]}
          testID="btn-feature-tour-close">
          <Ionicons color={colors.text} name="close" size={24} />
        </Pressable>

        <View
          onLayout={(event) => {
            const measuredHeight = event.nativeEvent.layout.height || DEFAULT_CARD_HEIGHT;
            setCardHeight((current) => current != null && Math.abs(current - measuredHeight) <= 1
              ? current
              : measuredHeight);
            const cardRect = {
              x: placement.left,
              y: placement.top,
              width: cardWidth,
              height: Math.min(measuredHeight, placement.maxHeight),
            };
            recordFeatureTourDiagnostic({
              kind: 'cardPlaced',
              tourId: definition.id,
              stepId: step.id,
              targetKind: step.preview ? 'preview' : 'registered',
              targetRect: target ?? undefined,
              cutoutRect: cutout,
              cardRect,
              placement: placement.side,
              overlapsTarget: tourRectsOverlap(cardRect, cutout),
              ...diagnosticEnvironment,
            });
          }}
          style={[
            styles.tooltipCard,
            {
              left: placement.left,
              maxHeight: Math.min(maximumCardHeight, placement.maxHeight),
              top: placement.top,
              width: cardWidth,
            },
          ]}
          testID="card-feature-tour-copy">
          <Text style={styles.stepCounter}>{stepIndex + 1} de {definition.steps.length}</Text>
          <ScrollView
            bounces={false}
            contentContainerStyle={styles.tooltipCopyContent}
            nestedScrollEnabled
            showsVerticalScrollIndicator
            style={styles.tooltipCopyScroll}
            testID="feature-tour-copy-scroll">
            <Text accessibilityRole="header" style={styles.tooltipTitle}>{step.title}</Text>
            <Text style={styles.tooltipBody}>{step.body}</Text>
          </ScrollView>

          <View style={[styles.tooltipFooter, stackFooter ? styles.tooltipFooterStacked : null]}>
            <Pressable
              accessibilityHint="Desativa todos os tours guiados quando esta seção for fechada ou concluída."
              accessibilityLabel="Não mostrar novamente"
              accessibilityRole="checkbox"
              accessibilityState={{ checked }}
              hitSlop={8}
              onPress={onCheckedChange}
              style={[styles.checkboxRow, stackFooter ? styles.checkboxRowStacked : null]}
              testID="checkbox-feature-tour-disable">
              <View style={[styles.checkbox, checked ? styles.checkboxChecked : null]}>
                {checked ? <Ionicons color="#FFFFFF" name="checkmark" size={14} /> : null}
              </View>
              <Text maxFontSizeMultiplier={1.8} style={styles.checkboxLabel}>
                Não mostrar novamente
              </Text>
            </Pressable>

            <View style={[styles.navigationActions, stackFooter ? styles.navigationActionsStacked : null]}>
              {stepIndex > 0 ? (
                <Pressable
                  accessibilityLabel="Dica anterior"
                  accessibilityRole="button"
                  onPress={onBack}
                  style={styles.navigationButton}
                  testID="btn-feature-tour-back">
                  <Ionicons color={colors.text} name="arrow-back" size={21} />
                </Pressable>
              ) : null}
              <Pressable
                accessibilityLabel={isLast ? 'Concluir dicas' : 'Dica seguinte'}
                accessibilityRole="button"
                onPress={requestNext}
                style={[styles.navigationButton, styles.navigationButtonPrimary]}
                testID="btn-feature-tour-next">
                <Ionicons color="#FFFFFF" name={isLast ? 'checkmark' : 'arrow-forward'} size={21} />
              </Pressable>
            </View>
          </View>
        </View>
        </>
      ) : null}
    </Animated.View>
  );
};

export const FeatureTourProvider = ({ children }: PropsWithChildren) => {
  const { isOpen: isAppDialogOpen } = useAppDialog();
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const hostRef = useRef<View | null>(null);
  const targetsRef = useRef(new Map<string, RegisteredTarget[]>());
  const targetGenerationRef = useRef(0);
  const activeTargetIdRef = useRef<string | null>(null);
  const activeDefinitionRef = useRef<FeatureTourDefinition | null>(null);
  const definitionPreparationRef = useRef<Promise<void>>(Promise.resolve());
  const pendingDefinitionRef = useRef<FeatureTourDefinition | null>(null);
  const measurementRunRef = useRef(0);
  const stepTransitionRef = useRef(false);
  const [activeDefinition, setActiveDefinition] = useState<FeatureTourDefinition | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [resolvedTarget, setResolvedTarget] = useState<{
    generation: number;
    hostWindowRect: TourRect;
    scroll?: FeatureTourRevealResult;
    stepKey: string;
    rect: TourRect;
    targetWindowRect: TourRect;
  } | null>(null);
  const [layoutRevision, setLayoutRevision] = useState(0);
  const [disableChecked, setDisableChecked] = useState(false);
  const [reduceTransparency, setReduceTransparency] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let mounted = true;
    const transparencyPreference = AccessibilityInfo.isReduceTransparencyEnabled?.();
    transparencyPreference?.then((enabled) => {
      if (mounted) {
        setReduceTransparency(enabled);
      }
    }).catch(() => undefined);
    const motionPreference = AccessibilityInfo.isReduceMotionEnabled?.();
    motionPreference?.then((enabled) => {
      if (mounted) {
        setReduceMotion(enabled);
      }
    }).catch(() => undefined);

    const transparencySubscription = AccessibilityInfo.addEventListener?.(
      'reduceTransparencyChanged',
      setReduceTransparency,
    );
    const motionSubscription = AccessibilityInfo.addEventListener?.(
      'reduceMotionChanged',
      setReduceMotion,
    );

    return () => {
      mounted = false;
      transparencySubscription?.remove();
      motionSubscription?.remove();
    };
  }, []);

  const registerTarget = useCallback((id: string, entry: TargetEntry) => {
    const registered: RegisteredTarget = {
      ...entry,
      generation: targetGenerationRef.current + 1,
    };
    targetGenerationRef.current = registered.generation;
    const entries = targetsRef.current.get(id) ?? [];
    targetsRef.current.set(id, [...entries, registered]);
    if (activeTargetIdRef.current === id) {
      measurementRunRef.current += 1;
      setLayoutRevision((current) => current + 1);
    }
    return () => {
      const currentEntries = targetsRef.current.get(id) ?? [];
      const remaining = currentEntries.filter((candidate) => candidate !== registered);
      if (remaining.length === 0) {
        targetsRef.current.delete(id);
      } else {
        targetsRef.current.set(id, remaining);
      }
      if (activeTargetIdRef.current === id) {
        measurementRunRef.current += 1;
        setLayoutRevision((current) => current + 1);
      }
    };
  }, []);

  const notifyTargetLayout = useCallback((id: string) => {
    if (activeTargetIdRef.current === id) {
      measurementRunRef.current += 1;
      setLayoutRevision((current) => current + 1);
    }
  }, []);

  const activateTour = useCallback((definition: FeatureTourDefinition) => {
    activeDefinitionRef.current = definition;
    definitionPreparationRef.current = Promise.resolve(definition.onStart?.()).then(
      () => undefined,
      () => undefined,
    );
    setDisableChecked(false);
    setStepIndex(0);
    setResolvedTarget(null);
    stepTransitionRef.current = true;
    setActiveDefinition(definition);
  }, []);

  const startTour = useCallback((definition: FeatureTourDefinition) => {
    if (
      activeDefinitionRef.current ||
      definition.steps.length === 0 ||
      !getFeatureTourPersistence().shouldPresentFeatureTour(definition.id)
    ) {
      return false;
    }

    if (isAppDialogOpen) {
      pendingDefinitionRef.current = definition;
      return false;
    }

    activateTour(definition);
    return true;
  }, [activateTour, isAppDialogOpen]);

  useEffect(() => {
    const pending = pendingDefinitionRef.current;
    if (isAppDialogOpen || activeDefinitionRef.current || !pending) {
      return;
    }

    pendingDefinitionRef.current = null;
    if (getFeatureTourPersistence().shouldPresentFeatureTour(pending.id)) {
      activateTour(pending);
    }
  }, [activateTour, isAppDialogOpen]);

  const activeStep = activeDefinition?.steps[stepIndex] ?? null;
  const activeStepKey = activeDefinition && activeStep
    ? `${activeDefinition.id}:${stepIndex}:${activeStep.id}`
    : null;
  activeTargetIdRef.current = activeStep?.targetId ?? (activeStep ? getPreviewTargetId(activeStep) ?? null : null);
  const diagnosticEnvironment = useMemo(
    () => getTourDiagnosticEnvironment(window, insets),
    [insets, window],
  );

  const recordActiveStepExit = useCallback((
    exitReason: NonNullable<FeatureTourDiagnosticInput['exitReason']>,
  ) => {
    const definition = activeDefinitionRef.current;
    const step = definition?.steps[stepIndex];
    if (!definition || !step) {
      return;
    }
    recordFeatureTourDiagnostic({
      kind: 'stepExited',
      tourId: definition.id,
      stepId: step.id,
      targetKind: step.preview ? 'preview' : 'registered',
      exitReason,
      ...diagnosticEnvironment,
    });
  }, [diagnosticEnvironment, stepIndex]);

  const resetVisibleTour = useCallback(() => {
    measurementRunRef.current += 1;
    setActiveDefinition(null);
    activeDefinitionRef.current = null;
    definitionPreparationRef.current = Promise.resolve();
    setResolvedTarget(null);
    setStepIndex(0);
    setDisableChecked(false);
    stepTransitionRef.current = false;
  }, []);

  const finish = useCallback((reason: FeatureTourExitReason) => {
    const definition = activeDefinitionRef.current;
    if (!definition) {
      return;
    }

    recordActiveStepExit(disableChecked ? 'disabled' : reason);
    if (disableChecked) {
      getFeatureTourPersistence().disableFeatureTours();
    } else if (reason === 'completed') {
      getFeatureTourPersistence().markFeatureTourCompleted(definition.id);
    }

    resetVisibleTour();
    Promise.resolve(definition.onExit?.(reason)).catch(() => undefined);
  }, [disableChecked, recordActiveStepExit, resetVisibleTour]);

  const abortUnmeasurableTour = useCallback(() => {
    const definition = activeDefinitionRef.current;
    if (!definition) {
      return;
    }
    recordActiveStepExit('target_unavailable');
    resetVisibleTour();
    Promise.resolve(definition.onExit?.('closed')).catch(() => undefined);
  }, [recordActiveStepExit, resetVisibleTour]);

  useEffect(() => {
    if (!activeStep || !activeStepKey) {
      return;
    }

    const runToken = measurementRunRef.current + 1;
    measurementRunRef.current = runToken;
    setResolvedTarget(null);

    const isCurrentRun = () => measurementRunRef.current === runToken;
    const deadline = Date.now() + TARGET_MEASUREMENT_DEADLINE_MS;
    const waitForPreparation = (
      work: FeatureTourPreparationResult | Promise<FeatureTourPreparationResult>,
    ) => new Promise<{
      completed: boolean;
      result?: FeatureTourPreparationResult;
    }>((resolve) => {
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
          resolve({ completed: false });
          return;
        }
        let settled = false;
        const finishPreparation = (
          completed: boolean,
          result?: FeatureTourPreparationResult,
        ) => {
          if (settled) {
            return;
          }
          settled = true;
          clearTimeout(timeout);
          resolve({ completed, result });
        };
        const timeout = setTimeout(() => finishPreparation(false), remaining);
        Promise.resolve(work).then(
          (result) => finishPreparation(true, result),
          () => finishPreparation(false),
        );
      });

    const measure = async () => {
      const definitionPrepared = await waitForPreparation(definitionPreparationRef.current);
      if (!isCurrentRun()) {
        return;
      }
      if (!definitionPrepared.completed) {
        recordFeatureTourDiagnostic({
          kind: 'targetMeasureFailed',
          tourId: activeDefinition!.id,
          stepId: activeStep.id,
          measurementCycle: runToken,
          targetKind: activeStep.preview ? 'preview' : 'registered',
          issue: Date.now() >= deadline ? 'timeout' : 'measurement_failed',
          ...diagnosticEnvironment,
        });
        abortUnmeasurableTour();
        return;
      }
      const stepPrepared = await waitForPreparation(activeStep.ensureVisible?.());
      if (!isCurrentRun()) {
        return;
      }
      if (!stepPrepared.completed) {
        recordFeatureTourDiagnostic({
          kind: 'targetMeasureFailed',
          tourId: activeDefinition!.id,
          stepId: activeStep.id,
          measurementCycle: runToken,
          targetKind: activeStep.preview ? 'preview' : 'registered',
          issue: Date.now() >= deadline ? 'timeout' : 'measurement_failed',
          ...diagnosticEnvironment,
        });
        abortUnmeasurableTour();
        return;
      }

      const targetId = activeStep.targetId ?? getPreviewTargetId(activeStep);
      let preparedGeneration: number | null = null;
      let previousMeasurement: MeasuredTourTarget | null = null;
      let lastScroll = isFeatureTourRevealResult(stepPrepared.result)
        ? stepPrepared.result
        : undefined;
      let lastIssue: NonNullable<FeatureTourDiagnosticInput['issue']> = 'target_missing';

      for (let attempt = 0; attempt < TARGET_MEASUREMENT_ATTEMPTS; attempt += 1) {
        if (!isCurrentRun()) {
          return;
        }
        if (Date.now() >= deadline) {
          lastIssue = 'timeout';
          break;
        }

        const targetEntry = getCurrentRegisteredTarget(targetsRef.current, targetId);
        const host = hostRef.current;

        if (targetEntry && targetEntry.generation !== preparedGeneration) {
          const targetPrepared = await waitForPreparation(targetEntry.ensureVisible?.());
          if (!isCurrentRun()) {
            return;
          }
          if (!targetPrepared.completed) {
            lastIssue = Date.now() >= deadline ? 'timeout' : 'measurement_failed';
            break;
          }
          const currentEntry = getCurrentRegisteredTarget(targetsRef.current, targetId);
          if (!currentEntry || currentEntry.generation !== targetEntry.generation) {
            lastIssue = 'registration_replaced';
            previousMeasurement = null;
            continue;
          }
          preparedGeneration = targetEntry.generation;
          if (isFeatureTourRevealResult(targetPrepared.result)) {
            lastScroll = targetPrepared.result;
            if (!lastScroll.settled) {
              lastIssue = 'scroll_unsettled';
            }
          }
          recordFeatureTourDiagnostic({
            kind: 'targetPrepared',
            tourId: activeDefinition!.id,
            stepId: activeStep.id,
            attempt: attempt + 1,
            measurementCycle: runToken,
            measurementMethod: 'measure_in_window_pair',
            coordinateSpace: 'tour_host',
            targetKind: activeStep.preview ? 'preview' : 'registered',
            issue: lastScroll && !lastScroll.settled ? 'scroll_unsettled' : undefined,
            registrationGeneration: targetEntry.generation,
            scroll: lastScroll,
            ...diagnosticEnvironment,
          });
        }

        const currentEntry = getCurrentRegisteredTarget(targetsRef.current, targetId);
        const node = currentEntry?.getNode() ?? null;
        const remaining = deadline - Date.now();
        const measured = node && host
          ? await measureTargetInTourHost(
              node,
              host,
              Math.min(TARGET_MEASUREMENT_TIMEOUT_MS, Math.max(1, remaining)),
            )
          : null;

        if (!isCurrentRun()) {
          return;
        }
        const entryAfterMeasurement = getCurrentRegisteredTarget(targetsRef.current, targetId);
        if (
          currentEntry &&
          (!entryAfterMeasurement ||
            entryAfterMeasurement.generation !== currentEntry.generation ||
            entryAfterMeasurement.getNode() !== node)
        ) {
          lastIssue = 'registration_replaced';
          previousMeasurement = null;
          continue;
        }
        const hostViewport = measured
          ? { width: measured.hostWindowRect.width, height: measured.hostWindowRect.height }
          : { width: window.width, height: window.height };
        if (
          measured &&
          previousMeasurement &&
          areTourRectsStable(previousMeasurement.rect, measured.rect) &&
          areTourRectsStable(previousMeasurement.hostWindowRect, measured.hostWindowRect) &&
          !isClippedByViewport(measured.rect, hostViewport)
        ) {
          const measuredEnvironment = getTourDiagnosticEnvironment(window, insets, measured.hostWindowRect);
          recordFeatureTourDiagnostic({
            kind: 'targetMeasured',
            tourId: activeDefinition!.id,
            stepId: activeStep.id,
            attempt: attempt + 1,
            measurementCycle: runToken,
            measurementMethod: 'measure_in_window_pair',
            coordinateSpace: 'tour_host',
            targetKind: activeStep.preview ? 'preview' : 'registered',
            targetRect: measured.rect,
            targetWindowRect: measured.targetWindowRect,
            registrationGeneration: currentEntry?.generation,
            scroll: lastScroll,
            stable: true,
            outsideViewport: isOutsideViewport(measured.rect, hostViewport),
            ...measuredEnvironment,
          });
          stepTransitionRef.current = false;
          setResolvedTarget({
            generation: currentEntry?.generation ?? 0,
            hostWindowRect: measured.hostWindowRect,
            rect: measured.rect,
            scroll: lastScroll,
            stepKey: activeStepKey,
            targetWindowRect: measured.targetWindowRect,
          });

          requestAnimationFrame(() => {
            const verificationEntry = getCurrentRegisteredTarget(targetsRef.current, targetId);
            const verificationHost = hostRef.current;
            const verificationNode = verificationEntry?.getNode() ?? null;
            if (
              !isCurrentRun() ||
              !verificationHost ||
              !verificationNode ||
              verificationEntry?.generation !== currentEntry?.generation
            ) {
              return;
            }
            measureTargetInTourHost(
              verificationNode,
              verificationHost,
              TARGET_MEASUREMENT_TIMEOUT_MS,
            ).then((verified) => {
              if (!isCurrentRun() || !verified) {
                return;
              }
              const mismatchDp = getTourRectMismatch(measured.rect, verified.rect);
              if (mismatchDp > 2) {
                recordFeatureTourDiagnostic({
                  kind: 'targetMeasureRetry',
                  tourId: activeDefinition!.id,
                  stepId: activeStep.id,
                  measurementCycle: runToken,
                  measurementMethod: 'measure_in_window_pair',
                  coordinateSpace: 'tour_host',
                  targetKind: activeStep.preview ? 'preview' : 'registered',
                  issue: 'unstable',
                  mismatchDp,
                  targetRect: verified.rect,
                  targetWindowRect: verified.targetWindowRect,
                  registrationGeneration: verificationEntry?.generation,
                  scroll: lastScroll,
                  ...getTourDiagnosticEnvironment(window, insets, verified.hostWindowRect),
                });
                measurementRunRef.current += 1;
                setLayoutRevision((current) => current + 1);
              }
            }).catch(() => undefined);
          });
          return;
        }
        lastIssue = measured
          ? isClippedByViewport(measured.rect, hostViewport)
            ? 'outside_viewport'
            : 'unstable'
          : currentEntry && node && host
            ? 'measurement_failed'
            : 'target_missing';
        recordFeatureTourDiagnostic({
          kind: 'targetMeasureRetry',
          tourId: activeDefinition!.id,
          stepId: activeStep.id,
          attempt: attempt + 1,
          measurementCycle: runToken,
          measurementMethod: 'measure_in_window_pair',
          coordinateSpace: 'tour_host',
          targetKind: activeStep.preview ? 'preview' : 'registered',
          issue: lastIssue,
          targetRect: measured?.rect ?? previousMeasurement?.rect,
          targetWindowRect: measured?.targetWindowRect ?? previousMeasurement?.targetWindowRect,
          registrationGeneration: currentEntry?.generation,
          scroll: lastScroll,
          stable: false,
          outsideViewport: measured ? isOutsideViewport(measured.rect, hostViewport) : undefined,
          ...getTourDiagnosticEnvironment(window, insets, measured?.hostWindowRect),
        });
        previousMeasurement = measured;

        if (attempt < TARGET_MEASUREMENT_ATTEMPTS - 1 && Date.now() < deadline) {
          await waitForMeasurementRetry(
            deadline,
            TARGET_MEASUREMENT_ATTEMPTS - attempt - 1,
          );
        }
      }

      if (isCurrentRun()) {
        recordFeatureTourDiagnostic({
          kind: 'targetMeasureFailed',
          tourId: activeDefinition!.id,
          stepId: activeStep.id,
          attempt: TARGET_MEASUREMENT_ATTEMPTS,
          measurementCycle: runToken,
          measurementMethod: 'measure_in_window_pair',
          coordinateSpace: 'tour_host',
          targetKind: activeStep.preview ? 'preview' : 'registered',
          issue: Date.now() >= deadline ? 'timeout' : lastIssue,
          targetRect: previousMeasurement?.rect,
          targetWindowRect: previousMeasurement?.targetWindowRect,
          registrationGeneration: preparedGeneration ?? undefined,
          scroll: lastScroll,
          stable: false,
          ...getTourDiagnosticEnvironment(window, insets, previousMeasurement?.hostWindowRect),
        });
        abortUnmeasurableTour();
      }
    };

    const startTimeout = setTimeout(() => {
      measure().catch(() => {
        if (isCurrentRun()) {
          recordFeatureTourDiagnostic({
            kind: 'targetMeasureFailed',
            tourId: activeDefinition!.id,
            stepId: activeStep.id,
            measurementCycle: runToken,
            measurementMethod: 'measure_in_window_pair',
            coordinateSpace: 'tour_host',
            targetKind: activeStep.preview ? 'preview' : 'registered',
            issue: 'measurement_failed',
            ...diagnosticEnvironment,
          });
          abortUnmeasurableTour();
        }
      });
    }, 0);
    return () => {
      if (measurementRunRef.current === runToken) {
        measurementRunRef.current += 1;
      }
      clearTimeout(startTimeout);
    };
  }, [
    abortUnmeasurableTour,
    activeStep,
    activeStepKey,
    activeDefinition,
    diagnosticEnvironment,
    insets,
    layoutRevision,
    window,
  ]);

  const goBack = useCallback(() => {
    if (stepTransitionRef.current) {
      return;
    }
    stepTransitionRef.current = true;
    recordActiveStepExit('back');
    setStepIndex((current) => Math.max(0, current - 1));
  }, [recordActiveStepExit]);

  const goNext = useCallback(() => {
    if (!activeDefinition || stepTransitionRef.current) {
      return;
    }

    stepTransitionRef.current = true;
    if (stepIndex >= activeDefinition.steps.length - 1) {
      finish('completed');
      return;
    }
    recordActiveStepExit('next');
    setStepIndex((current) => current + 1);
  }, [activeDefinition, finish, recordActiveStepExit, stepIndex]);

  const value = useMemo<FeatureTourContextValue>(() => ({
    registerTarget,
    notifyTargetLayout,
    startTour,
    isProviderAvailable: true,
    isTourVisible: activeDefinition != null,
  }), [activeDefinition, notifyTargetLayout, registerTarget, startTour]);

  const currentResolvedTarget = activeStepKey && resolvedTarget?.stepKey === activeStepKey
    ? resolvedTarget
    : null;

  return (
    <FeatureTourContext.Provider value={value}>
      <View
        collapsable={false}
        onLayout={() => {
          measurementRunRef.current += 1;
          setLayoutRevision((current) => current + 1);
        }}
        ref={hostRef}
        style={styles.providerHost}
        testID="feature-tour-host">
        <View
          accessibilityElementsHidden={activeDefinition != null}
          importantForAccessibility={activeDefinition ? 'no-hide-descendants' : 'auto'}
          style={styles.providerContent}
          testID="feature-tour-content">
          {children}
        </View>
        {activeDefinition ? (
          <TourOverlay
            checked={disableChecked}
            definition={activeDefinition}
            hostWindowRect={currentResolvedTarget?.hostWindowRect ?? null}
            onBack={goBack}
            onCheckedChange={() => setDisableChecked((current) => !current)}
            onClose={() => finish('closed')}
            onNext={goNext}
            reduceMotion={reduceMotion}
            reduceTransparency={reduceTransparency}
            stepIndex={stepIndex}
            target={currentResolvedTarget?.rect ?? null}
            targetWindowRect={currentResolvedTarget?.targetWindowRect ?? null}
          />
        ) : null}
      </View>
    </FeatureTourContext.Provider>
  );
};

export const useFeatureTour = () => useContext(FeatureTourContext) ?? noopFeatureTour;

export const FeatureTourTargetGroup = ({
  id,
  children,
  style,
}: {
  id: string;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) => <FeatureTourTarget id={id} style={style}>{children}</FeatureTourTarget>;

const styles = StyleSheet.create({
  providerHost: {
    flex: 1,
  },
  providerContent: {
    flex: 1,
  },
  overlayRoot: {
    ...StyleSheet.absoluteFillObject,
    elevation: 1000,
    zIndex: 1000,
  },
  closeButton: {
    position: 'absolute',
    zIndex: 4,
    width: 44,
    height: 44,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(10, 23, 42, 0.92)',
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  tooltipCard: {
    position: 'absolute',
    zIndex: 3,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: '#0C1726',
    padding: spacing.lg,
    gap: spacing.sm,
    ...shadows.card,
  },
  stepCounter: {
    flexShrink: 0,
    fontFamily: typography.bodySemi,
    color: colors.accent,
    fontSize: 12,
    letterSpacing: 0.6,
  },
  tooltipTitle: {
    fontFamily: typography.heading,
    color: colors.text,
    fontSize: 19,
    lineHeight: 25,
  },
  tooltipBody: {
    fontFamily: typography.body,
    color: colors.textMuted,
    fontSize: 14,
    lineHeight: 21,
  },
  tooltipCopyScroll: {
    flexShrink: 1,
    minHeight: 0,
  },
  tooltipCopyContent: {
    gap: spacing.sm,
    paddingBottom: spacing.xs,
  },
  tooltipFooter: {
    flexShrink: 0,
    marginTop: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  tooltipFooterStacked: {
    alignItems: 'stretch',
    flexDirection: 'column',
    gap: spacing.sm,
  },
  checkboxRow: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  checkboxRowStacked: {
    flex: 0,
    width: '100%',
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.input,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  checkboxLabel: {
    flexShrink: 1,
    fontFamily: typography.bodySemi,
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 16,
  },
  navigationActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  navigationActionsStacked: {
    alignSelf: 'flex-end',
  },
  navigationButton: {
    width: 44,
    height: 44,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceElevated,
  },
  navigationButtonPrimary: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  previewScreen: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    backgroundColor: '#0A1019',
    paddingTop: 54,
    paddingHorizontal: spacing.xl,
  },
  previewEyebrow: {
    alignSelf: 'flex-start',
    color: colors.textMuted,
    fontFamily: typography.bodySemi,
    fontSize: 13,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  restOverlayPreview: {
    position: 'absolute',
  },
  restOverlayCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#1B2A3D',
    backgroundColor: '#101826',
    paddingHorizontal: 12,
    paddingVertical: 10,
    ...shadows.card,
    elevation: 10,
  },
  restOverlayContent: {
    flexShrink: 1,
  },
  restOverlayLabel: {
    color: '#B4C0D4',
    fontFamily: 'sans-serif',
    fontSize: 11,
    fontWeight: '400',
  },
  restOverlayTimer: {
    color: '#F5F8FF',
    fontFamily: 'sans-serif',
    fontSize: 30,
    fontWeight: '700',
  },
  restOverlayActions: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    marginLeft: 8,
  },
  restOverlayAction: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 38,
    height: 38,
    borderRadius: 14,
  },
  restOverlayExpandAction: {
    backgroundColor: '#2F7DFF',
  },
  restOverlayCloseAction: {
    backgroundColor: '#D14FFF',
  },
  restOverlayActionText: {
    color: '#FFFFFF',
    fontFamily: 'sans-serif',
    fontSize: 19,
    fontWeight: '700',
    textAlign: 'center',
  },
  restOverlayCloseActionText: {
    fontSize: 15,
  },
  readOnlyHint: {
    position: 'absolute',
    bottom: 56,
    color: colors.textTertiary,
    fontFamily: typography.body,
    fontSize: 13,
  },
  setTablePreview: {
    position: 'absolute',
    left: spacing.xl,
    right: spacing.xl,
    top: '24%',
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceElevated,
    padding: spacing.md,
    gap: spacing.md,
  },
  setTableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  setTableExercise: {
    color: colors.text,
    fontFamily: typography.heading,
    fontSize: 15,
  },
  setTableHeaderActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  setTableRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  setTableCell: {
    flex: 1,
    height: 42,
    borderRadius: radii.sm,
    backgroundColor: colors.input,
    color: colors.textMuted,
    fontFamily: typography.bodySemi,
    fontSize: 13,
    lineHeight: 42,
    textAlign: 'center',
  },
  previousCell: {
    width: '100%',
  },
  previousTarget: {
    flex: 1.25,
  },
  setTableCheck: {
    width: 42,
    height: 42,
    borderRadius: radii.sm,
    backgroundColor: colors.primary,
    color: '#FFFFFF',
    fontFamily: typography.bodyStrong,
    fontSize: 18,
    lineHeight: 42,
    textAlign: 'center',
  },
});
