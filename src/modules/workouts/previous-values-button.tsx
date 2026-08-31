import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors, radii, spacing, typography } from '@/src/shared/design/tokens';

type PreviousValuesButtonProps = {
  active?: boolean;
  disabled: boolean;
  label: string;
  onPress: () => void;
  seriesLabel: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

/**
 * Stable, single-line presentation for the previous set value in the compact
 * workout tables. The outer cell never sizes itself from the label's length.
 */
export const PreviousValuesButton = ({
  active = false,
  disabled,
  label,
  onPress,
  seriesLabel,
  style,
  testID,
}: PreviousValuesButtonProps) => {
  const accessibilityLabel = disabled
    ? `Sem valores anteriores para a série ${seriesLabel}`
    : `Aplicar anterior na série ${seriesLabel}: ${label}`;

  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole={disabled ? undefined : 'button'}
      disabled={disabled}
      onPress={onPress}
      style={[styles.cell, active ? styles.cellActive : null, style]}
      testID={testID}>
      <View
        pointerEvents="none"
        style={styles.displayLayer}
        testID={testID ? `${testID}-display-layer` : undefined}>
        <Text
          adjustsFontSizeToFit
          ellipsizeMode="tail"
          maxFontSizeMultiplier={1.3}
          minimumFontScale={0.7}
          numberOfLines={1}
          style={[styles.displayText, disabled ? styles.displayTextMuted : null]}
          testID={testID ? `${testID}-display-value` : undefined}>
          {label}
        </Text>
      </View>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  cell: {
    flex: 1.6,
    height: 40,
    minHeight: 40,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.input,
    overflow: 'hidden',
    position: 'relative',
  },
  cellActive: {
    borderColor: colors.primary,
    backgroundColor: colors.panel,
  },
  displayLayer: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
  },
  displayText: {
    width: '100%',
    maxWidth: '100%',
    color: colors.text,
    fontFamily: typography.body,
    fontSize: 13,
    includeFontPadding: false,
    textAlign: 'center',
    textAlignVertical: 'center',
  },
  displayTextMuted: {
    color: colors.textMuted,
  },
});
