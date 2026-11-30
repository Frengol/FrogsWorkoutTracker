import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  GestureResponderEvent,
  Image,
  Linking,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { exportWorkoutCsv, pickAndImportWorkoutCsvData } from '@/src/modules/data-transfer/service';
import { createProfileFeatureTour } from '@/src/modules/feature-tours/definitions';
import { useContextualFeatureTour } from '@/src/modules/feature-tours/use-contextual-feature-tour';
import { getHistoryMenuPosition } from '@/src/modules/profile/history-menu-position';
import { RoutinePickerItem, RoutinePickerModal } from '@/src/modules/routines/routine-picker-modal';
import {
  deleteCompletedWorkoutHistory,
  listCompletedWorkoutsHistory,
  replaceRoutineFromWorkout,
  saveWorkoutAsRoutine,
} from '@/src/modules/workouts/service';
import { formatWorkoutSessionDateLabel, getWorkoutSessionDurationLine } from '@/src/modules/workouts/session-meta';
import { useAppBootstrap } from '@/src/shared/config/app-bootstrap';
import { consumeProfileSuccessNotice } from '@/src/shared/config/profile-success-notice';
import { VOLUNTARY_CONTRIBUTION_URL } from '@/src/shared/config/voluntary-contribution';
import { getWorkoutTitleLabel } from '@/src/shared/copy/labels';
import { AppDatePickerModal } from '@/src/shared/design/app-date-picker';
import { useAppDialog } from '@/src/shared/design/app-dialog';
import { FeatureTourTarget } from '@/src/shared/design/feature-tour';
import { responsiveDialogStyle } from '@/src/shared/design/responsive-layout';
import { colors, radii, spacing, typography } from '@/src/shared/design/tokens';
import { AppScreen, Card, EmptyState, Field, HeaderIconButton, PrimaryButton, ScreenHeader, SecondaryButton, SectionTitle } from '@/src/shared/design/ui';
import { routes } from '@/src/shared/navigation/routes';
import { formatDuration } from '@/src/shared/utils/date';
import { getKeyboardAwareBottomSheetStyles, useKeyboardHeight } from '@/src/shared/utils/keyboard';

const HISTORY_PAGE_SIZE = 5;
const HISTORY_MENU_WIDTH = 136;
const HISTORY_MENU_HEIGHT = 144;
const HISTORY_MENU_HEIGHT_WITH_ROUTINE = 192;
const HISTORY_MENU_BUTTON_SIZE = 34;
const voluntaryContributionImage = require('../../assets/images/donate.png');

type OpenHistoryMenuState = {
  workoutId: string;
  title: string;
  source: string;
  anchorX: number;
  anchorY: number;
  anchorWidth: number;
  anchorHeight: number;
};

type CreateRoutineModalState = {
  workoutId: string;
  workoutTitle: string;
  name: string;
};

type UpdateRoutinePickerState = {
  workoutId: string;
  workoutTitle: string;
};

type HistoryItem = ReturnType<typeof listCompletedWorkoutsHistory>[number];

const formatDateKey = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
};

const formatDateLabel = (date: Date | null) => {
  if (!date) {
    return '--';
  }

  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
};

const formatHistoryExerciseMeta = (exercise: {
  muscleGroup: string;
  durationSeconds?: number | null;
  setsCount: number;
}) => {
  if (exercise.muscleGroup === 'cardio') {
    return exercise.durationSeconds && exercise.durationSeconds > 0 ? formatDuration(exercise.durationSeconds) : '--';
  }

  return `${exercise.setsCount} ${exercise.setsCount === 1 ? 'série' : 'séries'}`;
};

export default function ProfileScreen() {
  const dialog = useAppDialog();
  const { displayName, refresh: refreshBootstrap } = useAppBootstrap();
  const insets = useSafeAreaInsets();
  const { width: viewportWidth, height: viewportHeight } = useWindowDimensions();
  const historyMenuButtonRefs = useRef<Record<string, View | null>>({});
  const historyListRef = useRef<FlatList<HistoryItem> | null>(null);
  const currentScrollOffsetRef = useRef(0);
  const tourInitialScrollOffsetRef = useRef(0);
  const [historyItems, setHistoryItems] = useState(() =>
    listCompletedWorkoutsHistory({
      limit: HISTORY_PAGE_SIZE,
      offset: 0,
    }),
  );
  const [historyOffset, setHistoryOffset] = useState(historyItems.length);
  const [hasMoreHistory, setHasMoreHistory] = useState(historyItems.length === HISTORY_PAGE_SIZE);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isDateFilterEnabled, setIsDateFilterEnabled] = useState(false);
  const [dateFrom, setDateFrom] = useState<Date | null>(null);
  const [dateTo, setDateTo] = useState<Date | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);
  const [pickerField, setPickerField] = useState<'from' | 'to' | null>(null);
  const [openHistoryMenu, setOpenHistoryMenu] = useState<OpenHistoryMenuState | null>(null);
  const [createRoutineModal, setCreateRoutineModal] = useState<CreateRoutineModalState | null>(null);
  const [createRoutineError, setCreateRoutineError] = useState('');
  const [isCreatingRoutine, setIsCreatingRoutine] = useState(false);
  const [updateRoutinePicker, setUpdateRoutinePicker] = useState<UpdateRoutinePickerState | null>(null);
  const [isImportingWorkoutCsv, setIsImportingWorkoutCsv] = useState(false);
  const [historyImportFeedback, setHistoryImportFeedback] = useState('');
  const [profileSuccessNotice, setProfileSuccessNotice] = useState('');
  const ensureProfileSettingsVisible = useCallback(
    () =>
      new Promise<void>((resolve) => {
        historyListRef.current?.scrollToOffset({
          offset: 0,
          animated: false,
        });
        setTimeout(resolve, 0);
      }),
    [],
  );
  const ensureFirstHistoryVisible = useCallback(
    () =>
      new Promise<void>((resolve) => {
        if (historyItems.length > 0) {
          historyListRef.current?.scrollToIndex({
            index: 0,
            animated: false,
            viewPosition: 0.18,
          });
        }
        setTimeout(resolve, 0);
      }),
    [historyItems.length],
  );
  const contextualProfileTour = useMemo(
    () => {
      const definition = createProfileFeatureTour({ hasHistory: historyItems.length > 0 });

      return {
        ...definition,
        onStart: () => {
          tourInitialScrollOffsetRef.current = currentScrollOffsetRef.current;
        },
        onExit: () => {
          historyListRef.current?.scrollToOffset({
            offset: tourInitialScrollOffsetRef.current,
            animated: false,
          });
        },
      };
    },
    [historyItems.length],
  );
  useContextualFeatureTour(contextualProfileTour);
  const historyListBottomPadding = spacing.xxl + Math.max(insets.bottom, spacing.md) + 64;
  const createRoutineKeyboardHeight = useKeyboardHeight(createRoutineModal != null);
  const createRoutineKeyboardStyles = getKeyboardAwareBottomSheetStyles({
    keyboardHeight: createRoutineKeyboardHeight,
    viewportHeight,
    safeAreaBottom: insets.bottom,
  });
  const shouldUseCompactHistoryActions = viewportWidth < 390;
  const historyMenuFrame = useMemo(() => {
    if (!openHistoryMenu) {
      return null;
    }

    const menuHeight = openHistoryMenu.source === 'empty' ? HISTORY_MENU_HEIGHT_WITH_ROUTINE : HISTORY_MENU_HEIGHT;

    return getHistoryMenuPosition({
      ...openHistoryMenu,
      viewportWidth,
      viewportHeight,
      menuWidth: HISTORY_MENU_WIDTH,
      menuHeight,
      insets,
    });
  }, [insets, openHistoryMenu, viewportHeight, viewportWidth]);

  const appliedRange = useMemo(() => {
    if (!isDateFilterEnabled || !dateFrom || !dateTo) {
      return null;
    }

    if (dateFrom.getTime() > dateTo.getTime()) {
      return 'invalid' as const;
    }

    return {
      dateFrom: formatDateKey(dateFrom),
      dateTo: formatDateKey(dateTo),
    };
  }, [dateFrom, dateTo, isDateFilterEnabled]);

  const refreshHistory = useCallback(() => {
    setOpenHistoryMenu(null);
    const nextItems = listCompletedWorkoutsHistory({
      limit: HISTORY_PAGE_SIZE,
      offset: 0,
      dateFrom: appliedRange && appliedRange !== 'invalid' ? appliedRange.dateFrom : null,
      dateTo: appliedRange && appliedRange !== 'invalid' ? appliedRange.dateTo : null,
    });
    setHistoryItems(nextItems);
    setHistoryOffset(nextItems.length);
    setHasMoreHistory(nextItems.length === HISTORY_PAGE_SIZE);
    setIsLoadingMore(false);
  }, [appliedRange]);

  useFocusEffect(
    useCallback(() => {
      refreshHistory();
      const nextNotice = consumeProfileSuccessNotice();
      if (nextNotice) {
        setProfileSuccessNotice(nextNotice);
      }
    }, [refreshHistory]),
  );

  useEffect(() => {
    if (appliedRange === 'invalid') {
      setDateError('A data inicial não pode ser maior que a data final.');
      return;
    }

    setDateError(null);
    refreshHistory();
  }, [appliedRange, isDateFilterEnabled, refreshHistory]);

  useEffect(() => {
    if (!historyImportFeedback) {
      return undefined;
    }

    const timeoutId = setTimeout(() => {
      setHistoryImportFeedback('');
    }, 10000);

    return () => clearTimeout(timeoutId);
  }, [historyImportFeedback]);

  useEffect(() => {
    if (!profileSuccessNotice) {
      return undefined;
    }

    const timeoutId = setTimeout(() => {
      setProfileSuccessNotice('');
    }, 10000);

    return () => clearTimeout(timeoutId);
  }, [profileSuccessNotice]);

  const handleLoadMore = useCallback(() => {
    if (isLoadingMore || !hasMoreHistory) {
      return;
    }

    setIsLoadingMore(true);
    const nextItems = listCompletedWorkoutsHistory({
      limit: HISTORY_PAGE_SIZE,
      offset: historyOffset,
      dateFrom: appliedRange && appliedRange !== 'invalid' ? appliedRange.dateFrom : null,
      dateTo: appliedRange && appliedRange !== 'invalid' ? appliedRange.dateTo : null,
    });

    setHistoryItems((currentItems) => [...currentItems, ...nextItems]);
    setHistoryOffset((currentOffset) => currentOffset + nextItems.length);
    setHasMoreHistory(nextItems.length === HISTORY_PAGE_SIZE);
    setIsLoadingMore(false);
  }, [appliedRange, hasMoreHistory, historyOffset, isLoadingMore]);

  const handleToggleDateFilter = () => {
    setOpenHistoryMenu(null);

    if (isDateFilterEnabled) {
      setIsDateFilterEnabled(false);
      setDateFrom(null);
      setDateTo(null);
      setDateError(null);
      return;
    }

    setIsDateFilterEnabled(true);
    setDateError(null);
  };

  const handleDateConfirm = (selectedDate: Date) => {
    const targetField = pickerField;
    setPickerField(null);

    if (!targetField) {
      return;
    }

    if (targetField === 'from') {
      setDateFrom(selectedDate);
    } else {
      setDateTo(selectedDate);
    }
  };

  const handleDeleteWorkout = async (workoutId: string) => {
    setOpenHistoryMenu(null);
    const confirmed = await dialog.confirm({
      title: 'Excluir treinamento',
      message: 'Deseja remover este treino do histórico?',
      confirmLabel: 'Excluir',
      tone: 'danger',
    });

    if (!confirmed) {
      return;
    }

    deleteCompletedWorkoutHistory(workoutId);
    refreshHistory();
  };

  const handleImportWorkoutCsv = async () => {
    setOpenHistoryMenu(null);
    setIsImportingWorkoutCsv(true);
    setHistoryImportFeedback('');

    try {
      const result = await pickAndImportWorkoutCsvData();
      if (!result) {
        setHistoryImportFeedback('Importação cancelada.');
        return;
      }

      if (result.errors.length > 0 || result.status === 'failed' || result.status === 'blocked_duplicate') {
        setHistoryImportFeedback(result.errors.length > 0 ? result.errors.join('\n') : 'Não foi possível importar o treino.');
        return;
      }

      refreshBootstrap();
      refreshHistory();

      if (result.status === 'pending_review' && result.reviewJobId) {
        setHistoryImportFeedback('Importação pronta para revisar exercícios importados.');
        router.push(routes.settingsImportReview(result.reviewJobId, { returnTo: 'profile' }));
        return;
      }

      const insertedLabel = `${result.insertedCount} ${result.insertedCount === 1 ? 'item adicionado' : 'itens adicionados'}`;
      const skippedLabel = `${result.skippedCount} ${result.skippedCount === 1 ? 'ignorado' : 'ignorados'}`;
      setHistoryImportFeedback(`Importação concluída: ${insertedLabel}, ${skippedLabel}.`);
    } catch (error) {
      setHistoryImportFeedback(error instanceof Error ? error.message : 'Não foi possível importar o treino.');
    } finally {
      setIsImportingWorkoutCsv(false);
    }
  };

  const handleShareHistoryWorkout = async (workoutId: string) => {
    setOpenHistoryMenu(null);
    setHistoryImportFeedback('');

    try {
      await exportWorkoutCsv(workoutId);
      setHistoryImportFeedback('CSV do treino pronto para compartilhar.');
    } catch (error) {
      setHistoryImportFeedback(error instanceof Error ? error.message : 'Não foi possível compartilhar o treino.');
    }
  };

  const handleOpenCreateRoutineModal = (workoutId: string, workoutTitle: string) => {
    setOpenHistoryMenu(null);
    setHistoryImportFeedback('');
    setCreateRoutineError('');
    setCreateRoutineModal({
      workoutId,
      workoutTitle,
      name: workoutTitle,
    });
  };

  const handleCancelCreateRoutine = () => {
    setCreateRoutineModal(null);
    setCreateRoutineError('');
    setIsCreatingRoutine(false);
  };

  const handleConfirmCreateRoutine = () => {
    if (!createRoutineModal) {
      return;
    }

    const trimmedName = createRoutineModal.name.trim();
    if (!trimmedName) {
      setCreateRoutineError('Informe um nome para criar a rotina.');
      return;
    }

    try {
      setIsCreatingRoutine(true);
      const routineId = saveWorkoutAsRoutine(createRoutineModal.workoutId, trimmedName);
      if (!routineId) {
        throw new Error('Não foi possível criar a rotina.');
      }

      setCreateRoutineModal(null);
      setCreateRoutineError('');
      setHistoryImportFeedback('Rotina criada na Biblioteca.');
    } catch (error) {
      setCreateRoutineError(error instanceof Error ? error.message : 'Não foi possível criar a rotina.');
    } finally {
      setIsCreatingRoutine(false);
    }
  };

  const handleOpenUpdateRoutinePicker = (workoutId: string, workoutTitle: string) => {
    setOpenHistoryMenu(null);
    setHistoryImportFeedback('');
    setUpdateRoutinePicker({ workoutId, workoutTitle });
  };

  const handleSelectRoutineToUpdate = async (routine: RoutinePickerItem) => {
    if (!updateRoutinePicker) {
      return;
    }

    const { workoutId } = updateRoutinePicker;
    setUpdateRoutinePicker(null);
    const confirmed = await dialog.confirm({
      title: 'Atualizar rotina',
      message: `Substituir os exercícios de “${routine.name}” pelos deste treino? O nome e a pasta da rotina continuam iguais.`,
      confirmLabel: 'Atualizar',
      tone: 'danger',
    });

    if (!confirmed) {
      return;
    }

    try {
      const routineId = replaceRoutineFromWorkout(workoutId, routine.id);
      if (!routineId) {
        throw new Error('Não foi possível atualizar a rotina.');
      }

      setHistoryImportFeedback(`Rotina “${routine.name}” atualizada.`);
    } catch (error) {
      setHistoryImportFeedback(error instanceof Error ? error.message : 'Não foi possível atualizar a rotina.');
    }
  };

  const handleOpenVoluntaryContribution = async () => {
    setOpenHistoryMenu(null);

    try {
      await Linking.openURL(VOLUNTARY_CONTRIBUTION_URL);
    } catch {
      await dialog.alert({
        title: 'Não foi possível abrir o Mercado Pago',
        message: 'Tente novamente em instantes ou abra o link pelo navegador.',
      });
    }
  };

  const handleOpenHistoryMenu = useCallback(
    (workoutId: string, title: string, source: string, event: GestureResponderEvent) => {
      if (typeof event.stopPropagation === 'function') {
        event.stopPropagation();
      }

      if (openHistoryMenu?.workoutId === workoutId) {
        setOpenHistoryMenu(null);
        return;
      }

      const openWithAnchor = (anchorX: number, anchorY: number, anchorWidth: number, anchorHeight: number) => {
        setOpenHistoryMenu({
          workoutId,
          title,
          source,
          anchorX,
          anchorY,
          anchorWidth,
          anchorHeight,
        });
      };

      const fallbackAnchor = () => {
        const centerX = event.nativeEvent.pageX;
        const centerY = event.nativeEvent.pageY;

        openWithAnchor(
          centerX - HISTORY_MENU_BUTTON_SIZE / 2,
          centerY - HISTORY_MENU_BUTTON_SIZE / 2,
          HISTORY_MENU_BUTTON_SIZE,
          HISTORY_MENU_BUTTON_SIZE,
        );
      };

      // Open immediately from the touch point so the menu never waits on a flaky native measurement.
      fallbackAnchor();

      const anchorNode = historyMenuButtonRefs.current[workoutId];

      if (!anchorNode || typeof anchorNode.measureInWindow !== 'function') {
        return;
      }

      anchorNode.measureInWindow((anchorX, anchorY, anchorWidth, anchorHeight) => {
        if (!Number.isFinite(anchorX) || !Number.isFinite(anchorY)) {
          return;
        }

        openWithAnchor(anchorX, anchorY, anchorWidth, anchorHeight);
      });
    },
    [openHistoryMenu],
  );

  const header = (
    <View style={styles.headerContent}>
      <ScreenHeader
        eyebrow="Perfil"
        title={displayName}
        subtitle="Seu perfil, preferências do treino e histórico ficam aqui."
      />

      <Card variant="spotlight">
        <Text style={styles.sectionLead}>Frogs Workout Tracker</Text>
        <Text style={styles.paragraph}>
          O Frogs guarda treinos, histórico e progresso localmente no seu aparelho, sem exigir conta ou compartilhamento dos seus
          dados :)
        </Text>
        <View style={styles.buttonRow}>
          <FeatureTourTarget
            id="tour-profile-settings"
            ensureVisible={ensureProfileSettingsVisible}
            style={styles.flexButton}>
            <SecondaryButton
              label="Configurações"
              onPress={() => router.push(routes.settings())}
              testID="btn-profile-settings"
            />
          </FeatureTourTarget>
          <PrimaryButton
            label="Privacidade e dados"
            onPress={() => router.push(routes.settingsData())}
            style={styles.flexButton}
            testID="btn-profile-data"
          />
        </View>
      </Card>

      <Card style={styles.contributionCard} testID="card-profile-voluntary-contribution">
        <View style={styles.contributionTopRow}>
          <Image
            accessibilityLabel="Imagem de apoio ao projeto"
            accessible
            resizeMode="contain"
            source={voluntaryContributionImage}
            style={styles.contributionImage}
          />
          <View style={styles.contributionBody}>
            <Text style={styles.contributionTitle}>Apoie o Frogs</Text>
            <Text style={styles.contributionDescription}>
              O app é 100% gratuito e open source.{'\n'}Sua contribuição é opcional, externa, vai 100% para o desenvolvedor e não libera recursos extras.
            </Text>
          </View>
        </View>
        <View style={styles.contributionFooter}>
          <PrimaryButton
            label="Apoiar via Mercado Pago"
            onPress={() => {
              handleOpenVoluntaryContribution().catch(() => undefined);
            }}
            style={styles.contributionButton}
            testID="btn-profile-voluntary-contribution"
          />
          <Text style={styles.contributionHint}>Escolha qualquer valor no Mercado Pago.</Text>
        </View>
      </Card>

      <View style={styles.sectionRow}>
        <View style={styles.sectionTitleContainer}>
          <SectionTitle>Treinamentos</SectionTitle>
        </View>
        <View style={styles.sectionActions}>
          <HeaderIconButton
            iconName="download-outline"
            accessibilityLabel="Importar treino CSV"
            onPress={() => {
              handleImportWorkoutCsv().catch(() => undefined);
            }}
            disabled={isImportingWorkoutCsv}
            testID="btn-profile-history-import-csv"
          />
          <Pressable
            accessibilityRole="switch"
            accessibilityLabel="Filtrar por período"
            accessibilityState={{ checked: isDateFilterEnabled }}
            onPress={handleToggleDateFilter}
            style={[styles.filterToggle, isDateFilterEnabled ? styles.filterToggleActive : null]}
            testID="toggle-profile-history-date-filter">
            <Ionicons color={isDateFilterEnabled ? colors.primary : colors.textMuted} name="calendar-outline" size={16} />
            {shouldUseCompactHistoryActions ? null : (
              <Text style={[styles.filterToggleLabel, isDateFilterEnabled ? styles.filterToggleLabelActive : null]}>
                Filtrar por período
              </Text>
            )}
          </Pressable>
        </View>
      </View>

      {historyImportFeedback ? (
        <Card>
          <Text style={styles.historyImportFeedback}>{historyImportFeedback}</Text>
        </Card>
      ) : null}

      {profileSuccessNotice ? (
        <Card testID="card-profile-success-notice">
          <Text style={styles.historyImportFeedback}>{profileSuccessNotice}</Text>
        </Card>
      ) : null}

      {isDateFilterEnabled ? (
        <Card variant="muted" style={styles.filterCard}>
          <View style={styles.filterFieldsRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Selecionar data inicial"
              onPress={() => setPickerField('from')}
              style={styles.filterField}
              testID="btn-profile-history-date-from">
              <Text style={styles.filterFieldLabel}>Data inicial</Text>
              <Text style={styles.filterFieldValue}>{formatDateLabel(dateFrom)}</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Selecionar data final"
              onPress={() => setPickerField('to')}
              style={styles.filterField}
              testID="btn-profile-history-date-to">
              <Text style={styles.filterFieldLabel}>Data final</Text>
              <Text style={styles.filterFieldValue}>{formatDateLabel(dateTo)}</Text>
            </Pressable>
          </View>

          <Text style={styles.filterHint}>
            {dateFrom && dateTo
              ? 'Período aplicado ao histórico.'
              : 'Escolha as duas datas para aplicar o filtro.'}
          </Text>
          {dateError ? <Text style={styles.filterError}>{dateError}</Text> : null}
        </Card>
      ) : null}
    </View>
  );

  return (
    <AppScreen noBottomPadding style={styles.screen} testID="screen-profile">
      <FlatList
        contentContainerStyle={[styles.listContent, { paddingBottom: historyListBottomPadding }]}
        data={historyItems}
        keyExtractor={(item) => item.id}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <EmptyState
            title="Nenhum treino encontrado"
            subtitle={
              isDateFilterEnabled && dateFrom && dateTo
                ? 'Ajuste o período ou desligue o filtro para ver mais sessões.'
                : 'Quando você concluir seus treinos, o histórico vai aparecer aqui.'
            }
            testID="empty-profile-history"
          />
        }
        ListFooterComponent={
          historyItems.length > 0 ? (
            <View style={styles.listFooter}>
              <Text style={styles.listFooterText}>
                {isLoadingMore ? 'Carregando mais treinos...' : hasMoreHistory ? 'Deslize para baixo para carregar mais.' : 'Fim do histórico.'}
              </Text>
            </View>
          ) : (
            <View style={styles.listFooterSpacer} />
          )
        }
        ListHeaderComponent={header}
        ref={historyListRef}
        onEndReached={handleLoadMore}
        onEndReachedThreshold={0.35}
        onScrollBeginDrag={() => setOpenHistoryMenu(null)}
        onScroll={(event) => {
          currentScrollOffsetRef.current = event.nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={16}
        renderItem={({ item, index }) => {
          const workoutTitle = getWorkoutTitleLabel(item.title, item.source);

          const historyCard = (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Abrir detalhes do treino ${workoutTitle}`}
              onPress={() => router.push(routes.workout.details(item.id))}
              testID={`card-profile-history-${item.id}`}>
              <Card style={styles.historyCard}>
                <View style={styles.historyCardHeader}>
                  <View style={styles.historyTitleRow} testID={`row-profile-history-title-${item.id}`}>
                    <Text numberOfLines={2} style={styles.historyTitle}>
                      {workoutTitle}
                    </Text>
                    {index === 0 ? (
                    <FeatureTourTarget
                      id="tour-profile-first-history-menu"
                      ensureVisible={ensureFirstHistoryVisible}
                      testID="tour-target-profile-first-history-menu">
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Abrir menu do treino ${workoutTitle}`}
                      onPress={(event) => handleOpenHistoryMenu(item.id, workoutTitle, item.source, event)}
                      ref={(node) => {
                        historyMenuButtonRefs.current[item.id] = node;
                      }}
                      style={styles.historyMenuButton}
                      testID={`btn-profile-history-menu-${item.id}`}>
                      <Ionicons color={colors.textMuted} name="reorder-three-outline" size={18} />
                    </Pressable>
                    </FeatureTourTarget>
                    ) : (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Abrir menu do treino ${workoutTitle}`}
                        onPress={(event) => handleOpenHistoryMenu(item.id, workoutTitle, item.source, event)}
                        ref={(node) => {
                          historyMenuButtonRefs.current[item.id] = node;
                        }}
                        style={styles.historyMenuButton}
                        testID={`btn-profile-history-menu-${item.id}`}>
                        <Ionicons color={colors.textMuted} name="reorder-three-outline" size={18} />
                      </Pressable>
                    )}
                  </View>
                  <View style={styles.historyMetaRow} testID={`row-profile-history-meta-${item.id}`}>
                    <Text style={styles.historyDate} testID={`txt-profile-history-date-${item.id}`}>
                      {formatWorkoutSessionDateLabel(item.startedAt)}
                    </Text>
                    <Text numberOfLines={1} style={styles.historySummary} testID={`txt-profile-history-summary-${item.id}`}>
                      {getWorkoutSessionDurationLine(item.durationSeconds, item.exercises.length)}
                    </Text>
                  </View>
                </View>

                <View style={styles.historyExerciseList}>
                  {item.exercises.map((exercise) => (
                    <View key={exercise.workoutExerciseId} style={styles.historyExerciseRow}>
                      <Text numberOfLines={1} style={styles.historyExerciseName}>
                        {exercise.exerciseName}
                      </Text>
                      <Text style={styles.historyExerciseSets}>
                        {formatHistoryExerciseMeta(exercise)}
                      </Text>
                    </View>
                  ))}
                </View>
              </Card>
            </Pressable>
          );

          return index === 0 ? (
            <FeatureTourTarget
              id="tour-profile-first-history"
              ensureVisible={ensureFirstHistoryVisible}
              testID="tour-target-profile-first-history">
              {historyCard}
            </FeatureTourTarget>
          ) : historyCard;
        }}
        showsVerticalScrollIndicator={false}
        testID="list-profile-history"
      />

      <Modal animationType="fade" onRequestClose={() => setOpenHistoryMenu(null)} transparent visible={openHistoryMenu != null}>
        <Pressable
          onPress={() => setOpenHistoryMenu(null)}
          style={styles.historyMenuBackdrop}
          testID="modal-profile-history-menu-backdrop">
          {openHistoryMenu && historyMenuFrame ? (
            <View style={[styles.historyMenu, { left: historyMenuFrame.left, top: historyMenuFrame.top }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Editar treino ${openHistoryMenu.title}`}
                onPress={() => {
                  const targetWorkoutId = openHistoryMenu.workoutId;
                  setOpenHistoryMenu(null);
                  router.push(routes.workout.live(targetWorkoutId, { mode: 'history-edit' }));
                }}
                style={styles.historyMenuItem}
                testID={`btn-profile-history-edit-${openHistoryMenu.workoutId}`}>
                <Text style={styles.historyMenuItemText}>Editar</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Criar rotina a partir do treino ${openHistoryMenu.title}`}
                onPress={() => {
                  handleOpenCreateRoutineModal(openHistoryMenu.workoutId, openHistoryMenu.title);
                }}
                style={styles.historyMenuItem}
                testID={`btn-profile-history-create-routine-${openHistoryMenu.workoutId}`}>
                <Text style={styles.historyMenuItemText}>Criar rotina</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Atualizar uma rotina a partir do treino ${openHistoryMenu.title}`}
                onPress={() => {
                  handleOpenUpdateRoutinePicker(openHistoryMenu.workoutId, openHistoryMenu.title);
                }}
                style={styles.historyMenuItem}
                testID={`btn-profile-history-update-routine-${openHistoryMenu.workoutId}`}>
                <Text style={styles.historyMenuItemText}>Atualizar rotina</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Compartilhar treino ${openHistoryMenu.title} em CSV`}
                onPress={() => {
                  handleShareHistoryWorkout(openHistoryMenu.workoutId).catch(() => undefined);
                }}
                style={styles.historyMenuItem}
                testID={`btn-profile-history-share-${openHistoryMenu.workoutId}`}>
                <Text style={styles.historyMenuItemText}>Compartilhar</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Excluir treino ${openHistoryMenu.title}`}
                onPress={() => {
                  handleDeleteWorkout(openHistoryMenu.workoutId).catch(() => undefined);
                }}
                style={styles.historyMenuItem}
                testID={`btn-profile-history-delete-${openHistoryMenu.workoutId}`}>
                <Text style={[styles.historyMenuItemText, styles.historyMenuItemTextDestructive]}>Excluir</Text>
              </Pressable>
            </View>
          ) : null}
        </Pressable>
      </Modal>

      <Modal
        animationType="fade"
        onRequestClose={handleCancelCreateRoutine}
        transparent
        visible={createRoutineModal != null}
        testID="modal-profile-history-create-routine">
        <Pressable
          onPress={handleCancelCreateRoutine}
          style={[styles.createRoutineModalBackdrop, createRoutineKeyboardStyles.backdropStyle]}
          testID="backdrop-profile-history-create-routine">
          <Pressable
            onPress={() => undefined}
            style={[styles.createRoutineModalCard, responsiveDialogStyle, createRoutineKeyboardStyles.cardStyle]}
            testID="card-profile-history-create-routine">
            <Text style={styles.createRoutineModalTitle}>Criar rotina</Text>
            <Field
              label="Nome da rotina"
              value={createRoutineModal?.name ?? ''}
              onChangeText={(value) =>
                setCreateRoutineModal((current) => (current ? { ...current, name: value } : current))
              }
              placeholder="Nome da rotina"
              testID="input-profile-history-create-routine-name"
            />
            {createRoutineError ? <Text style={styles.createRoutineModalError}>{createRoutineError}</Text> : null}
            <View style={styles.createRoutineModalActions}>
              <SecondaryButton
                label="Cancelar"
                onPress={handleCancelCreateRoutine}
                style={{ flex: 1 }}
                testID="btn-profile-history-create-routine-cancel"
              />
              <PrimaryButton
                label={isCreatingRoutine ? 'Criando...' : 'Confirmar'}
                onPress={handleConfirmCreateRoutine}
                disabled={isCreatingRoutine}
                style={{ flex: 1 }}
                testID="btn-profile-history-create-routine-confirm"
              />
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <RoutinePickerModal
        visible={updateRoutinePicker != null}
        title="Escolha a rotina para atualizar"
        onClose={() => setUpdateRoutinePicker(null)}
        onSelectRoutine={(routine) => {
          handleSelectRoutineToUpdate(routine).catch(() => undefined);
        }}
        testIDPrefix="profile-history-routine-picker"
      />

      <AppDatePickerModal
        visible={pickerField != null}
        value={(pickerField === 'from' ? dateFrom : dateTo) ?? new Date()}
        title={pickerField === 'from' ? 'Data inicial' : 'Data final'}
        onCancel={() => setPickerField(null)}
        onConfirm={handleDateConfirm}
        testID="modal-profile-history-date-picker"
      />
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  listContent: {
    gap: spacing.md,
    paddingBottom: spacing.xxl,
  },
  headerContent: {
    gap: spacing.lg,
  },
  sectionLead: {
    fontFamily: typography.heading,
    fontSize: 18,
    color: colors.text,
  },
  paragraph: {
    fontFamily: typography.body,
    fontSize: 15,
    lineHeight: 22,
    color: colors.textMuted,
  },
  contributionCard: {
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    backgroundColor: colors.surfaceAlt,
    borderColor: colors.borderStrong,
  },
  contributionTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  contributionImage: {
    width: 72,
    height: 72,
  },
  contributionBody: {
    flex: 1,
    minWidth: 0,
    gap: spacing.sm,
  },
  contributionTitle: {
    fontFamily: typography.heading,
    fontSize: 16,
    color: colors.text,
  },
  contributionDescription: {
    fontFamily: typography.body,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textMuted,
  },
  contributionFooter: {
    gap: spacing.sm,
  },
  contributionHint: {
    fontFamily: typography.bodySemi,
    fontSize: 12,
    lineHeight: 17,
    color: colors.accent,
    textAlign: 'center',
  },
  contributionButton: {
    minHeight: 46,
    paddingVertical: spacing.sm,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  flexButton: {
    flex: 1,
  },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  sectionTitleContainer: {
    flex: 1,
    minWidth: 0,
  },
  sectionActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  filterToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.panel,
  },
  filterToggleActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySurface,
  },
  filterToggleLabel: {
    fontFamily: typography.bodySemi,
    fontSize: 13,
    color: colors.textMuted,
  },
  filterToggleLabelActive: {
    color: colors.text,
  },
  filterCard: {
    gap: spacing.sm,
  },
  filterFieldsRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  filterField: {
    flex: 1,
    gap: spacing.xs,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    backgroundColor: colors.input,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  filterFieldLabel: {
    fontFamily: typography.bodySemi,
    fontSize: 12,
    color: colors.textTertiary,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  filterFieldValue: {
    fontFamily: typography.bodyStrong,
    fontSize: 14,
    color: colors.text,
  },
  filterHint: {
    fontFamily: typography.body,
    fontSize: 13,
    color: colors.textMuted,
  },
  filterError: {
    fontFamily: typography.bodySemi,
    fontSize: 13,
    color: colors.danger,
  },
  historyImportFeedback: {
    fontFamily: typography.bodySemi,
    fontSize: 14,
    color: colors.primary,
  },
  historyCard: {
    gap: spacing.md,
    overflow: 'visible',
  },
  historyCardHeader: {
    gap: spacing.xs,
  },
  historyTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  historyMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  historyTitle: {
    flex: 1,
    fontFamily: typography.heading,
    fontSize: 18,
    color: colors.text,
  },
  historyDate: {
    fontFamily: typography.bodySemi,
    fontSize: 13,
    color: colors.accent,
  },
  historySummary: {
    fontFamily: typography.bodySemi,
    fontSize: 13,
    color: colors.accent,
    textAlign: 'right',
  },
  historyMenuButton: {
    width: 34,
    height: 34,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.panel,
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyMenu: {
    position: 'absolute',
    minWidth: 136,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    overflow: 'hidden',
    zIndex: 2,
  },
  historyMenuBackdrop: {
    flex: 1,
  },
  historyMenuItem: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  historyMenuItemText: {
    fontFamily: typography.bodySemi,
    fontSize: 14,
    color: colors.text,
  },
  historyMenuItemTextDestructive: {
    color: colors.danger,
  },
  createRoutineModalBackdrop: {
    flex: 1,
    justifyContent: 'center',
    padding: spacing.lg,
    backgroundColor: colors.overlay,
  },
  createRoutineModalCard: {
    gap: spacing.md,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    padding: spacing.lg,
  },
  createRoutineModalTitle: {
    fontFamily: typography.heading,
    fontSize: 20,
    color: colors.text,
  },
  createRoutineModalActions: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  createRoutineModalError: {
    fontFamily: typography.bodySemi,
    fontSize: 13,
    color: colors.danger,
  },
  historyExerciseList: {
    gap: spacing.sm,
  },
  historyExerciseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  historyExerciseName: {
    flex: 1,
    fontFamily: typography.body,
    fontSize: 14,
    color: colors.text,
  },
  historyExerciseSets: {
    fontFamily: typography.bodySemi,
    fontSize: 13,
    color: colors.textMuted,
  },
  listFooter: {
    paddingVertical: spacing.md,
  },
  listFooterText: {
    textAlign: 'center',
    fontFamily: typography.body,
    fontSize: 13,
    color: colors.textMuted,
  },
  listFooterSpacer: {
    height: spacing.xl,
  },
});
