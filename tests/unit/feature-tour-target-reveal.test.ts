import {
  calculateFeatureTourTargetOffset,
  revealFeatureTourTargetInScrollView,
} from '@/src/modules/feature-tours/target-reveal';

describe('feature tour target reveal', () => {
  it('derives the scroll offset from the measured target instead of a content constant', () => {
    expect(calculateFeatureTourTargetOffset({
      currentOffset: 120,
      targetViewportY: 640,
      targetHeight: 80,
      viewportHeight: 800,
    })).toBe(616);

    expect(calculateFeatureTourTargetOffset({
      currentOffset: 120,
      targetViewportY: 640,
      targetHeight: 80,
      viewportHeight: 1000,
    })).toBe(580);
  });

  it('clamps targets near the start of the content without generating a negative offset', () => {
    expect(calculateFeatureTourTargetOffset({
      currentOffset: 0,
      targetViewportY: 24,
      targetHeight: 48,
      viewportHeight: 720,
    })).toBe(0);
  });

  it('scrolls back to a target that is above the current viewport', () => {
    expect(calculateFeatureTourTargetOffset({
      currentOffset: 680,
      targetViewportY: -520,
      targetHeight: 120,
      viewportHeight: 800,
    })).toBe(16);
  });

  it('normalizes invalid native measurements to a safe zero offset', () => {
    expect(calculateFeatureTourTargetOffset({
      currentOffset: Number.NaN,
      targetViewportY: Number.POSITIVE_INFINITY,
      targetHeight: -20,
      viewportHeight: 0,
    })).toBe(0);
  });

  it('measures the concrete target relative to its scroll viewport before scrolling', async () => {
    const scrollNode = { testID: 'native-scroll-node' };
    const scrollTo = jest.fn();
    const scrollView = {
      getNativeScrollRef: jest.fn(() => scrollNode),
      scrollTo,
    };
    const target = {
      measureLayout: jest.fn((ancestor, onSuccess) => {
        expect(ancestor).toBe(scrollNode);
        onSuccess(12, 640, 180, 80);
      }),
    };

    let currentOffset = 120;
    scrollTo.mockImplementation(({ y }: { y: number }) => {
      currentOffset = y;
    });

    const result = await revealFeatureTourTargetInScrollView({
      getCurrentOffset: () => currentOffset,
      scrollView: scrollView as never,
      target: target as never,
      viewportHeight: 800,
    });

    expect(target.measureLayout).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith({ animated: false, y: 496 });
    expect(result).toEqual({
      didScroll: true,
      requestedY: 496,
      settled: true,
      settledY: 496,
      startY: 120,
    });
  });
});
