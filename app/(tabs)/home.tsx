import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, AppStateStatus, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { useAppUpdateStatus } from '@/src/modules/app-update/service';
import { homeFeatureTour } from '@/src/modules/feature-tours/definitions';
import { revealFeatureTourTargetInScrollView } from '@/src/modules/feature-tours/target-reveal';
import { useContextualFeatureTour } from '@/src/modules/feature-tours/use-contextual-feature-tour';
import { getDashboardSnapshot } from '@/src/modules/progress/service';
import { getOngoingWorkoutElapsedSeconds } from '@/src/modules/workouts/live-workout-clock';
import { consumeHomeSuccessNotice } from '@/src/shared/config/home-success-notice';
import { getPrMetricLabel, getWorkoutTitleLabel } from '@/src/shared/copy/labels';
import { colors, radii, spacing, typography } from '@/src/shared/design/tokens';
import { FeatureTourTarget } from '@/src/shared/design/feature-tour';
import { AppScreen, Card, MetricTile, PrimaryButton, ScreenHeader, SecondaryButton, SectionTitle } from '@/src/shared/design/ui';
import { routes } from '@/src/shared/navigation/routes';
import { formatDuration } from '@/src/shared/utils/date';
import { formatNumber, formatPrMetricValue } from '@/src/shared/utils/format';

export default function HomeScreen() {
  const { height: viewportHeight } = useWindowDimensions();
  const homeScrollRef = useRef<ScrollView | null>(null);
  const currentScrollOffsetRef = useRef(0);
  const tourInitialScrollOffsetRef = useRef(0);
  const ensureHomeTargetVisible = useCallback(
    (target: View | null) => revealFeatureTourTargetInScrollView({
      getCurrentOffset: () => currentScrollOffsetRef.current,
      scrollView: homeScrollRef.current,
      target,
      viewportHeight,
    }),
    [viewportHeight],
  );
  const contextualHomeTour = useMemo(
    () => ({
      ...homeFeatureTour,
      onStart: () => {
        tourInitialScrollOffsetRef.current = currentScrollOffsetRef.current;
      },
      onExit: () => {
        homeScrollRef.current?.scrollTo({
          y: tourInitialScrollOffsetRef.current,
          animated: false,
        });
      },
    }),
    [],
  );
  useContextualFeatureTour(contextualHomeTour);
  const [snapshot, setSnapshot] = useState(() => getDashboardSnapshot());
  const [clockNowMs, setClockNowMs] = useState(() => Date.now());
  const [successNotice, setSuccessNotice] = useState('');
  const [dismissedUpdateVersionCode, setDismissedUpdateVersionCode] = useState<number | null>(null);
  const { state: appUpdateState, startUpdate, completeUpdate } = useAppUpdateStatus();
  const activeWorkout = snapshot.activeWorkout;
  const activeWorkoutStartedAt = activeWorkout?.startedAt;
  const activeWorkoutElapsedSeconds = activeWorkout
    ? getOngoingWorkoutElapsedSeconds(activeWorkout.startedAt, clockNowMs, activeWorkout.durationSeconds)
    : 0;
  const recentRecords = snapshot.recentRecords;
  const updateVersionCode =
    'availableVersionCode' in appUpdateState && typeof appUpdateState.availableVersionCode === 'number'
      ? appUpdateState.availableVersionCode
      : -1;
  const appUpdateDownloadPercent =
    appUpdateState.status === 'downloading' &&
    typeof appUpdateState.bytesDownloaded === 'number' &&
    typeof appUpdateState.totalBytesToDownload === 'number' &&
    appUpdateState.totalBytesToDownload > 0
      ? Math.min(100, Math.max(0, Math.round((appUpdateState.bytesDownloaded / appUpdateState.totalBytesToDownload) * 100)))
      : null;
  const shouldShowAppUpdateNotice =
    (appUpdateState.status === 'available' ||
      appUpdateState.status === 'downloading' ||
      appUpdateState.status === 'downloaded' ||
      appUpdateState.status === 'installing') &&
    dismissedUpdateVersionCode !== updateVersionCode;
  const appUpdateNoticeTitle =
    appUpdateState.status === 'downloading'
      ? 'Baixando...'
      : appUpdateState.status === 'downloaded'
        ? 'Atualização pronta para instalar'
        : appUpdateState.status === 'installing'
          ? 'Instalando...'
          : 'Nova versão disponível';
  const appUpdateCtaLabel =
    appUpdateState.status === 'downloaded' ? 'Instalar agora' : appUpdateState.status === 'available' ? 'Atualizar' : '';
  const canDismissAppUpdateNotice = appUpdateState.status === 'available' || appUpdateState.status === 'downloaded';

  useFocusEffect(
    useCallback(() => {
      setSnapshot(getDashboardSnapshot());
      const nextNotice = consumeHomeSuccessNotice();
      if (nextNotice) {
        setSuccessNotice(nextNotice);
      }
    }, []),
  );

  useFocusEffect(
    useCallback(() => {
      setClockNowMs(Date.now());
      if (!activeWorkoutStartedAt) {
        return undefined;
      }

      const updateClock = () => setClockNowMs(Date.now());
      const interval = setInterval(updateClock, 1000);
      const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
        if (nextState === 'active') {
          updateClock();
          setSnapshot(getDashboardSnapshot());
        }
      });

      return () => {
        clearInterval(interval);
        subscription.remove();
      };
    }, [activeWorkoutStartedAt]),
  );

  useEffect(() => {
    if (!successNotice) {
      return undefined;
    }

    const timeout = setTimeout(() => {
      setSuccessNotice('');
    }, 10_000);

    return () => clearTimeout(timeout);
  }, [successNotice]);

  return (
    <AppScreen
      onScroll={(event) => {
        currentScrollOffsetRef.current = event.nativeEvent.contentOffset.y;
      }}
      scroll
      scrollEventThrottle={16}
      scrollRef={homeScrollRef}
      testID="screen-home">
      <ScreenHeader
        eyebrow="Hoje"
        title="Sua central de treino"
        subtitle="Continue rápido de onde parou, veja suas últimas marcas e mantenha o ritmo da semana."
      />

      {successNotice ? (
        <Card variant="spotlight" testID="card-home-success-notice">
          <Text style={styles.successNoticeTitle}>{successNotice}</Text>
        </Card>
      ) : null}

      {shouldShowAppUpdateNotice ? (
        <Card style={styles.appUpdateNoticeCard} testID="card-home-app-update">
          <View style={styles.appUpdateNoticeRow} testID="row-home-app-update">
            <View style={styles.appUpdateNoticeTitleContainer} testID="view-home-app-update-title">
              <Text numberOfLines={1} style={styles.appUpdateNoticeTitle}>
                {appUpdateNoticeTitle}
              </Text>
              {appUpdateDownloadPercent !== null ? (
                <View style={styles.appUpdateProgressRow}>
                  <View style={styles.appUpdateProgressTrack} testID="bar-home-app-update-download">
                    <View
                      style={[styles.appUpdateProgressFill, { width: `${appUpdateDownloadPercent}%` }]}
                      testID="bar-home-app-update-download-fill"
                    />
                  </View>
                  <Text style={styles.appUpdateProgressText}>{appUpdateDownloadPercent}%</Text>
                </View>
              ) : null}
            </View>
            <View style={styles.appUpdateNoticeActions} testID="view-home-app-update-actions">
              {appUpdateCtaLabel ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={appUpdateCtaLabel}
                  onPress={() => {
                    if (appUpdateState.status === 'downloaded') {
                      completeUpdate().catch(() => undefined);
                      return;
                    }

                    startUpdate().catch(() => undefined);
                  }}
                  style={({ pressed }) => [styles.appUpdateNoticeButton, pressed ? styles.appUpdateNoticeButtonPressed : null]}
                  testID={
                    appUpdateState.status === 'downloaded'
                      ? 'btn-home-app-update-complete'
                      : 'btn-home-app-update-start'
                  }>
                  <Text style={styles.appUpdateNoticeButtonText}>{appUpdateCtaLabel}</Text>
                </Pressable>
              ) : null}
              {canDismissAppUpdateNotice ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Fechar aviso de atualização"
                  onPress={() => setDismissedUpdateVersionCode(updateVersionCode)}
                  style={({ pressed }) => [styles.appUpdateDismissButton, pressed ? styles.appUpdateDismissButtonPressed : null]}
                  testID="btn-home-app-update-dismiss">
                  <Ionicons color={colors.textMuted} name="close" size={18} />
                </Pressable>
              ) : null}
            </View>
          </View>
        </Card>
      ) : null}

      <FeatureTourTarget id="tour-home-next-action" ensureVisible={ensureHomeTargetVisible}>
      <Card style={styles.heroCard} variant="spotlight" testID="card-home-next-action">
        <Text style={styles.heroEyebrow}>{activeWorkout ? 'Sessão ativa' : 'Próxima ação'}</Text>
        <Text style={styles.heroTitle}>
          {activeWorkout ? 'Treino em andamento encontrado' : 'Pronto para o próximo treino?'}
        </Text>
        <Text style={styles.heroSubtitle}>
          {activeWorkout
            ? `${getWorkoutTitleLabel(activeWorkout.title, activeWorkout.source)} aberto há ${formatDuration(activeWorkoutElapsedSeconds)}`
            : 'Use um treino salvo ou comece um treino rápido com poucos toques.'}
        </Text>
        <View style={styles.row}>
          {activeWorkout ? (
            <PrimaryButton
              label="Retomar treino"
              onPress={() => router.push(routes.workout.live(activeWorkout.id))}
              style={{ flex: 1 }}
              testID="btn-home-resume-workout"
            />
          ) : (
            <PrimaryButton
              label="Treino rápido"
              onPress={() => router.push(routes.workout.start())}
              style={{ flex: 1 }}
              testID="btn-home-empty-workout"
            />
          )}
          <SecondaryButton
            label="Novo treino"
            onPress={() => router.push(routes.routines.create())}
            style={{ flex: 1 }}
            testID="btn-home-new-routine"
          />
        </View>
        <View style={styles.row}>
          <SecondaryButton
            label="Registrar peso"
            onPress={() => router.push(routes.progress({ view: 'body', quick: 'weight' }))}
            style={{ flex: 1 }}
            testID="btn-home-quick-weight"
          />
          <SecondaryButton
            label="Privacidade e dados"
            onPress={() => router.push(routes.settingsData())}
            style={{ flex: 1 }}
            testID="btn-home-data"
          />
        </View>
      </Card>
      </FeatureTourTarget>

      <View style={styles.grid}>
        <MetricTile label="Treinos concluídos" value={formatNumber(snapshot.totals.completedWorkouts)} />
        <MetricTile label="Últimos 7 dias" value={formatNumber(snapshot.totals.last7Days)} />
        <MetricTile label="Sequência atual" value={`${snapshot.totals.streak} dias`} />
        <MetricTile label="Volume total" value={`${formatNumber(Math.round(snapshot.totals.totalVolume))} kg`} />
      </View>

      <SectionTitle>Recordes recentes</SectionTitle>
      {recentRecords.length === 0 ? (
        <Card>
          <Text style={styles.mutedText}>Conclua um treino para desbloquear seus primeiros recordes locais.</Text>
        </Card>
      ) : (
        <Card>
          {recentRecords.map((pr) => (
            <View key={pr.id} style={styles.listRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.listTitle}>{pr.exerciseName}</Text>
                <Text style={styles.listSubtitle}>{getPrMetricLabel(pr.metric)}</Text>
              </View>
              <Text style={styles.listValue}>{formatPrMetricValue(pr.metric, pr.value)}</Text>
            </View>
          ))}
        </Card>
      )}

      <SectionTitle>Exercícios em destaque</SectionTitle>
      <Card>
        {snapshot.topExercises.map((exercise) => (
          <View key={exercise.exerciseName} style={styles.listRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.listTitle}>{exercise.exerciseName}</Text>
              <Text style={styles.listSubtitle}>{exercise.sessions} sessões registradas</Text>
            </View>
            <Text style={styles.listValue}>{formatNumber(Math.round(exercise.totalVolume))} kg</Text>
          </View>
        ))}
      </Card>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  heroCard: {
    gap: spacing.md,
    paddingVertical: spacing.xl,
  },
  successNoticeTitle: {
    fontFamily: typography.heading,
    fontSize: 14,
    color: colors.text,
  },
  appUpdateNoticeCard: {
    minHeight: 56,
    justifyContent: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  appUpdateNoticeRow: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  appUpdateNoticeTitleContainer: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
    paddingRight: spacing.xs,
  },
  appUpdateNoticeTitle: {
    fontFamily: typography.bodySemi,
    color: colors.text,
    fontSize: 14,
    lineHeight: 20,
  },
  appUpdateProgressRow: {
    marginTop: spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  appUpdateProgressTrack: {
    flex: 1,
    height: 5,
    overflow: 'hidden',
    borderRadius: radii.pill,
    backgroundColor: colors.borderStrong,
  },
  appUpdateProgressFill: {
    height: '100%',
    borderRadius: radii.pill,
    backgroundColor: colors.primary,
  },
  appUpdateProgressText: {
    minWidth: 34,
    textAlign: 'right',
    fontFamily: typography.bodySemi,
    fontSize: 11,
    lineHeight: 14,
    color: colors.textMuted,
  },
  appUpdateNoticeActions: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
    gap: spacing.xs,
  },
  appUpdateNoticeButton: {
    minHeight: 36,
    minWidth: 104,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.sm,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.md,
  },
  appUpdateNoticeButtonPressed: {
    backgroundColor: colors.primaryPressed,
  },
  appUpdateNoticeButtonText: {
    fontFamily: typography.bodySemi,
    color: '#F8FBFF',
    fontSize: 13,
    lineHeight: 18,
  },
  appUpdateDismissButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.sm,
  },
  appUpdateDismissButtonPressed: {
    backgroundColor: colors.panel,
  },
  heroEyebrow: {
    fontFamily: typography.bodySemi,
    fontSize: 12,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: colors.accent,
  },
  heroTitle: {
    fontFamily: typography.heading,
    fontSize: 24,
    color: colors.text,
  },
  heroSubtitle: {
    fontFamily: typography.body,
    fontSize: 15,
    lineHeight: 24,
    color: colors.textMuted,
  },
  row: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  mutedText: {
    color: colors.textMuted,
    fontFamily: typography.body,
    fontSize: 15,
    lineHeight: 22,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.xs,
  },
  listTitle: {
    fontFamily: typography.bodySemi,
    fontSize: 15,
    color: colors.text,
  },
  listSubtitle: {
    fontFamily: typography.body,
    fontSize: 13,
    color: colors.textMuted,
  },
  listValue: {
    fontFamily: typography.bodyStrong,
    fontSize: 15,
    color: colors.primary,
  },
});
