import type { ScrollView, View } from 'react-native';

const TARGET_VIEWPORT_POSITION = 0.18;
const MINIMUM_TARGET_TOP = 24;

const finiteNonNegative = (value: number) =>
  Number.isFinite(value) ? Math.max(0, value) : 0;

const finiteValue = (value: number) => Number.isFinite(value) ? value : 0;

const SCROLL_SETTLE_TOLERANCE = 1;
const SCROLL_SETTLE_TIMEOUT_MS = 400;
const SCROLL_STABLE_FRAMES = 2;

export type FeatureTourRevealResult = {
  startY: number;
  requestedY: number;
  settledY: number;
  didScroll: boolean;
  settled: boolean;
};

const nextFrame = () => new Promise<void>((resolve) => {
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => resolve());
    return;
  }
  setTimeout(resolve, 16);
});

const waitForStableScrollOffset = async (
  getCurrentOffset: () => number,
  timeoutMs = SCROLL_SETTLE_TIMEOUT_MS,
) => {
  const deadline = Date.now() + timeoutMs;
  let previous = finiteNonNegative(getCurrentOffset());
  let stableFrames = 0;

  while (Date.now() < deadline) {
    await nextFrame();
    const current = finiteNonNegative(getCurrentOffset());
    if (Math.abs(current - previous) <= SCROLL_SETTLE_TOLERANCE) {
      stableFrames += 1;
      if (stableFrames >= SCROLL_STABLE_FRAMES) {
        return { settled: true, settledY: current };
      }
    } else {
      stableFrames = 0;
    }
    previous = current;
  }

  return { settled: false, settledY: finiteNonNegative(getCurrentOffset()) };
};

export const calculateFeatureTourTargetOffset = ({
  currentOffset,
  targetViewportY,
  targetHeight,
  viewportHeight,
}: {
  currentOffset: number;
  targetViewportY: number;
  targetHeight: number;
  viewportHeight: number;
}) => {
  const safeCurrentOffset = finiteNonNegative(currentOffset);
  const safeTargetViewportY = finiteValue(targetViewportY);
  const safeTargetHeight = finiteNonNegative(targetHeight);
  const safeViewportHeight = finiteNonNegative(viewportHeight);

  if (safeViewportHeight === 0) {
    return 0;
  }

  const preferredTop = Math.max(
    MINIMUM_TARGET_TOP,
    safeViewportHeight * TARGET_VIEWPORT_POSITION,
  );
  const maximumTargetTop = Math.max(
    MINIMUM_TARGET_TOP,
    safeViewportHeight - safeTargetHeight - MINIMUM_TARGET_TOP,
  );
  const targetTop = Math.min(preferredTop, maximumTargetTop);

  return Math.max(
    0,
    safeCurrentOffset + safeTargetViewportY - targetTop,
  );
};

export const revealFeatureTourTargetInScrollView = ({
  getCurrentOffset,
  scrollView,
  target,
  viewportHeight,
}: {
  getCurrentOffset: () => number;
  scrollView: ScrollView | null;
  target: View | null;
  viewportHeight: number;
}) => new Promise<FeatureTourRevealResult>((resolve) => {
  const startY = finiteNonNegative(getCurrentOffset());
  const scrollNode = scrollView?.getNativeScrollRef();
  if (!target || !scrollView || !scrollNode || typeof target.measureLayout !== 'function') {
    resolve({ didScroll: false, requestedY: startY, settled: false, settledY: startY, startY });
    return;
  }

  try {
    target.measureLayout(
      scrollNode,
      (_x, y, _width, height) => {
        const currentOffset = finiteNonNegative(getCurrentOffset());
        const nextOffset = calculateFeatureTourTargetOffset({
          currentOffset,
          targetViewportY: y - currentOffset,
          targetHeight: height,
          viewportHeight,
        });
        scrollView.scrollTo({ y: nextOffset, animated: false });
        waitForStableScrollOffset(getCurrentOffset).then(({ settled, settledY }) => {
          resolve({
            didScroll: Math.abs(nextOffset - startY) > SCROLL_SETTLE_TOLERANCE,
            requestedY: nextOffset,
            settled,
            settledY,
            startY,
          });
        });
      },
      () => resolve({ didScroll: false, requestedY: startY, settled: false, settledY: startY, startY }),
    );
  } catch {
    resolve({ didScroll: false, requestedY: startY, settled: false, settledY: startY, startY });
  }
});
