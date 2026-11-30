# Frogs Workout Tracker

Frogs Workout Tracker é um aplicativo gratuito e open source para registro de treinos de academia. Ele funciona 100% no seu dispositivo — não precisa de conta, não envia dados para servidores do Frogs e pode ser usado offline.

Ideal para quem treina com pesos, faz musculação ou treino funcional e quer um registro rápido, confiável e cheio de recursos sem depender de internet ou serviços pagos.

---

## Versões disponíveis

- **Versão estável (branch `main`)** — linha mais conservadora do app, indicada para quem quer acompanhar a versão mais estável do código. Ainda não há uma release oficial estável publicada.
- **Versão beta (branch `beta`)** — versão com mais funcionalidades em teste, publicada hoje como pre-release. Pode conter ajustes em andamento e instabilidades.

Escolha a versão e acesse os links oficiais para baixar:
- **Baixar versão estável:** <https://github.com/Frengol/FrogsWorkoutTracker/releases?q=prerelease%3Afalse>
- **Baixar versão beta:** <https://github.com/Frengol/FrogsWorkoutTracker/releases?q=prerelease%3Atrue>

---

## Principais funcionalidades

- **Dicas guiadas contextuais** — na primeira visita a cada seção, um spotlight azul destaca os controles reais e explica os principais atalhos. Quando necessário, o treino ao vivo também usa prévias somente visuais da tabela de séries e do overlay de descanso, sem alterar a sessão.
- **Timer de descanso com overlay** — durante o treino, se ativado, um timer aparece sobre a tela. No Android, o Frogs usa o mesmo prazo absoluto para o contador e para a notificação; com “Alarmes e lembretes” liberado, o alerta pontual usa o canal de alta importância. Sem esse acesso, o treino continua funcionando, mas o aviso pode atrasar.
- **Biblioteca com mais de 300 exercícios prontos.**
- **Importação e exportação de uma ou múltiplas rotinas em formato JSON.**
- **Compartilhamento de treinos individuais ou múltiplos treinos em CSV**
- Importação de histórico do Hevy via arquivo CSV.
- Registro completo de treinos com séries, carga, repetições etc.
- **Calculadora de anilhas** — nas séries de barra reta ou barra W, abre ao lado do Kg e mostra ao vivo, offline e em kg, as anilhas por lado com a barra e os pares que você ajustar. `Usar na série` aplica só o Kg daquela série.
- **Rotinas a partir do histórico** — transforme qualquer treino concluído em uma rotina nova ou use-o para atualizar os exercícios de uma rotina existente, mantendo nome e pasta.
- Histórico completo de treinos com busca e filtros por período.
- Criação e edição de rotinas com supersets, notas, descanso personalizado por exercício e exercícios customizados.
- Compartilhamento de treinos individuais ou múltiplos treinos em CSV.
- Tela de progresso com visões: Visão geral, Exercícios, Músculos e Medidas corporais.
- Relatórios mensais e anuais gerados automaticamente a partir dos seus dados.
- Backup manual, backup nativo Android opcional e restauração local completa dos dados.
- Notificações locais para timer de descanso, recordes pessoais e lembretes de treino. Em **Configurações > Notificações**, o Frogs mostra `Alertas pontuais liberados`, `Alertas podem atrasar` ou `Notificações bloqueadas` e oferece o caminho para corrigir o acesso.

---

## Instalação

O Frogs roda nativamente no Android. A forma mais simples de instalar é baixar o APK mais recente e instalar no seu celular.

Pré-requisitos mínimos:
- Android 7.0 (API 24) ou superior
- Permissão para instalar apps de fontes externas (ativar uma vez na instalação manual)

Para testes locais com logs técnicos, use `npm run android:apk:diagnostics`. Esse build usa sempre a chave diagnóstica local fixa e gera `android/app/build/outputs/apk/diagnostics/FrogsWorkoutTracker-diagnostics.apk`; se a chave não estiver disponível ou não for a esperada, o build falha sem trocar de assinatura. Os APKs de distribuição continuam usando a assinatura release.

No Android, o Frogs se adapta à rotação, tablets, dobráveis e janelas redimensionadas; no iPhone, a experiência continua em retrato.

---

## Primeiros passos

1. Abra o Frogs.
2. Um onboarding rápido vai te guiar — sem cadastro, sem e-mail, sem senha. Na primeira visita, cada seção também apresenta dicas breves sobre seus próprios controles.
3. Você cai na tela principal com 4 abas:
   - **Home** — visão geral, atalhos e acesso rápido para iniciar treino.
   - **Biblioteca** — suas rotinas salvas e todos os exercícios disponíveis.
   - **Progresso** — gráficos, estatísticas e medidas corporais.
   - **Perfil** — configurações, histórico completo, backup e privacidade.
4. O botão azul flutuante no canto inferior direito inicia um treino.

Ao sair das dicas do primeiro treino ao vivo, o Frogs explica junto os acessos de **Notificações** e **Alarmes e lembretes**. Você decide se quer configurá-los naquele momento; o app não solicita esses acessos automaticamente ao abrir ou registrar uma série. As dicas podem ser reexibidas em **Perfil > Configurações**.

---

## Registrar um treino

1. Toque no botão azul flutuante para começar.
2. Durante o treino:
   - Registre séries com carga e repetições.
   - Use **Usar anterior** para preencher automaticamente os valores da última vez que fez aquele exercício.
   - Entre uma série e outra, se ativado, o **timer de descanso** aparece como overlay e some ao acabar.
3. No final, revise o resumo e salve.

Para compartilhar um treino realizado: toque em compartilhar no final do treino ou pelo histórico, escolha WhatsApp (ou qualquer app). O destinatário salva o arquivo e importa direto no histórico.

Para compartilhar múltiplos treinos: acesse **Privacidade e Dados**, escolha a exportação de treinos e selecione os registros que deseja compartilhar.

Para importar um treino realizado: toque no botão de importação nos treinamentos históricos e selecione o CSV recebido. O Frogs associa identidades seguras automaticamente e solicita revisão somente quando houver uma pendência.


## Rotinas

Você pode criar rotinas personalizadas com:
- Exercícios na ordem que preferir
- Notas por exercício
- Descanso individual por exercício
- Carga, repetições e séries alvo
- Marcação de aquecimento

Para compartilhar uma rotina: abra a rotina, toque em compartilhar, escolha WhatsApp (ou qualquer app). O destinatário salva o arquivo e importa direto na Biblioteca.

Para compartilhar múltiplas rotinas: acesse **Privacidade e Dados**, escolha a exportação de rotinas e selecione as rotinas que deseja compartilhar.

Para importar uma rotina: toque no botão de importação na Biblioteca e selecione o JSON recebido. O Frogs associa identidades seguras automaticamente e solicita revisão somente quando houver uma pendência.

---

## Progresso

A aba Progresso mostra:

- **Overview** — resumo de treinos, volume total e frequência.
- **Exercícios** — evolução de carga e repetições por exercício.
- **Músculos** — distribuição de volume por grupo muscular.
- **Medidas corporais** — registro de peso, medidas e correlação com treinos.

---

## Backup e importação

O Frogs mantém seus dados seguros localmente. Você pode:

- **Fazer backup completo** — gera um arquivo `frogs-backup-AAAA-MM-DD-HH-mm.json` com os dados do app, sem incluir os arquivos de fotos e vídeos anexados. Salve esse arquivo em um lugar seguro.
- **Ativar backup nativo Android** — permite que o Android/Google Drive salve um backup opcional dos dados do app, sem fotos, vídeos ou metadados de mídia. O Frogs não tem acesso nem gerencia essa cópia na nuvem.
- **Restaurar backup** — selecione a cópia de segurança JSON, confirme a substituição da base atual e revise somente os exercícios que não puderem ser reconhecidos com segurança. Exercícios padrão são reconhecidos pelo slug oficial e personalizados locais equivalentes são reutilizados automaticamente.
- **Importar treinos** — exporte seu histórico do Frogs ou até do Hevy em CSV; o Frogs reconhece automaticamente identidades seguras e mostra para revisão apenas as pendências reais.
- **Exportar treinos em CSV** — compartilhe treinos individuais ou múltiplos treinos com outros apps; arquivos gerados pelo Frogs incluem os dados do exercício, como músculos secundários, equipamento, modalidade e instruções.
- **Exportar rotinas em JSON** — compartilhe uma rotina ou múltiplas rotinas salvas, mantendo exercícios, pastas, notas, descanso e séries alvo.

As exportações manuais usam o horário local no nome: `frogs-workouts-AAAA-MM-DD-HH-mm.csv`, `frogs-routines-AAAA-MM-DD-HH-mm.json`, `frogs-measurements-AAAA-MM-DD-HH-mm.csv` e `frogs-backup-AAAA-MM-DD-HH-mm.json`. Se houver mais de uma no mesmo minuto, o Frogs acrescenta `-2`, `-3` e assim por diante. Os metadados internos permitem importar pelo conteúdo mesmo depois de renomear o arquivo; formatos antigos do Frogs continuam aceitos.

Tudo isso está disponível na tela **Privacidade e Dados**, acessível pelo Perfil.

Política de privacidade: <https://frengol.github.io/FrogsWorkoutTracker/privacy/>

Fonte da política: [`PRIVACY.md`](./PRIVACY.md)

---

## Licença

- **Código-fonte:** [GPL-3.0-or-later](https://www.gnu.org/licenses/gpl-3.0.html)
- **Nome, logo e sapo e identidade visual:** Todos os direitos reservados.
