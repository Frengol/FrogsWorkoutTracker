export const FEATURE_TOURS_VERSION = 1;
export const REST_ALERT_SETUP_VERSION = 1;

export const FEATURE_TOUR_IDS = [
  'home',
  'library',
  'progress',
  'profile',
  'live',
  'settings',
  'finish',
] as const;

export type FeatureTourId = (typeof FEATURE_TOUR_IDS)[number];

export type FeatureTourState = {
  version: number;
  completedTours: FeatureTourId[];
  disabled: boolean;
  restAlertSetupVersion: number;
};

const featureTourIds = new Set<string>(FEATURE_TOUR_IDS);

const normalizeVersionMarker = (value: unknown) => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : 0;
};

export const createDefaultFeatureTourState = (): FeatureTourState => ({
  version: FEATURE_TOURS_VERSION,
  completedTours: [],
  disabled: false,
  restAlertSetupVersion: 0,
});

export const normalizeFeatureTourState = (value: unknown): FeatureTourState => {
  let parsed: Record<string, unknown> | null = null;

  try {
    const candidate = typeof value === 'string' ? JSON.parse(value) : value;
    if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
      parsed = candidate as Record<string, unknown>;
    }
  } catch {
    parsed = null;
  }

  if (!parsed) {
    return createDefaultFeatureTourState();
  }

  const restAlertSetupVersion = normalizeVersionMarker(parsed.restAlertSetupVersion);
  if (normalizeVersionMarker(parsed.version) !== FEATURE_TOURS_VERSION) {
    return {
      ...createDefaultFeatureTourState(),
      disabled: parsed.disabled === true,
      restAlertSetupVersion,
    };
  }

  const completedTourIds = new Set(
    Array.isArray(parsed.completedTours)
      ? parsed.completedTours.filter(
          (tourId): tourId is FeatureTourId =>
            typeof tourId === 'string' && featureTourIds.has(tourId),
        )
      : [],
  );
  const completedTours = FEATURE_TOUR_IDS.filter((tourId) => completedTourIds.has(tourId));

  return {
    version: FEATURE_TOURS_VERSION,
    completedTours,
    disabled: parsed.disabled === true,
    restAlertSetupVersion,
  };
};
