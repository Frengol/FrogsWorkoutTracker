jest.mock('expo-font', () => ({
  useFonts: () => [true],
}));

jest.mock('uuid', () => ({
  v7: jest.fn(() => '00000000-0000-7000-8000-000000000001'),
}));

jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(() => Promise.resolve()),
  hideAsync: jest.fn(() => Promise.resolve()),
}));

jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  const { View } = require('react-native');
  let currentInsets = { top: 0, bottom: 0, left: 0, right: 0 };

  return {
    SafeAreaView: ({ children, ...props }: any) => React.createElement(View, props, children),
    SafeAreaProvider: ({ children }: any) => React.createElement(React.Fragment, null, children),
    useSafeAreaInsets: () => currentInsets,
    __setMockSafeAreaInsets: (nextInsets: Partial<typeof currentInsets>) => {
      currentInsets = { ...currentInsets, ...nextInsets };
    },
    __resetMockSafeAreaInsets: () => {
      currentInsets = { top: 0, bottom: 0, left: 0, right: 0 };
    },
  };
});

jest.mock('@react-navigation/native', () => {
  const React = require('react');

  return {
    DefaultTheme: {
      colors: {
        primary: '#000000',
        background: '#ffffff',
        card: '#ffffff',
        text: '#111111',
        border: '#dddddd',
        notification: '#ff0000',
      },
    },
    ThemeProvider: ({ children }: any) => React.createElement(React.Fragment, null, children),
    useNavigation: jest.fn(() => ({
      addListener: jest.fn(() => jest.fn()),
      dispatch: jest.fn(),
    })),
    useFocusEffect: (effect: () => void | (() => void)) => {
      React.useLayoutEffect(() => {
        const cleanup = effect();
        return typeof cleanup === 'function' ? cleanup : undefined;
      }, [effect]);
    },
  };
});

jest.mock('@expo/vector-icons', () => {
  const React = require('react');
  const { Text } = require('react-native');

  return {
    Ionicons: ({ name }: any) => React.createElement(Text, { accessibilityLabel: `icon-${name}` }, name),
  };
});

jest.mock('@react-native-community/datetimepicker', () => {
  const React = require('react');
  const { View } = require('react-native');

  const DateTimePicker = ({ testID = 'datetimepicker-stub', onChange, ...props }: any) =>
    React.createElement(View, { testID, onChange, ...props });

  return {
    __esModule: true,
    default: DateTimePicker,
  };
});

jest.mock('react-native-gesture-handler', () => {
  const React = require('react');
  const { View } = require('react-native');

  return {
    GestureHandlerRootView: ({ children, ...props }: any) => React.createElement(View, props, children),
    Swipeable: ({ children, renderRightActions, testID }: any) =>
      React.createElement(
        View,
        { testID: testID ?? 'swipeable-stub' },
        children,
        typeof renderRightActions === 'function' ? renderRightActions() : null,
      ),
  };
});

jest.mock('expo-router', () => {
  const React = require('react');
  const { Text, View } = require('react-native');

  const router = {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: jest.fn(() => true),
  };

  const StackComponent = ({ children }: any) => React.createElement(View, { testID: 'stack-router' }, children);
  StackComponent.Screen = () => null;

  const TabsComponent = ({ children }: any) => React.createElement(View, { testID: 'tabs-router' }, children);
  TabsComponent.Screen = () => null;
  const ErrorBoundary = ({ error }: { error: Error }) =>
    React.createElement(View, { testID: 'expo-router-error-boundary' }, React.createElement(Text, null, error.message));

  return {
    router,
    useRouter: () => router,
    useLocalSearchParams: jest.fn(() => ({})),
    usePathname: jest.fn(() => '/'),
    Redirect: ({ href }: { href: string | { pathname?: string; params?: Record<string, unknown> } }) =>
      React.createElement(
        Text,
        { testID: 'redirect-stub' },
        `redirect:${typeof href === 'string' ? href : JSON.stringify(href)}`,
      ),
    Stack: StackComponent,
    Tabs: TabsComponent,
    Link: ({ children }: any) => React.createElement(React.Fragment, null, children),
    ErrorBoundary,
  };
});

jest.mock('react-native-draggable-flatlist', () => {
  const React = require('react');
  const { Pressable, View } = require('react-native');
  const renderCounts = new Map<string, number>();

  const renderMaybeNode = (node: any) => {
    if (!node) {
      return null;
    }

    if (React.isValidElement(node)) {
      return node;
    }

    if (typeof node === 'function') {
      return React.createElement(node);
    }

    return null;
  };

  const DraggableFlatList = React.forwardRef(({
    contentContainerStyle,
    data = [],
    renderItem,
    ListHeaderComponent,
    ListFooterComponent,
    ListEmptyComponent,
    onDragEnd,
    keyboardDismissMode,
    keyboardShouldPersistTaps,
    onScroll,
    onScrollOffsetChange,
    scrollEventThrottle,
    testID,
  }: any, ref: any) => {
    const listTestId = testID ?? 'draggable-flatlist';
    renderCounts.set(listTestId, (renderCounts.get(listTestId) ?? 0) + 1);

    const methodsRef = React.useRef({
      scrollToEnd: jest.fn(),
      scrollToIndex: jest.fn(),
      scrollToOffset: jest.fn(),
    });

    React.useImperativeHandle(ref, () => methodsRef.current);

    return React.createElement(
      View,
      {
        testID: testID ?? 'draggable-flatlist',
        contentContainerStyle,
        scrollToEnd: methodsRef.current.scrollToEnd,
        scrollToIndex: methodsRef.current.scrollToIndex,
        scrollToOffset: methodsRef.current.scrollToOffset,
        keyboardDismissMode,
        keyboardShouldPersistTaps,
        onScroll,
        onScrollOffsetChange,
        scrollEventThrottle,
      },
      renderMaybeNode(ListHeaderComponent),
      data.length === 0
        ? renderMaybeNode(ListEmptyComponent)
        : data.map((item: any, index: number) =>
            React.createElement(
              React.Fragment,
              { key: item?.workoutExercise?.id ?? item?.id ?? String(index) },
              renderItem({
                item,
                getIndex: () => index,
                drag: jest.fn(),
                isActive: false,
              }),
            ),
          ),
      onDragEnd
        ? React.createElement(Pressable, {
            testID: `${testID ?? 'draggable-flatlist'}-drag-end`,
            onPress: () => onDragEnd({ data: [...data].reverse() }),
          })
        : null,
      renderMaybeNode(ListFooterComponent),
    );
  });

  return {
    __esModule: true,
    __getRenderCount: (testID = 'draggable-flatlist') => renderCounts.get(testID) ?? 0,
    __resetRenderCounts: () => renderCounts.clear(),
    default: DraggableFlatList,
    ScaleDecorator: ({ children }: any) => React.createElement(React.Fragment, null, children),
  };
});

jest.mock('@/src/shared/design/charts', () => {
  const React = require('react');
  const { Text, View } = require('react-native');

  const createChart = (name: string) =>
    ({ data = [], testID }: { data?: unknown[]; testID?: string }) =>
      React.createElement(
        View,
        { testID: testID ?? `chart-${name}` },
        React.createElement(Text, null, `${name}:${Array.isArray(data) ? data.length : 0}`),
      );

  return {
    BarTrendChart: createChart('bar-trend'),
    DonutBreakdownChart: createChart('donut-breakdown'),
    LineTrendChart: createChart('line-trend'),
  };
});

jest.mock('expo-notifications', () => {
  let permissionsGranted = true;
  let scheduledRequests: Array<{ identifier: string; content: any; trigger: any }> = [];
  let presentedNotifications: Array<{ identifier: string; content: any; trigger: any; date: number }> = [];
  let nextNotificationId = 1;
  let responseListeners = new Set<any>();
  let shouldFailNextScheduledRead = false;
  let shouldFailNextPresentedRead = false;
  let shouldFailNextDismiss = false;
  let dismissedNotificationIds: string[] = [];
  let failedScheduleWeekdays = new Set<number>();

  const api = {
    AndroidImportance: {
      HIGH: 'high',
      NONE: 'none',
    },
    AndroidNotificationPriority: {
      MAX: 'max',
    },
    SchedulableTriggerInputTypes: {
      WEEKLY: 'weekly',
      TIME_INTERVAL: 'timeInterval',
      DATE: 'date',
    },
    setNotificationHandler: jest.fn(),
    setNotificationChannelAsync: jest.fn(async () => undefined),
    getNotificationChannelAsync: jest.fn(async () => null),
    getPermissionsAsync: jest.fn(async () => ({ granted: permissionsGranted })),
    requestPermissionsAsync: jest.fn(async () => ({ granted: permissionsGranted })),
    scheduleNotificationAsync: jest.fn(async ({ identifier: requestedIdentifier, content, trigger }) => {
      if (failedScheduleWeekdays.has(trigger?.weekday)) {
        throw new Error(`Falha ao agendar ${trigger.weekday}`);
      }

      const identifier = requestedIdentifier ?? `notification-${nextNotificationId}`;
      if (!requestedIdentifier) {
        nextNotificationId += 1;
      }
      const request = { identifier, content, trigger };
      const isImmediate = trigger === null || (trigger && !trigger.type && trigger.channelId);
      if (isImmediate) {
        presentedNotifications = presentedNotifications.filter((item) => item.identifier !== identifier);
        presentedNotifications.push({ ...request, date: Date.now() });
      } else {
        scheduledRequests = scheduledRequests.filter((item) => item.identifier !== identifier);
        scheduledRequests.push(request);
      }
      return identifier;
    }),
    cancelScheduledNotificationAsync: jest.fn(async (identifier: string) => {
      scheduledRequests = scheduledRequests.filter((request) => request.identifier !== identifier);
    }),
    dismissNotificationAsync: jest.fn(async (identifier: string) => {
      if (shouldFailNextDismiss) {
        shouldFailNextDismiss = false;
        throw new Error('Falha ao dispensar notificação');
      }

      dismissedNotificationIds.push(identifier);
      presentedNotifications = presentedNotifications.filter((notification) => notification.identifier !== identifier);
    }),
    cancelAllScheduledNotificationsAsync: jest.fn(async () => {
      scheduledRequests = [];
    }),
    getAllScheduledNotificationsAsync: jest.fn(async () => {
      if (shouldFailNextScheduledRead) {
        shouldFailNextScheduledRead = false;
        throw new Error('Fila nativa indisponível');
      }

      return scheduledRequests.map((request) => ({
        identifier: request.identifier,
        content: request.content,
        trigger: request.trigger,
      }));
    }),
    getPresentedNotificationsAsync: jest.fn(async () => {
      if (shouldFailNextPresentedRead) {
        shouldFailNextPresentedRead = false;
        throw new Error('Painel nativo indisponível');
      }

      return presentedNotifications.map((notification) => ({
        date: notification.date,
        request: {
          identifier: notification.identifier,
          content: notification.content,
          trigger: notification.trigger,
        },
      }));
    }),
    addNotificationResponseReceivedListener: jest.fn((listener) => {
      responseListeners.add(listener);
      return {
        remove: () => {
          responseListeners.delete(listener);
        },
      };
    }),
    __resetMockNotifications: () => {
      permissionsGranted = true;
      scheduledRequests = [];
      presentedNotifications = [];
      nextNotificationId = 1;
      responseListeners = new Set();
      shouldFailNextScheduledRead = false;
      shouldFailNextPresentedRead = false;
      shouldFailNextDismiss = false;
      dismissedNotificationIds = [];
      failedScheduleWeekdays = new Set();
    },
    __setPermissionsGranted: (value: boolean) => {
      permissionsGranted = value;
    },
    __failNextScheduledRead: () => {
      shouldFailNextScheduledRead = true;
    },
    __failNextPresentedRead: () => {
      shouldFailNextPresentedRead = true;
    },
    __failScheduleForWeekdays: (weekdays: number[]) => {
      failedScheduleWeekdays = new Set(weekdays);
    },
    __failNextDismiss: () => {
      shouldFailNextDismiss = true;
    },
    __getScheduledRequests: () => scheduledRequests,
    __getPresentedNotifications: () =>
      presentedNotifications.map((notification) => ({
        date: notification.date,
        request: {
          identifier: notification.identifier,
          content: notification.content,
          trigger: notification.trigger,
        },
      })),
    __setPresentedNotifications: (notifications: Array<{ identifier: string; date?: number; content: any; trigger: any }>) => {
      presentedNotifications = notifications.map((notification) => ({
        identifier: notification.identifier,
        content: notification.content,
        trigger: notification.trigger,
        date: notification.date ?? Date.now(),
      }));
    },
    __deliverScheduledNotification: (identifier: string, date = Date.now()) => {
      const request = scheduledRequests.find((item) => item.identifier === identifier);
      if (!request) {
        return;
      }
      scheduledRequests = scheduledRequests.filter((item) => item.identifier !== identifier);
      presentedNotifications = presentedNotifications.filter((item) => item.identifier !== identifier);
      presentedNotifications.push({ ...request, date });
    },
    __getDismissedNotificationIds: () => dismissedNotificationIds,
    __emitResponse: (target: unknown) => {
      responseListeners.forEach((listener) =>
        listener({
          notification: {
            request: {
              content: {
                data: { target },
              },
            },
          },
        }),
      );
    },
  };

  return api;
});

jest.mock('expo-image-picker', () => {
  let libraryPermissionGranted = true;
  let cameraPermissionGranted = true;
  let libraryResult: any = { canceled: true, assets: [] };
  let cameraResult: any = { canceled: true, assets: [] };

  return {
    requestMediaLibraryPermissionsAsync: jest.fn(async () => ({ granted: libraryPermissionGranted })),
    requestCameraPermissionsAsync: jest.fn(async () => ({ granted: cameraPermissionGranted })),
    launchImageLibraryAsync: jest.fn(async () => libraryResult),
    launchCameraAsync: jest.fn(async () => cameraResult),
    __resetMockImagePicker: () => {
      libraryPermissionGranted = true;
      cameraPermissionGranted = true;
      libraryResult = { canceled: true, assets: [] };
      cameraResult = { canceled: true, assets: [] };
    },
    __setLibraryPermissionGranted: (value: boolean) => {
      libraryPermissionGranted = value;
    },
    __setCameraPermissionGranted: (value: boolean) => {
      cameraPermissionGranted = value;
    },
    __setLibraryResult: (value: any) => {
      libraryResult = value;
    },
    __setCameraResult: (value: any) => {
      cameraResult = value;
    },
  };
});

jest.mock('expo-document-picker', () => {
  let documentResult: any = { canceled: true, assets: [] };

  return {
    getDocumentAsync: jest.fn(async () => documentResult),
    __resetMockDocumentPicker: () => {
      documentResult = { canceled: true, assets: [] };
    },
    __setDocumentPickerResult: (value: any) => {
      documentResult = value;
    },
  };
});

jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(async () => true),
  shareAsync: jest.fn(async () => undefined),
}));

jest.mock('expo-file-system', () => {
  const normalizeUri = (value: string) => {
    if (value === 'file:' || value === 'file://' || value === 'file:///') {
      return 'file:///';
    }

    if (value.startsWith('file://')) {
      return value.replace(/\/+$/, '');
    }

    if (value.startsWith('content://')) {
      return value.replace(/\/+$/, '');
    }

    return `file:///${value.replace(/^\/+/, '').replace(/\/+$/, '')}`;
  };

  const directories = new Set<string>(['file:///mock-documents']);
  const files = new Map<string, string>();
  const textOverrides = new Map<string, string>();
  const textFailures = new Map<string, Error>();
  const byteFailures = new Map<string, Error>();

  const getUri = (entry: unknown) => {
    if (typeof entry === 'string') {
      return entry;
    }

    if (entry && typeof entry === 'object' && 'uri' in entry) {
      return String((entry as { uri: string }).uri);
    }

    return String(entry);
  };

  const joinUri = (...parts: unknown[]) =>
    normalizeUri(
      parts
        .map((part, index) => {
          const raw = getUri(part);
          if (index === 0 && raw.startsWith('file://')) {
            return raw.replace('file://', '');
          }
          return raw;
        })
        .join('/'),
    );

  const getParentUri = (uri: string) => {
    const normalized = normalizeUri(uri);
    const parts = normalized.split('/');

    if (parts.length <= 3) {
      return normalized;
    }

    return parts.slice(0, -1).join('/');
  };

  const ensureDirectory = (uri: string) => {
    const normalized = normalizeUri(uri);
    if (directories.has(normalized)) {
      return;
    }

    const parent = getParentUri(normalized);
    if (parent !== normalized) {
      ensureDirectory(parent);
    }

    directories.add(normalized);
  };

  class File {
    uri: string;

    constructor(first: unknown, second?: unknown) {
      this.uri = second === undefined ? normalizeUri(getUri(first)) : joinUri(first, second);
    }

    get exists() {
      return files.has(this.uri);
    }

    get size() {
      return new TextEncoder().encode(files.get(this.uri) ?? '').byteLength;
    }

    create() {
      ensureDirectory(getParentUri(this.uri));
      if (!files.has(this.uri)) {
        files.set(this.uri, '');
      }
    }

    write(content: string | Uint8Array) {
      ensureDirectory(getParentUri(this.uri));
      files.set(this.uri, content instanceof Uint8Array ? new TextDecoder().decode(content) : String(content));
      textOverrides.delete(this.uri);
      textFailures.delete(this.uri);
      byteFailures.delete(this.uri);
    }

    async text() {
      const failure = textFailures.get(this.uri);
      if (failure) {
        throw failure;
      }
      return textOverrides.get(this.uri) ?? files.get(this.uri) ?? '';
    }

    textSync() {
      const failure = textFailures.get(this.uri);
      if (failure) {
        throw failure;
      }
      return textOverrides.get(this.uri) ?? files.get(this.uri) ?? '';
    }

    async bytes() {
      const failure = byteFailures.get(this.uri);
      if (failure) {
        throw failure;
      }
      return new TextEncoder().encode(files.get(this.uri) ?? '');
    }

    __setTextForTests(content: string) {
      textOverrides.set(this.uri, String(content));
    }

    __setTextFailureForTests(error: Error) {
      textFailures.set(this.uri, error);
    }

    __setBytesFailureForTests(error: Error) {
      byteFailures.set(this.uri, error);
    }

    __getContentForTests() {
      return files.get(this.uri) ?? '';
    }

    delete() {
      files.delete(this.uri);
      textOverrides.delete(this.uri);
      textFailures.delete(this.uri);
      byteFailures.delete(this.uri);
    }

    open() {
      if (!files.has(this.uri)) {
        throw new Error(`Mock file does not exist: ${this.uri}`);
      }

      const fileUri = this.uri;
      let offset: number | null = 0;
      return {
        get offset() {
          return offset;
        },
        set offset(value: number | null) {
          offset = value;
        },
        get size() {
          return new TextEncoder().encode(files.get(fileUri) ?? '').byteLength;
        },
        writeBytes: (bytes: Uint8Array) => {
          if (offset === null) {
            throw new Error('Mock file handle is closed');
          }

          const existing = new TextEncoder().encode(files.get(fileUri) ?? '');
          const writeOffset = Math.min(Math.max(0, offset), existing.byteLength);
          const next = new Uint8Array(Math.max(existing.byteLength, writeOffset + bytes.byteLength));
          next.set(existing);
          next.set(bytes, writeOffset);
          files.set(fileUri, new TextDecoder().decode(next));
          offset = writeOffset + bytes.byteLength;
        },
        close: () => {
          offset = null;
        },
      };
    }

    copy(target: { uri: string }) {
      ensureDirectory(getParentUri(target.uri));
      files.set(target.uri, files.get(this.uri) ?? '');
      const textOverride = textOverrides.get(this.uri);
      if (textOverride === undefined) {
        textOverrides.delete(target.uri);
      } else {
        textOverrides.set(target.uri, textOverride);
      }
      textFailures.delete(target.uri);
    }

    info() {
      return {
        size: (files.get(this.uri) ?? '').length,
      };
    }
  }

  class Directory {
    uri: string;

    constructor(first: unknown, second?: unknown) {
      this.uri = second === undefined ? normalizeUri(getUri(first)) : joinUri(first, second);
    }

    get exists() {
      return directories.has(this.uri);
    }

    create() {
      ensureDirectory(this.uri);
    }

    delete() {
      const prefix = `${this.uri}/`;
      [...files.keys()]
        .filter((uri) => uri === this.uri || uri.startsWith(prefix))
        .forEach((uri) => files.delete(uri));
      [...directories]
        .filter((uri) => uri === this.uri || uri.startsWith(prefix))
        .forEach((uri) => {
          if (uri !== 'file:///mock-documents') {
            directories.delete(uri);
          }
        });
    }

    list() {
      const prefix = `${this.uri}/`;
      const directChildren = new Map<string, File | Directory>();

      [...directories]
        .filter((uri) => uri.startsWith(prefix) && uri !== this.uri)
        .forEach((uri) => {
          const remainder = uri.slice(prefix.length);
          if (!remainder.includes('/')) {
            directChildren.set(uri, new Directory(uri));
          }
        });

      [...files.keys()]
        .filter((uri) => uri.startsWith(prefix))
        .forEach((uri) => {
          const remainder = uri.slice(prefix.length);
          if (!remainder.includes('/')) {
            directChildren.set(uri, new File(uri));
          }
        });

      return [...directChildren.values()];
    }
  }

  return {
    Directory,
    File,
    Paths: {
      document: 'file:///mock-documents',
    },
    __writeMockFileForTests: (uri: string, content: string) => {
      files.set(normalizeUri(uri), String(content));
    },
    __resetMockFileSystem: () => {
      directories.clear();
      directories.add('file:///mock-documents');
      files.clear();
      textOverrides.clear();
      textFailures.clear();
      byteFailures.clear();
    },
  };
});

afterEach(() => {
  jest.clearAllMocks();

  const expoRouter = jest.requireMock('expo-router');
  expoRouter.router.push.mockReset();
  expoRouter.router.replace.mockReset();
  expoRouter.router.back.mockReset();
  expoRouter.router.canGoBack.mockReset();
  expoRouter.router.canGoBack.mockReturnValue(true);
  expoRouter.useLocalSearchParams.mockReturnValue({});
  expoRouter.usePathname.mockReturnValue('/');

  jest.requireMock('expo-notifications').__resetMockNotifications();
  jest.requireMock('expo-image-picker').__resetMockImagePicker();
  jest.requireMock('expo-document-picker').__resetMockDocumentPicker();
  jest.requireMock('expo-file-system').__resetMockFileSystem();
});
