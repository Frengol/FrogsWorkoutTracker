jest.mock('@/src/modules/feature-tours/service', () => ({
  disableFeatureTours: jest.fn(),
  markFeatureTourCompleted: jest.fn(),
  shouldPresentFeatureTour: jest.fn(() => true),
}));

jest.mock('react-native-svg', () => {
  const React = require('react');
  const { View } = require('react-native');
  const component = (name: string) => {
    const MockSvgComponent = ({ children, ...props }: any) =>
      React.createElement(View, { ...props, accessibilityLabel: name }, children);
    MockSvgComponent.displayName = `Mock${name}`;
    return MockSvgComponent;
  };

  return {
    __esModule: true,
    default: component('Svg'),
    Defs: component('Defs'),
    Mask: component('Mask'),
    Rect: component('Rect'),
  };
});

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { useEffect } from 'react';
import { AccessibilityInfo, BackHandler, Text, View } from 'react-native';

import {
  FeatureTourProvider,
  FeatureTourTarget,
  calculateTourCardMaxHeight,
  calculateTourCardPlacement,
  shouldStackTourFooter,
  useFeatureTour,
  type FeatureTourDefinition,
} from '@/src/shared/design/feature-tour';
import {
  disableFeatureTours,
  markFeatureTourCompleted,
} from '@/src/modules/feature-tours/service';

const definition: FeatureTourDefinition = {
  id: 'home',
  steps: [
    {
      id: 'next-action',
      targetId: 'home-next-action',
      title: 'Comece ou retome rapidamente.',
      body: 'Use Treino rápido para registrar na hora.',
    },
    {
      id: 'shortcut',
      targetId: 'home-next-action',
      title: 'Atalho para treinar.',
      body: 'Abra a escolha de treino.',
    },
  ],
};

const TourStarter = ({ tour = definition }: { tour?: FeatureTourDefinition }) => {
  const { startTour } = useFeatureTour();

  useEffect(() => {
    startTour(tour);
  }, [startTour, tour]);

  return null;
};

type RectTuple = [number, number, number, number];
type TestViewInstance = { props?: { testID?: string } };
type TestViewPrototype = {
  measureLayout: (
    this: TestViewInstance,
    relativeTo: TestViewInstance,
    onSuccess: (...rect: RectTuple) => void,
    onFail?: () => void,
  ) => void;
  measureInWindow: (
    this: TestViewInstance,
    onSuccess: (...rect: RectTuple) => void,
  ) => void;
};

const createTourNodeMocks = ({
  targetRects = [[24, 120, 312, 100]],
  layoutTargetRects = targetRects,
  hostWindowRect = [12, 36, 360, 800],
  previewRects = {
    'feature-tour-preview-target-rest-overlay': [88, 144, 248, 132] as RectTuple,
    'feature-tour-preview-target-previous': [36, 224, 92, 48] as RectTuple,
    'feature-tour-preview-target-set-row': [24, 216, 312, 48] as RectTuple,
    'feature-tour-preview-target-exercise-controls': [232, 168, 104, 36] as RectTuple,
  },
}: {
  targetRects?: RectTuple[];
  layoutTargetRects?: RectTuple[];
  hostWindowRect?: RectTuple;
  previewRects?: Record<string, RectTuple>;
} = {}) => {
  const toWindowRect = ([x, y, width, height]: RectTuple): RectTuple => [
    x + hostWindowRect[0],
    y + hostWindowRect[1],
    width,
    height,
  ];

  return {
    layoutRects: {
      'tour-test-target': layoutTargetRects,
      ...Object.fromEntries(
        Object.entries(previewRects).map(([testID, rect]) => [testID, [rect]]),
      ),
    } as Record<string, RectTuple[]>,
    windowRects: {
      'feature-tour-host': [hostWindowRect],
      'tour-test-target': targetRects.map(toWindowRect),
      ...Object.fromEntries(
        Object.entries(previewRects).map(([testID, rect]) => [testID, [toWindowRect(rect)]]),
      ),
    } as Record<string, RectTuple[]>,
  };
};

let activeLayoutRects: Record<string, RectTuple[]>;
let activeWindowRects: Record<string, RectTuple[]>;
let layoutMeasurementIndexes: Map<string, number>;
let windowMeasurementIndexes: Map<string, number>;
let measureLayoutSpy: jest.SpyInstance;
let measureInWindowSpy: jest.SpyInstance;

const activateNativeMocks = (nativeMocks: ReturnType<typeof createTourNodeMocks>) => {
  activeLayoutRects = nativeMocks.layoutRects;
  activeWindowRects = nativeMocks.windowRects;
  layoutMeasurementIndexes = new Map();
  windowMeasurementIndexes = new Map();
};

const measureLayoutCallsFor = (testID: string) =>
  measureLayoutSpy.mock.calls.filter((_, index) =>
    (measureLayoutSpy.mock.instances[index] as { props?: { testID?: string } })?.props?.testID === testID,
  );

const renderTour = (
  tour = definition,
  nativeMocks = createTourNodeMocks(),
) => {
  activateNativeMocks(nativeMocks);
  const result = render(
    <FeatureTourProvider>
      <FeatureTourTarget id="home-next-action" testID="tour-test-target">
        <View testID="underlying-target">
          <Text>Alvo real</Text>
        </View>
      </FeatureTourTarget>
      <TourStarter tour={tour} />
    </FeatureTourProvider>,
  );

  return { ...result, nativeMocks };
};

describe('feature tour spotlight', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    activateNativeMocks(createTourNodeMocks());
    const viewPrototype = (View as unknown as { prototype: TestViewPrototype }).prototype;
    measureLayoutSpy = jest.spyOn(viewPrototype, 'measureLayout').mockImplementation(function (
      this: TestViewInstance,
      relativeTo: TestViewInstance,
      onSuccess: (...rect: RectTuple) => void,
      onFail?: () => void,
    ) {
      const testID = this.props?.testID;
      const rects = testID ? activeLayoutRects[testID] : undefined;
      if (!testID || !rects || relativeTo?.props?.testID !== 'feature-tour-host') {
        onFail?.();
        return;
      }
      const index = layoutMeasurementIndexes.get(testID) ?? 0;
      layoutMeasurementIndexes.set(testID, index + 1);
      onSuccess(...rects[Math.min(index, rects.length - 1)]!);
    });
    measureInWindowSpy = jest.spyOn(viewPrototype, 'measureInWindow').mockImplementation(function (
      this: TestViewInstance,
      onSuccess: (...rect: RectTuple) => void,
    ) {
      const testID = this.props?.testID;
      const rects = testID ? activeWindowRects[testID] : undefined;
      if (testID && rects) {
        const index = windowMeasurementIndexes.get(testID) ?? 0;
        windowMeasurementIndexes.set(testID, index + 1);
        const rect = rects[Math.min(index, rects.length - 1)]!;
        onSuccess(...rect);
      }
    });
  });

  afterEach(() => {
    measureLayoutSpy.mockRestore();
    measureInWindowSpy.mockRestore();
  });

  it('places the tooltip inside safe bounds and away from the cutout', () => {
    expect(
      calculateTourCardPlacement({
        window: { width: 360, height: 720 },
        target: { x: 20, y: 80, width: 320, height: 120 },
        card: { width: 320, height: 230 },
        insets: { top: 24, right: 0, bottom: 24, left: 0 },
      }),
    ).toEqual(expect.objectContaining({ side: 'below', top: expect.any(Number) }));

    const placement = calculateTourCardPlacement({
      window: { width: 360, height: 720 },
      target: { x: 20, y: 560, width: 320, height: 100 },
      card: { width: 320, height: 230 },
      insets: { top: 24, right: 0, bottom: 24, left: 0 },
    });
    expect(placement.side).toBe('above');
    expect(placement.top).toBeGreaterThanOrEqual(40);
    expect(placement.top + placement.maxHeight).toBeLessThanOrEqual(542);
  });

  it('converts paired window measurements into the shared host coordinate space', async () => {
    const nativeMocks = createTourNodeMocks({
      targetRects: [
        [24, 120, 312, 100],
        [24, 120, 312, 100],
      ],
      layoutTargetRects: [
        [24, 526, 312, 100],
        [24, 526, 312, 100],
      ],
      hostWindowRect: [12, 36, 360, 800],
    });
    renderTour(definition, nativeMocks);

    await waitFor(() => expect(screen.getByTestId('feature-tour-cutout')).toHaveProp('y', 112));
    expect(screen.getByTestId('feature-tour-cutout')).toHaveProp('x', 16);
    expect(screen.getByTestId('feature-tour-cutout')).toHaveProp('width', 328);
    expect(screen.getByTestId('feature-tour-cutout')).toHaveProp('height', 116);

    expect(measureLayoutCallsFor('tour-test-target')).toHaveLength(0);
    expect(measureInWindowSpy).toHaveBeenCalledWith(expect.any(Function));
    expect(windowMeasurementIndexes.get('tour-test-target')).toBeGreaterThanOrEqual(2);
    expect(windowMeasurementIndexes.get('feature-tour-host')).toBeGreaterThanOrEqual(2);
    expect(screen.getByTestId('feature-tour-host')).toHaveProp('collapsable', false);
    expect(screen.queryByTestId('feature-tour-modal')).toBeNull();
    expect(screen.getByTestId('feature-tour-overlay')).toBeTruthy();
  });

  it('waits for two consecutive stable measurements before revealing a step', async () => {
    const nativeMocks = createTourNodeMocks({
      targetRects: [
        [24, 80, 312, 100],
        [24, 96, 312, 100],
        [24, 96.5, 312, 100],
      ],
    });
    renderTour(definition, nativeMocks);

    expect(screen.queryByText('Comece ou retome rapidamente.')).toBeNull();
    await waitFor(() => expect(screen.getByTestId('feature-tour-cutout')).toHaveProp('y', 88.5));
    expect(windowMeasurementIndexes.get('tour-test-target')).toBeGreaterThanOrEqual(3);
  });

  it('shows a second scrolled settings target instead of closing it as unavailable', async () => {
    const nativeMocks = createTourNodeMocks();
    nativeMocks.layoutRects['tour-settings-format'] = [[24, 526, 312, 100]];
    nativeMocks.layoutRects['tour-settings-alerts'] = [[24, 1214, 312, 120]];
    nativeMocks.windowRects['tour-settings-format'] = [
      [36, 156, 312, 100],
      [36, 156, 312, 100],
    ];
    nativeMocks.windowRects['tour-settings-alerts'] = [
      [36, 256, 312, 120],
      [36, 256, 312, 120],
    ];
    activateNativeMocks(nativeMocks);

    render(
      <FeatureTourProvider>
        <FeatureTourTarget id="settings-format" testID="tour-settings-format">
          <Text>Formato e descanso padrão</Text>
        </FeatureTourTarget>
        <FeatureTourTarget id="settings-alerts" testID="tour-settings-alerts">
          <Text>Descanso automático e alertas</Text>
        </FeatureTourTarget>
        <TourStarter tour={{
          id: 'settings',
          steps: [
            {
              id: 'settings-rest-format',
              targetId: 'settings-format',
              title: 'Personalize o contador.',
              body: 'Formato e descanso padrão.',
            },
            {
              id: 'settings-rest-alerts',
              targetId: 'settings-alerts',
              title: 'Gerencie os alertas.',
              body: 'Descanso automático e acessos.',
            },
          ],
        }} />
      </FeatureTourProvider>,
    );

    await waitFor(() => expect(screen.getByText('Personalize o contador.')).toBeTruthy());
    fireEvent.press(screen.getByLabelText('Dica seguinte'));
    await waitFor(() => expect(screen.getByText('Gerencie os alertas.')).toBeTruthy());
    expect(screen.getByTestId('feature-tour-cutout')).toHaveProp('y', 212);
    expect(markFeatureTourCompleted).not.toHaveBeenCalledWith('settings');
  });

  it('ignores a second advance while the next target is still being prepared', async () => {
    renderTour();
    await waitFor(() => expect(screen.getByText('1 de 2')).toBeTruthy());

    const next = screen.getByLabelText('Dica seguinte');
    act(() => {
      fireEvent.press(next);
      fireEvent.press(next);
    });

    await waitFor(() => expect(screen.getByText('2 de 2')).toBeTruthy());
    expect(markFeatureTourCompleted).not.toHaveBeenCalled();
  });

  it('remeasures an already visible target after its native layout changes', async () => {
    const nativeMocks = createTourNodeMocks({
      targetRects: [[24, 120, 312, 100]],
    });
    renderTour(definition, nativeMocks);

    await waitFor(() => expect(screen.getByTestId('feature-tour-cutout')).toHaveProp('y', 112));
    nativeMocks.windowRects['tour-test-target'] = [
      [36, 296, 312, 100],
      [36, 296, 312, 100],
    ];
    windowMeasurementIndexes.set('tour-test-target', 0);
    fireEvent(screen.getByTestId('tour-test-target', { includeHiddenElements: true }), 'layout', {
      nativeEvent: { layout: { x: 24, y: 260, width: 312, height: 100 } },
    });

    await waitFor(() => expect(screen.getByTestId('feature-tour-cutout')).toHaveProp('y', 252));
  });

  it('discards a delayed measurement from an obsolete layout run', async () => {
    let staleMeasurement: ((...rect: RectTuple) => void) | undefined;
    let targetCall = 0;
    measureInWindowSpy.mockImplementation(function (
      this: TestViewInstance,
      onSuccess: (...rect: RectTuple) => void,
    ) {
      if (this.props?.testID === 'feature-tour-host') {
        onSuccess(12, 36, 360, 800);
        return;
      }
      if (this.props?.testID !== 'tour-test-target') {
        return;
      }
      targetCall += 1;
      if (targetCall === 1) {
        staleMeasurement = onSuccess;
        return;
      }
      onSuccess(36, 296, 312, 100);
    });

    renderTour();
    await waitFor(() => expect(staleMeasurement).toBeDefined());
    fireEvent(screen.getByTestId('tour-test-target', { includeHiddenElements: true }), 'layout', {
      nativeEvent: { layout: { x: 24, y: 260, width: 312, height: 100 } },
    });
    await waitFor(() => expect(screen.getByTestId('feature-tour-cutout')).toHaveProp('y', 252));

    act(() => staleMeasurement?.(36, 108, 312, 100));
    expect(screen.getByTestId('feature-tour-cutout')).toHaveProp('y', 252);
  });

  it('closes an unmeasurable required step without completing its section', async () => {
    const onExit = jest.fn();
    render(
      <FeatureTourProvider>
        <TourStarter tour={{
          id: 'profile',
          onExit,
          steps: [{
            id: 'missing-history',
            targetId: 'target-that-does-not-exist',
            title: 'Consulte seu histórico.',
            body: 'Revise seus treinos.',
          }],
        }} />
      </FeatureTourProvider>,
    );

    await waitFor(() => expect(onExit).toHaveBeenCalledWith('closed'), { timeout: 2500 });
    expect(markFeatureTourCompleted).not.toHaveBeenCalled();
    expect(screen.queryByTestId('feature-tour-overlay')).toBeNull();
  });

  it('limits the tooltip to the safe viewport and stacks controls when space is constrained', () => {
    expect(calculateTourCardMaxHeight({
      windowHeight: 360,
      insets: { top: 24, right: 0, bottom: 20, left: 0 },
    })).toBe(284);
    expect(shouldStackTourFooter({ cardWidth: 288, fontScale: 1 })).toBe(true);
    expect(shouldStackTourFooter({ cardWidth: 358, fontScale: 1.6 })).toBe(true);
    expect(shouldStackTourFooter({ cardWidth: 358, fontScale: 1 })).toBe(false);
  });

  it('scrolls enlarged copy while keeping the checkbox and navigation outside the scroll area', async () => {
    renderTour({
      id: 'home',
      steps: [{
        id: 'large-copy',
        targetId: 'home-next-action',
        title: 'Uma explicação que continua legível com fontes ampliadas.',
        body: 'Este texto pode ocupar várias linhas sem empurrar os controles para fora da tela. '.repeat(8),
      }],
    });

    await waitFor(() => expect(screen.getByText(/Uma explicação/)).toBeTruthy());
    const copyScroll = screen.getByTestId('feature-tour-copy-scroll');

    expect(copyScroll).toHaveProp('showsVerticalScrollIndicator', true);
    expect(within(copyScroll).queryByLabelText('Não mostrar novamente')).toBeNull();
    expect(within(copyScroll).queryByLabelText('Concluir dicas')).toBeNull();
    expect(screen.getByRole('checkbox', { name: 'Não mostrar novamente' })).toBeTruthy();
    expect(screen.getByLabelText('Concluir dicas')).toBeTruthy();
  });

  it('announces the current explanation when TalkBack moves between steps', async () => {
    const announce = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => undefined);

    renderTour();

    await waitFor(() => expect(announce).toHaveBeenCalledWith(
      'Dica 1 de 2. Comece ou retome rapidamente. Use Treino rápido para registrar na hora.',
    ));
    fireEvent.press(screen.getByLabelText('Dica seguinte'));
    await waitFor(() => expect(announce).toHaveBeenCalledWith(
      'Dica 2 de 2. Atalho para treinar. Abra a escolha de treino.',
    ));

    announce.mockRestore();
  });

  it('shows a translucent navy mask, transparent outlined cutout and expected controls', async () => {
    renderTour();

    await waitFor(() => expect(screen.getByText('Comece ou retome rapidamente.')).toBeTruthy());
    expect(screen.getByTestId('feature-tour-mask')).toHaveProp('fill', '#071426');
    expect(screen.getByTestId('feature-tour-mask')).toHaveProp('fillOpacity', 0.86);
    expect(screen.getByTestId('feature-tour-cutout')).toHaveProp('fill', 'black');
    expect(screen.getByTestId('feature-tour-cutout-outline')).toHaveProp('stroke', '#2F7DFF');
    expect(screen.getByLabelText('Fechar dicas guiadas')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Não mostrar novamente' })).toBeTruthy();
    expect(screen.getByText('1 de 2')).toBeTruthy();
    expect(screen.getByLabelText('Dica seguinte')).toBeTruthy();
  });

  it('advances, goes back and completes only the current section', async () => {
    const onExit = jest.fn();
    renderTour({ ...definition, onExit });

    await waitFor(() => expect(screen.getByText('1 de 2')).toBeTruthy());
    fireEvent.press(screen.getByLabelText('Dica seguinte'));
    await waitFor(() => expect(screen.getByText('2 de 2')).toBeTruthy());
    expect(screen.getByText('Atalho para treinar.')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Dica anterior'));
    await waitFor(() => expect(screen.getByText('1 de 2')).toBeTruthy());
    fireEvent.press(screen.getByLabelText('Dica seguinte'));
    await waitFor(() => expect(screen.getByText('2 de 2')).toBeTruthy());
    fireEvent.press(screen.getByLabelText('Concluir dicas'));

    await waitFor(() => expect(markFeatureTourCompleted).toHaveBeenCalledWith('home'));
    expect(disableFeatureTours).not.toHaveBeenCalled();
    expect(onExit).toHaveBeenCalledWith('completed');
  });

  it('does not save a plain close, but commits the global opt-out when checked', async () => {
    const first = renderTour();
    await waitFor(() => expect(screen.getByText('1 de 2')).toBeTruthy());
    fireEvent.press(screen.getByLabelText('Fechar dicas guiadas'));
    expect(markFeatureTourCompleted).not.toHaveBeenCalled();
    expect(disableFeatureTours).not.toHaveBeenCalled();
    first.unmount();

    renderTour();
    await waitFor(() => expect(screen.getByText('1 de 2')).toBeTruthy());
    fireEvent.press(screen.getByRole('checkbox', { name: 'Não mostrar novamente' }));
    fireEvent.press(screen.getByLabelText('Fechar dicas guiadas'));
    await waitFor(() => expect(disableFeatureTours).toHaveBeenCalledTimes(1));
  });

  it('blocks lower accessibility and closes through the Android back handler', async () => {
    let hardwareBackPress: (() => boolean | null | undefined) | undefined;
    const remove = jest.fn();
    const backHandler = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((event, handler) => {
      if (event === 'hardwareBackPress') {
        hardwareBackPress = handler;
      }
      return { remove };
    });

    renderTour();
    await waitFor(() => expect(screen.getByTestId('feature-tour-overlay')).toBeTruthy());
    expect(screen.getByTestId('feature-tour-content', { includeHiddenElements: true })).toHaveProp(
      'importantForAccessibility',
      'no-hide-descendants',
    );
    expect(screen.getByTestId('feature-tour-overlay')).toHaveProp('accessibilityViewIsModal', true);
    expect(hardwareBackPress?.()).toBe(true);
    await waitFor(() => expect(screen.queryByTestId('feature-tour-overlay')).toBeNull());
    expect(markFeatureTourCompleted).not.toHaveBeenCalled();

    backHandler.mockRestore();
  });

  it('prepares off-screen targets and restores screen context through lifecycle callbacks', async () => {
    const onStart = jest.fn();
    const onExit = jest.fn();
    const ensureVisible = jest.fn();
    const nativeMocks = createTourNodeMocks();
    activateNativeMocks(nativeMocks);

    render(
      <FeatureTourProvider>
        <FeatureTourTarget
          ensureVisible={ensureVisible}
          id="off-screen-target"
          testID="tour-test-target">
          <Text>Alvo distante</Text>
        </FeatureTourTarget>
        <TourStarter
          tour={{
            id: 'profile',
            onStart,
            onExit,
            steps: [{
              id: 'history',
              targetId: 'off-screen-target',
              title: 'Consulte seu histórico.',
              body: 'Revise o treino salvo.',
            }],
          }}
        />
      </FeatureTourProvider>,
    );

    await waitFor(() => expect(ensureVisible).toHaveBeenCalledTimes(1));
    expect(ensureVisible).toHaveBeenCalledWith(
      expect.objectContaining({ props: expect.objectContaining({ testID: 'tour-test-target' }) }),
    );
    expect(onStart).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByLabelText('Fechar dicas guiadas')).toBeTruthy());
    fireEvent.press(screen.getByLabelText('Fechar dicas guiadas'));
    await waitFor(() => expect(onExit).toHaveBeenCalledWith('closed'));
  });

  it('renders the overlay demonstration as a non-interactive local preview', async () => {
    const nativeMocks = createTourNodeMocks();
    renderTour({
      id: 'live',
      restTimerDisplayFormat: 'minutes_seconds',
      steps: [
        {
          id: 'overlay-preview',
          preview: 'rest-overlay',
          title: 'Continue acompanhando fora do treino.',
          body: 'Arraste para reposicionar.',
        },
      ],
    }, nativeMocks);

    await waitFor(() => expect(screen.getByText('Prévia fora do treino')).toBeTruthy());
    await waitFor(() => expect(screen.getByTestId('feature-tour-cutout')).toHaveProp('x', 80));
    expect(screen.getByText('Descanso')).toBeTruthy();
    expect(screen.getByText('00:28')).toBeTruthy();
    expect(screen.getByText('↑')).toBeTruthy();
    expect(screen.getByText('X')).toBeTruthy();
    expect(screen.getByText('Demonstração somente visual')).toBeTruthy();
    expect(screen.getByTestId('preview-rest-overlay')).toHaveProp('pointerEvents', 'none');
    expect(screen.getByTestId('preview-rest-overlay-action-expand')).not.toHaveProp('onPress');
    expect(screen.getByTestId('preview-rest-overlay-action-close')).not.toHaveProp('onPress');
    expect(within(screen.getByTestId('preview-rest-overlay')).queryByText('Arraste para reposicionar')).toBeNull();
    expect(screen.getByTestId('preview-rest-overlay')).toHaveStyle({
      backgroundColor: '#101826',
      borderColor: '#1B2A3D',
      borderRadius: 20,
      borderWidth: 1,
      paddingHorizontal: 12,
      paddingVertical: 10,
    });
    expect(screen.getByTestId('preview-rest-overlay-timer')).toHaveStyle({
      color: '#F5F8FF',
      fontSize: 30,
      fontWeight: '700',
    });
    expect(screen.getByTestId('preview-rest-overlay-label')).toHaveStyle({
      color: '#B4C0D4',
      fontFamily: 'sans-serif',
      fontSize: 11,
    });
    expect(screen.getByTestId('preview-rest-overlay-action-expand')).toHaveStyle({
      backgroundColor: '#2F7DFF',
      borderRadius: 14,
      height: 38,
      width: 38,
    });
    expect(screen.getByTestId('preview-rest-overlay-action-close')).toHaveStyle({
      backgroundColor: '#D14FFF',
      borderRadius: 14,
      height: 38,
      width: 38,
    });
    expect(windowMeasurementIndexes.get('feature-tour-preview-target-rest-overlay')).toBeGreaterThanOrEqual(2);
  });

  it('formats the static overlay preview in seconds when that is the active preference', async () => {
    renderTour({
      id: 'live',
      restTimerDisplayFormat: 'seconds',
      steps: [{
        id: 'overlay-preview-seconds',
        preview: 'rest-overlay',
        title: 'Continue acompanhando fora do treino.',
        body: 'Demonstração visual.',
      }],
    });

    await waitFor(() => expect(screen.getByTestId('preview-rest-overlay-timer')).toHaveTextContent('28s'));
  });

  it('uses a read-only set table without changing the underlying content', async () => {
    renderTour({
      id: 'live',
      steps: [
        {
          id: 'set-preview',
          preview: 'set-table',
          previewTarget: 'previous',
          title: 'Reaproveite a série anterior.',
          body: 'Toque em Anterior.',
        },
      ],
    });

    await waitFor(() => expect(screen.getByText('Exemplo somente leitura')).toBeTruthy());
    await waitFor(() => expect(screen.getByTestId('feature-tour-cutout').props.x).toBeGreaterThan(20));
    expect(screen.getByText('Anterior')).toBeTruthy();
    expect(screen.getByText('Kg')).toBeTruthy();
    expect(screen.getByText('Reps')).toBeTruthy();
    expect(screen.getByText('✓')).toBeTruthy();
    expect(screen.getByTestId('preview-live-set-table')).toHaveProp('pointerEvents', 'none');
  });
});
