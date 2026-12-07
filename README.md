<p align="center"><img src="logo.png" width="96" alt="logo"></p>

# Claude Usage Overlay

Overlay para Windows que mostra, sempre por cima dos outros aplicativos, os mesmos dados do comando `/usage` do Claude Code: uso da sessão atual (5h), limites semanais, limites por modelo e créditos extras — com contagem regressiva até cada reset.

## Recursos

- **Sempre no topo**, inclusive sobre apps em tela cheia sem borda
- **Arraste livremente** pela tela — a posição é lembrada
- **Minimizar** para uma barrinha compacta (S = sessão, W = semanal)
- **Atualização automática** (30s a 10 min) e logo após cada reset diário/semanal
- **Pausar** a atualização dos dados de uso
- Barras com cor por nível: verde, amarelo (≥70%) e vermelho (≥90%)
- **13 temas** (Claude, Claude Claro, Meia-noite, Nord, Dracula, Solarized, Floresta, Synthwave, Café, Terminal, Sakura, Gelo e Alto contraste): clique no ícone de paleta no topo — passe o mouse sobre uma cor para pré-visualizar. Também disponível na bandeja em **Tema**
- **Avisos do Claude Code**: mostra quando o Claude faz uma pergunta, pede permissão ou termina a tarefa (veja abaixo)
- Ícone na bandeja: mostrar/ocultar, atualizar, pausar, intervalo, iniciar com o Windows, avisos, sair

## Download

### [⬇ Baixar o instalador para Windows](https://github.com/ArlanVOID/Claude-Usage-Overlay/releases/latest/download/Claude-Usage-Overlay-Setup.exe)

1. Abra o `Claude-Usage-Overlay-Setup.exe` baixado — ele instala e já abre o overlay (não precisa de administrador)
2. Na primeira vez, o Windows pode mostrar **"O Windows protegeu o computador"**, porque o app não tem assinatura digital paga. Clique em **Mais informações → Executar assim mesmo**
3. Pronto: o atalho **Claude Usage Overlay** fica na Área de Trabalho e no Menu Iniciar

Para desinstalar: **Configurações → Aplicativos → Claude Usage Overlay → Desinstalar**.

### Requisitos

- Windows 10/11
- [Claude Code](https://claude.com/claude-code) instalado e com login feito — o overlay usa esse login (`~/.claude/.credentials.json`). Se o login expirar, o overlay avisa; basta abrir o Claude Code para renovar

## Desenvolvimento

Requer [Node.js](https://nodejs.org/) 18+.

```bash
git clone https://github.com/ArlanVOID/Claude-Usage-Overlay.git
cd Claude-Usage-Overlay
npm install
npm start            # roda a partir do código
npm run shortcut     # cria o atalho "Claude Usage Overlay" apontando para o código
npm run icons        # regenera logo/ícones a partir de assets/*.svg
npm run dist         # gera o instalador em dist/
```

**Publicar uma versão nova:** atualize `"version"` no `package.json`, faça commit e crie a tag correspondente — o GitHub Actions gera o instalador e publica o release sozinho:

```bash
git tag v1.0.1
git push origin main v1.0.1
```

## Avisos do Claude Code

O overlay pode avisar, de forma discreta, quando uma sessão do Claude Code para e fica esperando por você:

| Estado | Quando |
| --- | --- |
| **Pergunta** (laranja, pulsando) | o Claude usou o `AskUserQuestion` ou terminou a resposta com uma pergunta |
| **Permissão** (laranja, pulsando) | o Claude está esperando você aprovar uma ferramenta |
| **Concluído** (verde) | o Claude terminou a tarefa |
| Trabalhando (cinza) | a sessão está em andamento |

- Cada sessão aparece pelo nome da pasta do projeto, com o tempo desde o último evento; passe o mouse para ver a mensagem
- Clique em uma sessão para dispensar o aviso; ele também some sozinho quando você responde ao Claude
- A borda do overlay pisca rapidamente quando chega um aviso novo, e o ícone da bandeja ganha um ponto verde
- Minimizado, um pontinho à esquerda das barras indica sessões aguardando (clique para expandir)
- Na bandeja: **Avisos do Claude Code** liga/desliga os avisos e **Som nos avisos** toca um toque curto e discreto (ligado por padrão)

Para ativar (uma vez só): clique com o botão direito no ícone do overlay na bandeja do Windows e marque **"Hooks instalados no Claude Code"**. Depois, reinicie as sessões do Claude Code que já estiverem abertas. Para desativar, desmarque a mesma opção. (Rodando a partir do código, também dá para usar `npm run hooks` / `npm run hooks:remove`.)

Isso adiciona ao `~/.claude/settings.json` (com backup em `settings.json.overlay-backup`) os hooks `UserPromptSubmit`, `Stop`, `Notification`, `SessionEnd` e `PreToolUse`/`PostToolUse` do `AskUserQuestion`, que chamam o próprio overlay (`Claude Usage Overlay.exe --overlay-hook`; a partir do código, `scripts/overlay-hook.js`). Seus outros hooks e configurações não são alterados.

O hook só grava um pequeno arquivo por sessão em `~/.claude/overlay-sessions/`, que o overlay observa — nada sai do seu computador.

## Como funciona

O overlay consulta o mesmo endpoint que o `/usage` usa (`api.anthropic.com/api/oauth/usage`), autenticado com o token OAuth do Claude Code. O token nunca é renovado ou alterado pelo overlay, e nenhum dado é enviado para outro lugar.
