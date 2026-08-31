import React from 'react';
import { ScrollView, StyleSheet } from 'react-native';

import {
  AppScreen,
  Chip,
  EmptyState,
  Field,
  MeasuredTextInput,
  MetricTile,
  PrimaryButton,
  SecondaryButton,
} from '@/src/shared/design/ui';
import { RESPONSIVE_CONTENT_MAX_WIDTH } from '@/src/shared/design/responsive-layout';
import { MeasuredFocusProvider } from '@/src/shared/design/measured-focus';
import type { MeasuredFocusController } from '@/src/shared/utils/keyboard';
import { act, fireEvent, renderScreen } from '@/tests/utils/render';

describe('shared design ui', () => {
  it('keeps screen content on the responsive rail instead of stretching across large windows', () => {
    const screen = renderScreen(
      <AppScreen scroll testID="screen-design-system-responsive">
        <PrimaryButton label="Salvar" onPress={jest.fn()} testID="btn-responsive-content" />
      </AppScreen>,
    );

    const scrollView = screen.UNSAFE_getByType(ScrollView);
    const contentStyle = StyleSheet.flatten(scrollView.props.contentContainerStyle);

    expect(contentStyle).toEqual(
      expect.objectContaining({ width: '100%', maxWidth: RESPONSIVE_CONTENT_MAX_WIDTH, alignSelf: 'center' }),
    );
  });

  it('renders critical primitives and supports interaction states', () => {
    const onPrimaryPress = jest.fn();
    const onSecondaryPress = jest.fn();
    const onChipPress = jest.fn();

    const screen = renderScreen(
      <AppScreen testID="screen-design-system">
        <PrimaryButton label="Salvar" onPress={onPrimaryPress} testID="btn-primary" />
        <SecondaryButton label="Cancelar" onPress={onSecondaryPress} testID="btn-secondary" disabled />
        <Chip label="Peito" active onPress={onChipPress} testID="btn-chip-muscle" />
        <MetricTile label="Volume" value="1200 kg" testID="card-metric-volume" />
      </AppScreen>,
    );

    fireEvent.press(screen.getByTestId('btn-primary'));
    fireEvent.press(screen.getByTestId('btn-chip-muscle'));

    expect(onPrimaryPress).toHaveBeenCalledTimes(1);
    expect(onChipPress).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('screen-design-system')).toBeTruthy();
    expect(screen.getByTestId('card-metric-volume')).toBeTruthy();
    expect(screen.getByTestId('btn-secondary').props.accessibilityState.disabled).toBe(true);
    expect(onSecondaryPress).not.toHaveBeenCalled();
  });

  it('renders fields and empty states with stable ids', () => {
    const onAction = jest.fn();

    const screen = renderScreen(
      <>
        <Field label="Nome" value="Frog" onChangeText={jest.fn()} testID="input-name" containerTestID="card-name" />
        <EmptyState
          title="Sem dados"
          subtitle="Crie seu primeiro treino."
          actionLabel="Criar treino"
          onAction={onAction}
          testID="card-empty-state"
          actionTestID="btn-empty-action"
        />
      </>,
    );

    fireEvent.press(screen.getByTestId('btn-empty-action'));

    expect(screen.getByTestId('input-name').props.value).toBe('Frog');
    expect(screen.getByTestId('card-name')).toBeTruthy();
    expect(screen.getByText('Sem dados')).toBeTruthy();
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('registers fields automatically for measured focus and respects opt-out fields', () => {
    jest.useFakeTimers();
    const onMeasuredFocus = jest.fn();
    const scrollToSpy = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(() => undefined);
    const scrollToEndSpy = jest.spyOn(ScrollView.prototype, 'scrollToEnd').mockImplementation(() => undefined);
    const screen = renderScreen(
      <AppScreen scroll keyboardAware measuredFocusScreenName="design-system" testID="screen-design-system-measured">
        <Field
          label="Campo medido"
          value=""
          onChangeText={jest.fn()}
          onFocus={onMeasuredFocus}
          testID="input-design-measured"
        />
        <Field
          label="Campo modal"
          value=""
          onChangeText={jest.fn()}
          measuredFocusDisabled
          testID="input-design-modal"
        />
      </AppScreen>,
    );
    const scrollView = screen.UNSAFE_getByType(ScrollView);

    act(() => {
      scrollView.props.onScroll({ nativeEvent: { contentOffset: { y: 0 } } });
    });
    fireEvent(screen.getByTestId('input-design-measured'), 'layout', {
      nativeEvent: { layout: { y: 1800, height: 48 } },
    });
    fireEvent(screen.getByTestId('input-design-measured'), 'focus');
    act(() => {
      jest.runOnlyPendingTimers();
    });

    expect(onMeasuredFocus).toHaveBeenCalledTimes(1);
    expect(scrollToSpy).toHaveBeenCalledWith(expect.objectContaining({ animated: true, y: expect.any(Number) }));
    expect(scrollToEndSpy).not.toHaveBeenCalled();

    scrollToSpy.mockClear();
    fireEvent(screen.getByTestId('input-design-modal'), 'layout', {
      nativeEvent: { layout: { y: 1800, height: 48 } },
    });
    fireEvent(screen.getByTestId('input-design-modal'), 'focus');
    act(() => {
      jest.runOnlyPendingTimers();
    });

    expect(scrollToSpy).not.toHaveBeenCalled();

    scrollToSpy.mockRestore();
    scrollToEndSpy.mockRestore();
    jest.useRealTimers();
  });

  it('shares measured focus with regular and custom fields while preserving callbacks and refs', () => {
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
    const fieldRef = jest.fn();
    const customRef = jest.fn();
    const fieldFocus = jest.fn();
    const fieldBlur = jest.fn();
    const customFocus = jest.fn();
    const customBlur = jest.fn();
    const customLayout = jest.fn();

    const screen = renderScreen(
      <MeasuredFocusProvider controller={controller}>
        <Field
          inputRef={fieldRef}
          label="Campo comum"
          measuredFocusId="field-explicit-id"
          onBlur={fieldBlur}
          onFocus={fieldFocus}
          testID="field-test-id"
          value=""
        />
        <MeasuredTextInput
          measuredFocusId="custom-explicit-id"
          onBlur={customBlur}
          onFocus={customFocus}
          onLayout={customLayout}
          ref={customRef}
          testID="custom-test-id"
          value=""
        />
      </MeasuredFocusProvider>,
    );

    fireEvent(screen.getByTestId('field-test-id'), 'focus');
    fireEvent(screen.getByTestId('field-test-id'), 'blur');
    fireEvent(screen.getByTestId('custom-test-id'), 'layout', {
      nativeEvent: { layout: { y: 300, height: 48 } },
    });
    fireEvent(screen.getByTestId('custom-test-id'), 'focus');
    fireEvent(screen.getByTestId('custom-test-id'), 'blur');

    expect(controller.registerFocusable).toHaveBeenCalledWith('field-explicit-id');
    expect(controller.registerFocusable).toHaveBeenCalledWith('custom-explicit-id');
    expect(controller.revealFocusable).toHaveBeenNthCalledWith(1, 'field-explicit-id');
    expect(controller.revealFocusable).toHaveBeenNthCalledWith(2, 'custom-explicit-id');
    expect(controller.cancelMeasuredFocusReveal).toHaveBeenCalledTimes(2);
    expect(measuredLayout).toHaveBeenCalledTimes(1);
    expect(fieldFocus).toHaveBeenCalledTimes(1);
    expect(fieldBlur).toHaveBeenCalledTimes(1);
    expect(customFocus).toHaveBeenCalledTimes(1);
    expect(customBlur).toHaveBeenCalledTimes(1);
    expect(customLayout).toHaveBeenCalledTimes(1);
    expect(fieldRef).toHaveBeenCalled();
    expect(customRef).toHaveBeenCalled();
  });
});
