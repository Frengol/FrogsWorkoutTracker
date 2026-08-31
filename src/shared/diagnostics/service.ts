import Constants from 'expo-constants';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

export const DIAGNOSTIC_MAX_CHUNKS = 4;
export const DIAGNOSTIC_CHUNK_MAX_BYTES = 512 * 1024;

const DIAGNOSTIC_DIRECTORY_NAME = 'frog-diagnostics';
const LEGACY_DIAGNOSTIC_BUFFER_FILE_NAME = 'frog-diagnostics-buffer.json';
const DIAGNOSTIC_CHUNK_PREFIX = 'frog-diagnostics-v2-';
const DIAGNOSTIC_EXPORT_VERSION = 2;
const DIAGNOSTIC_MEMORY_MAX_EVENTS = 1000;
const DIAGNOSTIC_READ_COALESCE_MS = 1000;
const ERROR_STACK_FRAME_LIMIT = 12;
const SAFE_TECHNICAL_ENUM_VALUES = new Set([
  'unsupported',
  'unavailable',
  'checking',
  'upToDate',
  'available',
  'downloading',
  'downloaded',
  'installing',
  'error',
  'backup_restore',
  'local_reset',
  'seconds',
  'minutes_seconds',
  'draft',
  'in_progress',
  'completed',
  'discarded',
  'invalid',
  'current',
  'past',
  'future',
  'unknown',
  'zero',
  'under_minute',
  'under_hour',
  'under_six_hours',
  'over_six_hours',
]);

export type DiagnosticLevel = 'info' | 'warn' | 'error';
export type DiagnosticScope = 'app' | 'navigation' | 'service' | 'database';
export type DiagnosticPhase = 'start' | 'success' | 'failure' | 'state';
type DiagnosticDetailValue = number | boolean | string | null;

export type DiagnosticEntityInput = {
  kind: string;
  id: string;
};

export type DiagnosticEntity = {
  kind: string;
  alias: string;
};

export type DiagnosticError = {
  name: string;
  code?: string;
  fingerprint: string;
  stack?: string[];
};

export type DiagnosticEvent = {
  version: typeof DIAGNOSTIC_EXPORT_VERSION;
  at: string;
  sessionId: string;
  sequence: number;
  level: DiagnosticLevel;
  scope: DiagnosticScope;
  operation: string;
  phase: DiagnosticPhase;
  operationId?: string;
  route?: string;
  previousRoute?: string;
  entity?: DiagnosticEntity;
  detail?: Record<string, DiagnosticDetailValue>;
  error?: DiagnosticError;
};

export type DiagnosticEventInput = {
  level?: DiagnosticLevel;
  scope: DiagnosticScope;
  operation: string;
  phase: DiagnosticPhase;
  operationId?: string;
  route?: string;
  previousRoute?: string;
  entity?: DiagnosticEntityInput;
  detail?: Record<string, unknown>;
  error?: unknown;
  errorCode?: string;
  coalesce?: boolean;
};

export const FEATURE_TOUR_DIAGNOSTIC_OPERATIONS = [
  'featureTour.stepShown',
  'featureTour.stepExited',
  'featureTour.targetPrepared',
  'featureTour.targetMeasured',
  'featureTour.targetMeasureRetry',
  'featureTour.targetMeasureFailed',
  'featureTour.cutoutCalculated',
  'featureTour.cardPlaced',
] as const;

export type FeatureTourDiagnosticOperation = (typeof FEATURE_TOUR_DIAGNOSTIC_OPERATIONS)[number];

export const FEATURE_TOUR_DIAGNOSTIC_STEP_KEYS = [
  'home.next_action',
  'home.workout_shortcut',
  'home.unknown',
  'library.modes',
  'library.search',
  'library.filters',
  'library.create',
  'library.share',
  'library.unknown',
  'progress.views',
  'progress.periods',
  'progress.unknown',
  'profile.settings',
  'profile.history',
  'profile.history_menu',
  'profile.unknown',
  'live.add_exercise',
  'live.previous_demo',
  'live.set_demo',
  'live.exercise_demo',
  'live.previous',
  'live.set_row',
  'live.exercise_controls',
  'live.overlay_preview',
  'live.overlay_settings',
  'live.unknown',
  'settings.rest_format',
  'settings.rest_alerts',
  'settings.unknown',
  'finish.share',
  'finish.save',
  'finish.update_routine',
  'finish.unknown',
] as const;

export type FeatureTourDiagnosticStepKey = (typeof FEATURE_TOUR_DIAGNOSTIC_STEP_KEYS)[number];

export type FeatureTourDiagnosticDetail = {
  tourKey?: 'home' | 'library' | 'progress' | 'profile' | 'live' | 'settings' | 'finish';
  stepKey?: FeatureTourDiagnosticStepKey;
  attempt?: number;
  measurementCycle?: number;
  measurementMethod?: 'measure_in_window_pair';
  coordinateSpace?: 'tour_host';
  targetKind?: 'registered' | 'preview';
  issue?:
    | 'target_missing'
    | 'zero_size'
    | 'outside_viewport'
    | 'clipped'
    | 'unstable'
    | 'measurement_failed'
    | 'registration_replaced'
    | 'scroll_unsettled'
    | 'timeout'
    | 'stale';
  exitReason?: 'next' | 'back' | 'closed' | 'completed' | 'disabled' | 'target_unavailable';
  placement?: 'above' | 'below' | 'left' | 'right';
  targetX?: number;
  targetY?: number;
  targetWidth?: number;
  targetHeight?: number;
  targetWindowX?: number;
  targetWindowY?: number;
  targetWindowWidth?: number;
  targetWindowHeight?: number;
  hostX?: number;
  hostY?: number;
  hostWidth?: number;
  hostHeight?: number;
  cutoutX?: number;
  cutoutY?: number;
  cutoutWidth?: number;
  cutoutHeight?: number;
  cardX?: number;
  cardY?: number;
  cardWidth?: number;
  cardHeight?: number;
  windowWidth?: number;
  windowHeight?: number;
  screenWidth?: number;
  screenHeight?: number;
  pixelRatio?: number;
  fontScale?: number;
  insetTop?: number;
  insetRight?: number;
  insetBottom?: number;
  insetLeft?: number;
  scrollStartY?: number;
  scrollRequestedY?: number;
  scrollSettledY?: number;
  didScroll?: boolean;
  scrollSettled?: boolean;
  registrationGeneration?: number;
  mismatchDp?: number;
  stable?: boolean;
  outsideViewport?: boolean;
  clipped?: boolean;
  overlapsTarget?: boolean;
};

type DiagnosticOperationInput = Omit<DiagnosticEventInput, 'phase' | 'operationId' | 'error'> & {
  errorCode?: string;
};

type DiagnosticContext = {
  schemaVersion?: number;
};

type DiagnosticSession = {
  id: string;
  sequence: number;
  operationSequence: number;
  chunkIndex: number;
  aliases: Map<string, string>;
  aliasCounts: Map<string, number>;
};

type CoalescedEvent = {
  key: string;
  at: number;
};

let diagnosticEvents: DiagnosticEvent[] = [];
let diagnosticSession: DiagnosticSession | null = null;
let diagnosticContext: DiagnosticContext = {};
let lastCoalescedEvent: CoalescedEvent | null = null;
let droppedEventCount = 0;
let sessionNonce = 0;
const diagnosticOperationStack: string[] = [];

export const isDiagnosticsEnabled = () => process.env.EXPO_PUBLIC_FROGS_DIAGNOSTICS === '1';

const getDiagnosticsDirectory = () => new Directory(Paths.document, DIAGNOSTIC_DIRECTORY_NAME);

const getWritableDiagnosticsDirectory = () => {
  const directory = getDiagnosticsDirectory();

  if (!directory.exists) {
    directory.create({ idempotent: true, intermediates: true });
  }

  const legacyBuffer = new File(directory, LEGACY_DIAGNOSTIC_BUFFER_FILE_NAME);
  if (legacyBuffer.exists) {
    legacyBuffer.delete();
  }

  return directory;
};

const sanitizeTechnicalToken = (value: unknown, fallback: string) => {
  if (typeof value !== 'string') {
    return fallback;
  }

  const trimmed = value.trim().slice(0, 120);
  if (!trimmed || !/^[A-Za-z][A-Za-z0-9_.-]*$/.test(trimmed)) {
    return fallback;
  }

  return trimmed;
};

const sensitiveDetailKey = (key: string) => {
  if (key === 'durationMs') {
    return false;
  }

  const normalized = key.toLowerCase();
  const containsSensitiveTerm = /(?:name|title|note|search|query|sql|uri|path|file|weight|load|kg|distance|speed|elevation|rpe|measurement|body|duration|seconds|value|input|offset|keyboard|field|width|height|top|bottom)/i.test(
    key,
  );
  const containsRawTime = /(?:timestamp|datetime|epoch|(?:started|ended|completed|created|updated|exported|recorded)at)/.test(
    normalized,
  );
  const isRepetitionMetric = normalized === 'rep' || normalized === 'reps' || normalized.endsWith('reps') || normalized.includes('repetition');

  return containsSensitiveTerm || containsRawTime || isRepetitionMetric;
};

const sanitizeDetail = (detail: unknown) => {
  if (!detail || typeof detail !== 'object') {
    return undefined;
  }

  const sanitized: Record<string, DiagnosticDetailValue> = {};

  Object.entries(detail as Record<string, unknown>).forEach(([rawKey, value]) => {
    const key = sanitizeTechnicalToken(rawKey, '');
    if (!key || sensitiveDetailKey(key)) {
      return;
    }

    if (value === null || typeof value === 'boolean') {
      sanitized[key] = value;
      return;
    }

    if (typeof value === 'number' && Number.isFinite(value)) {
      sanitized[key] = value;
      return;
    }

    if (typeof value === 'string' && SAFE_TECHNICAL_ENUM_VALUES.has(value)) {
      sanitized[key] = value;
    }
  });

  return Object.keys(sanitized).length > 0 ? sanitized : undefined;
};

const featureTourDiagnosticOperations = new Set<string>(FEATURE_TOUR_DIAGNOSTIC_OPERATIONS);
const featureTourDiagnosticStepKeys = new Set<string>(FEATURE_TOUR_DIAGNOSTIC_STEP_KEYS);
const featureTourDiagnosticTours = new Set<string>([
  'home',
  'library',
  'progress',
  'profile',
  'live',
  'settings',
  'finish',
]);
const featureTourDiagnosticStringValues: Partial<Record<keyof FeatureTourDiagnosticDetail, Set<string>>> = {
  measurementMethod: new Set(['measure_in_window_pair']),
  coordinateSpace: new Set(['tour_host']),
  targetKind: new Set(['registered', 'preview']),
  issue: new Set([
    'target_missing',
    'zero_size',
    'outside_viewport',
    'clipped',
    'unstable',
    'measurement_failed',
    'registration_replaced',
    'scroll_unsettled',
    'timeout',
    'stale',
  ]),
  exitReason: new Set(['next', 'back', 'closed', 'completed', 'disabled', 'target_unavailable']),
  placement: new Set(['above', 'below', 'left', 'right']),
};
const featureTourDiagnosticBooleanKeys = new Set<keyof FeatureTourDiagnosticDetail>([
  'stable',
  'outsideViewport',
  'clipped',
  'overlapsTarget',
  'didScroll',
  'scrollSettled',
]);
const featureTourDiagnosticNumericKeys = new Set<keyof FeatureTourDiagnosticDetail>([
  'attempt',
  'measurementCycle',
  'targetX',
  'targetY',
  'targetWidth',
  'targetHeight',
  'targetWindowX',
  'targetWindowY',
  'targetWindowWidth',
  'targetWindowHeight',
  'hostX',
  'hostY',
  'hostWidth',
  'hostHeight',
  'cutoutX',
  'cutoutY',
  'cutoutWidth',
  'cutoutHeight',
  'cardX',
  'cardY',
  'cardWidth',
  'cardHeight',
  'windowWidth',
  'windowHeight',
  'screenWidth',
  'screenHeight',
  'pixelRatio',
  'fontScale',
  'insetTop',
  'insetRight',
  'insetBottom',
  'insetLeft',
  'scrollStartY',
  'scrollRequestedY',
  'scrollSettledY',
  'registrationGeneration',
  'mismatchDp',
]);

const sanitizeFeatureTourDiagnosticDetail = (detail: FeatureTourDiagnosticDetail | undefined) => {
  if (!detail) {
    return undefined;
  }

  const sanitized: Record<string, DiagnosticDetailValue> = {};

  (Object.entries(detail) as [keyof FeatureTourDiagnosticDetail, unknown][]).forEach(([key, value]) => {
    if (key === 'tourKey' && typeof value === 'string' && featureTourDiagnosticTours.has(value)) {
      sanitized[key] = value;
      return;
    }

    if (key === 'stepKey' && typeof value === 'string' && featureTourDiagnosticStepKeys.has(value)) {
      sanitized[key] = value;
      return;
    }

    if (featureTourDiagnosticBooleanKeys.has(key) && typeof value === 'boolean') {
      sanitized[key] = value;
      return;
    }

    if (
      featureTourDiagnosticNumericKeys.has(key) &&
      typeof value === 'number' &&
      Number.isFinite(value) &&
      Math.abs(value) <= 1_000_000
    ) {
      sanitized[key] = value;
      return;
    }

    const allowedStrings = featureTourDiagnosticStringValues[key];
    if (allowedStrings && typeof value === 'string' && allowedStrings.has(value)) {
      sanitized[key] = value;
    }
  });

  return Object.keys(sanitized).length > 0 ? sanitized : undefined;
};

const fnv1a = (value: string) => {
  let hash = 0x811c9dc5;

  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }

  return (hash >>> 0).toString(16).padStart(8, '0');
};

const sanitizeStackFrame = (frame: string) => {
  let sanitized = frame.trim();
  const sourceRootMatch = sanitized.match(/(?:^|[/\\])((?:app|src|node_modules)[/\\].*)$/);

  if (sourceRootMatch?.[1]) {
    sanitized = sanitized.replace(/\((?:[A-Za-z]:)?[^()]*(?:app|src|node_modules)[/\\]/, '(');
    sanitized = sanitized.replace(/at (?:[A-Za-z]:)?[^ ]*(?:app|src|node_modules)[/\\]/, 'at ');
  }

  return sanitized
    .replace(/(?:content|file|https?):\/\/\S+/gi, '[uri]')
    .replace(/\b(?:device-)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/gi, '[id]')
    .replace(/(?:^|\s|\()(?:\/[A-Za-z0-9_.-]+){2,}(?=[:)\s]|$)/g, '$1[path]')
    .slice(0, 240);
};

const sanitizeError = (error: unknown, explicitCode?: string): DiagnosticError => {
  const errorRecord = error && typeof error === 'object' ? (error as Record<string, unknown>) : null;
  const rawName = error instanceof Error ? error.name : errorRecord?.name;
  const rawMessage = error instanceof Error ? error.message : typeof error === 'string' ? error : String(error ?? 'unknown');
  const rawStack = error instanceof Error ? error.stack : undefined;
  const inferredCode = explicitCode ?? errorRecord?.code;
  const code = sanitizeTechnicalToken(inferredCode, '');
  const stack = rawStack
    ?.split('\n')
    .slice(1)
    .map(sanitizeStackFrame)
    .filter(Boolean)
    .slice(0, ERROR_STACK_FRAME_LIMIT);

  return {
    name: sanitizeTechnicalToken(rawName, 'Error'),
    ...(code ? { code } : {}),
    fingerprint: fnv1a(`${String(rawName)}|${rawMessage}|${rawStack ?? ''}`),
    ...(stack && stack.length > 0 ? { stack } : {}),
  };
};

const routeTemplates: [RegExp, string][] = [
  [/^\/workout\/live\/[^/]+$/i, '/workout/live/[workoutId]'],
  [/^\/workout\/finish\/[^/]+$/i, '/workout/finish/[workoutId]'],
  [/^\/workout\/details\/[^/]+$/i, '/workout/details/[workoutId]'],
  [/^\/routines\/(?!new$)[^/]+$/i, '/routines/[routineId]'],
  [/^\/exercises\/(?!custom$)[^/]+$/i, '/exercises/[exerciseId]'],
  [/^\/progress\/measurements\/[^/]+$/i, '/progress/measurements/[measurementId]'],
  [/^\/settings\/import-review\/[^/]+$/i, '/settings/import-review/[importJobId]'],
];

export const sanitizeDiagnosticRoute = (value: unknown) => {
  if (typeof value !== 'string') {
    return '/unknown';
  }

  const withoutQuery = value.split(/[?#]/, 1)[0]?.trim() || '/';
  const normalized = `/${withoutQuery.replace(/^\/+/, '').replace(/\/{2,}/g, '/').replace(/\/$/, '')}`;
  const safePath = normalized === '' ? '/' : normalized;
  const template = routeTemplates.find(([pattern]) => pattern.test(safePath));

  if (template) {
    return template[1];
  }

  return safePath
    .split('/')
    .map((segment) => {
      if (!segment) {
        return segment;
      }

      if (/^(?:device-)?[0-9a-f]{8}-[0-9a-f-]{20,}$/i.test(segment) || segment.length > 48) {
        return '[id]';
      }

      return /^[A-Za-z0-9_.()@-]+$/.test(segment) ? segment : '[redacted]';
    })
    .join('/');
};

const createSessionId = () => {
  sessionNonce += 1;
  return `${String(Date.now()).padStart(13, '0')}-${String(sessionNonce).padStart(4, '0')}`;
};

const ensureDiagnosticSession = () => {
  if (diagnosticSession) {
    return diagnosticSession;
  }

  diagnosticSession = {
    id: createSessionId(),
    sequence: 0,
    operationSequence: 0,
    chunkIndex: 1,
    aliases: new Map(),
    aliasCounts: new Map(),
  };

  return diagnosticSession;
};

const getEntityAlias = (entity: DiagnosticEntityInput | undefined, session: DiagnosticSession) => {
  if (!entity || typeof entity.id !== 'string' || !entity.id) {
    return undefined;
  }

  const kind = sanitizeTechnicalToken(entity.kind, 'entity').toLowerCase();
  const aliasKey = `${kind}:${entity.id}`;
  const existing = session.aliases.get(aliasKey);
  if (existing) {
    return { kind, alias: existing };
  }

  const nextCount = (session.aliasCounts.get(kind) ?? 0) + 1;
  const alias = `${kind}#${nextCount}`;
  session.aliasCounts.set(kind, nextCount);
  session.aliases.set(aliasKey, alias);
  return { kind, alias };
};

const getChunkFiles = (directory = getDiagnosticsDirectory()) => {
  if (!directory.exists) {
    return [];
  }

  return directory
    .list()
    .filter(
      (entry): entry is File =>
        entry instanceof File && entry.uri.split('/').pop()?.startsWith(DIAGNOSTIC_CHUNK_PREFIX) === true && entry.uri.endsWith('.jsonl'),
    )
    .sort((left, right) => left.uri.localeCompare(right.uri));
};

const pruneDiagnosticChunks = (directory: Directory) => {
  const chunks = getChunkFiles(directory);
  chunks.slice(0, Math.max(0, chunks.length - DIAGNOSTIC_MAX_CHUNKS)).forEach((file) => file.delete());
};

const getCurrentChunkFile = (directory: Directory, session: DiagnosticSession) =>
  new File(
    directory,
    `${DIAGNOSTIC_CHUNK_PREFIX}${session.id}-${String(session.chunkIndex).padStart(4, '0')}.jsonl`,
  );

const appendPersistedEvent = (event: DiagnosticEvent, session: DiagnosticSession) => {
  try {
    const directory = getWritableDiagnosticsDirectory();
    const bytes = new TextEncoder().encode(`${JSON.stringify(event)}\n`);
    let file = getCurrentChunkFile(directory, session);

    if (file.exists && file.size + bytes.byteLength > DIAGNOSTIC_CHUNK_MAX_BYTES) {
      session.chunkIndex += 1;
      file = getCurrentChunkFile(directory, session);
    }

    if (!file.exists) {
      file.create({ intermediates: true });
    }

    const handle = file.open();
    try {
      handle.offset = handle.size ?? 0;
      handle.writeBytes(bytes);
    } finally {
      handle.close();
    }

    pruneDiagnosticChunks(directory);
  } catch {
    droppedEventCount += 1;
  }
};

const createCoalescingKey = (event: DiagnosticEvent) =>
  JSON.stringify({
    scope: event.scope,
    operation: event.operation,
    phase: event.phase,
    route: event.route,
    previousRoute: event.previousRoute,
    entity: event.entity,
    detail: event.detail,
  });

const shouldCoalesceEvent = (event: DiagnosticEvent, enabled: boolean) => {
  if (!enabled || event.phase !== 'success') {
    return false;
  }

  const now = Date.now();
  const key = createCoalescingKey(event);
  if (lastCoalescedEvent?.key === key && now - lastCoalescedEvent.at <= DIAGNOSTIC_READ_COALESCE_MS) {
    return true;
  }

  lastCoalescedEvent = { key, at: now };
  return false;
};

const recordSanitizedDiagnosticEvent = (
  input: DiagnosticEventInput,
  detail: Record<string, DiagnosticDetailValue> | undefined,
) => {
  if (!isDiagnosticsEnabled()) {
    return null;
  }

  const session = ensureDiagnosticSession();
  session.sequence += 1;
  const phase: DiagnosticPhase = ['start', 'success', 'failure', 'state'].includes(input.phase)
    ? input.phase
    : 'state';
  const entity = getEntityAlias(input.entity, session);
  const operationId = input.operationId ?? diagnosticOperationStack.at(-1);
  const event: DiagnosticEvent = {
    version: DIAGNOSTIC_EXPORT_VERSION,
    at: new Date().toISOString(),
    sessionId: session.id,
    sequence: session.sequence,
    level: input.level ?? (phase === 'failure' ? 'error' : 'info'),
    scope: input.scope,
    operation: sanitizeTechnicalToken(input.operation, 'unknown.operation'),
    phase,
    ...(operationId ? { operationId: sanitizeTechnicalToken(operationId, 'operation') } : {}),
    ...(input.route ? { route: sanitizeDiagnosticRoute(input.route) } : {}),
    ...(input.previousRoute ? { previousRoute: sanitizeDiagnosticRoute(input.previousRoute) } : {}),
    ...(entity ? { entity } : {}),
    ...(detail ? { detail } : {}),
    ...(input.error ? { error: sanitizeError(input.error, input.errorCode) } : {}),
  };

  if (shouldCoalesceEvent(event, Boolean(input.coalesce))) {
    session.sequence -= 1;
    return null;
  }

  diagnosticEvents = [...diagnosticEvents, event].slice(-DIAGNOSTIC_MEMORY_MAX_EVENTS);
  appendPersistedEvent(event, session);
  return event;
};

export const recordDiagnosticEvent = (input: DiagnosticEventInput) =>
  recordSanitizedDiagnosticEvent(input, sanitizeDetail(input.detail));

export const recordAllowlistedFeatureTourDiagnosticEvent = ({
  operation,
  phase,
  level,
  detail,
}: {
  operation: FeatureTourDiagnosticOperation;
  phase: DiagnosticPhase;
  level?: DiagnosticLevel;
  detail?: FeatureTourDiagnosticDetail;
}) => {
  if (!featureTourDiagnosticOperations.has(operation)) {
    return null;
  }

  return recordSanitizedDiagnosticEvent(
    {
      scope: 'app',
      operation,
      phase,
      level,
    },
    sanitizeFeatureTourDiagnosticDetail(detail),
  );
};

const createOperationId = () => {
  const session = ensureDiagnosticSession();
  session.operationSequence += 1;
  return `op-${String(session.operationSequence).padStart(4, '0')}`;
};

const runWithDiagnosticOperationContext = <Result>(operationId: string, callback: () => Result) => {
  diagnosticOperationStack.push(operationId);
  try {
    return callback();
  } finally {
    diagnosticOperationStack.pop();
  }
};

export const runDiagnosticOperation = <Result>(
  input: DiagnosticOperationInput,
  callback: () => Result,
  summarize?: (result: Result) => Record<string, unknown> | undefined,
) => {
  if (!isDiagnosticsEnabled()) {
    return callback();
  }

  const operationId = createOperationId();
  const startedAt = Date.now();
  recordDiagnosticEvent({ ...input, phase: 'start', operationId });

  try {
    const result = runWithDiagnosticOperationContext(operationId, callback);
    recordDiagnosticEvent({
      ...input,
      phase: 'success',
      operationId,
      detail: {
        ...input.detail,
        ...summarize?.(result),
        durationMs: Math.max(0, Date.now() - startedAt),
      },
    });
    return result;
  } catch (error) {
    recordDiagnosticEvent({
      ...input,
      level: 'error',
      phase: 'failure',
      operationId,
      error,
      detail: { ...input.detail, durationMs: Math.max(0, Date.now() - startedAt) },
    });
    throw error;
  }
};

export const runDiagnosticAsyncOperation = async <Result>(
  input: DiagnosticOperationInput,
  callback: () => Promise<Result>,
  summarize?: (result: Result) => Record<string, unknown> | undefined,
) => {
  if (!isDiagnosticsEnabled()) {
    return callback();
  }

  const operationId = createOperationId();
  const startedAt = Date.now();
  recordDiagnosticEvent({ ...input, phase: 'start', operationId });

  try {
    const result = await runWithDiagnosticOperationContext(operationId, callback);
    recordDiagnosticEvent({
      ...input,
      phase: 'success',
      operationId,
      detail: {
        ...input.detail,
        ...summarize?.(result),
        durationMs: Math.max(0, Date.now() - startedAt),
      },
    });
    return result;
  } catch (error) {
    recordDiagnosticEvent({
      ...input,
      level: 'error',
      phase: 'failure',
      operationId,
      error,
      detail: { ...input.detail, durationMs: Math.max(0, Date.now() - startedAt) },
    });
    throw error;
  }
};

export const recordDiagnosticError = ({
  scope,
  operation,
  code,
  error,
  detail,
}: {
  scope: DiagnosticScope;
  operation: string;
  code?: string;
  error: unknown;
  detail?: Record<string, unknown>;
}) =>
  recordDiagnosticEvent({
    scope,
    operation,
    phase: 'failure',
    level: 'error',
    error,
    errorCode: code,
    detail,
  });

export const recordDiagnosticAction = (
  screen: string,
  action: string,
  detail?: Record<string, unknown>,
) =>
  recordDiagnosticEvent({
    scope: 'service',
    operation: `${sanitizeTechnicalToken(screen, 'screen')}.${sanitizeTechnicalToken(action, 'action')}`,
    phase: 'state',
    detail,
  });

export const setDiagnosticContext = (context: DiagnosticContext) => {
  diagnosticContext = { ...diagnosticContext, ...context };
};

export const getDiagnosticEvents = () => [...diagnosticEvents];

export const __resetDiagnosticRuntimeForTests = () => {
  diagnosticEvents = [];
  diagnosticSession = null;
  lastCoalescedEvent = null;
  droppedEventCount = 0;
  diagnosticOperationStack.length = 0;
};

export const clearDiagnosticLogs = () => {
  __resetDiagnosticRuntimeForTests();

  try {
    const directory = getDiagnosticsDirectory();
    if (directory.exists) {
      directory.delete();
    }
  } catch {
    // Diagnostics must never affect the app flow.
  }
};

const readPersistedEvents = async () => {
  const events: DiagnosticEvent[] = [];
  let corruptedLines = 0;

  for (const file of getChunkFiles()) {
    try {
      const content = await file.text();
      content.split('\n').forEach((line) => {
        if (!line.trim()) {
          return;
        }

        try {
          const parsed = JSON.parse(line) as DiagnosticEvent;
          if (parsed.version === DIAGNOSTIC_EXPORT_VERSION && typeof parsed.at === 'string') {
            events.push(parsed);
          } else {
            corruptedLines += 1;
          }
        } catch {
          corruptedLines += 1;
        }
      });
    } catch {
      corruptedLines += 1;
    }
  }

  events.sort((left, right) => {
    const byTime = left.at.localeCompare(right.at);
    if (byTime !== 0) {
      return byTime;
    }

    const bySession = left.sessionId.localeCompare(right.sessionId);
    return bySession !== 0 ? bySession : left.sequence - right.sequence;
  });

  return { events, corruptedLines };
};

const formatDetail = (detail: Record<string, DiagnosticDetailValue> | undefined) =>
  detail
    ? Object.entries(detail)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, value]) => `${key}=${String(value)}`)
    : [];

const formatDiagnosticEvent = (event: DiagnosticEvent) => {
  const metadata = [
    `session=${event.sessionId}`,
    ...(event.operationId ? [`op=${event.operationId}`] : []),
    ...(event.previousRoute ? [`from=${event.previousRoute}`] : []),
    ...(event.route ? [`to=${event.route}`] : []),
    ...(event.entity ? [`${event.entity.kind}=${event.entity.alias}`] : []),
    ...formatDetail(event.detail),
    ...(event.error
      ? [
          `error=${event.error.name}`,
          ...(event.error.code ? [`code=${event.error.code}`] : []),
          `fingerprint=${event.error.fingerprint}`,
          ...(event.error.stack?.length ? [`stack=${event.error.stack.join(' <- ')}`] : []),
        ]
      : []),
  ];

  return `${event.at} | ${event.level.toUpperCase().padEnd(5)} | ${event.scope.toUpperCase().padEnd(10)} | ${event.operation} | ${event.phase.toUpperCase()} | ${metadata.join(' ')}`;
};

const getBuildLabel = () => {
  if (Platform.OS === 'android') {
    return String(Constants.expoConfig?.android?.versionCode ?? 'unknown');
  }

  return String(Constants.expoConfig?.ios?.buildNumber ?? 'unknown');
};

const removePreviousTextExports = (directory: Directory) => {
  directory
    .list()
    .filter(
      (entry): entry is File =>
        entry instanceof File && entry.uri.split('/').pop()?.startsWith('frog-diagnostics-') === true && entry.uri.endsWith('.txt'),
    )
    .forEach((file) => file.delete());
};

export const exportDiagnosticLogs = async () => {
  const directory = getWritableDiagnosticsDirectory();
  removePreviousTextExports(directory);
  const exportedAt = new Date().toISOString();
  const { events, corruptedLines } = await readPersistedEvents();
  const sessions = new Set(events.map((event) => event.sessionId)).size;
  const header = [
    'FROGS WORKOUT TRACKER — DIAGNÓSTICO',
    `Formato: ${DIAGNOSTIC_EXPORT_VERSION}`,
    `Aplicativo: ${Constants.expoConfig?.version ?? 'unknown'}`,
    `Build: ${getBuildLabel()}`,
    `Plataforma: ${Platform.OS} ${String(Platform.Version)}`,
    `Schema SQLite: ${diagnosticContext.schemaVersion ?? 'unknown'}`,
    `Exportado em: ${exportedAt}`,
    `Sessões: ${sessions}`,
    `Eventos: ${events.length}`,
    `Eventos descartados: ${droppedEventCount}`,
    `Linhas corrompidas ignoradas: ${corruptedLines}`,
    'Privacidade: sem nomes, notas, buscas, métricas pessoais, SQL, parâmetros, IDs reais, URIs ou caminhos locais.',
    '---',
  ];
  const fileName = `frog-diagnostics-${exportedAt.slice(0, 10)}-${exportedAt.slice(11, 19).replace(/:/g, '-')}.txt`;
  const file = new File(directory, fileName);

  file.write([...header, ...events.map(formatDiagnosticEvent), ''].join('\n'));

  if (!(await Sharing.isAvailableAsync())) {
    return file.uri;
  }

  await Sharing.shareAsync(file.uri, {
    mimeType: 'text/plain',
    dialogTitle: 'Exportar logs de diagnóstico',
    UTI: 'public.plain-text',
  });

  return file.uri;
};
