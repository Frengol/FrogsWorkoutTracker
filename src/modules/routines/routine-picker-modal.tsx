import { useEffect, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { listRoutines } from '@/src/modules/routines/service';
import { PrimaryButton } from '@/src/shared/design/ui';
import { responsiveSheetStyle } from '@/src/shared/design/responsive-layout';
import { colors, radii, spacing, typography } from '@/src/shared/design/tokens';

const PICKER_BODY_HEIGHT = 396;

export type RoutinePickerItem = ReturnType<typeof listRoutines>[number];

export type RoutinePickerModalProps = {
  visible: boolean;
  title: string;
  onClose: () => void;
  onSelectRoutine: (routine: RoutinePickerItem) => void;
  testIDPrefix: string;
};

const formatExercisesCount = (count: number) => (count === 1 ? '1 exercício' : `${count} exercícios`);

const getRoutineSubtitle = (routine: RoutinePickerItem) =>
  [routine.folder_name, formatExercisesCount(routine.exercises_count)].filter(Boolean).join(' · ');

export function RoutinePickerModal({ visible, title, onClose, onSelectRoutine, testIDPrefix }: RoutinePickerModalProps) {
  const insets = useSafeAreaInsets();
  const [routines, setRoutines] = useState<RoutinePickerItem[]>([]);

  useEffect(() => {
    if (visible) {
      setRoutines(listRoutines());
    }
  }, [visible]);

  return (
    <Modal animationType="slide" onRequestClose={onClose} transparent visible={visible} testID={`modal-${testIDPrefix}`}>
      <Pressable onPress={onClose} style={styles.backdrop} testID={`backdrop-${testIDPrefix}`}>
        <Pressable
          onPress={() => undefined}
          style={[styles.card, responsiveSheetStyle, { paddingBottom: spacing.xxl + insets.bottom }]}
          testID={`card-${testIDPrefix}`}>
          <Text style={styles.title}>{title}</Text>

          <View style={styles.body}>
            <FlatList
              contentContainerStyle={[styles.listContent, routines.length === 0 ? styles.emptyListContent : null]}
              data={routines}
              keyExtractor={(item) => item.id}
              ListEmptyComponent={<Text style={styles.emptyMessage}>Nenhuma rotina na Biblioteca.</Text>}
              renderItem={({ item }) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Escolher rotina ${item.name}`}
                  onPress={() => onSelectRoutine(item)}
                  style={({ pressed }) => [styles.listItem, pressed ? styles.listItemPressed : null]}
                  testID={`item-${testIDPrefix}-${item.id}`}>
                  <Text style={styles.listItemTitle}>{item.name}</Text>
                  <Text style={styles.listItemSubtitle}>{getRoutineSubtitle(item)}</Text>
                </Pressable>
              )}
              style={styles.list}
              testID={`list-${testIDPrefix}`}
            />
          </View>

          <PrimaryButton label="Fechar" onPress={onClose} testID={`btn-${testIDPrefix}-close`} />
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
  title: {
    fontFamily: typography.heading,
    color: colors.text,
    fontSize: 22,
  },
  body: {
    height: PICKER_BODY_HEIGHT,
    flexShrink: 1,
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
  emptyMessage: {
    fontFamily: typography.body,
    color: colors.textMuted,
    fontSize: 14,
    textAlign: 'center',
    paddingHorizontal: spacing.lg,
  },
});
