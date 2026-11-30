import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { Keyboard, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  addCustomPlate,
  calculatePlates,
  changePlatePairs,
  formatKg,
  parseKgToGrams,
  PLATE_MAX_PAIRS,
  type PlateResult,
  type PlateSetup,
} from '@/src/modules/workouts/plate-calculator';
import { responsiveSheetStyle } from '@/src/shared/design/responsive-layout';
import { colors, radii, spacing, typography } from '@/src/shared/design/tokens';
import { Field, PrimaryButton, SecondaryButton } from '@/src/shared/design/ui';
import { getKeyboardAwareBottomSheetStyles, useKeyboardHeight } from '@/src/shared/utils/keyboard';

const INVALID_KG = 'Use kg com até 3 casas decimais.';

const describeResult = (result: PlateResult): { text: string; detail?: string; warning?: boolean } => {
  switch (result.kind) {
    case 'exact':
      return {
        text: `Cada lado: ${result.plates.map((plate) => `${plate.count} × ${formatKg(plate.grams)} kg`).join(' + ')}`,
        detail: `Total ${formatKg(result.totalGrams)} kg = barra ${formatKg(result.barGrams)} kg + 2 × ${formatKg(result.perSideGrams)} kg`,
      };
    case 'bar-only':
      return { text: `Só a barra: ${formatKg(result.totalGrams)} kg` };
    case 'empty':
      return { text: 'Digite a carga total para ver a montagem.' };
    case 'invalid':
      return { text: 'Corrija o campo destacado.', warning: true };
    case 'below-bar':
      return { text: 'O total é menor que a barra.', warning: true };
    case 'impossible':
      return { text: 'Não dá para montar esse total com as anilhas marcadas.', warning: true };
    default:
      return { text: 'Conta grande demais para estes pesos. Remova anilhas muito fracionadas.', warning: true };
  }
};

export type PlateCalculatorSheetProps = {
  visible: boolean;
  exerciseName: string;
  setLabel: string;
  initialKg: string;
  setup: PlateSetup;
  onSetupChange: (setup: PlateSetup) => void;
  onApply: (kgText: string) => void;
  onClose: () => void;
};

export function PlateCalculatorSheet({ visible, onClose, ...bodyProps }: PlateCalculatorSheetProps) {
  const insets = useSafeAreaInsets();
  const { height: viewportHeight } = useWindowDimensions();
  const keyboardStyles = getKeyboardAwareBottomSheetStyles({
    keyboardHeight: useKeyboardHeight(visible),
    viewportHeight,
    safeAreaBottom: insets.bottom,
  });
  const close = () => {
    Keyboard.dismiss();
    onClose();
  };

  return (
    <Modal animationType="slide" onRequestClose={close} transparent visible={visible}>
      <Pressable onPress={close} style={[styles.backdrop, keyboardStyles.backdropStyle]} testID="modal-plate-calculator-backdrop">
        <Pressable
          onPress={() => undefined}
          style={[styles.card, responsiveSheetStyle, keyboardStyles.cardStyle, { paddingBottom: spacing.xl + insets.bottom }]}
          testID="modal-plate-calculator">
          {visible ? <PlateCalculatorBody {...bodyProps} onClose={close} /> : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function PlateCalculatorBody({
  exerciseName,
  setLabel,
  initialKg,
  setup,
  onSetupChange,
  onApply,
  onClose,
}: Omit<PlateCalculatorSheetProps, 'visible'>) {
  const [totalText, setTotalText] = useState(initialKg);
  const [customText, setCustomText] = useState('');
  const result = useMemo(
    () => calculatePlates({ totalText, barText: setup.barText, plates: setup.plates }),
    [totalText, setup],
  );
  const summary = describeResult(result);
  const appliedGrams = result.kind === 'exact' || result.kind === 'bar-only' ? result.totalGrams : null;
  const invalidField = result.kind === 'invalid' ? result.field : null;

  const addCustom = () => {
    const next = addCustomPlate(setup, customText);
    if (next) {
      onSetupChange(next);
      setCustomText('');
    }
  };

  return (
    <>
      <View style={styles.header}>
        <View style={styles.headerCopy}>
          <Text style={styles.title}>Calculadora de anilhas</Text>
          <Text style={styles.subtitle}>{`${exerciseName} · Série ${setLabel}`}</Text>
        </View>
        <Pressable
          accessibilityLabel="Fechar calculadora de anilhas"
          accessibilityRole="button"
          hitSlop={8}
          onPress={onClose}
          style={styles.iconButton}
          testID="btn-plate-calculator-close">
          <Ionicons color={colors.text} name="close" size={22} />
        </Pressable>
      </View>

      <Field
        keyboardType="decimal-pad"
        label="Carga total com a barra (kg)"
        measuredFocusDisabled
        onChangeText={setTotalText}
        placeholder="Ex.: 80"
        testID="input-plate-calculator-total"
        value={totalText}
      />
      {invalidField === 'total' ? <Text style={styles.error}>{INVALID_KG}</Text> : null}

      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled" style={styles.scroll}>
        <Field
          keyboardType="decimal-pad"
          label="Peso da barra (kg)"
          measuredFocusDisabled
          onChangeText={(barText) => onSetupChange({ ...setup, barText })}
          testID="input-plate-calculator-bar"
          value={setup.barText}
        />
        {invalidField === 'bar' ? <Text style={styles.error}>{INVALID_KG}</Text> : null}

        <Text style={styles.sectionTitle}>Pares de anilhas disponíveis</Text>
        {setup.plates.map((plate) => (
          <View key={plate.grams} style={styles.plateRow} testID={`item-plate-calculator-${plate.grams}`}>
            <Text style={styles.plateLabel}>{`${formatKg(plate.grams)} kg`}</Text>
            <StepButton
              disabled={plate.pairs <= 0}
              icon="remove"
              label={`Menos um par de ${formatKg(plate.grams)} kg`}
              onPress={() => onSetupChange(changePlatePairs(setup, plate.grams, -1))}
              testID={`btn-plate-calculator-minus-${plate.grams}`}
            />
            <Text style={styles.pairs} testID={`text-plate-calculator-pairs-${plate.grams}`}>
              {plate.pairs}
            </Text>
            <StepButton
              disabled={plate.pairs >= PLATE_MAX_PAIRS}
              icon="add"
              label={`Mais um par de ${formatKg(plate.grams)} kg`}
              onPress={() => onSetupChange(changePlatePairs(setup, plate.grams, 1))}
              testID={`btn-plate-calculator-plus-${plate.grams}`}
            />
          </View>
        ))}

        <View style={styles.customRow}>
          <Field
            keyboardType="decimal-pad"
            label="Outra anilha (kg)"
            measuredFocusDisabled
            onChangeText={setCustomText}
            placeholder="Ex.: 3"
            style={styles.customField}
            testID="input-plate-calculator-custom"
            value={customText}
          />
          <SecondaryButton
            disabled={!parseKgToGrams(customText)}
            label="Adicionar"
            onPress={addCustom}
            testID="btn-plate-calculator-add"
          />
        </View>
      </ScrollView>

      <View accessibilityLiveRegion="polite" style={styles.result} testID="card-plate-calculator-result">
        <Text style={summary.warning ? styles.warning : styles.resultText} testID="text-plate-calculator-result">
          {summary.text}
        </Text>
        {summary.detail ? <Text style={styles.resultDetail}>{summary.detail}</Text> : null}
      </View>
      <PrimaryButton
        disabled={appliedGrams == null}
        label="Usar na série"
        onPress={() => appliedGrams != null && onApply(formatKg(appliedGrams, '.'))}
        testID="btn-plate-calculator-apply"
      />
    </>
  );
}

function StepButton({
  icon,
  label,
  disabled,
  onPress,
  testID,
}: {
  icon: 'add' | 'remove';
  label: string;
  disabled: boolean;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.stepButton, disabled ? styles.disabled : null]}
      testID={testID}>
      <Ionicons color={colors.text} name={icon} size={20} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  card: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    borderTopWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    gap: spacing.md,
    maxHeight: '90%',
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  headerCopy: { flex: 1, gap: spacing.xs },
  title: { fontFamily: typography.heading, color: colors.text, fontSize: 20 },
  subtitle: { fontFamily: typography.bodySemi, color: colors.primary, fontSize: 13 },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.panel,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: { flexShrink: 1 },
  scrollContent: { gap: spacing.sm, paddingBottom: spacing.sm },
  sectionTitle: { fontFamily: typography.heading, color: colors.text, fontSize: 16, marginTop: spacing.xs },
  plateRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  plateLabel: { flex: 1, fontFamily: typography.bodyStrong, color: colors.text, fontSize: 15 },
  pairs: { width: 32, textAlign: 'center', fontFamily: typography.bodyStrong, color: colors.text, fontSize: 16 },
  stepButton: {
    width: 44,
    height: 44,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.panel,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: { opacity: 0.4 },
  customRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  customField: { flex: 1 },
  error: { fontFamily: typography.bodySemi, color: colors.danger, fontSize: 12 },
  result: {
    gap: spacing.xs,
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: radii.md,
    backgroundColor: colors.primarySurface,
    padding: spacing.md,
  },
  resultText: { fontFamily: typography.bodyStrong, color: colors.text, fontSize: 16 },
  resultDetail: { fontFamily: typography.body, color: colors.textMuted, fontSize: 13 },
  warning: { fontFamily: typography.bodySemi, color: colors.warning, fontSize: 14 },
});
