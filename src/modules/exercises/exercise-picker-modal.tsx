import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Keyboard,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { muscleGroups } from '@/src/modules/exercises/constants';
import { listExercises } from '@/src/modules/exercises/service';
import { getEquipmentLabel, getMuscleGroupLabel } from '@/src/shared/copy/labels';
import { Field, PrimaryButton, SecondaryButton } from '@/src/shared/design/ui';
import { responsiveSheetStyle } from '@/src/shared/design/responsive-layout';
import { colors, radii, spacing, typography } from '@/src/shared/design/tokens';
import { Exercise, MuscleGroup } from '@/src/shared/types/domain';
import { getKeyboardAwareBottomSheetStyles, useKeyboardHeight } from '@/src/shared/utils/keyboard';

const EXERCISE_PAGE_SIZE = 20;
const PICKER_BODY_HEIGHT = 396;

type ExercisePickerView = 'exercises' | 'muscles';

export type ExercisePickerModalProps = {
  visible: boolean;
  title: string;
  excludedExerciseIds?: readonly string[];
  onClose: () => void;
  onCreateCustom?: (initialName: string) => void;
  onSelectExercise: (exercise: Exercise) => void;
  testIDPrefix: string;
  modalTestID?: string;
  backdropTestID?: string;
};

export function ExercisePickerModal({
  visible,
  title,
  excludedExerciseIds = [],
  onClose,
  onCreateCustom,
  onSelectExercise,
  testIDPrefix,
  modalTestID = `modal-${testIDPrefix}`,
  backdropTestID = `modal-${testIDPrefix}-backdrop`,
}: ExercisePickerModalProps) {
  const insets = useSafeAreaInsets();
  const { height: viewportHeight } = useWindowDimensions();
  const keyboardHeight = useKeyboardHeight(visible);
  const exerciseListRef = useRef<FlatList<Exercise> | null>(null);
  const [search, setSearch] = useState('');
  const [selectedMuscleGroup, setSelectedMuscleGroup] = useState<MuscleGroup | null>(null);
  const [view, setView] = useState<ExercisePickerView>('exercises');
  const [resultLimit, setResultLimit] = useState(EXERCISE_PAGE_SIZE);
  const keyboardStyles = getKeyboardAwareBottomSheetStyles({
    keyboardHeight,
    viewportHeight,
    safeAreaBottom: insets.bottom,
  });

  const resetState = () => {
    setSearch('');
    setSelectedMuscleGroup(null);
    setView('exercises');
    setResultLimit(EXERCISE_PAGE_SIZE);
  };

  useEffect(() => {
    if (!visible) {
      setSearch('');
      setSelectedMuscleGroup(null);
      setView('exercises');
      setResultLimit(EXERCISE_PAGE_SIZE);
    }
  }, [visible]);

  const queryResults = useMemo(() => {
    if (!visible || view !== 'exercises') {
      return [];
    }

    const excludedExerciseIdSet = new Set(excludedExerciseIds);
    return listExercises({
      search,
      muscleGroup: selectedMuscleGroup ?? 'all',
      excludedExerciseIds,
      limit: resultLimit + 1,
    }).filter((exercise) => !excludedExerciseIdSet.has(exercise.id));
  }, [excludedExerciseIds, resultLimit, search, selectedMuscleGroup, view, visible]);
  const hasMoreResults = queryResults.length > resultLimit;
  const visibleResults = hasMoreResults ? queryResults.slice(0, resultLimit) : queryResults;
  const selectedMuscleLabel = selectedMuscleGroup ? getMuscleGroupLabel(selectedMuscleGroup) : null;

  const resetResultWindow = () => {
    setResultLimit(EXERCISE_PAGE_SIZE);
    exerciseListRef.current?.scrollToOffset({ animated: false, offset: 0 });
  };

  const closePicker = () => {
    Keyboard.dismiss();
    resetState();
    onClose();
  };

  const handleRequestClose = () => {
    if (view === 'muscles') {
      setView('exercises');
      return;
    }

    closePicker();
  };

  const toggleMusclePicker = () => {
    Keyboard.dismiss();
    setView((current) => (current === 'muscles' ? 'exercises' : 'muscles'));
  };

  const selectMuscleGroup = (muscleGroup: MuscleGroup) => {
    setSelectedMuscleGroup(muscleGroup);
    resetResultWindow();
    setView('exercises');
  };

  const clearMuscleFilter = () => {
    setSelectedMuscleGroup(null);
    resetResultWindow();
    setView('exercises');
  };

  const handleSearchChange = (value: string) => {
    setSearch(value);
    resetResultWindow();
  };

  const renderExercise = ({ item }: { item: Exercise }) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Selecionar ${item.name}`}
      onPress={() => onSelectExercise(item)}
      style={({ pressed }) => [styles.listItem, pressed ? styles.listItemPressed : null]}
      testID={`item-${testIDPrefix}-${item.id}`}>
      <Text style={styles.listItemTitle}>{item.name}</Text>
      <Text style={styles.listItemSubtitle}>
        {getMuscleGroupLabel(item.muscleGroup)} · {getEquipmentLabel(item.equipment)}
      </Text>
    </Pressable>
  );

  const renderMuscleGroup = ({ item }: { item: MuscleGroup }) => {
    const selected = item === selectedMuscleGroup;

    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Filtrar por ${getMuscleGroupLabel(item)}`}
        accessibilityState={{ selected }}
        onPress={() => selectMuscleGroup(item)}
        style={({ pressed }) => [
          styles.muscleItem,
          selected ? styles.muscleItemSelected : null,
          pressed ? styles.listItemPressed : null,
        ]}
        testID={`item-${testIDPrefix}-muscle-${item}`}>
        <Text style={[styles.muscleItemLabel, selected ? styles.muscleItemLabelSelected : null]}>
          {getMuscleGroupLabel(item)}
        </Text>
        <Ionicons
          color={selected ? colors.primary : colors.textMuted}
          name={selected ? 'checkmark' : 'chevron-forward'}
          size={20}
        />
      </Pressable>
    );
  };

  const filterActive = selectedMuscleGroup !== null;
  const filterHighlighted = filterActive || view === 'muscles';
  const filterAccessibilityLabel = selectedMuscleLabel
    ? `Alterar filtro de grupo muscular primário, atual: ${selectedMuscleLabel}`
    : view === 'muscles'
      ? 'Voltar à lista de exercícios'
      : 'Filtrar por grupo muscular primário';

  return (
    <Modal
      animationType="slide"
      onRequestClose={handleRequestClose}
      testID={`${modalTestID}-root`}
      transparent
      visible={visible}>
      <Pressable
        onPress={closePicker}
        style={[styles.backdrop, keyboardStyles.backdropStyle]}
        testID={backdropTestID}>
        <Pressable
          onPress={() => undefined}
          style={[
            styles.card,
            responsiveSheetStyle,
            keyboardStyles.cardStyle,
            { paddingBottom: spacing.xxl + insets.bottom },
          ]}
          testID={modalTestID}>
          <View style={styles.header}>
            <View style={styles.headerCopy} testID={`header-copy-${testIDPrefix}`}>
              <Text style={styles.title}>{title}</Text>
              {view === 'exercises' && selectedMuscleLabel ? (
                <Text style={styles.filterStatus}>Grupo primário: {selectedMuscleLabel}</Text>
              ) : null}
            </View>

            <View style={styles.headerActions} testID={`header-${testIDPrefix}-actions`}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={filterAccessibilityLabel}
                accessibilityState={{ selected: filterActive }}
                onPress={toggleMusclePicker}
                style={({ pressed }) => [
                  styles.iconButton,
                  filterHighlighted ? styles.iconButtonActive : null,
                  pressed ? styles.iconButtonPressed : null,
                ]}
                testID={`btn-${testIDPrefix}-filter`}>
                <Ionicons
                  color={filterHighlighted ? colors.primary : colors.text}
                  name={filterHighlighted ? 'funnel' : 'funnel-outline'}
                  size={21}
                />
              </Pressable>

              {filterActive ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Limpar filtro de grupo muscular primário"
                  onPress={clearMuscleFilter}
                  style={({ pressed }) => [
                    styles.iconButton,
                    styles.iconButtonDanger,
                    pressed ? styles.iconButtonDangerPressed : null,
                  ]}
                  testID={`btn-${testIDPrefix}-clear-filter`}>
                  <Ionicons color={colors.danger} name="close" size={22} />
                </Pressable>
              ) : null}
            </View>
          </View>

          <View style={styles.body} testID={`body-${testIDPrefix}`}>
            {view === 'muscles' ? (
              <>
                <Text style={styles.musclePrompt}>Selecione um grupo primário</Text>
                <FlatList
                  contentContainerStyle={styles.listContent}
                  data={muscleGroups}
                  initialNumToRender={muscleGroups.length}
                  keyboardShouldPersistTaps="handled"
                  keyExtractor={(item) => item}
                  renderItem={renderMuscleGroup}
                  style={styles.list}
                  testID={`list-${testIDPrefix}-muscles`}
                />
              </>
            ) : (
              <>
                <Field
                  label="Buscar exercício"
                  measuredFocusDisabled
                  onChangeText={handleSearchChange}
                  placeholder="Digite o nome do exercício"
                  testID={`input-${testIDPrefix}-search`}
                  value={search}
                />
                <FlatList
                  contentContainerStyle={[
                    styles.listContent,
                    visibleResults.length === 0 ? styles.emptyListContent : null,
                  ]}
                  data={visibleResults}
                  initialNumToRender={EXERCISE_PAGE_SIZE}
                  keyboardShouldPersistTaps="handled"
                  keyExtractor={(item) => item.id}
                  ListEmptyComponent={
                    <Text style={styles.emptyMessage}>Nenhum exercício encontrado para esta busca e filtro.</Text>
                  }
                  maxToRenderPerBatch={EXERCISE_PAGE_SIZE}
                  onEndReached={() => {
                    if (hasMoreResults) {
                      setResultLimit((current) => current + EXERCISE_PAGE_SIZE);
                    }
                  }}
                  onEndReachedThreshold={0.35}
                  ref={exerciseListRef}
                  renderItem={renderExercise}
                  style={styles.list}
                  testID={`list-${testIDPrefix}-results`}
                  windowSize={5}
                />
              </>
            )}
          </View>

          <View style={styles.actions}>
            {onCreateCustom ? (
              <SecondaryButton
                label="Novo exercício"
                onPress={() => onCreateCustom(search.trim())}
                style={styles.flexButton}
                testID={`btn-${testIDPrefix}-new`}
              />
            ) : null}
            <PrimaryButton
              label="Fechar"
              onPress={closePicker}
              style={styles.flexButton}
              testID={`btn-${testIDPrefix}-close`}
            />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'flex-end',
  },
  card: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xxl,
    gap: spacing.md,
    maxHeight: '80%',
    borderTopWidth: 1,
    borderColor: colors.borderStrong,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 48,
  },
  headerCopy: {
    flex: 1,
    gap: spacing.xs,
  },
  title: {
    fontFamily: typography.heading,
    color: colors.text,
    fontSize: 22,
  },
  filterStatus: {
    fontFamily: typography.bodySemi,
    color: colors.primary,
    fontSize: 12,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: spacing.sm,
  },
  iconButton: {
    minWidth: 48,
    minHeight: 48,
    width: 48,
    height: 48,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.panel,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconButtonActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySurface,
  },
  iconButtonDanger: {
    borderColor: colors.danger,
    backgroundColor: 'rgba(255, 95, 124, 0.12)',
  },
  iconButtonDangerPressed: {
    opacity: 0.84,
  },
  iconButtonPressed: {
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceElevated,
  },
  body: {
    height: PICKER_BODY_HEIGHT,
    flexShrink: 1,
    gap: spacing.md,
  },
  musclePrompt: {
    fontFamily: typography.bodySemi,
    color: colors.primary,
    fontSize: 13,
  },
  list: {
    flex: 1,
    flexShrink: 1,
  },
  listContent: {
    gap: spacing.sm,
    paddingBottom: spacing.xs,
  },
  emptyListContent: {
    minHeight: 96,
    justifyContent: 'center',
  },
  listItem: {
    minHeight: 56,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceAlt,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    justifyContent: 'center',
    gap: spacing.xs,
  },
  listItemPressed: {
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceElevated,
  },
  listItemTitle: {
    fontFamily: typography.bodyStrong,
    color: colors.text,
    fontSize: 15,
  },
  listItemSubtitle: {
    fontFamily: typography.body,
    color: colors.textMuted,
    fontSize: 13,
  },
  muscleItem: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceAlt,
    paddingHorizontal: spacing.md,
    gap: spacing.md,
  },
  muscleItemSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySurface,
  },
  muscleItemLabel: {
    flex: 1,
    fontFamily: typography.bodyStrong,
    color: colors.text,
    fontSize: 15,
  },
  muscleItemLabelSelected: {
    color: colors.primary,
  },
  emptyMessage: {
    fontFamily: typography.body,
    color: colors.textMuted,
    fontSize: 14,
    textAlign: 'center',
    paddingHorizontal: spacing.lg,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  flexButton: {
    flex: 1,
  },
});
