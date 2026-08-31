import {
  createFinishFeatureTour,
  createLibraryFeatureTour,
  createLiveFeatureTour,
  createProfileFeatureTour,
  homeFeatureTour,
  progressFeatureTour,
  settingsFeatureTour,
} from '@/src/modules/feature-tours/definitions';

describe('feature tour definitions', () => {
  it('binds every contextual phrase to the intended visible target', () => {
    expect(homeFeatureTour.steps.map((step) => [step.targetId, step.title])).toEqual([
      ['tour-home-next-action', 'Comece ou retome rapidamente.'],
      ['tour-tabs-workout-fab', 'Atalho para treinar.'],
    ]);
    expect(createLibraryFeatureTour({ hasRoutine: true }).steps.map((step) => step.targetId)).toEqual([
      'tour-library-modes',
      'tour-library-search',
      'tour-library-filters',
      'tour-library-create-actions',
      'tour-library-first-routine-menu',
    ]);
    expect(createLibraryFeatureTour({ hasRoutine: true }).steps.at(-1)?.body).toContain('arquivo pelo WhatsApp');
    expect(progressFeatureTour.steps.map((step) => step.targetId)).toEqual([
      'tour-progress-views',
      'tour-progress-periods',
    ]);
    expect(createProfileFeatureTour({ hasHistory: true }).steps.map((step) => step.targetId)).toEqual([
      'tour-profile-settings',
      'tour-profile-first-history',
      'tour-profile-first-history-menu',
    ]);
    expect(settingsFeatureTour.steps.map((step) => step.targetId)).toEqual([
      'tour-settings-rest-format',
      'tour-settings-rest-alerts',
    ]);
    expect(settingsFeatureTour.steps[0].cutoutPadding).toBeUndefined();
  });

  it('omits contextual actions when there is no matching saved content', () => {
    expect(createLibraryFeatureTour({ hasRoutine: false }).steps.map((step) => step.id)).not.toContain(
      'library-share',
    );
    expect(createProfileFeatureTour({ hasHistory: false }).steps.map((step) => step.id)).toEqual([
      'profile-settings',
    ]);
  });

  it('uses real strength controls and finishes on the local overlay preview', () => {
    const tour = createLiveFeatureTour({
      hasStrengthSet: true,
      isEmpty: false,
      firstSetId: 'set-1',
      firstExerciseId: 'exercise-1',
      restTimerDisplayFormat: 'minutes_seconds',
      supportsRestOverlay: true,
    });

    expect(tour.steps.slice(0, 3).map((step) => step.targetId)).toEqual([
      'tour-live-previous-set-1',
      'tour-live-set-row-set-1',
      'tour-live-exercise-controls-exercise-1',
    ]);
    expect(tour.steps.slice(-2).every((step) => step.preview === 'rest-overlay')).toBe(true);
    expect(tour.steps.at(-1)?.body).toContain('Perfil → Configurações → Experiência ao vivo');
  });

  it('uses a read-only set example for an empty quick workout', () => {
    const tour = createLiveFeatureTour({
      hasStrengthSet: false,
      isEmpty: true,
      restTimerDisplayFormat: 'seconds',
      supportsRestOverlay: true,
    });

    expect(tour.steps[0].targetId).toBe('tour-live-add-exercise');
    expect(tour.steps.slice(1, 4).map((step) => step.preview)).toEqual([
      'set-table',
      'set-table',
      'set-table',
    ]);
  });

  it('omits the overlay preview when the native Android module is unavailable', () => {
    const tour = createLiveFeatureTour({
      hasStrengthSet: false,
      isEmpty: true,
      restTimerDisplayFormat: 'seconds',
      supportsRestOverlay: false,
    });

    expect(tour.steps.some((step) => step.preview === 'rest-overlay')).toBe(false);
  });

  it('includes only finish actions that are actually available', () => {
    const complete = createFinishFeatureTour({
      canSaveToLibrary: true,
      canUpdateRoutine: true,
    });
    expect(complete.steps.map((step) => step.targetId)).toEqual([
      'tour-finish-share',
      'tour-finish-save',
      'tour-finish-update-routine',
    ]);
    expect(complete.steps[0].body).toContain('arquivo pelo WhatsApp');

    expect(createFinishFeatureTour({
      canSaveToLibrary: false,
      canUpdateRoutine: false,
    }).steps).toHaveLength(1);
  });
});
