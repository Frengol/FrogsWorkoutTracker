import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { MeasuredTextInput, type MeasuredTextInputProps } from '@/src/shared/design/measured-focus';
import { colors } from '@/src/shared/design/tokens';

type RestTimerInputProps = Omit<MeasuredTextInputProps, 'testID' | 'value'> & {
  testID: string;
  value: string;
};

export const RestTimerInput = ({
  onBlur,
  onFocus,
  placeholder,
  selectionColor = colors.primary,
  testID,
  value,
  ...props
}: RestTimerInputProps) => {
  const [isFocused, setIsFocused] = useState(false);
  const shouldShowEmptyCaret = isFocused && value.length === 0;

  const handleFocus: NonNullable<MeasuredTextInputProps['onFocus']> = (event) => {
    setIsFocused(true);
    onFocus?.(event);
  };

  const handleBlur: NonNullable<MeasuredTextInputProps['onBlur']> = (event) => {
    setIsFocused(false);
    onBlur?.(event);
  };

  return (
    <View style={styles.container}>
      <MeasuredTextInput
        {...props}
        caretHidden={shouldShowEmptyCaret}
        onBlur={handleBlur}
        onFocus={handleFocus}
        placeholder={shouldShowEmptyCaret ? '' : placeholder}
        selectionColor={selectionColor}
        testID={testID}
        value={value}
      />
      {shouldShowEmptyCaret ? (
        <View
          pointerEvents="none"
          style={styles.emptyCaret}
          testID={`${testID}-empty-caret`}
        />
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    justifyContent: 'center',
  },
  emptyCaret: {
    position: 'absolute',
    left: '50%',
    top: '50%',
    width: 2,
    height: 24,
    borderRadius: 1,
    backgroundColor: colors.primary,
    transform: [{ translateX: -1 }, { translateY: -12 }],
  },
});
