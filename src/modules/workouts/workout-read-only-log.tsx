import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { isCardioExercise, usesCardioMachineFields } from '@/src/modules/workouts/cardio';
import { getEquipmentLabel, getMuscleGroupLabel, getWorkoutTitleLabel } from '@/src/shared/copy/labels';
import { colors, radii, spacing, typography } from '@/src/shared/design/tokens';
import { Card } from '@/src/shared/design/ui';
import { WorkoutLiveModel, WorkoutLiveSetEntry } from '@/src/shared/types/domain';
import { formatDuration } from '@/src/shared/utils/date';
import { formatDistance } from '@/src/shared/utils/format';

const formatReadOnlyNumber = (value?: number | null) => {
  if (value == null || Number.isNaN(value)) {
    return '--';
  }

  return new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(value);
};

const formatReadOnlyDuration = (value?: number | null) => (value == null ? '--' : formatDuration(value));

const ReadOnlyMetric = ({ label, value }: { label: string; value: string }) => (
  <View style={styles.cardioMetric}>
    <Text style={styles.fieldLabel}>{label}</Text>
    <Text style={styles.fieldValue}>{value}</Text>
  </View>
);

const StrengthSets = ({ sets }: { sets: WorkoutLiveSetEntry[] }) => (
  <View style={styles.strengthTable}>
    <View style={styles.tableHeader}>
      <Text style={[styles.tableHeaderText, styles.seriesColumn]}>Série</Text>
      <Text style={[styles.tableHeaderText, styles.valueColumn]}>Kg</Text>
      <Text style={[styles.tableHeaderText, styles.valueColumn]}>Reps</Text>
    </View>
    {sets.map((set) => (
      <View key={set.id} style={styles.setRow} testID={`row-workout-detail-set-${set.id}`}>
        <View style={styles.seriesColumn}>
          <View style={styles.seriesBadge}>
            <Text style={styles.seriesValue}>{set.seriesLabel}</Text>
          </View>
        </View>
        <Text style={[styles.setValue, styles.valueColumn]}>{formatReadOnlyNumber(set.weightKg)}</Text>
        <Text style={[styles.setValue, styles.valueColumn]}>{formatReadOnlyNumber(set.reps)}</Text>
      </View>
    ))}
  </View>
);

const CardioSets = ({
  sets,
  showsElevation,
}: {
  sets: WorkoutLiveSetEntry[];
  showsElevation: boolean;
}) => (
  <View style={styles.cardioRecords}>
    {sets.map((set, index) => (
      <View key={set.id} style={styles.cardioRecord} testID={`block-workout-detail-cardio-${set.id}`}>
        {sets.length > 1 ? <Text style={styles.cardioRecordLabel}>Registro {index + 1}</Text> : null}
        <View style={styles.cardioGrid}>
          <ReadOnlyMetric label="Duração" value={formatReadOnlyDuration(set.durationSeconds)} />
          <ReadOnlyMetric label="Distância" value={formatDistance(set.distanceMeters)} />
          <ReadOnlyMetric label="Velocidade" value={formatReadOnlyNumber(set.speed)} />
          {showsElevation ? <ReadOnlyMetric label="Elevação / nível" value={formatReadOnlyNumber(set.elevation)} /> : null}
        </View>
      </View>
    ))}
  </View>
);

export const WorkoutReadOnlyLog = ({ model, onEdit }: { model: WorkoutLiveModel; onEdit: () => void }) => {
  const completedExercises = model.exercises
    .map((exercise) => ({
      ...exercise,
      completedSets: exercise.sets.filter((set) => set.isCompleted),
    }))
    .filter((exercise) => exercise.completedSets.length > 0);

  return (
    <Card variant="muted" testID="card-workout-detail-training">
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Treino</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Editar treino ${getWorkoutTitleLabel(model.workout.title, model.workout.source)}`}
          hitSlop={6}
          onPress={onEdit}
          style={styles.editButton}
          testID="btn-workout-detail-edit">
          <Ionicons color={colors.textMuted} name="pencil-outline" size={16} />
        </Pressable>
      </View>

      {completedExercises.length === 0 ? (
        <Text style={styles.emptyText}>Nenhum registro concluído neste treino.</Text>
      ) : (
        completedExercises.map((exercise, index) => {
          const cardioExercise = isCardioExercise(exercise.exercise);

          return (
            <View
              key={exercise.workoutExercise.id}
              style={[styles.exerciseBlock, index > 0 ? styles.exerciseBlockSeparated : null]}
              testID={`block-workout-detail-exercise-${exercise.workoutExercise.id}`}>
              <View style={styles.exerciseHeader}>
                <Text numberOfLines={2} style={styles.exerciseTitle}>
                  {exercise.exercise.name}
                </Text>
                <Text style={styles.exerciseSubtitle}>
                  {getMuscleGroupLabel(exercise.exercise.muscleGroup)} · {getEquipmentLabel(exercise.exercise.equipment)}
                </Text>
              </View>

              {cardioExercise ? (
                <CardioSets
                  sets={exercise.completedSets}
                  showsElevation={usesCardioMachineFields(exercise.exercise)}
                />
              ) : (
                <StrengthSets sets={exercise.completedSets} />
              )}
            </View>
          );
        })
      )}
    </Card>
  );
};

const styles = StyleSheet.create({
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  sectionTitle: {
    flex: 1,
    fontFamily: typography.heading,
    color: colors.text,
    fontSize: 18,
  },
  editButton: {
    width: 34,
    height: 34,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.panel,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    fontFamily: typography.body,
    color: colors.textMuted,
    fontSize: 14,
    lineHeight: 20,
  },
  exerciseBlock: {
    gap: spacing.sm,
  },
  exerciseBlockSeparated: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing.md,
  },
  exerciseHeader: {
    gap: spacing.xs,
  },
  exerciseTitle: {
    fontFamily: typography.bodySemi,
    color: colors.text,
    fontSize: 15,
    lineHeight: 20,
  },
  exerciseSubtitle: {
    fontFamily: typography.body,
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 17,
  },
  strengthTable: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.sm,
    overflow: 'hidden',
    backgroundColor: colors.panel,
  },
  tableHeader: {
    minHeight: 28,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    backgroundColor: colors.input,
  },
  tableHeaderText: {
    fontFamily: typography.bodySemi,
    color: colors.textTertiary,
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    textAlign: 'center',
  },
  setRow: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  seriesColumn: {
    width: 52,
    alignItems: 'center',
  },
  seriesBadge: {
    width: 32,
    minHeight: 26,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  seriesValue: {
    fontFamily: typography.bodyStrong,
    color: colors.text,
    fontSize: 12,
  },
  valueColumn: {
    flex: 1,
  },
  setValue: {
    fontFamily: typography.bodySemi,
    color: colors.text,
    fontSize: 13,
    textAlign: 'center',
  },
  cardioRecords: {
    gap: spacing.sm,
  },
  cardioRecord: {
    gap: spacing.xs,
  },
  cardioRecordLabel: {
    fontFamily: typography.bodySemi,
    color: colors.textTertiary,
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  cardioGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  cardioMetric: {
    flexGrow: 1,
    flexBasis: '45%',
    minWidth: 112,
    gap: spacing.xs,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.sm,
    backgroundColor: colors.panel,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
  },
  fieldLabel: {
    fontFamily: typography.bodySemi,
    color: colors.textTertiary,
    fontSize: 10,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  fieldValue: {
    fontFamily: typography.bodySemi,
    color: colors.text,
    fontSize: 13,
  },
});
