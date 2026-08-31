import React from 'react';
import { StyleSheet } from 'react-native';

import { PreviousValuesButton } from '@/src/modules/workouts/previous-values-button';
import { colors } from '@/src/shared/design/tokens';
import { fireEvent, renderScreen } from '@/tests/utils/render';

describe('PreviousValuesButton', () => {
  it('keeps long previous values on one centered line with a stable cell', () => {
    const screen = renderScreen(
      <PreviousValuesButton
        disabled={false}
        label="132.8 kg x10"
        onPress={jest.fn()}
        seriesLabel="2"
        testID="previous-values-long"
      />,
    );

    const button = screen.getByTestId('previous-values-long');
    const displayLayer = screen.getByTestId('previous-values-long-display-layer');
    const value = screen.getByTestId('previous-values-long-display-value');
    const buttonStyle = StyleSheet.flatten(button.props.style);
    const layerStyle = StyleSheet.flatten(displayLayer.props.style);

    expect(buttonStyle).toEqual(
      expect.objectContaining({
        height: 40,
        overflow: 'hidden',
      }),
    );
    expect(layerStyle).toEqual(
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
    expect(value.props.children).toBe('132.8 kg x10');
    expect(value.props.numberOfLines).toBe(1);
    expect(value.props.adjustsFontSizeToFit).toBe(true);
    expect(value.props.minimumFontScale).toBe(0.7);
    expect(value.props.maxFontSizeMultiplier).toBe(1.3);
    expect(value.props.ellipsizeMode).toBe('tail');
    expect(StyleSheet.flatten(value.props.style)).toEqual(
      expect.objectContaining({
        includeFontPadding: false,
        textAlign: 'center',
        textAlignVertical: 'center',
      }),
    );
  });

  it('keeps short and empty values accessible without invoking disabled actions', () => {
    const onPress = jest.fn();
    const shortScreen = renderScreen(
      <PreviousValuesButton
        disabled={false}
        label="99 kg x10"
        onPress={onPress}
        seriesLabel="1"
        testID="previous-values-short"
      />,
    );

    expect(shortScreen.getByTestId('previous-values-short-display-value').props.children).toBe('99 kg x10');
    expect(shortScreen.getByTestId('previous-values-short').props.accessibilityLabel).toBe(
      'Aplicar anterior na série 1: 99 kg x10',
    );
    fireEvent.press(shortScreen.getByTestId('previous-values-short'));
    expect(onPress).toHaveBeenCalledTimes(1);

    const emptyScreen = renderScreen(
      <PreviousValuesButton
        disabled
        label="--"
        onPress={onPress}
        seriesLabel="F"
        testID="previous-values-empty"
      />,
    );

    expect(emptyScreen.getByTestId('previous-values-empty-display-value').props.children).toBe('--');
    expect(emptyScreen.getByTestId('previous-values-empty').props.accessibilityRole).toBeUndefined();
    expect(emptyScreen.getByTestId('previous-values-empty').props.accessibilityLabel).toBe(
      'Sem valores anteriores para a série F',
    );
    expect(StyleSheet.flatten(emptyScreen.getByTestId('previous-values-empty-display-value').props.style).color).toBe(
      colors.textMuted,
    );
    fireEvent.press(emptyScreen.getByTestId('previous-values-empty'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
