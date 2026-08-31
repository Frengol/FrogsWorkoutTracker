import { readFileSync } from 'fs';
import path from 'path';

import {
  RESPONSIVE_CONTENT_MAX_WIDTH,
  getResponsiveContentGutter,
  responsiveContentColumnStyle,
  responsiveSheetStyle,
} from '@/src/shared/design/responsive-layout';

const repoRoot = path.resolve(__dirname, '../..');

const readRepoFile = (relativePath: string) => readFileSync(path.join(repoRoot, relativePath), 'utf8');

const { normalizeAndroidAdaptiveOrientation } = require('../../plugins/with-android-adaptive-orientation.js') as {
  normalizeAndroidAdaptiveOrientation: (manifest: {
    manifest: { application: Array<{ activity: Array<{ $: Record<string, string> }> }> };
  }) => void;
};

describe('Android adaptive layout configuration', () => {
  it('keeps iOS portrait while the local Android plugin removes only the Android portrait lock', () => {
    const appJson = JSON.parse(readRepoFile('app.json')) as { expo?: { orientation?: string; plugins?: unknown[] } };
    const manifest = {
      manifest: {
        application: [
          {
            activity: [
              {
                $: {
                  'android:name': '.MainActivity',
                  'android:configChanges': 'orientation|screenSize',
                  'android:screenOrientation': 'portrait',
                },
              },
            ],
          },
        ],
      },
    };

    normalizeAndroidAdaptiveOrientation(manifest);

    expect(appJson.expo?.orientation).toBe('portrait');
    expect(appJson.expo?.plugins).toContain('./plugins/with-android-adaptive-orientation.js');
    expect(manifest.manifest.application[0].activity[0].$).not.toHaveProperty('android:screenOrientation');
    expect(manifest.manifest.application[0].activity[0].$['android:configChanges'].split('|')).toEqual(
      expect.arrayContaining(['orientation', 'screenSize', 'screenLayout', 'smallestScreenSize', 'uiMode']),
    );
    expect(manifest.manifest.application[0].activity).toContainEqual(
      expect.objectContaining({
        $: expect.objectContaining({
          'android:name': 'com.canhub.cropper.CropImageActivity',
          'android:exported': 'false',
          'tools:replace': 'android:exported',
        }),
      }),
    );
  });

  it('keeps the checked-in Android manifest adaptive without the Android 16 opt-out or obsolete status-bar color', () => {
    const manifest = readRepoFile('android/app/src/main/AndroidManifest.xml');
    const gradleProperties = readRepoFile('android/gradle.properties');
    const styles = readRepoFile('android/app/src/main/res/values/styles.xml');

    expect(manifest).not.toContain('android:screenOrientation=');
    expect(manifest).toContain('smallestScreenSize');
    expect(manifest).not.toContain('PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY');
    expect(manifest).toMatch(
      /<activity android:name="com\.canhub\.cropper\.CropImageActivity" android:exported="false" tools:replace="android:exported"/,
    );
    expect(styles).not.toContain('android:statusBarColor');
    expect(gradleProperties).toContain('edgeToEdgeEnabled=true');
    expect(gradleProperties).not.toContain('expo.edgeToEdgeEnabled');
  });

  it('centers wide content and aligns sheets and floating actions to the same 720dp rail', () => {
    expect(RESPONSIVE_CONTENT_MAX_WIDTH).toBe(720);
    expect(responsiveContentColumnStyle).toEqual(
      expect.objectContaining({ width: '100%', maxWidth: 720, alignSelf: 'center' }),
    );
    expect(responsiveSheetStyle).toEqual(
      expect.objectContaining({ width: '100%', maxWidth: 720, alignSelf: 'center' }),
    );

    expect(getResponsiveContentGutter(320)).toBe(20);
    expect(getResponsiveContentGutter(600)).toBe(20);
    expect(getResponsiveContentGutter(840)).toBe(80);
    expect(getResponsiveContentGutter(1280)).toBe(300);
  });
});
