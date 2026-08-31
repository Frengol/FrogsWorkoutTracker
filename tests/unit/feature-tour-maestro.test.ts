import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const repoRoot = process.cwd();
const readRepoFile = (path: string) => readFileSync(join(repoRoot, path), 'utf8');

describe('feature tour Maestro coverage', () => {
  it('disables guided tours deterministically in unrelated clean-install smokes', () => {
    const smokeFiles = [
      'smoke-body.yaml',
      'smoke-core.yaml',
      'smoke-data.yaml',
      'smoke-library.yaml',
      'smoke-progress.yaml',
      'smoke-reports.yaml',
      'smoke-r8-release.yaml',
    ];
    const helper = readRepoFile('.maestro/subflows/disable-feature-tours.yaml');

    smokeFiles.forEach((file) => {
      expect(readRepoFile(`.maestro/${file}`)).toContain(
        'runFlow: subflows/disable-feature-tours.yaml',
      );
    });
    expect(helper.indexOf('checkbox-feature-tour-disable')).toBeLessThan(
      helper.lastIndexOf('btn-feature-tour-close'),
    );
    expect(helper).toContain('assertNotVisible:');
  });

  it('captures every tour section available from a clean installation without coordinate taps', () => {
    const flow = readRepoFile('.maestro/feature-tour-spotlights.yaml');
    const expectedScreenshots = [
      'feature-tour-home-next-action',
      'feature-tour-home-workout-shortcut',
      'feature-tour-library-modes',
      'feature-tour-library-search',
      'feature-tour-library-filters',
      'feature-tour-library-create',
      'feature-tour-library-share',
      'feature-tour-progress-views',
      'feature-tour-progress-periods',
      'feature-tour-live-add-exercise',
      'feature-tour-live-previous-preview',
      'feature-tour-live-set-preview',
      'feature-tour-live-exercise-preview',
      'feature-tour-live-overlay-preview',
      'feature-tour-live-overlay-settings',
      'feature-tour-finish-share',
      'feature-tour-finish-save',
      'feature-tour-profile-settings',
      'feature-tour-profile-history',
      'feature-tour-profile-history-menu',
      'feature-tour-settings-rest-format',
      'feature-tour-settings-rest-alerts',
    ];

    expectedScreenshots.forEach((name) => {
      expect(flow).toContain(`takeScreenshot: ${name}`);
    });
    expect(flow).not.toContain('point:');
    expect(flow).toContain('id: btn-home-new-routine');
    expect(flow).toContain('id: input-routine-editor-name');
    expect(flow).toContain('id: btn-routine-editor-save');
    expect(flow).toContain('all five real targets');
    expect(flow).toContain('id: btn-app-dialog-cancel');
  });
});
