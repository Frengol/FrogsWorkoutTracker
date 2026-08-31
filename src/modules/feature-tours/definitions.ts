import type {
  FeatureTourDefinition,
  FeatureTourStep,
} from '@/src/shared/design/feature-tour';
import type { RestTimerDisplayFormat } from '@/src/shared/types/domain';

export const homeFeatureTour: FeatureTourDefinition = {
  id: 'home',
  steps: [
    {
      id: 'next-action',
      targetId: 'tour-home-next-action',
      title: 'Comece ou retome rapidamente.',
      body: 'Use Treino rápido para registrar na hora ou retome uma sessão ativa sem perder o que já foi preenchido.',
    },
    {
      id: 'workout-shortcut',
      targetId: 'tour-tabs-workout-fab',
      title: 'Atalho para treinar.',
      body: 'Este botão fica disponível nas seções principais e abre a escolha de treino.',
    },
  ],
};

export const createLibraryFeatureTour = ({
  hasRoutine,
}: {
  hasRoutine: boolean;
}): FeatureTourDefinition => ({
  id: 'library',
  steps: [
    {
      id: 'library-modes',
      targetId: 'tour-library-modes',
      title: 'Organize sua Biblioteca.',
      body: 'Alterne entre suas rotinas salvas e o catálogo de exercícios.',
    },
    {
      id: 'library-search',
      targetId: 'tour-library-search',
      title: 'Encontre rapidamente.',
      body: 'Busque pelo nome para encontrar um treino ou exercício.',
    },
    {
      id: 'library-filters',
      targetId: 'tour-library-filters',
      title: 'Refine os resultados.',
      body: 'Use os filtros disponíveis nesta seção para reduzir a lista exibida.',
    },
    {
      id: 'library-create',
      targetId: 'tour-library-create-actions',
      title: 'Crie do seu jeito.',
      body: 'Monte uma rotina reutilizável ou cadastre um exercício personalizado.',
    },
    ...(hasRoutine
      ? [{
          id: 'library-share',
          targetId: 'tour-library-first-routine-menu',
          title: 'Compartilhe uma rotina.',
          body: 'Abra este menu e escolha Compartilhar para enviar a rotina como arquivo pelo WhatsApp ou por outro aplicativo.',
        }]
      : []),
  ],
});

export const progressFeatureTour: FeatureTourDefinition = {
  id: 'progress',
  steps: [
    {
      id: 'progress-views',
      targetId: 'tour-progress-views',
      title: 'Escolha o que analisar.',
      body: 'Alterne entre visão geral, exercícios, músculos e medidas do corpo.',
    },
    {
      id: 'progress-periods',
      targetId: 'tour-progress-periods',
      title: 'Compare períodos.',
      body: 'Mude o intervalo para analisar resultados recentes ou acompanhar uma evolução mais longa.',
    },
  ],
};

export const createProfileFeatureTour = ({
  hasHistory,
}: {
  hasHistory: boolean;
}): FeatureTourDefinition => ({
  id: 'profile',
  steps: [
    {
      id: 'profile-settings',
      targetId: 'tour-profile-settings',
      title: 'Acesse as preferências.',
      body: 'As opções de descanso, overlay e notificações ficam em Perfil → Configurações.',
    },
    ...(hasHistory
      ? [
          {
            id: 'profile-history',
            targetId: 'tour-profile-first-history',
            title: 'Consulte seu histórico.',
            body: 'Toque em um treino para abrir os detalhes e revisar tudo o que foi registrado.',
          },
          {
            id: 'profile-history-menu',
            targetId: 'tour-profile-first-history-menu',
            title: 'Gerencie um treino concluído.',
            body: 'Neste menu você pode editar, transformar em rotina, compartilhar como arquivo ou excluir.',
          },
        ]
      : []),
  ],
});

export const settingsFeatureTour: FeatureTourDefinition = {
  id: 'settings',
  steps: [
    {
      id: 'settings-rest-format',
      targetId: 'tour-settings-rest-format',
      title: 'Personalize o contador.',
      body: 'Escolha como o tempo será exibido e defina o descanso padrão dos novos treinos.',
    },
    {
      id: 'settings-rest-alerts',
      targetId: 'tour-settings-rest-alerts',
      title: 'Gerencie os alertas.',
      body: 'Aqui você pode ativar os avisos e conferir se Notificações e Alarmes e lembretes estão liberados.',
    },
  ],
};

export const createLiveFeatureTour = ({
  hasStrengthSet,
  isEmpty,
  firstSetId,
  firstExerciseId,
  restTimerDisplayFormat,
  supportsRestOverlay,
  onExit,
}: {
  hasStrengthSet: boolean;
  isEmpty: boolean;
  firstSetId?: string;
  firstExerciseId?: string;
  restTimerDisplayFormat: RestTimerDisplayFormat;
  supportsRestOverlay: boolean;
  onExit?: FeatureTourDefinition['onExit'];
}): FeatureTourDefinition => {
  const strengthSteps: FeatureTourStep[] = isEmpty
    ? [
        {
          id: 'live-add-exercise',
          targetId: 'tour-live-add-exercise',
          title: 'Adicione o primeiro exercício.',
          body: 'Escolha um exercício para começar. Esta dica não altera o seu treino.',
        },
        {
          id: 'live-previous-demo',
          preview: 'set-table',
          previewTarget: 'previous',
          title: 'Reaproveite a série anterior.',
          body: 'Toque em Anterior para preencher a série atual com a carga e as repetições anteriores.',
        },
        {
          id: 'live-set-demo',
          preview: 'set-table',
          previewTarget: 'set-row',
          title: 'Registre e conclua.',
          body: 'Preencha carga e repetições e toque em ✓. O descanso começa ao concluir a série.',
        },
        {
          id: 'live-exercise-demo',
          preview: 'set-table',
          previewTarget: 'exercise-controls',
          title: 'Ajuste o exercício.',
          body: 'Use estes controles para trocar, remover ou reordenar o exercício. Você também pode adicionar séries e observações.',
        },
      ]
    : hasStrengthSet && firstSetId && firstExerciseId
      ? [
          {
            id: 'live-previous',
            targetId: `tour-live-previous-${firstSetId}`,
            title: 'Reaproveite a série anterior.',
            body: 'Toque aqui para preencher a série atual com a carga e as repetições anteriores.',
          },
          {
            id: 'live-set-row',
            targetId: `tour-live-set-row-${firstSetId}`,
            title: 'Registre e conclua.',
            body: 'Preencha carga e repetições e toque em ✓. O descanso começa ao concluir a série.',
          },
          {
            id: 'live-exercise-controls',
            targetId: `tour-live-exercise-controls-${firstExerciseId}`,
            title: 'Ajuste o exercício.',
            body: 'Use estes controles para trocar, remover ou reordenar o exercício. Você também pode adicionar séries e observações.',
          },
        ]
      : firstExerciseId
        ? [
            {
              id: 'live-exercise-controls',
              targetId: `tour-live-exercise-controls-${firstExerciseId}`,
              title: 'Ajuste o exercício.',
              body: 'Use estes controles para trocar, remover ou reordenar o exercício. Você também pode adicionar séries e observações.',
            },
          ]
        : [];

  return {
    id: 'live',
    restTimerDisplayFormat,
    onExit,
    steps: [
      ...strengthSteps,
      ...(supportsRestOverlay ? [
        {
          id: 'live-overlay-preview',
          preview: 'rest-overlay' as const,
          previewTarget: 'overlay' as const,
          title: 'Continue acompanhando fora do treino.',
          body: 'Com o Overlay de descanso ativado, este contador flutua sobre outras telas. Arraste para reposicionar, toque em ↑ para voltar ao treino ou em X para ocultar.',
        },
        {
          id: 'live-overlay-settings',
          preview: 'rest-overlay' as const,
          previewTarget: 'overlay' as const,
          title: 'Ative quando quiser usar.',
          body: 'O overlay pode ser liberado em Perfil → Configurações → Experiência ao vivo.',
        },
      ] : []),
    ],
  };
};

export const createFinishFeatureTour = ({
  canSaveToLibrary,
  canUpdateRoutine,
}: {
  canSaveToLibrary: boolean;
  canUpdateRoutine: boolean;
}): FeatureTourDefinition => ({
  id: 'finish',
  steps: [
    {
      id: 'finish-share',
      targetId: 'tour-finish-share',
      title: 'Compartilhe o treino.',
      body: 'Toque aqui para enviar o treino concluído como arquivo pelo WhatsApp ou por outro aplicativo.',
    },
    ...(canSaveToLibrary
      ? [{
          id: 'finish-save',
          targetId: 'tour-finish-save',
          title: 'Reutilize este treino.',
          body: 'Salve a sessão como uma rotina para iniciá-la novamente pela Biblioteca.',
        }]
      : []),
    ...(canUpdateRoutine
      ? [{
          id: 'finish-update-routine',
          targetId: 'tour-finish-update-routine',
          title: 'Leve os ajustes para a rotina.',
          body: 'Atualize a rotina para usar esta nova estrutura na próxima sessão.',
        }]
      : []),
  ],
});
