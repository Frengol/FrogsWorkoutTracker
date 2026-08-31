import { useFocusEffect } from '@react-navigation/native';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, useWindowDimensions, View } from 'react-native';

import { useAppUpdateStatus } from '@/src/modules/app-update/service';
import { settingsFeatureTour } from '@/src/modules/feature-tours/definitions';
import { revealFeatureTourTargetInScrollView } from '@/src/modules/feature-tours/target-reveal';
import { useContextualFeatureTour } from '@/src/modules/feature-tours/use-contextual-feature-tour';
import { getIdentitySnapshot, saveLocalProfileSettings } from '@/src/modules/identity/service';
import {
  getRestAlertCapability,
  hasExactAlarmAccessBridge,
  openNotificationSettings,
  type RestAlertCapability,
} from '@/src/modules/notifications/access';
import { syncWorkoutReminderNotifications } from '@/src/modules/notifications/service';
import {
  formatRestTimerInput,
  normalizeRestTimerDisplayFormat,
  normalizeRestTimerInput,
  parseRestTimerInputSeconds,
  restTimerDisplayFormatOptions,
} from '@/src/modules/workouts/rest-timer-display';
import { RestTimerInput } from '@/src/modules/workouts/rest-timer-input';
import {
  isOverlayPermissionGranted,
  openAppDetailsSettings,
  openOverlayPermissionSettings,
} from '@/src/modules/rest-overlay/service';
import { getExperienceLevelLabel, getUnitSystemLabel } from '@/src/shared/copy/labels';
import {
  clearDiagnosticLogs,
  exportDiagnosticLogs,
  isDiagnosticsEnabled,
} from '@/src/shared/diagnostics/service';
import {
  AppScreen,
  Card,
  Chip,
  Field,
  PrimaryButton,
  ScreenHeader,
  SecondaryButton,
  SectionTitle,
} from '@/src/shared/design/ui';
import { colors, radii, spacing, typography } from '@/src/shared/design/tokens';
import { TimePickerModal } from '@/src/shared/design/time-picker-modal';
import { useAppDialog } from '@/src/shared/design/app-dialog';
import { FeatureTourTarget, useFeatureTour } from '@/src/shared/design/feature-tour';
import { useAppBootstrap } from '@/src/shared/config/app-bootstrap';
import { routes } from '@/src/shared/navigation/routes';
import type { RestTimerDisplayFormat } from '@/src/shared/types/domain';

const experienceOptions = ['beginner', 'intermediate', 'advanced'] as const;
const unitOptions = ['metric', 'imperial'] as const;
const reminderSyncWarning = 'Preferências salvas, mas não foi possível atualizar os lembretes agora.';
const settingsSaveError = 'Não foi possível salvar as configurações.';
const reminderDayOptions = [
  { label: 'dom', value: 1 },
  { label: 'seg', value: 2 },
  { label: 'ter', value: 3 },
  { label: 'qua', value: 4 },
  { label: 'qui', value: 5 },
  { label: 'sex', value: 6 },
  { label: 'sáb', value: 7 },
] as const;

export default function SettingsScreen() {
  const dialog = useAppDialog();
  const { startTour } = useFeatureTour();
  const snapshot = useMemo(() => getIdentitySnapshot(), []);
  const { refresh } = useAppBootstrap();
  const { height: viewportHeight } = useWindowDimensions();
  const isAndroid = Platform.OS === 'android';
  const settingsScrollRef = useRef<ScrollView | null>(null);
  const currentScrollOffsetRef = useRef(0);
  const tourInitialScrollOffsetRef = useRef(0);
  const ensureSettingsTargetVisible = useCallback(
    (target: View | null) => revealFeatureTourTargetInScrollView({
      getCurrentOffset: () => currentScrollOffsetRef.current,
      scrollView: settingsScrollRef.current,
      target,
      viewportHeight,
    }),
    [viewportHeight],
  );
  const contextualSettingsTour = useMemo(
    () => ({
      ...settingsFeatureTour,
      onStart: () => {
        tourInitialScrollOffsetRef.current = currentScrollOffsetRef.current;
      },
      onExit: () => {
        settingsScrollRef.current?.scrollTo({
          y: tourInitialScrollOffsetRef.current,
          animated: false,
        });
      },
    }),
    [],
  );
  useContextualFeatureTour(contextualSettingsTour);
  const initialRestTimerDisplayFormat = normalizeRestTimerDisplayFormat(snapshot.preferences?.restTimerDisplayFormat);
  const [displayName, setDisplayName] = useState(snapshot.user?.displayName ?? '');
  const [experienceLevel, setExperienceLevel] = useState<'beginner' | 'intermediate' | 'advanced'>(
    snapshot.user?.experienceLevel ?? 'intermediate',
  );
  const [unitSystem, setUnitSystem] = useState<'metric' | 'imperial'>(snapshot.user?.unitSystem ?? 'metric');
  const [defaultRestSeconds, setDefaultRestSeconds] = useState(() =>
    formatRestTimerInput(snapshot.preferences?.defaultRestSeconds ?? 90, initialRestTimerDisplayFormat),
  );
  const [weekStartsOn, setWeekStartsOn] = useState<0 | 1>(snapshot.preferences?.weekStartsOn ?? 1);
  const [keepAwake, setKeepAwake] = useState(snapshot.preferences?.keepAwake ?? true);
  const [restOverlayEnabled, setRestOverlayEnabled] = useState(snapshot.preferences?.restOverlayEnabled ?? false);
  const [restTimerDisplayFormat, setRestTimerDisplayFormat] = useState<RestTimerDisplayFormat>(initialRestTimerDisplayFormat);
  const [restTimerNotificationEnabled, setRestTimerNotificationEnabled] = useState(
    snapshot.notifications?.restTimerNotificationEnabled ?? true,
  );
  const [restAlertCapability, setRestAlertCapability] = useState<RestAlertCapability | null>(() =>
    isAndroid && !hasExactAlarmAccessBridge() ? 'best_effort' : null,
  );
  const [prNotificationEnabled, setPrNotificationEnabled] = useState(
    snapshot.notifications?.prNotificationEnabled ?? true,
  );
  const [remindersEnabled, setRemindersEnabled] = useState(snapshot.notifications?.remindersEnabled ?? false);
  const [reportsEnabled, setReportsEnabled] = useState(snapshot.notifications?.reportsEnabled ?? true);
  const [reminderTimeLocal, setReminderTimeLocal] = useState(snapshot.notifications?.reminderTimeLocal ?? '19:00');
  const [reminderDays, setReminderDays] = useState<number[]>(snapshot.notifications?.reminderDays ?? [2, 4, 6]);
  const [isTimePickerVisible, setIsTimePickerVisible] = useState(false);
  const [overlayPermissionGranted, setOverlayPermissionGranted] = useState(() =>
    isAndroid ? isOverlayPermissionGranted() : false,
  );
  const [overlayPermissionFlowStarted, setOverlayPermissionFlowStarted] = useState(
    () => Boolean(isAndroid && snapshot.preferences?.restOverlayEnabled && !isOverlayPermissionGranted()),
  );
  const [saveMessage, setSaveMessage] = useState('');
  const {
    state: appUpdateState,
    refresh: refreshAppUpdate,
    startUpdate,
    completeUpdate,
  } = useAppUpdateStatus();
  const isCheckingAppUpdate = appUpdateState.status === 'checking';
  const isAppUpdateBusy = appUpdateState.status === 'checking' || appUpdateState.status === 'downloading' || appUpdateState.status === 'installing';
  const canRefreshAppUpdate = !isAppUpdateBusy;
  const diagnosticsEnabled = isDiagnosticsEnabled();
  const appUpdateTitle =
    appUpdateState.status === 'available'
      ? 'Nova versão disponível'
      : appUpdateState.status === 'downloaded'
        ? 'Atualização pronta para instalar'
        : appUpdateState.status === 'checking'
          ? 'Procurando atualizações...'
          : appUpdateState.status === 'downloading'
            ? 'Baixando atualização...'
            : appUpdateState.status === 'installing'
              ? 'Instalando atualização...'
              : appUpdateState.status === 'error'
                ? 'Não foi possível verificar agora.'
              : appUpdateState.status === 'unsupported' || appUpdateState.status === 'unavailable'
                ? 'Atualizações pela Google Play indisponíveis neste aparelho'
                : 'Você está na versão mais atualizada';
  const defaultRestInputLabel =
    restTimerDisplayFormat === 'minutes_seconds' ? 'Descanso padrão (MM:SS)' : 'Descanso padrão (segundos)';
  const defaultRestInputPlaceholder = restTimerDisplayFormat === 'minutes_seconds' ? '01:30' : '90';
  const restAlertCapabilityLabel =
    restAlertCapability === 'exact'
      ? 'Alertas pontuais liberados'
      : restAlertCapability === 'best_effort'
        ? 'Alertas podem atrasar'
        : restAlertCapability === 'blocked'
          ? 'Notificações bloqueadas'
          : 'Verificando alertas...';

  const handleRestTimerDisplayFormatSelect = (nextFormat: RestTimerDisplayFormat) => {
    if (nextFormat === restTimerDisplayFormat) {
      return;
    }

    const parsedSeconds = parseRestTimerInputSeconds(defaultRestSeconds, restTimerDisplayFormat);
    setRestTimerDisplayFormat(nextFormat);
    setDefaultRestSeconds(formatRestTimerInput(parsedSeconds, nextFormat));
  };

  const handleDefaultRestEndEditing = (value: string) => {
    const parsedSeconds = parseRestTimerInputSeconds(value, restTimerDisplayFormat);
    setDefaultRestSeconds(formatRestTimerInput(parsedSeconds, restTimerDisplayFormat));
  };

  const refreshOverlayPermission = useCallback(() => {
    if (!isAndroid) {
      return;
    }

    const granted = isOverlayPermissionGranted();
    setOverlayPermissionGranted(granted);
  }, [isAndroid]);

  const refreshRestAlertCapability = useCallback(async () => {
    if (!isAndroid) {
      setRestAlertCapability(null);
      return;
    }

    if (!hasExactAlarmAccessBridge()) {
      return;
    }

    try {
      setRestAlertCapability(await getRestAlertCapability());
    } catch {
      setRestAlertCapability('best_effort');
    }
  }, [isAndroid]);

  const handleRestAlertAccessPress = useCallback(async () => {
    // Keep the database-backed permission coordinator lazy for screens that do not use alerts.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { presentRestAlertSetup } = require(
      '@/src/modules/notifications/rest-alert-setup'
    ) as typeof import('@/src/modules/notifications/rest-alert-setup');
    await presentRestAlertSetup({
      dialog,
      force: true,
      onRestTimerEnabled: () => {
        setRestTimerNotificationEnabled(true);
        refresh();
      },
      onConfigured: () => refreshRestAlertCapability(),
    });
  }, [dialog, refresh, refreshRestAlertCapability]);

  const handleResetFeatureTours = useCallback(() => {
    // Keep the database-backed tour state service lazy for isolated settings renders.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { resetFeatureTours } = require(
      '@/src/modules/feature-tours/service'
    ) as typeof import('@/src/modules/feature-tours/service');
    resetFeatureTours();
    setSaveMessage('Dicas guiadas reativadas.');
    startTour(contextualSettingsTour);
  }, [contextualSettingsTour, startTour]);

  useFocusEffect(
    useCallback(() => {
      refreshOverlayPermission();
      refreshRestAlertCapability().catch(() => undefined);
    }, [refreshOverlayPermission, refreshRestAlertCapability]),
  );

  useEffect(() => {
    if (!isAndroid) {
      return;
    }

    const appStateSubscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        refreshOverlayPermission();
        refreshRestAlertCapability().catch(() => undefined);
      }
    });

    return () => {
      appStateSubscription.remove();
    };
  }, [isAndroid, refreshOverlayPermission, refreshRestAlertCapability]);

  const hasPendingOverlayPermission = isAndroid && restOverlayEnabled && !overlayPermissionGranted;
  const shouldShowRestrictedSettingsHelp = hasPendingOverlayPermission && overlayPermissionFlowStarted;

  const handleOverlayPermissionPress = useCallback(() => {
    setOverlayPermissionFlowStarted(true);
    openOverlayPermissionSettings()
      .then(() => refreshOverlayPermission())
      .catch(() => undefined);
  }, [refreshOverlayPermission]);

  const handleOpenAppDetailsPress = useCallback(() => {
    setOverlayPermissionFlowStarted(true);
    openAppDetailsSettings()
      .then(() => refreshOverlayPermission())
      .catch(() => undefined);
  }, [refreshOverlayPermission]);

  useEffect(() => {
    if (overlayPermissionGranted) {
      setOverlayPermissionFlowStarted(false);
      return;
    }

    if (!restOverlayEnabled) {
      setOverlayPermissionFlowStarted(false);
      return;
    }

    if (snapshot.preferences?.restOverlayEnabled) {
      setOverlayPermissionFlowStarted(true);
    }
  }, [overlayPermissionGranted, restOverlayEnabled, snapshot.preferences?.restOverlayEnabled]);

  const toggleReminderDay = (day: number) => {
    setReminderDays((current) =>
      current.includes(day) ? current.filter((item) => item !== day) : [...current, day].sort((a, b) => a - b),
    );
  };

  const handleSave = async () => {
    setSaveMessage('');

    try {
      saveLocalProfileSettings({
        displayName,
        experienceLevel,
        unitSystem,
        defaultRestSeconds: parseRestTimerInputSeconds(defaultRestSeconds, restTimerDisplayFormat),
        weekStartsOn,
        keepAwake,
        restOverlayEnabled,
        restTimerDisplayFormat,
        restTimerNotificationEnabled,
        prNotificationEnabled,
        remindersEnabled,
        reportsEnabled,
        reminderTimeLocal,
        reminderDays,
      });
    } catch {
      setSaveMessage(settingsSaveError);
      return;
    }

    try {
      await syncWorkoutReminderNotifications();
    } catch {
      refresh();
      setSaveMessage(reminderSyncWarning);
      return;
    }

    refresh();
    router.replace(routes.profile());
  };

  const handleExportDiagnosticLogs = async () => {
    setSaveMessage('');

    try {
      await exportDiagnosticLogs();
      setSaveMessage('Logs de diagnóstico exportados.');
    } catch {
      setSaveMessage('Não foi possível exportar os logs de diagnóstico.');
    }
  };

  const handleClearDiagnosticLogs = () => {
    clearDiagnosticLogs();
    setSaveMessage('Logs de diagnóstico limpos.');
  };

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
      return;
    }

    router.replace(routes.profile());
  };

  return (
    <AppScreen
      scroll
      keyboardAware
      measuredFocusScreenName="settings"
      onScroll={(event) => {
        currentScrollOffsetRef.current = event.nativeEvent.contentOffset.y;
      }}
      scrollEventThrottle={16}
      scrollRef={settingsScrollRef}
      testID="screen-settings">
      <ScreenHeader
        eyebrow="Configurações"
        title="Preferências do app"
        subtitle="Ajuste seu nome, a forma de registrar treinos e os lembretes do dia a dia."
        backAction={handleBack}
        backTestID="btn-settings-back"
      />

      <Card variant="muted">
        <Field label="Nome no app" testID="input-settings-display-name" value={displayName} onChangeText={setDisplayName} />
      </Card>

      <SectionTitle>Perfil de treino</SectionTitle>
      <Card variant="muted" testID="card-settings-training-profile">
        <Text style={styles.label}>Nível</Text>
        <ChipRow
          items={experienceOptions.map((item) => ({ value: item, label: getExperienceLevelLabel(item) }))}
          selected={experienceLevel}
          onSelect={(value) => setExperienceLevel(value as typeof experienceLevel)}
        />

        <FeatureTourTarget
          id="tour-settings-rest-format"
          ensureVisible={ensureSettingsTargetVisible}
          testID="tour-target-settings-rest-format">
          <View style={styles.tourTargetGroup}>
            <Text style={styles.label}>Formato do descanso</Text>
            <ChipRow
              items={restTimerDisplayFormatOptions}
              selected={restTimerDisplayFormat}
              onSelect={(value) => handleRestTimerDisplayFormatSelect(value as RestTimerDisplayFormat)}
              getTestID={(value) => `btn-settings-rest-format-${value === 'minutes_seconds' ? 'minutes-seconds' : value}`}
            />

            <View style={styles.restRow} testID="row-settings-default-rest">
              <Text style={[styles.label, styles.restLabel]}>{defaultRestInputLabel}</Text>
              <RestTimerInput
                accessibilityLabel={defaultRestInputLabel}
                keyboardType="number-pad"
                measuredFocusId="settings-default-rest"
                value={defaultRestSeconds}
                onChangeText={(value) => setDefaultRestSeconds(normalizeRestTimerInput(value, restTimerDisplayFormat))}
                onEndEditing={(event) => handleDefaultRestEndEditing(event.nativeEvent.text)}
                placeholder={defaultRestInputPlaceholder}
                placeholderTextColor={colors.textMuted}
                style={styles.restInput}
                testID="input-settings-default-rest-seconds"
              />
            </View>
          </View>
        </FeatureTourTarget>

        <Text style={styles.label}>Unidades</Text>
        <ChipRow
          items={unitOptions.map((item) => ({ value: item, label: getUnitSystemLabel(item) }))}
          selected={unitSystem}
          onSelect={(value) => setUnitSystem(value as typeof unitSystem)}
        />

        <Text style={styles.label}>Semana inicia em</Text>
        <View style={styles.inlineRow}>
          <WeekButton
            label="domingo"
            active={weekStartsOn === 0}
            onPress={() => setWeekStartsOn(0)}
            testID="btn-settings-week-sunday"
          />
          <WeekButton
            label="segunda"
            active={weekStartsOn === 1}
            onPress={() => setWeekStartsOn(1)}
            testID="btn-settings-week-monday"
          />
        </View>
      </Card>

      <SectionTitle>Experiência ao vivo</SectionTitle>
      <Card variant="muted" testID="card-settings-live-experience">
        <PreferenceRow label="Manter tela acordada" value={keepAwake} onChange={setKeepAwake} />
        {isAndroid ? (
          <>
            <PreferenceRow
              label="Overlay de descanso fora do treino"
              value={restOverlayEnabled}
              onChange={setRestOverlayEnabled}
              testID="switch-settings-rest-overlay"
            />
            {hasPendingOverlayPermission ? (
              <View style={styles.overlayPermissionNotice} testID="card-settings-overlay-permission">
                <Text style={styles.overlayPermissionTitle}>
                  {shouldShowRestrictedSettingsHelp
                    ? 'O Android ainda está bloqueando o overlay'
                    : 'Permissão necessária para mostrar o overlay'}
                </Text>
                <Text style={styles.helperText}>
                  {shouldShowRestrictedSettingsHelp
                    ? 'O Android ainda não liberou o overlay. Confira a permissão de sobreposição nas configurações do aparelho.'
                    : 'Para mostrar o descanso fora do treino, o Frogs precisa de permissão para aparecer sobre outros apps.'}
                </Text>
                {shouldShowRestrictedSettingsHelp ? (
                  <>
                    <Text style={styles.helperText}>
                      Em alguns aparelhos Android, apps instalados manualmente precisam liberar “configurações restritas” antes de permitir sobreposição.
                    </Text>
                    <Text style={styles.helperText}>
                      Abra as informações do app e use o menu ⋮ no topo para liberar “Permitir configurações restritas”.
                    </Text>
                  </>
                ) : null}
                <PrimaryButton
                  label="Liberar permissão overlay"
                  onPress={handleOverlayPermissionPress}
                  style={styles.overlayPermissionButton}
                  testID="btn-settings-overlay-permission"
                />
                {shouldShowRestrictedSettingsHelp ? (
                  <SecondaryButton
                    label="Abrir info do app"
                    onPress={handleOpenAppDetailsPress}
                    style={styles.overlayPermissionButton}
                    testID="btn-settings-overlay-app-details"
                  />
                ) : null}
              </View>
            ) : isAndroid && restOverlayEnabled && overlayPermissionGranted ? (
              <View style={styles.overlayPermissionNotice} testID="card-settings-overlay-ready">
                <Text style={styles.overlayPermissionTitle}>Overlay liberado</Text>
                <Text style={styles.helperText}>Overlay liberado para os próximos descansos.</Text>
              </View>
            ) : null}
          </>
        ) : null}
      </Card>

      <SectionTitle>Notificações</SectionTitle>
      <Card variant="muted">
        <FeatureTourTarget
          id="tour-settings-rest-alerts"
          ensureVisible={ensureSettingsTargetVisible}
          testID="tour-target-settings-rest-alerts">
        <View style={styles.tourTargetGroup}>
          <PreferenceRow label="Descanso automático" value={restTimerNotificationEnabled} onChange={setRestTimerNotificationEnabled} />
          {isAndroid ? (
            <View style={styles.restAlertAccessCard} testID="card-settings-rest-alert-access">
            <Text style={styles.restAlertAccessTitle}>{restAlertCapabilityLabel}</Text>
            <Text style={styles.helperText}>
              {restAlertCapability === 'exact'
                ? 'O Android pode entregar o aviso no mesmo horário do fim do descanso.'
                : restAlertCapability === 'blocked'
                  ? 'Libere as notificações do Frogs nas configurações do aparelho para receber o aviso.'
                  : 'Sem “Alarmes e lembretes”, o aviso continua funcionando, mas pode chegar depois do contador.'}
            </Text>
            {restAlertCapability !== 'exact' ? (
              <SecondaryButton
                label="Configurar alertas"
                onPress={() => {
                  handleRestAlertAccessPress().catch(() => undefined);
                }}
                testID="btn-settings-rest-alert-access"
              />
            ) : null}
            {restAlertCapability === 'blocked' ? (
              <SecondaryButton
                label="Abrir configurações de notificações"
                onPress={() => {
                  openNotificationSettings().catch(() => undefined);
                }}
                testID="btn-settings-open-notification-settings"
              />
            ) : null}
            </View>
          ) : null}
        </View>
        </FeatureTourTarget>
        <PreferenceRow label="Recordes" value={prNotificationEnabled} onChange={setPrNotificationEnabled} />
        <PreferenceRow label="Lembretes" value={remindersEnabled} onChange={setRemindersEnabled} />
        <PreferenceRow label="Relatórios" value={reportsEnabled} onChange={setReportsEnabled} />

        {remindersEnabled ? (
          <>
            <View style={styles.reminderTimeRow}>
              <Text style={[styles.label, styles.reminderTimeLabel]}>Horário do lembrete</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Horário do lembrete ${reminderTimeLocal}`}
                onPress={() => setIsTimePickerVisible(true)}
                style={({ pressed }) => [styles.reminderTimeButton, pressed ? styles.reminderTimeButtonPressed : null]}
                testID="btn-settings-reminder-time">
                <Text style={styles.reminderTimeValue}>{reminderTimeLocal}</Text>
              </Pressable>
            </View>
            <Text style={styles.label}>Dias ativos</Text>
            <View style={styles.reminderDaysRow} testID="settings-reminder-days-row">
              {reminderDayOptions.map((item) => (
                <ReminderDayButton
                  key={item.value}
                  label={item.label}
                  active={reminderDays.includes(item.value)}
                  onPress={() => toggleReminderDay(item.value)}
                  testID={`btn-settings-reminder-day-${item.value}`}
                />
              ))}
            </View>
            <Text style={styles.helperText}>
              Se a permissão de notificação for negada no aparelho, os lembretes podem não aparecer até o acesso ser liberado.
            </Text>
          </>
        ) : null}
      </Card>

      <SectionTitle>Dicas guiadas</SectionTitle>
      <Card variant="muted" testID="card-settings-feature-tours">
        <Text style={styles.helperText}>
          Reative os destaques contextuais para rever as principais funções em cada seção.
        </Text>
        <SecondaryButton
          label="Reexibir dicas guiadas"
          onPress={handleResetFeatureTours}
          testID="btn-settings-reset-feature-tours"
        />
      </Card>

      <SectionTitle>Atualizações</SectionTitle>
      <Card variant="muted" style={styles.updateCard} testID="card-settings-app-update">
        <Text style={styles.updateTitle} testID="text-settings-app-update-status">
          {appUpdateTitle}
        </Text>
        {appUpdateState.status === 'error' ? (
          <Text style={[styles.helperText, styles.updateHelperText]}>Tente novamente em alguns instantes.</Text>
        ) : null}
        <View style={styles.updateActionsRow} testID="row-settings-app-update-actions">
          {appUpdateState.status === 'available' ? (
            <PrimaryButton
              label="Atualizar"
              onPress={() => {
                startUpdate().catch(() => undefined);
              }}
              style={styles.updateActionButton}
              testID="btn-settings-app-update-start"
            />
          ) : null}
          {appUpdateState.status === 'downloaded' ? (
            <PrimaryButton
              label="Instalar agora"
              onPress={() => {
                completeUpdate().catch(() => undefined);
              }}
              style={styles.updateActionButton}
              testID="btn-settings-app-update-complete"
            />
          ) : null}
          {canRefreshAppUpdate ? (
            <SecondaryButton
              label="Procurar atualizações"
              onPress={() => {
                refreshAppUpdate().catch(() => undefined);
              }}
              disabled={isCheckingAppUpdate}
              style={styles.updateActionButton}
              testID="btn-settings-app-update-refresh"
            />
          ) : null}
        </View>
      </Card>

      {diagnosticsEnabled ? (
        <>
          <SectionTitle>Diagnóstico</SectionTitle>
          <Card variant="muted" testID="card-settings-diagnostics">
            <Text style={styles.helperText}>Registra navegação, serviços, banco local e erros técnicos.</Text>
            <Text style={styles.helperText}>Não inclui nomes, notas, métricas pessoais ou valores digitados.</Text>
            <View style={styles.updateActionsRow}>
              <SecondaryButton
                label="Exportar logs de diagnóstico"
                onPress={() => {
                  handleExportDiagnosticLogs().catch(() => undefined);
                }}
                style={styles.diagnosticActionButton}
                testID="btn-settings-diagnostics-export"
              />
              <SecondaryButton
                label="Limpar logs"
                onPress={handleClearDiagnosticLogs}
                style={styles.updateActionButton}
                testID="btn-settings-diagnostics-clear"
              />
            </View>
          </Card>
        </>
      ) : null}

      <Card variant="spotlight">
        <View style={styles.actionsRow}>
          <SecondaryButton label="Privacidade e dados" onPress={() => router.push(routes.settingsData())} style={styles.flexButton} />
          <PrimaryButton
            label="Salvar"
            onPress={() => {
              handleSave().catch((error) => {
                setSaveMessage(error instanceof Error ? error.message : 'Não foi possível salvar as configurações.');
              });
            }}
            style={styles.flexButton}
            testID="btn-settings-save"
          />
        </View>
        {saveMessage ? <Text style={styles.saveMessage}>{saveMessage}</Text> : null}
      </Card>

      <TimePickerModal
        visible={isTimePickerVisible}
        value={reminderTimeLocal}
        onCancel={() => setIsTimePickerVisible(false)}
        onConfirm={(value) => {
          setReminderTimeLocal(value);
          setIsTimePickerVisible(false);
        }}
      />
    </AppScreen>
  );
}

const ChipRow = ({
  items,
  selected,
  onSelect,
  getTestID,
}: {
  items: readonly { value: string; label: string }[];
  selected: string;
  onSelect: (value: string) => void;
  getTestID?: (value: string) => string;
}) => (
  <View style={styles.inlineRow}>
    {items.map((item) => (
      <Chip
        key={item.value}
        label={item.label}
        active={item.value === selected}
        onPress={() => onSelect(item.value)}
        testID={getTestID?.(item.value)}
      />
    ))}
  </View>
);

const WeekButton = ({
  label,
  active,
  onPress,
  testID,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  testID?: string;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={`Semana inicia em ${label}`}
    accessibilityState={{ selected: active }}
    onPress={onPress}
    style={[styles.weekButton, active ? styles.weekButtonActive : null]}
    testID={testID}>
    <Text style={[styles.weekButtonText, active ? styles.weekButtonTextActive : null]}>{label}</Text>
  </Pressable>
);

const ReminderDayButton = ({
  label,
  active,
  onPress,
  testID,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  testID: string;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ selected: active }}
    onPress={onPress}
    style={({ pressed }) => [
      styles.reminderDayButton,
      active ? styles.reminderDayButtonActive : null,
      pressed ? styles.reminderDayButtonPressed : null,
    ]}
    testID={testID}>
    <Text style={[styles.reminderDayButtonText, active ? styles.reminderDayButtonTextActive : null]}>{label}</Text>
  </Pressable>
);

const PreferenceRow = ({
  label,
  value,
  onChange,
  testID,
}: {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
  testID?: string;
}) => (
  <View style={styles.preferenceRow}>
    <Text style={styles.preferenceLabel}>{label}</Text>
    <Switch
      value={value}
      onValueChange={onChange}
      trackColor={{ false: colors.borderStrong, true: colors.primarySurface }}
      thumbColor={value ? colors.primary : colors.textTertiary}
      testID={testID}
    />
  </View>
);

const styles = StyleSheet.create({
  tourTargetGroup: {
    gap: spacing.md,
  },
  label: {
    fontFamily: typography.bodySemi,
    color: colors.text,
    fontSize: 13,
    marginBottom: spacing.xs,
  },
  helperText: {
    fontFamily: typography.body,
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 20,
  },
  restRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  restLabel: {
    flex: 1,
    marginBottom: 0,
  },
  restInput: {
    width: 96,
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    backgroundColor: colors.input,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontFamily: typography.body,
    fontSize: 16,
    color: colors.text,
    textAlign: 'center',
  },
  reminderTimeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  reminderTimeLabel: {
    flex: 1,
    marginBottom: 0,
  },
  reminderTimeButton: {
    minWidth: 104,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.input,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  reminderTimeButtonPressed: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySurface,
  },
  reminderTimeValue: {
    color: colors.text,
    fontFamily: typography.bodySemi,
    fontSize: 16,
    textAlign: 'center',
  },
  inlineRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  reminderDaysRow: {
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'center',
    gap: spacing.xs,
  },
  reminderDayButton: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    backgroundColor: colors.panel,
    paddingVertical: spacing.sm,
    paddingHorizontal: 0,
  },
  reminderDayButtonActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  reminderDayButtonPressed: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySurface,
  },
  reminderDayButtonText: {
    fontFamily: typography.bodySemi,
    color: colors.textMuted,
    fontSize: 13,
    textAlign: 'center',
  },
  reminderDayButtonTextActive: {
    color: '#F8FBFF',
  },
  preferenceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  preferenceLabel: {
    flex: 1,
    fontFamily: typography.body,
    color: colors.text,
    fontSize: 15,
  },
  restAlertAccessCard: {
    gap: spacing.sm,
    marginVertical: spacing.sm,
    padding: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.panel,
  },
  restAlertAccessTitle: {
    fontFamily: typography.bodySemi,
    color: colors.text,
    fontSize: 14,
  },
  overlayPermissionNotice: {
    gap: spacing.sm,
    marginTop: spacing.sm,
    padding: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.panel,
  },
  overlayPermissionTitle: {
    fontFamily: typography.bodySemi,
    color: colors.text,
    fontSize: 14,
  },
  overlayPermissionButton: {
    alignSelf: 'flex-start',
  },
  updateTitle: {
    fontFamily: typography.bodySemi,
    color: colors.text,
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
  },
  updateCard: {
    alignItems: 'center',
    gap: spacing.md,
  },
  updateHelperText: {
    textAlign: 'center',
  },
  updateActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'stretch',
    gap: spacing.sm,
  },
  updateActionButton: {
    minWidth: 190,
    maxWidth: 260,
    flexGrow: 1,
    alignSelf: 'center',
  },
  diagnosticActionButton: {
    minWidth: 210,
  },
  weekButton: {
    flex: 1,
    minWidth: 128,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.panel,
  },
  weekButtonActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  weekButtonText: {
    textAlign: 'center',
    fontFamily: typography.bodySemi,
    color: colors.textMuted,
  },
  weekButtonTextActive: {
    color: '#F8FBFF',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  flexButton: {
    flex: 1,
  },
  saveMessage: {
    fontFamily: typography.bodySemi,
    color: colors.primary,
    fontSize: 14,
  },
});
