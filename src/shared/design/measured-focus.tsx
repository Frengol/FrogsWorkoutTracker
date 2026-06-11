import {
  createContext,
  forwardRef,
  type PropsWithChildren,
  type Ref,
  useCallback,
  useContext,
  useMemo,
} from 'react';
import { TextInput, type TextInputProps } from 'react-native';

import type { MeasuredFocusController } from '@/src/shared/utils/keyboard';

const MeasuredFocusContext = createContext<MeasuredFocusController | null>(null);

const assignInputRef = (ref: Ref<TextInput> | undefined, node: TextInput | null) => {
  if (!ref) {
    return;
  }

  if (typeof ref === 'function') {
    ref(node);
    return;
  }

  ref.current = node;
};

export const MeasuredFocusProvider = ({
  children,
  controller,
}: PropsWithChildren<{
  controller: MeasuredFocusController;
}>) => <MeasuredFocusContext.Provider value={controller}>{children}</MeasuredFocusContext.Provider>;

export const useMeasuredFocusField = ({
  inputRef,
  measuredFocusDisabled = false,
  measuredFocusId,
  onBlur,
  onFocus,
  onLayout,
  testID,
}: {
  inputRef?: Ref<TextInput>;
  measuredFocusDisabled?: boolean;
  measuredFocusId?: string;
  onBlur?: TextInputProps['onBlur'];
  onFocus?: TextInputProps['onFocus'];
  onLayout?: TextInputProps['onLayout'];
  testID?: string;
}) => {
  const measuredFocus = useContext(MeasuredFocusContext);
  const fieldId = measuredFocusDisabled ? null : measuredFocusId ?? testID ?? null;
  const measuredRef = useMemo(
    () => (fieldId ? measuredFocus?.registerFocusable(fieldId) : undefined),
    [fieldId, measuredFocus],
  );
  const measuredLayout = useMemo(
    () => (fieldId ? measuredFocus?.registerFocusableLayout(fieldId) : undefined),
    [fieldId, measuredFocus],
  );

  const ref = useCallback(
    (node: TextInput | null) => {
      measuredRef?.(node);
      assignInputRef(inputRef, node);
    },
    [inputRef, measuredRef],
  );
  const handleBlur: NonNullable<TextInputProps['onBlur']> = useCallback(
    (event) => {
      if (fieldId) {
        measuredFocus?.cancelMeasuredFocusReveal();
      }
      onBlur?.(event);
    },
    [fieldId, measuredFocus, onBlur],
  );
  const handleFocus: NonNullable<TextInputProps['onFocus']> = useCallback(
    (event) => {
      if (fieldId) {
        measuredFocus?.revealFocusable(fieldId);
      }
      onFocus?.(event);
    },
    [fieldId, measuredFocus, onFocus],
  );
  const handleLayout: NonNullable<TextInputProps['onLayout']> = useCallback(
    (event) => {
      if (fieldId) {
        measuredLayout?.(event);
      }
      onLayout?.(event);
    },
    [fieldId, measuredLayout, onLayout],
  );

  return useMemo(
    () => ({
      onBlur: handleBlur,
      onFocus: handleFocus,
      onLayout: handleLayout,
      ref,
    }),
    [handleBlur, handleFocus, handleLayout, ref],
  );
};

export type MeasuredTextInputProps = TextInputProps & {
  measuredFocusDisabled?: boolean;
  measuredFocusId?: string;
};

export const MeasuredTextInput = forwardRef<TextInput, MeasuredTextInputProps>(
  ({ measuredFocusDisabled = false, measuredFocusId, onBlur, onFocus, onLayout, testID, ...props }, inputRef) => {
    const measuredField = useMeasuredFocusField({
      inputRef,
      measuredFocusDisabled,
      measuredFocusId,
      onBlur,
      onFocus,
      onLayout,
      testID,
    });

    return <TextInput {...props} {...measuredField} testID={testID} />;
  },
);

MeasuredTextInput.displayName = 'MeasuredTextInput';
