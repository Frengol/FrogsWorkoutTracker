import type { ViewStyle } from 'react-native';

export const RESPONSIVE_CONTENT_MAX_WIDTH = 720;
export const RESPONSIVE_DIALOG_MAX_WIDTH = 420;

export const responsiveContentColumnStyle: ViewStyle = {
  width: '100%',
  maxWidth: RESPONSIVE_CONTENT_MAX_WIDTH,
  alignSelf: 'center',
};

export const responsiveSheetStyle: ViewStyle = responsiveContentColumnStyle;

export const responsiveDialogStyle: ViewStyle = {
  width: '100%',
  maxWidth: RESPONSIVE_DIALOG_MAX_WIDTH,
  alignSelf: 'center',
};

export const getResponsiveContentGutter = (windowWidth: number, minimumGutter = 20) => {
  const normalizedWidth = Number.isFinite(windowWidth) ? Math.max(0, windowWidth) : 0;
  return Math.max(minimumGutter, (normalizedWidth - RESPONSIVE_CONTENT_MAX_WIDTH) / 2 + minimumGutter);
};
