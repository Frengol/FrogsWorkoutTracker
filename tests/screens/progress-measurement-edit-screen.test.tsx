jest.mock('@/src/modules/measurements/service', () => ({
  getBodyMeasurement: jest.fn(),
  saveBodyMeasurement: jest.fn(),
}));

import { router, useLocalSearchParams } from 'expo-router';
import { Keyboard, ScrollView } from 'react-native';

import ProgressMeasurementEditScreen from '@/app/progress/measurements/[measurementId]';
import { getBodyMeasurement, saveBodyMeasurement } from '@/src/modules/measurements/service';
import { act, fireEvent, renderScreen } from '@/tests/utils/render';

describe('ProgressMeasurementEditScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ measurementId: 'measurement-1' });
    (getBodyMeasurement as jest.Mock).mockReturnValue({
      id: 'measurement-1',
      recordedAt: '2026-03-27T12:00:00.000Z',
      weightKg: 82.5,
      chestCm: 101,
      waistCm: 81,
      hipsCm: 96,
      leftBicepsCm: 38.5,
      rightBicepsCm: 39,
      thighCm: 60,
      note: 'Pós treino',
    });
  });

  it('opens prefilled and lets the user pick a localized date', () => {
    const screen = renderScreen(<ProgressMeasurementEditScreen />);

    expect(screen.getByText('27/03/2026')).toBeTruthy();
    expect(screen.getByTestId('input-progress-measurement-weight').props.value).toBe('82.5');
    expect(screen.getByText('Bíceps Esq. (cm)')).toBeTruthy();
    expect(screen.getByText('Bíceps Dir. (cm)')).toBeTruthy();
    expect(screen.getByTestId('input-progress-measurement-left-biceps').props.value).toBe('38.5');
    expect(screen.getByTestId('input-progress-measurement-right-biceps').props.value).toBe('39');

    fireEvent.press(screen.getByTestId('input-progress-measurement-date'));
    act(() => {
      fireEvent.press(screen.getByTestId('modal-progress-measurement-edit-date-picker-day-2026-03-28'));
    });
    act(() => {
      fireEvent.press(screen.getByTestId('modal-progress-measurement-edit-date-picker-confirm'));
    });

    expect(screen.getByText('28/03/2026')).toBeTruthy();
  });

  it('saves changes and returns to the previous screen', () => {
    const screen = renderScreen(<ProgressMeasurementEditScreen />);

    fireEvent.changeText(screen.getByTestId('input-progress-measurement-weight'), '81,4');
    fireEvent.changeText(screen.getByTestId('input-progress-measurement-left-biceps'), '38,7');
    fireEvent.changeText(screen.getByTestId('input-progress-measurement-right-biceps'), '39,2');
    fireEvent.press(screen.getByTestId('btn-progress-save-measurement-edit'));

    expect(saveBodyMeasurement).toHaveBeenCalledWith(
      expect.objectContaining({
        recordedAt: '2026-03-27T12:00:00.000Z',
        weightKg: 81.4,
        leftBicepsCm: 38.7,
        rightBicepsCm: 39.2,
      }),
      'measurement-1',
    );
    expect(router.back).toHaveBeenCalled();
  });

  it('keeps lower measurement edit fields reachable with measured focus', () => {
    jest.useFakeTimers();
    const keyboardShowListeners: Array<(event: { endCoordinates?: { height?: number } }) => void> = [];
    const keyboardSpy = jest.spyOn(Keyboard, 'addListener').mockImplementation((eventName, listener) => {
      if (eventName === 'keyboardDidShow') {
        keyboardShowListeners.push(listener as (event: { endCoordinates?: { height?: number } }) => void);
      }

      return { remove: jest.fn() } as any;
    });
    const scrollToSpy = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(() => undefined);
    const scrollToEndSpy = jest.spyOn(ScrollView.prototype, 'scrollToEnd').mockImplementation(() => undefined);
    const screen = renderScreen(<ProgressMeasurementEditScreen />);
    const scrollView = screen.UNSAFE_getByType(ScrollView);

    act(() => {
      keyboardShowListeners.forEach((listener) => listener({ endCoordinates: { height: 280 } }));
      scrollView.props.onScroll({ nativeEvent: { contentOffset: { y: 360 } } });
    });
    fireEvent(screen.getByTestId('input-progress-measurement-note'), 'layout', {
      nativeEvent: { layout: { y: 1800, height: 96 } },
    });
    fireEvent(screen.getByTestId('input-progress-measurement-note'), 'focus');
    act(() => {
      jest.runOnlyPendingTimers();
    });

    expect(scrollToSpy).toHaveBeenCalledWith(expect.objectContaining({ animated: true, y: expect.any(Number) }));
    expect(scrollToEndSpy).not.toHaveBeenCalled();

    scrollToSpy.mockRestore();
    scrollToEndSpy.mockRestore();
    keyboardSpy.mockRestore();
    jest.useRealTimers();
  });

  it('shows an empty state when the measurement no longer exists and falls back to progress body', () => {
    (getBodyMeasurement as jest.Mock).mockReturnValue(null);
    (router.canGoBack as jest.Mock).mockReturnValue(false);

    const screen = renderScreen(<ProgressMeasurementEditScreen />);

    expect(screen.getByText('Medida não encontrada')).toBeTruthy();
    fireEvent.press(screen.getByTestId('btn-progress-measurement-edit-back'));

    expect(router.replace).toHaveBeenCalledWith({
      pathname: '/progress',
      params: { view: 'body' },
    });
  });
});
