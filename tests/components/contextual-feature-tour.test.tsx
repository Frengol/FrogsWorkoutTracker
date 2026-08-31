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

import { act, render, screen, waitFor } from '@testing-library/react-native';
import { Text, View } from 'react-native';

import { useContextualFeatureTour } from '@/src/modules/feature-tours/use-contextual-feature-tour';
import {
  FeatureTourProvider,
  FeatureTourTarget,
  type FeatureTourDefinition,
} from '@/src/shared/design/feature-tour';

const liveTour: FeatureTourDefinition = {
  id: 'live',
  steps: [
    {
      id: 'previous-set',
      targetId: 'live-previous-set',
      title: 'Reaproveite a série anterior.',
      body: 'Toque aqui para preencher a série atual.',
    },
  ],
};

const LiveTourStarter = ({ enabled = true }: { enabled?: boolean }) => {
  useContextualFeatureTour(liveTour, enabled);
  return null;
};

describe('contextual feature tour', () => {
  let measureInWindowSpy: jest.SpyInstance;

  beforeEach(() => {
    const viewPrototype = (View as unknown as {
      prototype: {
        measureInWindow: (onSuccess: (x: number, y: number, width: number, height: number) => void) => void;
      };
    }).prototype;
    measureInWindowSpy = jest.spyOn(viewPrototype, 'measureInWindow').mockImplementation(function (
      this: { props?: { testID?: string } },
      onSuccess: (x: number, y: number, width: number, height: number) => void,
    ) {
      if (this.props?.testID === 'feature-tour-host') {
        onSuccess(12, 36, 360, 800);
        return;
      }
      if (this.props?.testID === 'contextual-tour-target') {
        onSuccess(36, 156, 312, 100);
      }
    });
  });

  afterEach(() => {
    measureInWindowSpy.mockRestore();
  });

  it('starts the live tour after the first stable focused render', async () => {
    render(
      <FeatureTourProvider>
        <FeatureTourTarget id="live-previous-set" testID="contextual-tour-target">
          <Text>Anterior</Text>
        </FeatureTourTarget>
        <LiveTourStarter />
      </FeatureTourProvider>,
    );

    expect(screen.queryByText('Reaproveite a série anterior.')).toBeNull();
    await waitFor(() => expect(screen.getByText('Reaproveite a série anterior.')).toBeTruthy());
  });

  it('does not start while the contextual section is disabled', async () => {
    render(
      <FeatureTourProvider>
        <FeatureTourTarget id="live-previous-set" testID="contextual-tour-target">
          <Text>Anterior</Text>
        </FeatureTourTarget>
        <LiveTourStarter enabled={false} />
      </FeatureTourProvider>,
    );

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 180));
    });
    expect(screen.queryByText('Reaproveite a série anterior.')).toBeNull();
  });
});
