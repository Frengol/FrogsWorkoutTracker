import React from 'react';
import { Keyboard, StyleSheet } from 'react-native';

jest.mock('@expo/vector-icons', () => {
  const ReactRuntime = require('react');
  const { Text } = require('react-native');

  return {
    Ionicons: ({ color, name }: { color: string; name: string }) =>
      ReactRuntime.createElement(Text, { accessibilityLabel: `icon-${name}`, style: { color } }, name),
  };
});

jest.mock('@/src/modules/exercises/service', () => ({
  listExercises: jest.fn(),
}));

import { ExercisePickerModal } from '@/src/modules/exercises/exercise-picker-modal';
import { listExercises } from '@/src/modules/exercises/service';
import { RESPONSIVE_CONTENT_MAX_WIDTH } from '@/src/shared/design/responsive-layout';
import { colors } from '@/src/shared/design/tokens';
import { Exercise, MuscleGroup } from '@/src/shared/types/domain';
import { act, fireEvent, render } from '@/tests/utils/render';

const createExercise = (index: number, muscleGroup: MuscleGroup): Exercise => ({
  id: `exercise-${index}`,
  createdAt: '2026-08-09T10:00:00.000Z',
  updatedAt: '2026-08-09T10:00:00.000Z',
  version: 1,
  schemaVersion: 15,
  remoteId: null,
  syncState: 'local_only',
  originDeviceId: 'device-1',
  slug: `exercise-${index}`,
  name: `${muscleGroup === 'back' ? 'Remada' : 'Supino'} ${String(index).padStart(2, '0')}`,
  muscleGroup,
  secondaryMuscles: [],
  equipment: muscleGroup === 'back' ? 'cable' : 'barbell',
  modality: 'strength',
  isCustom: false,
  instructions: '',
});

const exercises = [
  ...Array.from({ length: 25 }, (_, index) => createExercise(index + 1, 'back')),
  createExercise(26, 'chest'),
];

const filterExercises = ({
  search = '',
  muscleGroup = 'all',
  excludedExerciseIds = [],
  limit,
}: {
  search?: string;
  muscleGroup?: MuscleGroup | 'all';
  excludedExerciseIds?: readonly string[];
  limit?: number;
}) => {
  const normalizedSearch = search.trim().toLowerCase();
  const excludedIds = new Set(excludedExerciseIds);
  const filtered = exercises.filter(
    (exercise) =>
      !excludedIds.has(exercise.id) &&
      (muscleGroup === 'all' || exercise.muscleGroup === muscleGroup) &&
      (!normalizedSearch || exercise.name.toLowerCase().includes(normalizedSearch)),
  );

  return typeof limit === 'number' ? filtered.slice(0, limit) : filtered;
};

const createProps = () => ({
  visible: true,
  title: 'Adicionar exercício',
  excludedExerciseIds: ['exercise-1'],
  onClose: jest.fn(),
  onCreateCustom: jest.fn(),
  onSelectExercise: jest.fn(),
  testIDPrefix: 'exercise-picker',
});

describe('ExercisePickerModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (listExercises as jest.Mock).mockImplementation(filterExercises);
  });

  it('keeps the bottom sheet inside the shared wide-screen rail', () => {
    const screen = render(<ExercisePickerModal {...createProps()} />);
    const style = StyleSheet.flatten(screen.getByTestId('modal-exercise-picker').props.style);

    expect(style).toEqual(
      expect.objectContaining({ width: '100%', maxWidth: RESPONSIVE_CONTENT_MAX_WIDTH, alignSelf: 'center' }),
    );
  });

  it('queries only while visible and paginates matching exercises in blocks of 20', () => {
    const props = createProps();
    const screen = render(<ExercisePickerModal {...props} visible={false} />);

    expect(listExercises).not.toHaveBeenCalled();

    screen.rerender(<ExercisePickerModal {...props} visible />);

    expect(listExercises).toHaveBeenLastCalledWith(
      expect.objectContaining({
        excludedExerciseIds: ['exercise-1'],
        limit: 21,
        muscleGroup: 'all',
        search: '',
      }),
    );
    expect(screen.queryByTestId('item-exercise-picker-exercise-25')).toBeNull();

    act(() => {
      screen.getByTestId('list-exercise-picker-results').props.onEndReached();
    });

    expect(listExercises).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 41 }));
  });

  it('shows every primary muscle, combines the selected group with search and keeps footer actions visible', () => {
    const dismissKeyboard = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => undefined);
    const props = createProps();
    const screen = render(<ExercisePickerModal {...props} />);

    fireEvent.changeText(screen.getByTestId('input-exercise-picker-search'), 'Remada');
    const exerciseBodyStyle = StyleSheet.flatten(screen.getByTestId('body-exercise-picker').props.style);
    fireEvent.press(screen.getByTestId('btn-exercise-picker-filter'));

    expect(dismissKeyboard).toHaveBeenCalledTimes(1);
    const musclePrompt = screen.getByText('Selecione um grupo primário');
    expect(screen.queryByText('Buscar exercício')).toBeNull();
    expect(screen.queryByTestId('input-exercise-picker-search')).toBeNull();
    expect(StyleSheet.flatten(musclePrompt.props.style)).toEqual(expect.objectContaining({ color: colors.primary }));
    expect(screen.getByTestId('header-copy-exercise-picker').props.children.filter(Boolean)).toHaveLength(1);
    expect(StyleSheet.flatten(screen.getByTestId('body-exercise-picker').props.style)).toEqual(exerciseBodyStyle);
    expect(screen.getAllByTestId(/^item-exercise-picker-muscle-/)).toHaveLength(14);
    expect(screen.getByTestId('btn-exercise-picker-new')).toBeTruthy();
    expect(screen.getByTestId('btn-exercise-picker-close')).toBeTruthy();

    fireEvent.press(screen.getByTestId('item-exercise-picker-muscle-back'));

    expect(screen.getByText('Grupo primário: Costas')).toBeTruthy();
    expect(listExercises).toHaveBeenLastCalledWith(
      expect.objectContaining({ muscleGroup: 'back', search: 'Remada' }),
    );
    expect(screen.getByTestId('btn-exercise-picker-filter').props.accessibilityState).toEqual({ selected: true });
    expect(screen.getByTestId('btn-exercise-picker-clear-filter')).toBeTruthy();
    expect(screen.getByTestId('input-exercise-picker-search').props.value).toBe('Remada');

    dismissKeyboard.mockRestore();
  });

  it('restores the preserved search when leaving muscle selection without changing the filter', () => {
    const props = createProps();
    const screen = render(<ExercisePickerModal {...props} />);

    fireEvent.changeText(screen.getByTestId('input-exercise-picker-search'), 'Remada');
    fireEvent.press(screen.getByTestId('btn-exercise-picker-filter'));
    expect(screen.queryByTestId('input-exercise-picker-search')).toBeNull();

    fireEvent.press(screen.getByTestId('btn-exercise-picker-filter'));

    expect(screen.getByTestId('input-exercise-picker-search').props.value).toBe('Remada');
    expect(listExercises).toHaveBeenLastCalledWith(
      expect.objectContaining({ muscleGroup: 'all', search: 'Remada' }),
    );
  });

  it('clears only the muscle filter and restores the funnel to the rightmost slot', () => {
    const props = createProps();
    const screen = render(<ExercisePickerModal {...props} />);

    fireEvent.changeText(screen.getByTestId('input-exercise-picker-search'), 'Remada');
    fireEvent.press(screen.getByTestId('btn-exercise-picker-filter'));
    fireEvent.press(screen.getByTestId('item-exercise-picker-muscle-back'));

    expect(screen.getByTestId('input-exercise-picker-search').props.value).toBe('Remada');
    const clearFilterButton = screen.getByTestId('btn-exercise-picker-clear-filter');
    const clearFilterStyle = StyleSheet.flatten(
      typeof clearFilterButton.props.style === 'function'
        ? clearFilterButton.props.style({ pressed: false })
        : clearFilterButton.props.style,
    );
    const clearFilterIcon = screen.getByLabelText('icon-close');
    expect(clearFilterStyle).toEqual(expect.objectContaining({ borderColor: colors.danger }));
    expect(StyleSheet.flatten(clearFilterIcon.props.style)).toEqual(expect.objectContaining({ color: colors.danger }));

    fireEvent.press(clearFilterButton);

    expect(screen.queryByTestId('btn-exercise-picker-clear-filter')).toBeNull();
    expect(screen.queryByText('Grupo primário: Costas')).toBeNull();
    expect(listExercises).toHaveBeenLastCalledWith(
      expect.objectContaining({ muscleGroup: 'all', search: 'Remada' }),
    );
    expect(screen.getByTestId('header-exercise-picker-actions').props.children.filter(Boolean)).toHaveLength(1);
  });

  it('returns from muscle selection on request close before closing the picker', () => {
    const props = createProps();
    const screen = render(<ExercisePickerModal {...props} />);

    fireEvent.press(screen.getByTestId('btn-exercise-picker-filter'));
    fireEvent(screen.getByTestId('modal-exercise-picker-root'), 'requestClose');

    expect(props.onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('list-exercise-picker-results')).toBeTruthy();

    fireEvent(screen.getByTestId('modal-exercise-picker-root'), 'requestClose');
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('resets search, muscle and submode after closing and exposes accessible 48dp controls', () => {
    const props = createProps();
    const screen = render(<ExercisePickerModal {...props} />);

    fireEvent.changeText(screen.getByTestId('input-exercise-picker-search'), 'Remada');
    fireEvent.press(screen.getByTestId('btn-exercise-picker-filter'));
    fireEvent.press(screen.getByTestId('item-exercise-picker-muscle-back'));

    const filterButton = screen.getByTestId('btn-exercise-picker-filter');
    const filterStyle = StyleSheet.flatten(
      typeof filterButton.props.style === 'function'
        ? filterButton.props.style({ pressed: false })
        : filterButton.props.style,
    );
    expect(filterStyle).toEqual(expect.objectContaining({ minHeight: 48, minWidth: 48 }));
    expect(filterButton.props.accessibilityLabel).toContain('Costas');

    screen.rerender(<ExercisePickerModal {...props} visible={false} />);
    screen.rerender(<ExercisePickerModal {...props} visible />);

    expect(screen.getByTestId('input-exercise-picker-search').props.value).toBe('');
    expect(screen.queryByTestId('btn-exercise-picker-clear-filter')).toBeNull();
    expect(screen.queryByText('Grupo primário: Costas')).toBeNull();
  });

  it('renders an empty state and delegates selection and custom creation without closing itself', () => {
    (listExercises as jest.Mock).mockReturnValue([]);
    const props = createProps();
    const screen = render(<ExercisePickerModal {...props} />);

    expect(screen.getByText('Nenhum exercício encontrado para esta busca e filtro.')).toBeTruthy();

    (listExercises as jest.Mock).mockImplementation(filterExercises);
    fireEvent.changeText(screen.getByTestId('input-exercise-picker-search'), 'Supino 26');
    fireEvent.press(screen.getByTestId('item-exercise-picker-exercise-26'));
    expect(props.onSelectExercise).toHaveBeenCalledWith(expect.objectContaining({ id: 'exercise-26' }));
    expect(props.onClose).not.toHaveBeenCalled();

    fireEvent.press(screen.getByTestId('btn-exercise-picker-new'));
    expect(props.onCreateCustom).toHaveBeenCalledWith('Supino 26');
    expect(props.onClose).not.toHaveBeenCalled();
  });
});
