import { useFocusEffect } from '@react-navigation/native';
import { useCallback } from 'react';
import { InteractionManager } from 'react-native';

import type { FeatureTourDefinition } from '@/src/shared/design/feature-tour';
import { useFeatureTour } from '@/src/shared/design/feature-tour';

export const useContextualFeatureTour = (
  definition: FeatureTourDefinition,
  enabled = true,
) => {
  const { isProviderAvailable, startTour } = useFeatureTour();

  useFocusEffect(
    useCallback(() => {
      if (!enabled || !isProviderAvailable) {
        return undefined;
      }

      let cancelled = false;
      let timeout: ReturnType<typeof setTimeout> | null = null;
      const task = InteractionManager.runAfterInteractions(() => {
        timeout = setTimeout(() => {
          if (!cancelled) {
            startTour(definition);
          }
        }, 120);

        if (cancelled) {
          clearTimeout(timeout);
        }
      });

      return () => {
        cancelled = true;
        if (timeout) {
          clearTimeout(timeout);
        }
        task.cancel();
      };
    }, [definition, enabled, isProviderAvailable, startTour]),
  );
};
