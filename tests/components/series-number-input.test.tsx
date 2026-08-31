import React from 'react';
import { StyleSheet } from 'react-native';

import { SeriesNumberInput } from '@/src/modules/workouts/series-number-input';
import { MeasuredFocusProvider } from '@/src/shared/design/measured-focus';
import { colors } from '@/src/shared/design/tokens';
import { clearDiagnosticLogs, getDiagnosticEvents } from '@/src/shared/diagnostics/service';
import type { MeasuredFocusController } from '@/src/shared/utils/keyboard';
import { act, fireEvent, renderScreen } from '@/tests/utils/render';

describe('SeriesNumberInput', () => {
  const originalDiagnosticsFlag = process.env.EXPO_PUBLIC_FROGS_DIAGNOSTICS;

  beforeEach(() => {
    jest.useFakeTimers();
    clearDiagnosticLogs();
    delete process.env.EXPO_PUBLIC_FROGS_DIAGNOSTICS;
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  afterAll(() => {
    if (originalDiagnosticsFlag === undefined) {
      delete process.env.EXPO_PUBLIC_FROGS_DIAGNOSTICS;
      return;
    }

    process.env.EXPO_PUBLIC_FROGS_DIAGNOSTICS = originalDiagnosticsFlag;
  });

  it('shows a real dash while empty and does not focus during a vertical drag', () => {
    process.env.EXPO_PUBLIC_FROGS_DIAGNOSTICS = '1';
    const onFocus = jest.fn();

    const screen = renderScreen(
      <SeriesNumberInput
        accessibilityLabel="Kg da série 2"
        onFocus={onFocus}
        placeholder="-"
        testID="input-series-weight"
        value=""
      />,
    );

    fireEvent(screen.getByTestId('input-series-weight'), 'touchStart', { nativeEvent: { pageY: 100 } });
    fireEvent(screen.getByTestId('input-series-weight'), 'touchMove', { nativeEvent: { pageY: 128 } });
    act(() => {
      jest.runOnlyPendingTimers();
    });

    expect(screen.getByText('-')).toBeTruthy();
    expect(onFocus).not.toHaveBeenCalled();
    expect(getDiagnosticEvents()).toEqual([]);
  });

  it('centers empty and filled display values without letting text width shift the cell', () => {
    const fixedCellStyle = {
      minHeight: 40,
      borderWidth: 1,
      borderRadius: 8,
      backgroundColor: '#111827',
      paddingHorizontal: 8,
      textAlign: 'center' as const,
      fontFamily: 'Inter-SemiBold',
      color: '#ffffff',
    };

    const emptyScreen = renderScreen(
      <SeriesNumberInput
        accessibilityLabel="Kg da série 2"
        placeholder="-"
        style={fixedCellStyle}
        testID="input-series-weight-empty"
        value=""
      />,
    );
    const emptyLayerStyle = StyleSheet.flatten(emptyScreen.getByTestId('input-series-weight-empty-display-layer').props.style);
    const emptyTextStyle = StyleSheet.flatten(emptyScreen.getByTestId('input-series-weight-empty-display-value').props.style);

    expect(emptyLayerStyle).toEqual(
      expect.objectContaining({
        alignItems: 'center',
        bottom: 0,
        justifyContent: 'center',
        left: 0,
        position: 'absolute',
        right: 0,
        top: 0,
      }),
    );
    expect(emptyTextStyle).toEqual(
      expect.objectContaining({
        textAlign: 'center',
      }),
    );
    expect(emptyTextStyle.width).toBeUndefined();
    expect(emptyTextStyle.includeFontPadding).toBe(false);
    expect(emptyScreen.getByTestId('input-series-weight-empty-display-value').props.children).toBe('-');

    const filledScreen = renderScreen(
      <SeriesNumberInput
        accessibilityLabel="Kg da série 2"
        placeholder="-"
        style={fixedCellStyle}
        testID="input-series-weight-filled"
        value="100"
      />,
    );
    const filledLayerStyle = StyleSheet.flatten(filledScreen.getByTestId('input-series-weight-filled-display-layer').props.style);
    const filledTextStyle = StyleSheet.flatten(filledScreen.getByTestId('input-series-weight-filled-display-value').props.style);

    expect(filledLayerStyle).toEqual(expect.objectContaining({ alignItems: 'center', justifyContent: 'center' }));
    expect(filledTextStyle.textAlign).toBe('center');
    expect(filledTextStyle.width).toBeUndefined();
    expect(filledScreen.getByTestId('input-series-weight-filled-display-value').props.children).toBe('100');
  });

  it('enters edit mode on a short tap and preserves controlled change handling', () => {
    const onChangeText = jest.fn();

    const screen = renderScreen(
      <SeriesNumberInput
        accessibilityLabel="Kg da série 2"
        onChangeText={onChangeText}
        placeholder="-"
        testID="input-series-weight"
        value=""
      />,
    );

    fireEvent.press(screen.getByTestId('input-series-weight'));
    act(() => {
      jest.runOnlyPendingTimers();
    });
    fireEvent.changeText(screen.getByTestId('input-series-weight-editor'), '72');

    expect(onChangeText).toHaveBeenCalledWith('72');
  });

  it('keeps the native editor placeholder-free before and after a controlled value is erased', () => {
    const onChangeText = jest.fn();
    const ControlledInput = ({ keyboardType }: { keyboardType: 'decimal-pad' | 'number-pad' }) => {
      const [value, setValue] = React.useState('120.6');

      return (
        <SeriesNumberInput
          accessibilityLabel="Kg da série 2"
          onChangeText={(nextValue) => {
            setValue(nextValue);
            onChangeText(nextValue);
          }}
          keyboardType={keyboardType}
          placeholder="-"
          testID="input-series-weight"
          value={value}
        />
      );
    };
    const decimalScreen = renderScreen(<ControlledInput keyboardType="decimal-pad" />);

    fireEvent.press(decimalScreen.getByTestId('input-series-weight'));
    act(() => {
      jest.runOnlyPendingTimers();
    });

    expect(decimalScreen.getByTestId('input-series-weight-editor').props.placeholder).toBe('');

    fireEvent.changeText(decimalScreen.getByTestId('input-series-weight-editor'), '');

    const emptyEditor = decimalScreen.getByTestId('input-series-weight-editor');

    expect(onChangeText).toHaveBeenCalledWith('');
    expect(emptyEditor.props.caretHidden).toBe(false);
    expect(emptyEditor.props.placeholder).toBe('');
    expect(emptyEditor.props.selectionColor).toBe(colors.primary);
    expect(emptyEditor.props.cursorColor).toBe(colors.primary);
    expect(decimalScreen.queryByTestId('input-series-weight-empty-caret')).toBeNull();

    fireEvent.changeText(emptyEditor, '93.4');

    expect(decimalScreen.getByTestId('input-series-weight-editor').props.caretHidden).toBe(false);
    expect(decimalScreen.getByTestId('input-series-weight-editor').props.placeholder).toBe('');

    const repsScreen = renderScreen(<ControlledInput keyboardType="number-pad" />);
    fireEvent.press(repsScreen.getByTestId('input-series-weight'));
    act(() => {
      jest.runOnlyPendingTimers();
    });

    expect(repsScreen.getByTestId('input-series-weight-editor').props.placeholder).toBe('');

    fireEvent.changeText(repsScreen.getByTestId('input-series-weight-editor'), '');

    expect(repsScreen.getByTestId('input-series-weight-editor').props.keyboardType).toBe('number-pad');
    expect(repsScreen.getByTestId('input-series-weight-editor').props.caretHidden).toBe(false);
    expect(repsScreen.getByTestId('input-series-weight-editor').props.placeholder).toBe('');
    expect(repsScreen.queryByTestId('input-series-weight-empty-caret')).toBeNull();
  });

  it('returns an erased uncontrolled value to the centered dash after editing ends', () => {
    const onEndEditing = jest.fn();
    const screen = renderScreen(
      <SeriesNumberInput
        accessibilityLabel="Repetições da série 2"
        defaultValue="10"
        onEndEditing={onEndEditing}
        placeholder="-"
        testID="input-series-reps"
      />,
    );

    fireEvent.press(screen.getByTestId('input-series-reps'));
    act(() => {
      jest.runOnlyPendingTimers();
    });

    expect(screen.getByTestId('input-series-reps-editor').props.placeholder).toBe('');

    fireEvent.changeText(screen.getByTestId('input-series-reps-editor'), '');

    expect(screen.getByTestId('input-series-reps-editor').props.caretHidden).toBe(false);
    expect(screen.getByTestId('input-series-reps-editor').props.placeholder).toBe('');
    expect(screen.queryByTestId('input-series-reps-empty-caret')).toBeNull();

    fireEvent(screen.getByTestId('input-series-reps-editor'), 'endEditing', {
      nativeEvent: { text: '' },
    });

    expect(onEndEditing).toHaveBeenCalledWith(expect.objectContaining({ nativeEvent: { text: '' } }));
    expect(screen.queryByTestId('input-series-reps-empty-caret')).toBeNull();
    expect(screen.getByTestId('input-series-reps-display-value').props.children).toBe('-');
  });

  it('respects caller caret visibility and cursor color overrides', () => {
    const screen = renderScreen(
      <SeriesNumberInput
        accessibilityLabel="Repetições da série 2"
        caretHidden
        cursorColor="#FF5F7C"
        defaultValue=""
        placeholder="-"
        testID="input-series-reps"
      />,
    );

    fireEvent.press(screen.getByTestId('input-series-reps'));
    act(() => {
      jest.runOnlyPendingTimers();
    });

    expect(screen.getByTestId('input-series-reps-editor').props.caretHidden).toBe(true);
    expect(screen.getByTestId('input-series-reps-editor').props.cursorColor).toBe('#FF5F7C');
  });

  it('keeps the same outer box and removes TextInput layout chrome while editing', () => {
    const fixedCellStyle = {
      minHeight: 40,
      borderWidth: 1,
      borderRadius: 8,
      backgroundColor: '#111827',
      paddingHorizontal: 8,
      textAlign: 'center' as const,
      fontFamily: 'Inter-SemiBold',
      color: '#ffffff',
    };

    const screen = renderScreen(
      <SeriesNumberInput
        accessibilityLabel="Kg da série 2"
        placeholder="-"
        style={fixedCellStyle}
        testID="input-series-weight"
        value=""
      />,
    );
    const beforePressStyle = StyleSheet.flatten(screen.getByTestId('input-series-weight').props.style);

    fireEvent.press(screen.getByTestId('input-series-weight'));
    act(() => {
      jest.runOnlyPendingTimers();
    });

    const afterPressStyle = StyleSheet.flatten(screen.getByTestId('input-series-weight').props.style);
    const editorStyle = StyleSheet.flatten(screen.getByTestId('input-series-weight-editor').props.style);

    expect(afterPressStyle).toEqual(beforePressStyle);
    expect(afterPressStyle).toEqual(expect.objectContaining({ minHeight: 40, borderWidth: 1, paddingHorizontal: 8 }));
    expect(editorStyle).toEqual(
      expect.objectContaining({
        backgroundColor: 'transparent',
        borderWidth: 0,
        bottom: 0,
        left: 0,
        margin: 0,
        padding: 0,
        position: 'absolute',
        right: 0,
        textAlign: 'center',
        textAlignVertical: 'center',
        top: 0,
      }),
    );
    expect(editorStyle.height).not.toBe('100%');
    expect(editorStyle.width).not.toBe('100%');
    expect(editorStyle.includeFontPadding).toBe(false);
    expect(editorStyle.minHeight).toBeUndefined();
  });

  it('commits uncontrolled text on end editing and returns to the display surface', () => {
    const onEndEditing = jest.fn();

    const screen = renderScreen(
      <SeriesNumberInput
        accessibilityLabel="Kg da série 2"
        defaultValue=""
        onEndEditing={onEndEditing}
        placeholder="-"
        testID="input-series-weight"
      />,
    );

    fireEvent.press(screen.getByTestId('input-series-weight'));
    act(() => {
      jest.runOnlyPendingTimers();
    });
    fireEvent.changeText(screen.getByTestId('input-series-weight-editor'), '95');
    fireEvent(screen.getByTestId('input-series-weight-editor'), 'endEditing', { nativeEvent: { text: '95' } });

    expect(onEndEditing).toHaveBeenCalledWith(expect.objectContaining({ nativeEvent: { text: '95' } }));
    expect(screen.getByText('95')).toBeTruthy();
  });

  it('uses the shared measured focus contract while preserving numeric input callbacks', () => {
    const measuredRef = jest.fn();
    const measuredLayout = jest.fn();
    const controller: MeasuredFocusController = {
      cancelMeasuredFocusReveal: jest.fn(),
      handleScroll: jest.fn(),
      handleScrollOffset: jest.fn(),
      registerFocusable: jest.fn(() => measuredRef),
      registerFocusableLayout: jest.fn(() => measuredLayout),
      revealFocusable: jest.fn(),
    };
    const inputRef = jest.fn();
    const onBlur = jest.fn();
    const onFocus = jest.fn();
    const onLayout = jest.fn();
    const screen = renderScreen(
      <MeasuredFocusProvider controller={controller}>
        <SeriesNumberInput
          accessibilityLabel="Kg da série 2"
          measuredFocusId="live-set-set-2-weight"
          onBlur={onBlur}
          onFocus={onFocus}
          onLayout={onLayout}
          ref={inputRef}
          testID="input-series-weight"
          value=""
        />
      </MeasuredFocusProvider>,
    );

    fireEvent(screen.getByTestId('input-series-weight'), 'layout', {
      nativeEvent: { layout: { y: 700, height: 48 } },
    });
    fireEvent.press(screen.getByTestId('input-series-weight'));
    act(() => {
      jest.runOnlyPendingTimers();
    });
    fireEvent(screen.getByTestId('input-series-weight-editor'), 'focus');
    fireEvent(screen.getByTestId('input-series-weight-editor'), 'blur');

    expect(controller.registerFocusable).toHaveBeenCalledWith('live-set-set-2-weight');
    expect(controller.revealFocusable).toHaveBeenCalledWith('live-set-set-2-weight');
    expect(controller.cancelMeasuredFocusReveal).toHaveBeenCalledTimes(1);
    expect(measuredLayout).toHaveBeenCalledTimes(1);
    expect(onLayout).toHaveBeenCalledTimes(1);
    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(onBlur).toHaveBeenCalledTimes(1);
    expect(inputRef).toHaveBeenCalled();
  });
});
