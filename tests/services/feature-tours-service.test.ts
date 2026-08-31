jest.mock('@/src/shared/db/database', () => ({
  database: {
    runSync: jest.fn(),
  },
  getUserPreferences: jest.fn(),
  initializeDatabase: jest.fn(),
}));

import {
  FEATURE_TOURS_VERSION,
  REST_ALERT_SETUP_VERSION,
  disableFeatureTours,
  getFeatureTourState,
  markFeatureTourCompleted,
  markRestAlertSetupPresented,
  resetFeatureTours,
  shouldPresentFeatureTour,
  shouldPresentRestAlertSetup,
} from '@/src/modules/feature-tours/service';
import {
  database,
  getUserPreferences,
  initializeDatabase,
} from '@/src/shared/db/database';

const mockPreferences = (tourState: string | null | undefined) => {
  (getUserPreferences as jest.Mock).mockReturnValue({
    id: 'preferences-1',
    feature_tour_state_json: tourState,
  });
};

describe('feature tours service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPreferences(null);
  });

  it('starts the rollout pending for new, migrated and invalid profiles', () => {
    expect(getFeatureTourState()).toEqual({
      version: FEATURE_TOURS_VERSION,
      completedTours: [],
      disabled: false,
      restAlertSetupVersion: 0,
    });
    expect(initializeDatabase).toHaveBeenCalled();
    expect(shouldPresentFeatureTour('home')).toBe(true);
    expect(shouldPresentRestAlertSetup()).toBe(true);

    mockPreferences('{invalid');
    expect(getFeatureTourState()).toEqual({
      version: FEATURE_TOURS_VERSION,
      completedTours: [],
      disabled: false,
      restAlertSetupVersion: 0,
    });
  });

  it('normalizes unknown tour ids, duplicate ids and future marker values', () => {
    mockPreferences(JSON.stringify({
      version: FEATURE_TOURS_VERSION,
      completedTours: ['home', 'home', 'unknown', 'live'],
      disabled: 'no',
      restAlertSetupVersion: 99,
    }));

    expect(getFeatureTourState()).toEqual({
      version: FEATURE_TOURS_VERSION,
      completedTours: ['home', 'live'],
      disabled: false,
      restAlertSetupVersion: 99,
    });
  });

  it('preserves the global opt-out and independent permission marker across rollout versions', () => {
    mockPreferences(JSON.stringify({
      version: FEATURE_TOURS_VERSION - 1,
      completedTours: ['home', 'live'],
      disabled: true,
      restAlertSetupVersion: REST_ALERT_SETUP_VERSION,
    }));

    expect(shouldPresentFeatureTour('home')).toBe(false);
    expect(shouldPresentRestAlertSetup()).toBe(false);
  });

  it('completes only one section when the tour reaches its end', () => {
    markFeatureTourCompleted('library');

    expect(database.runSync).toHaveBeenCalledWith(
      expect.stringContaining('feature_tour_state_json'),
      JSON.stringify({
        version: FEATURE_TOURS_VERSION,
        completedTours: ['library'],
        disabled: false,
        restAlertSetupVersion: 0,
      }),
      expect.any(String),
      'preferences-1',
    );
  });

  it('disables all automatic tours when the checkbox is committed', () => {
    disableFeatureTours();

    expect(database.runSync).toHaveBeenCalledWith(
      expect.stringContaining('feature_tour_state_json'),
      JSON.stringify({
        version: FEATURE_TOURS_VERSION,
        completedTours: [],
        disabled: true,
        restAlertSetupVersion: 0,
      }),
      expect.any(String),
      'preferences-1',
    );
  });

  it('records the permission explanation independently from tour completion', () => {
    markRestAlertSetupPresented();

    expect(database.runSync).toHaveBeenCalledWith(
      expect.stringContaining('feature_tour_state_json'),
      JSON.stringify({
        version: FEATURE_TOURS_VERSION,
        completedTours: [],
        disabled: false,
        restAlertSetupVersion: REST_ALERT_SETUP_VERSION,
      }),
      expect.any(String),
      'preferences-1',
    );
  });

  it('re-enables guided tips without repeating the permission explanation', () => {
    mockPreferences(JSON.stringify({
      version: FEATURE_TOURS_VERSION,
      completedTours: ['home', 'live'],
      disabled: true,
      restAlertSetupVersion: REST_ALERT_SETUP_VERSION,
    }));

    resetFeatureTours();

    expect(database.runSync).toHaveBeenCalledWith(
      expect.stringContaining('feature_tour_state_json'),
      JSON.stringify({
        version: FEATURE_TOURS_VERSION,
        completedTours: [],
        disabled: false,
        restAlertSetupVersion: REST_ALERT_SETUP_VERSION,
      }),
      expect.any(String),
      'preferences-1',
    );
  });
});
