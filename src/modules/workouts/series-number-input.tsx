import { forwardRef, useCallback, useEffect, useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { useMeasuredFocusField } from '@/src/shared/design/measured-focus';
import { colors } from '@/src/shared/design/tokens';

const NUMERIC_INPUT_SCROLL_THRESHOLD = 12;

type SeriesNumberInputProps = TextInputProps & {
  measuredFocusDisabled?: boolean;
  measuredFocusId?: string;
};

export const SeriesNumberInput = forwardRef<TextInput, SeriesNumberInputProps>(
  (
    {
      caretHidden = false,
      defaultValue,
      measuredFocusDisabled = false,
      measuredFocusId,
      onBlur,
      onChangeText,
      onEndEditing,
      onFocus,
      onLayout,
      onTouchMove,
      onTouchStart,
      placeholder = '-',
      placeholderTextColor,
      selectionColor = colors.primary,
      cursorColor = selectionColor,
      style,
      testID,
      value,
      ...props
    },
    ref,
  ) => {
    const [isEditing, setIsEditing] = useState(false);
    const [uncontrolledText, setUncontrolledText] = useState(defaultValue ?? '');
    const inputRef = useRef<TextInput | null>(null);
    const previousDefaultValueRef = useRef(defaultValue);
    const touchStartYRef = useRef<number | null>(null);
    const didCrossMoveThresholdRef = useRef(false);
    const measuredField = useMeasuredFocusField({
      inputRef: ref,
      measuredFocusDisabled,
      measuredFocusId,
      onBlur,
      onFocus,
      onLayout,
      testID,
    });
    const isControlled = value != null;
    const currentText = isControlled ? value ?? '' : uncontrolledText;
    const hasText = currentText.trim().length > 0;
    const displayText = hasText ? currentText : placeholder;
    const flattenedStyle = StyleSheet.flatten(style) as (TextStyle & ViewStyle) | undefined;
    const displayTextStyle: StyleProp<TextStyle> = {
      color: hasText ? flattenedStyle?.color : placeholderTextColor ?? flattenedStyle?.color,
      fontFamily: flattenedStyle?.fontFamily,
      fontSize: flattenedStyle?.fontSize,
      fontStyle: flattenedStyle?.fontStyle,
      fontWeight: flattenedStyle?.fontWeight,
      letterSpacing: flattenedStyle?.letterSpacing,
      lineHeight: flattenedStyle?.lineHeight,
      textAlign: flattenedStyle?.textAlign ?? 'center',
    };
    const editorTextStyle: StyleProp<TextStyle> = {
      color: flattenedStyle?.color,
      fontFamily: flattenedStyle?.fontFamily,
      fontSize: flattenedStyle?.fontSize,
      fontStyle: flattenedStyle?.fontStyle,
      fontWeight: flattenedStyle?.fontWeight,
      letterSpacing: flattenedStyle?.letterSpacing,
      lineHeight: flattenedStyle?.lineHeight,
      textAlign: flattenedStyle?.textAlign ?? 'center',
    };

    useEffect(() => {
      if (isControlled || isEditing) {
        return;
      }

      if (previousDefaultValueRef.current === defaultValue) {
        return;
      }

      previousDefaultValueRef.current = defaultValue;
      setUncontrolledText(defaultValue ?? '');
    }, [defaultValue, isControlled, isEditing]);

    useEffect(() => {
      if (!isEditing) {
        return undefined;
      }

      const timeout = setTimeout(() => {
        inputRef.current?.focus();
      }, 0);

      return () => clearTimeout(timeout);
    }, [isEditing]);

    const handleTouchStart = (event: GestureResponderEvent) => {
      touchStartYRef.current = event.nativeEvent.pageY;
      didCrossMoveThresholdRef.current = false;
      onTouchStart?.(event);
    };

    const finishEditingAfterDrag = () => {
      if (!isEditing) {
        return;
      }

      inputRef.current?.blur();
      setIsEditing(false);
    };

    const handleTouchMove = (event: GestureResponderEvent) => {
      const touchStartY = touchStartYRef.current;
      if (touchStartY != null && !didCrossMoveThresholdRef.current) {
        const deltaY = event.nativeEvent.pageY - touchStartY;
        if (Math.abs(deltaY) >= NUMERIC_INPUT_SCROLL_THRESHOLD) {
          didCrossMoveThresholdRef.current = true;
          finishEditingAfterDrag();
        }
      }

      onTouchMove?.(event);
    };

    const setInputRef = useCallback(
      (node: TextInput | null) => {
        inputRef.current = node;
        measuredField.ref(node);
      },
      [measuredField],
    );

    const activateEditing = () => {
      if (didCrossMoveThresholdRef.current) {
        return;
      }

      setIsEditing(true);
    };

    const handleChangeText = (nextText: string) => {
      if (!isControlled) {
        setUncontrolledText(nextText);
      }

      onChangeText?.(nextText);
    };

    const handleEndEditing: NonNullable<TextInputProps['onEndEditing']> = (event) => {
      if (!isControlled) {
        setUncontrolledText(event.nativeEvent.text);
      }

      onEndEditing?.(event);
      setIsEditing(false);
    };

    const handleBlur: NonNullable<TextInputProps['onBlur']> = (event) => {
      measuredField.onBlur(event);
      setIsEditing(false);
    };

    return (
      <Pressable
        accessibilityLabel={props.accessibilityLabel}
        onLayout={measuredField.onLayout}
        onMoveShouldSetResponderCapture={() => false}
        onPress={isEditing ? undefined : activateEditing}
        onResponderTerminationRequest={() => true}
        onStartShouldSetResponderCapture={() => false}
        onTouchMove={handleTouchMove}
        onTouchStart={handleTouchStart}
        style={[style as StyleProp<ViewStyle>, styles.displaySurface]}
        testID={testID}>
        {isEditing ? (
          <TextInput
            {...props}
            caretHidden={caretHidden}
            cursorColor={cursorColor}
            defaultValue={isControlled ? undefined : uncontrolledText}
            placeholder=""
            placeholderTextColor={placeholderTextColor}
            ref={setInputRef}
            rejectResponderTermination={false}
            scrollEnabled={false}
            selectionColor={selectionColor}
            style={[styles.editorInput, editorTextStyle]}
            testID={testID ? `${testID}-editor` : undefined}
            value={isControlled ? value : undefined}
            onBlur={handleBlur}
            onChangeText={handleChangeText}
            onEndEditing={handleEndEditing}
            onFocus={measuredField.onFocus}
            onMoveShouldSetResponderCapture={() => false}
            onResponderTerminationRequest={() => true}
            onStartShouldSetResponderCapture={() => false}
            onTouchMove={handleTouchMove}
            onTouchStart={handleTouchStart}
          />
        ) : (
          <View
            pointerEvents="none"
            style={styles.displayLayer}
            testID={testID ? `${testID}-display-layer` : undefined}>
            <Text
              numberOfLines={1}
              style={[styles.displayText, displayTextStyle]}
              testID={testID ? `${testID}-display-value` : undefined}>
              {displayText}
            </Text>
          </View>
        )}
      </Pressable>
    );
  },
);

SeriesNumberInput.displayName = 'SeriesNumberInput';

const styles = StyleSheet.create({
  displaySurface: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  displayLayer: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  displayText: {
    includeFontPadding: false,
    maxWidth: '100%',
  },
  editorInput: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'transparent',
    borderWidth: 0,
    includeFontPadding: false,
    margin: 0,
    padding: 0,
    textAlignVertical: 'center',
  },
});
