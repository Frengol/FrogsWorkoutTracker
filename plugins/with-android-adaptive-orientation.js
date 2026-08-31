const { withAndroidManifest, withGradleProperties } = require('@expo/config-plugins');

const MAIN_ACTIVITY_NAME = '.MainActivity';
const CROP_IMAGE_ACTIVITY_NAME = 'com.canhub.cropper.CropImageActivity';
const REQUIRED_CONFIG_CHANGES = [
  'keyboard',
  'keyboardHidden',
  'orientation',
  'screenSize',
  'screenLayout',
  'smallestScreenSize',
  'uiMode',
];

const normalizeConfigChanges = (currentValue) => {
  const configured = typeof currentValue === 'string' ? currentValue.split('|').filter(Boolean) : [];
  return [...new Set([...configured, ...REQUIRED_CONFIG_CHANGES])].join('|');
};

const normalizeAndroidAdaptiveOrientation = (androidManifest) => {
  const applications = androidManifest?.manifest?.application ?? [];

  applications.forEach((application) => {
    const activities = application.activity ?? [];
    application.activity = activities;

    activities.forEach((activity) => {
      if (activity?.$?.['android:name'] !== MAIN_ACTIVITY_NAME) {
        return;
      }

      delete activity.$['android:screenOrientation'];
      activity.$['android:configChanges'] = normalizeConfigChanges(activity.$['android:configChanges']);
    });

    const cropImageActivity = activities.find(
      (activity) => activity?.$?.['android:name'] === CROP_IMAGE_ACTIVITY_NAME,
    );
    const cropImageAttributes = cropImageActivity?.$ ?? {};

    if (cropImageActivity) {
      cropImageActivity.$ = cropImageAttributes;
    } else {
      activities.push({ $: cropImageAttributes });
    }

    cropImageAttributes['android:name'] = CROP_IMAGE_ACTIVITY_NAME;
    cropImageAttributes['android:exported'] = 'false';
    cropImageAttributes['tools:replace'] = 'android:exported';
  });
};

const removeLegacyEdgeToEdgeProperty = (gradleProperties) =>
  gradleProperties.filter((property) => property.key !== 'expo.edgeToEdgeEnabled');

const withAndroidAdaptiveOrientation = (config) => {
  config = withAndroidManifest(config, (modConfig) => {
    normalizeAndroidAdaptiveOrientation(modConfig.modResults);
    return modConfig;
  });

  return withGradleProperties(config, (modConfig) => {
    modConfig.modResults = removeLegacyEdgeToEdgeProperty(modConfig.modResults);
    return modConfig;
  });
};

module.exports = withAndroidAdaptiveOrientation;
module.exports.normalizeAndroidAdaptiveOrientation = normalizeAndroidAdaptiveOrientation;
module.exports.removeLegacyEdgeToEdgeProperty = removeLegacyEdgeToEdgeProperty;
