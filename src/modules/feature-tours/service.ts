import {
  database,
  getUserPreferences,
  initializeDatabase,
} from '@/src/shared/db/database';
import { nowIso } from '@/src/shared/utils/date';

import {
  createDefaultFeatureTourState,
  normalizeFeatureTourState,
  REST_ALERT_SETUP_VERSION,
  type FeatureTourId,
  type FeatureTourState,
} from './state';

export {
  createDefaultFeatureTourState,
  FEATURE_TOUR_IDS,
  FEATURE_TOURS_VERSION,
  normalizeFeatureTourState,
  REST_ALERT_SETUP_VERSION,
  type FeatureTourId,
  type FeatureTourState,
} from './state';

export const getFeatureTourState = (): FeatureTourState => {
  initializeDatabase();
  return normalizeFeatureTourState(getUserPreferences()?.feature_tour_state_json);
};

const persistFeatureTourState = (state: FeatureTourState) => {
  const preferences = getUserPreferences();
  if (!preferences) {
    return;
  }

  database.runSync(
    `UPDATE user_preferences
     SET feature_tour_state_json = ?, updated_at = ?
     WHERE id = ?`,
    JSON.stringify(normalizeFeatureTourState(state)),
    nowIso(),
    preferences.id,
  );
};

export const shouldPresentFeatureTour = (tourId: FeatureTourId) => {
  const state = getFeatureTourState();
  return !state.disabled && !state.completedTours.includes(tourId);
};

export const markFeatureTourCompleted = (tourId: FeatureTourId) => {
  const state = getFeatureTourState();
  persistFeatureTourState({
    ...state,
    completedTours: state.completedTours.includes(tourId)
      ? state.completedTours
      : [...state.completedTours, tourId],
  });
};

export const disableFeatureTours = () => {
  const state = getFeatureTourState();
  persistFeatureTourState({ ...state, disabled: true });
};

export const resetFeatureTours = () => {
  const state = getFeatureTourState();
  persistFeatureTourState({
    ...createDefaultFeatureTourState(),
    restAlertSetupVersion: state.restAlertSetupVersion,
  });
};

export const shouldPresentRestAlertSetup = () =>
  getFeatureTourState().restAlertSetupVersion < REST_ALERT_SETUP_VERSION;

export const markRestAlertSetupPresented = () => {
  const state = getFeatureTourState();
  persistFeatureTourState({
    ...state,
    restAlertSetupVersion: REST_ALERT_SETUP_VERSION,
  });
};
