# Changelog

## v0.1.9-beta - Catálogo revisado e compatibilidade de dados

- Catálogo padrão ampliado para 302 exercícios, com nomes e aliases revisados, nova Remada serrote articulada e importação segura de padrões por slug canônico; personalizados e identidades desconhecidas continuam sob revisão manual.
- APK de diagnóstico agora exporta logs técnicos cronológicos de navegação, serviços, SQLite e erros, sem conteúdo pessoal, valores digitados ou dados de layout.
- Treino ao vivo agora protege cada alteração com autosave recuperável, preserva correções feitas em séries já concluídas e recalcula os recordes a partir dos valores finais em uma transação atômica.
- Restaurações aplicam preferências imediatamente, mantêm catálogo e referências sob rollback e carregam a revisão de exercícios em lote, com menos consultas e sem placeholders para padrões reconhecidos.

## v0.1.8-beta - Rotinas com tipos de série e descanso refinado

- Rotinas agora preservam a sequência de séries de aquecimento e falha ao criar, editar, duplicar, iniciar treino, atualizar após treino, exportar/importar JSON e restaurar backup.
- Editor de rotinas passa a exibir e salvar série `A`, numéricas e `F` para exercícios de força.
- Formato do descanso padronizado como `90s` ou `01:30` nas Configurações e nas Preferências iniciais, com o campo de descanso acompanhando segundos ou `MM:SS` e mantendo o mesmo comportamento no treino ao vivo.
- Ajustes de estabilidade visual nos campos de treino para preservar foco, teclado e rolagem durante o registro.

## v0.1.7-beta - Descanso configurável e refinamentos visuais

- Contador de descanso agora permite escolher entre segundos e `mm:ss` na configuração inicial e nas Configurações, incluindo o overlay Android.
- Contador ativo do descanso centralizado no popup do treino ao vivo.
- Alinhamento refinado na grade de séries.

## v0.1.6-beta - Progresso, atualizações e músculos

- Progresso agora inclui a opção de período de 6 meses.
- Criação do grupo muscular Adutores, com ajuste das adutoras e abdutoras para analytics mais precisos.
- Aviso de atualização na Home agora mostra download/progresso antes de liberar a instalação.

## v0.1.5-beta - Correções em treino ao vivo, recordes e biblioteca

- Biblioteca ampliada com mais 7 exercícios.
- Limpeza automática de notificações antigas de descanso encerrado durante o treino ao vivo.
- Correção do salto de tela ao completar uma série com PR durante um descanso ativo.
- Melhoria na lógica de recordes para considerar treinos importados como baseline antes de novos PRs.

## v0.1.4-beta - Melhorias em descanso, notificações e histórico

- Recuperação do descanso encerrado ao voltar ao app/desbloquear o celular, com overlay final e menos risco de notificações duplicadas.
- Foco de campos em treino ao vivo, histórico, rotinas, progresso, configurações e finalização do treino.
- Correções nos campos de kg/reps para permitir rolagem a partir deles.
- Ajustes na busca e revisão de exercícios/importações para deixar resultados e substituições mais previsíveis.

## v0.1.3-beta - Correções na importação JSON

- Correção da importação JSON, incluindo substituição e edição de exercícios.

## v0.1.2-beta - Correções em lembretes e notificações

- Correções em lembretes e notificações locais.

## v0.1.1-beta - Mais exercícios e configuração inicial

- Biblioteca ampliada para mais de 280 exercícios e inclusão da tela de configuração inicial.

## v0.1.0-beta - Pré-release inicial

- Primeira APK pública de teste, marcada como pre-release.
- App local-first e offline para registro de treinos.
- Funcionalidades iniciais para treinos, rotinas, histórico, progresso, backup e importação.
- A versão beta inclui mais funcionalidades em teste do que a linha mais estável baseada na branch `main`.

## Versão estável

Ainda não há uma release oficial estável publicada.
