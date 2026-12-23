import { ImposterAudio } from '../audio/sound.ts';
import {
  AVATAR_COLORS,
  AVATAR_COLOR_IDS,
  type AvatarColorId,
  type RoomSettings,
  type RoomView,
  type WordPackId,
} from '../game/types.ts';
import { PACK_OPTIONS } from '../game/words.ts';
import {
  ImposterClient,
  loadSession,
  readInviteCode,
  resolveWsUrl,
  type ConnStatus,
} from '../net/client.ts';
import { ICONS } from './icons.ts';
import { mountImposterSplash, type SplashHandle } from './splash.ts';

function esc(text: string): string {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const DEFAULT_CREATE_SETTINGS: RoomSettings = {
  mode: 'classic',
  packId: 'all',
  imposterCount: 1,
  clueRounds: 2,
  showCategoryHintToImposter: true,
  allowLastChanceGuess: true,
  clueTimerSec: 30,
  voteTimerSec: 45,
};

const QUICK_REACTIONS = ['Sus', 'Fair', 'Wait', 'Lock it'] as const;

export function mountImposterGame(root: HTMLElement): () => void {
  const audio = new ImposterAudio();
  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

  const inviteCode = readInviteCode();
  const savedSession = loadSession();

  let displayName = savedSession?.name || '';
  let chosenColor: AvatarColorId = savedSession?.color || 'ruby';
  let joinCode = inviteCode || '';
  let wsUrl = resolveWsUrl();
  let showServerUrl = false;
  let createSettings: RoomSettings = { ...DEFAULT_CREATE_SETTINGS };
  let errorText: string | null = null;
  let busyLabel: string | null = null;
  let connStatus: ConnStatus = 'disconnected';
  let cardFlipped = false;
  let peekVisible = false;
  let draftClue = '';
  let draftChat = '';
  let draftGuess = '';
  let selectedSuspectId: string | null = null;
  let lastBeepSec = -1;
  let toastTimer: number | null = null;
  let rulesOpen = false;
  let lastPhaseSeen = '';
  let lastRoundSeen = 0;

  // Root shell
  root.innerHTML = `
    <div class="imp-shell">
      <header class="imp-topbar">
        <div class="brand-group">
          <div class="brand-medallion">${ICONS.eye}</div>
          <div class="brand-title">IMPOSTER</div>
          <button type="button" class="room-badge" data-el="room-badge" hidden aria-label="Copy room code">
            <span class="conn-dot" data-el="conn-dot"></span>
            <span data-el="room-code-pill">-----</span>
          </button>
        </div>
        <nav class="top-actions" aria-label="Game controls">
          <button type="button" class="wood-icon-btn" data-action="rules" aria-label="How to play">${ICONS.book}</button>
          <button type="button" class="wood-icon-btn" data-action="mute" aria-label="Toggle sound" aria-pressed="false">${ICONS.volumeOn}</button>
          <button type="button" class="wood-icon-btn" data-action="leave-top" hidden aria-label="Leave room">${ICONS.logout}</button>
        </nav>
      </header>
      <main data-el="stage"></main>
    </div>
    <div class="toast" data-el="toast" role="status" aria-live="polite"></div>
    <div class="modal-backdrop" data-el="rules-modal" hidden>
      <div class="dossier-box" role="dialog" aria-modal="true" aria-labelledby="rules-heading">
        <div class="ribbon-head">
          <span class="ribbon-pill" id="rules-heading">${ICONS.book} How to Play</span>
        </div>
        <div style="display:grid;gap:10px;font-size:0.88rem;line-height:1.5;color:var(--ink);">
          <div class="inset-panel">
            <strong>1. Secret Dossier</strong><br />
            Every Agent receives the same secret word. The <strong>Imposter</strong> either sees no word (Classic) or a close decoy word (Undercover).
          </div>
          <div class="inset-panel">
            <strong>2. One-Word Clues</strong><br />
            Take turns giving one sharp clue. Too obvious and the Imposter learns the word; too vague and your friends might vote you out.
          </div>
          <div class="inset-panel">
            <strong>3. Vote &amp; Last-Chance Steal</strong><br />
            Debate using reactions/chat and lock your vote. If the Imposter gets caught in Classic mode, they get one final guess at the word to steal the win.
          </div>
        </div>
        <div style="display:flex;justify-content:center;margin-top:16px;">
          <button type="button" class="btn-3d btn-ruby" data-action="close-rules">Got It</button>
        </div>
      </div>
    </div>
  `;

  const stageEl = root.querySelector('[data-el="stage"]') as HTMLElement;
  const roomBadge = root.querySelector('[data-el="room-badge"]') as HTMLButtonElement;
  const roomCodePill = root.querySelector('[data-el="room-code-pill"]') as HTMLElement;
  const connDot = root.querySelector('[data-el="conn-dot"]') as HTMLElement;
  const toastEl = root.querySelector('[data-el="toast"]') as HTMLElement;
  const muteBtn = root.querySelector('[data-action="mute"]') as HTMLButtonElement;
  const rulesBtn = root.querySelector('[data-action="rules"]') as HTMLButtonElement;
  const leaveTopBtn = root.querySelector('[data-action="leave-top"]') as HTMLButtonElement;
  const rulesModal = root.querySelector('[data-el="rules-modal"]') as HTMLElement;

  const showToast = (msg: string, ms = 1900) => {
    toastEl.textContent = msg;
    toastEl.classList.add('is-visible');
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toastEl.classList.remove('is-visible');
      toastTimer = null;
    }, ms);
  };

  const emitHost = (payload: Record<string, unknown>) => {
    try {
      if (window.parent && window.parent !== window) window.parent.postMessage(payload, '*');
    } catch {
      // ignore cross-origin
    }
  };

  const copyText = (text: string, msg: string) => {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard
        .writeText(text)
        .then(() => showToast(msg))
        .catch(() => showToast(text, 2400));
    } else {
      showToast(text, 2400);
    }
  };

  const buildInviteLink = (code: string): string => {
    const url = new URL(window.location.href);
    url.searchParams.set('room', code);
    return url.toString();
  };

  const updateHeader = (view: RoomView | null) => {
    const muted = audio.isMuted();
    muteBtn.innerHTML = muted ? ICONS.volumeOff : ICONS.volumeOn;
    muteBtn.setAttribute('aria-pressed', String(muted));
    muteBtn.classList.toggle('is-muted', muted);

    if (view && client.roomCode) {
      roomBadge.hidden = false;
      leaveTopBtn.hidden = false;
      roomCodePill.innerHTML = `<span class="room-prefix">ROOM </span>${esc(view.roomCode)}`;
      connDot.classList.toggle('is-warn', connStatus === 'connecting' || connStatus === 'reconnecting');
      connDot.classList.toggle('is-off', connStatus === 'disconnected');
    } else {
      roomBadge.hidden = true;
      leaveTopBtn.hidden = true;
    }
  };

  const client = new ImposterClient(wsUrl, {
    onConnection: (status, detail) => {
      connStatus = status;
      updateHeader(client.view);
      if (status === 'reconnecting' && detail) showToast(detail, 1700);
    },
    onView: (view, eventTag) => {
      errorText = null;
      if (view.roundNumber !== lastRoundSeen) {
        lastRoundSeen = view.roundNumber;
        cardFlipped = false;
        peekVisible = false;
        draftClue = '';
        draftGuess = '';
        selectedSuspectId = null;
      }
      if (view.phase !== lastPhaseSeen) {
        lastPhaseSeen = view.phase;
        lastBeepSec = -1;
        window.scrollTo({ top: 0, behavior: 'auto' });
        if (view.phase === 'voting') {
          selectedSuspectId = view.yourVote;
          audio.playStamp();
        } else if (view.phase === 'elimination_reveal') {
          audio.playStamp();
        } else if (view.phase === 'round_summary' && view.summary) {
          const me = view.players.find((p) => p.id === view.yourPlayerId);
          const won = me?.revealedRole === view.summary.winner;
          if (won) audio.playVictory();
          else audio.playDefeat();
          emitHost({
            type: 'mastikhor:imposter:match_complete',
            roomCode: view.roomCode,
            winner: view.summary.winner,
            roundNumber: view.roundNumber,
          });
        }
      } else if (eventTag === 'clue_submitted') {
        audio.playCluePop();
      } else if (eventTag === 'vote_cast') {
        audio.playClick();
      }
      render();
    },
    onError: (msg) => {
      errorText = msg;
      busyLabel = null;
      showToast(msg, 2200);
      if (!client.view) render();
    },
  });

  // Unlock Web Audio on first gesture
  const unlock = () => audio.unlock();
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });

  // Live countdown ticker (purely updates timer pill text without rebuilding inputs!)
  const tickTimer = window.setInterval(() => {
    const view = client.view;
    if (!view || !view.phaseEndsAt) return;
    const pill = stageEl.querySelector('[data-el="phase-timer"]') as HTMLElement | null;
    if (!pill) return;
    const remSec = Math.max(0, Math.ceil((view.phaseEndsAt - Date.now()) / 1000));
    pill.textContent = `${remSec}s`;
    const urgent = remSec <= 5;
    pill.classList.toggle('is-urgent', urgent);
    if (urgent && remSec > 0 && remSec !== lastBeepSec && (view.phase === 'clues' || view.phase === 'voting' || view.phase === 'imposter_guess')) {
      lastBeepSec = remSec;
      audio.playTick(remSec <= 2);
    }
  }, 250);

  const renderHome = () => {
    const sess = savedSession && !client.roomCode ? savedSession : null;
    stageEl.innerHTML = `
      <div class="dossier-box">
        <div class="ribbon-head">
          <span class="ribbon-pill">${ICONS.shield} Secret Table</span>
        </div>
        <h1 class="section-title" style="text-align:center;">Who is the Imposter?</h1>
        <p class="section-sub" style="text-align:center;margin-bottom:14px;">3 to 10 players · Online 5-character rooms · Smart CPU bots</p>

        ${errorText ? `<div class="error-box" role="alert">${esc(errorText)}</div>` : ''}
        ${
          sess
            ? `<button type="button" class="btn-3d btn-gold reconnect-banner" data-action="reconnect">
                Reconnect to Room ${esc(sess.roomCode)}
              </button>`
            : ''
        }

        <div style="margin-bottom:12px;">
          <label class="field-label" for="imp-name">Your Agent Name</label>
          <input id="imp-name" class="game-input" type="text" maxlength="14" placeholder="Enter your name" value="${esc(displayName)}" data-bind="name" />
        </div>

        <div style="margin-bottom:6px;">
          <span class="field-label">Badge Color</span>
          <div class="avatar-palette" role="group" aria-label="Choose badge color">
            ${AVATAR_COLOR_IDS.map((cid) => {
              const c = AVATAR_COLORS[cid];
              return `<button type="button" class="avatar-swatch" data-color="${cid}" aria-label="${c.label}" aria-pressed="${chosenColor === cid}" style="background:radial-gradient(circle at 32% 28%, rgba(255,255,255,0.6), ${c.hex} 46%, ${c.deep} 115%);"></button>`;
            }).join('')}
          </div>
        </div>

        <div class="home-grid">
          <section class="inset-panel">
            <h2 class="inset-title">Join Friend's Room</h2>
            <label class="field-label" for="imp-code">5-Character Code</label>
            <input id="imp-code" class="game-input code-input" type="text" maxlength="5" placeholder="AB3X9" value="${esc(joinCode)}" data-bind="join-code" autocomplete="off" spellcheck="false" />
            <button type="button" class="btn-3d btn-sapphire" style="width:100%;margin-top:10px;" data-action="join" ${busyLabel ? 'disabled' : ''}>
              ${busyLabel === 'joining' ? 'Joining…' : 'Join Room'}
            </button>
          </section>

          <section class="inset-panel">
            <h2 class="inset-title">Host a Private Room</h2>
            <label class="field-label">Mode</label>
            <div class="segmented" style="margin-bottom:8px;">
              <button type="button" class="seg-btn" data-set-mode="classic" aria-pressed="${createSettings.mode === 'classic'}">Classic</button>
              <button type="button" class="seg-btn" data-set-mode="undercover" aria-pressed="${createSettings.mode === 'undercover'}">Undercover</button>
            </div>
            <label class="field-label" for="imp-pack">Word Pack</label>
            <select id="imp-pack" class="game-select" style="height:38px;font-size:0.86rem;" data-bind="pack">
              ${PACK_OPTIONS.map((p) => `<option value="${p.id}" ${createSettings.packId === p.id ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}
            </select>
            <button type="button" class="btn-3d btn-ruby" style="width:100%;margin-top:10px;" data-action="create" ${busyLabel ? 'disabled' : ''}>
              ${busyLabel === 'creating' ? 'Opening…' : 'Create Room'}
            </button>
          </section>
        </div>

        <div style="margin-top:12px;">
          <button type="button" class="btn-3d btn-parchment btn-sm" style="width:100%;" data-action="toggle-server">
            ${ICONS.settings}<span>Room Server URL</span>
          </button>
          ${
            showServerUrl
              ? `<input class="game-input" style="height:36px;margin-top:8px;font-family:ui-monospace,monospace;font-size:0.78rem;" type="url" value="${esc(wsUrl)}" data-bind="ws-url" aria-label="WebSocket server URL" />`
              : ''
          }
        </div>
      </div>
    `;

    stageEl.querySelector('[data-bind="name"]')?.addEventListener('input', (e) => {
      displayName = (e.target as HTMLInputElement).value;
    });
    stageEl.querySelector('[data-bind="join-code"]')?.addEventListener('input', (e) => {
      const inp = e.target as HTMLInputElement;
      inp.value = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
      joinCode = inp.value;
    });
    stageEl.querySelector('[data-bind="pack"]')?.addEventListener('change', (e) => {
      createSettings.packId = (e.target as HTMLSelectElement).value as WordPackId;
    });
    stageEl.querySelector('[data-bind="ws-url"]')?.addEventListener('input', (e) => {
      wsUrl = (e.target as HTMLInputElement).value.trim();
      client.setWsUrl(wsUrl);
    });
    stageEl.querySelectorAll('[data-color]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.unlock();
        audio.playClick();
        chosenColor = (btn as HTMLElement).dataset.color as AvatarColorId;
        render();
      });
    });
    stageEl.querySelectorAll('[data-set-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.unlock();
        audio.playClick();
        createSettings.mode = (btn as HTMLElement).dataset.setMode as 'classic' | 'undercover';
        render();
      });
    });
    stageEl.querySelector('[data-action="toggle-server"]')?.addEventListener('click', () => {
      showServerUrl = !showServerUrl;
      render();
    });

    const doJoin = async (code: string, token?: string) => {
      const clean = code.trim().toUpperCase();
      if (!/^[A-Z0-9]{5}$/.test(clean)) {
        errorText = 'Enter a valid 5-character room code.';
        render();
        return;
      }
      errorText = null;
      busyLabel = 'joining';
      render();
      try {
        client.setWsUrl(wsUrl);
        await client.joinRoom(clean, displayName.trim() || 'Agent', chosenColor, token);
        busyLabel = null;
        audio.playCardFlip();
        render();
      } catch (err) {
        busyLabel = null;
        errorText = err instanceof Error ? err.message : 'Unable to join room.';
        render();
      }
    };

    stageEl.querySelector('[data-action="join"]')?.addEventListener('click', () => {
      audio.unlock();
      audio.playClick();
      void doJoin(joinCode);
    });
    stageEl.querySelector('[data-action="reconnect"]')?.addEventListener('click', () => {
      if (!savedSession) return;
      wsUrl = savedSession.wsUrl;
      displayName = savedSession.name;
      chosenColor = savedSession.color;
      void doJoin(savedSession.roomCode, savedSession.playerToken);
    });
    stageEl.querySelector('[data-action="create"]')?.addEventListener('click', async () => {
      audio.unlock();
      audio.playClick();
      errorText = null;
      busyLabel = 'creating';
      render();
      try {
        client.setWsUrl(wsUrl);
        await client.createRoom({
          name: displayName.trim() || 'Host',
          color: chosenColor,
          settings: createSettings,
        });
        busyLabel = null;
        audio.playCardFlip();
        render();
      } catch (err) {
        busyLabel = null;
        errorText = err instanceof Error ? err.message : 'Unable to reach room server.';
        render();
      }
    });
  };

  const renderLobby = (view: RoomView) => {
    const isHost = view.hostId === view.yourPlayerId;
    const s = view.settings;
    const canStart = isHost && view.players.length >= 3;

    stageEl.innerHTML = `
      <div class="dossier-box is-wide">
        <div class="ribbon-head">
          <span class="ribbon-pill">${ICONS.shield} Private Lobby</span>
        </div>

        <div class="code-plaque">
          <div class="code-plaque-label">Share This 5-Character Room Code</div>
          <div class="code-plaque-value">${esc(view.roomCode)}</div>
          <div class="code-plaque-btns">
            <button type="button" class="btn-3d btn-gold btn-sm" data-action="copy-code">${ICONS.copy}<span>Copy Code</span></button>
            <button type="button" class="btn-3d btn-sapphire btn-sm" data-action="copy-link">${ICONS.share}<span>Invite Link</span></button>
          </div>
        </div>

        <div class="lobby-grid">
          <section class="inset-panel">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
              <h2 class="inset-title" style="margin:0;">Players (${view.players.length}/10)</h2>
              ${
                isHost && view.players.length < 10
                  ? `<button type="button" class="btn-3d btn-emerald btn-sm" data-action="add-bot">${ICONS.plus}<span>Add Bot</span></button>`
                  : ''
              }
            </div>
            <div class="player-grid">
              ${view.players
                .map((p) => {
                  const col = AVATAR_COLORS[p.color];
                  const isYou = p.id === view.yourPlayerId;
                  return `
                    <div class="player-chip">
                      <div class="player-avatar" style="background:radial-gradient(circle at 32% 28%, rgba(255,255,255,0.5), ${col.hex} 48%, ${col.deep} 115%);">${esc(p.name[0]?.toUpperCase() || '?')}</div>
                      <div class="player-chip-meta">
                        <div class="player-chip-name">${esc(p.name)}${isYou ? ' (You)' : ''}</div>
                        <div class="player-chip-sub">
                          ${p.isHost ? `${ICONS.crown}<span>Host</span>` : ''}
                          ${p.isBot ? `${ICONS.bot}<span>CPU Bot</span>` : !p.connected ? `<span style="color:#b91c1c;">Offline</span>` : !p.isHost ? '<span>Ready</span>' : ''}
                        </div>
                      </div>
                      ${
                        isHost && !isYou
                          ? `<button type="button" class="chip-remove" data-remove="${p.id}" aria-label="Remove ${esc(p.name)}">${ICONS.close}</button>`
                          : ''
                      }
                    </div>
                  `;
                })
                .join('')}
            </div>
            ${
              view.players.length < 3
                ? `<p style="margin:10px 0 0;font-size:0.78rem;color:var(--ink-soft);font-weight:600;">Need at least 3 players — invite friends or tap <strong>+ Add Bot</strong> to test solo.</p>`
                : ''
            }
          </section>

          <section class="inset-panel">
            <h2 class="inset-title">Round Settings</h2>
            <div class="settings-stack">
              <div>
                <span class="field-label">Mode</span>
                <div class="segmented">
                  <button type="button" class="seg-btn" data-set="mode:classic" aria-pressed="${s.mode === 'classic'}" ${!isHost ? 'disabled' : ''}>Classic</button>
                  <button type="button" class="seg-btn" data-set="mode:undercover" aria-pressed="${s.mode === 'undercover'}" ${!isHost ? 'disabled' : ''}>Undercover</button>
                </div>
              </div>
              <div>
                <label class="field-label" for="lobby-pack">Word Pack</label>
                <select id="lobby-pack" class="game-select" style="height:36px;font-size:0.84rem;" data-change="pack" ${!isHost ? 'disabled' : ''}>
                  ${PACK_OPTIONS.map((p) => `<option value="${p.id}" ${s.packId === p.id ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}
                </select>
              </div>
              <div>
                <span class="field-label">Imposters ${view.players.length < 6 ? '(2 unlocks at 6+)' : ''}</span>
                <div class="segmented">
                  <button type="button" class="seg-btn" data-set="imp:1" aria-pressed="${s.imposterCount === 1}" ${!isHost ? 'disabled' : ''}>1 Imposter</button>
                  <button type="button" class="seg-btn" data-set="imp:2" aria-pressed="${s.imposterCount === 2}" ${!isHost ? 'disabled' : ''}>2 Imposters</button>
                </div>
              </div>
              <div>
                <span class="field-label">Clue Rounds Before Vote</span>
                <div class="segmented">
                  <button type="button" class="seg-btn" data-set="rounds:1" aria-pressed="${s.clueRounds === 1}" ${!isHost ? 'disabled' : ''}>1 Round</button>
                  <button type="button" class="seg-btn" data-set="rounds:2" aria-pressed="${s.clueRounds === 2}" ${!isHost ? 'disabled' : ''}>2 Rounds</button>
                </div>
              </div>
              <label class="toggle-row">
                <span>Give Imposter category hint</span>
                <input type="checkbox" data-check="hint" ${s.showCategoryHintToImposter ? 'checked' : ''} ${!isHost ? 'disabled' : ''} />
              </label>
              <label class="toggle-row">
                <span>Last-chance word guess</span>
                <input type="checkbox" data-check="guess" ${s.allowLastChanceGuess ? 'checked' : ''} ${!isHost ? 'disabled' : ''} />
              </label>
            </div>
          </section>
        </div>

        <div class="lobby-footer">
          <button type="button" class="btn-3d btn-parchment" data-action="leave">${ICONS.logout}<span>Leave</span></button>
          ${
            isHost
              ? `<button type="button" class="btn-3d btn-ruby" style="flex:1;max-width:300px;" data-action="start" ${canStart ? '' : 'disabled'}>
                  ${canStart ? 'START MATCH' : 'Need 3+ Players'}
                </button>`
              : `<button type="button" class="btn-3d btn-parchment" style="flex:1;max-width:300px;" disabled>Waiting for host…</button>`
          }
        </div>
      </div>
    `;

    stageEl.querySelector('[data-action="copy-code"]')?.addEventListener('click', () =>
      copyText(view.roomCode, `Copied room code ${view.roomCode}`),
    );
    stageEl.querySelector('[data-action="copy-link"]')?.addEventListener('click', () =>
      copyText(buildInviteLink(view.roomCode), 'Invite link copied!'),
    );
    stageEl.querySelector('[data-action="add-bot"]')?.addEventListener('click', () => {
      audio.playClick();
      client.addBot();
    });
    stageEl.querySelectorAll('[data-remove]').forEach((b) => {
      b.addEventListener('click', () => {
        audio.playClick();
        client.removePlayer((b as HTMLElement).dataset.remove!);
      });
    });
    stageEl.querySelectorAll('[data-set]').forEach((b) => {
      b.addEventListener('click', () => {
        audio.playClick();
        const [k, v] = (b as HTMLElement).dataset.set!.split(':');
        if (k === 'mode') client.updateSettings({ mode: v as 'classic' | 'undercover' });
        if (k === 'imp') client.updateSettings({ imposterCount: Number(v) as 1 | 2 });
        if (k === 'rounds') client.updateSettings({ clueRounds: Number(v) as 1 | 2 });
      });
    });
    stageEl.querySelector('[data-change="pack"]')?.addEventListener('change', (e) => {
      client.updateSettings({ packId: (e.target as HTMLSelectElement).value as WordPackId });
    });
    stageEl.querySelector('[data-check="hint"]')?.addEventListener('change', (e) => {
      client.updateSettings({ showCategoryHintToImposter: (e.target as HTMLInputElement).checked });
    });
    stageEl.querySelector('[data-check="guess"]')?.addEventListener('change', (e) => {
      client.updateSettings({ allowLastChanceGuess: (e.target as HTMLInputElement).checked });
    });
    stageEl.querySelector('[data-action="leave"]')?.addEventListener('click', async () => {
      audio.playClick();
      await client.leaveRoom();
      render();
    });
    stageEl.querySelector('[data-action="start"]')?.addEventListener('click', async () => {
      audio.playClick();
      try {
        await client.startGame();
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Cannot start match.');
      }
    });
  };

  const renderRoleReveal = (view: RoomView) => {
    const me = view.players.find((p) => p.id === view.yourPlayerId);
    const sec = view.yourSecret;
    const isImp = sec?.role === 'imposter';
    const readyCount = view.players.filter((p) => p.readyForClues).length;
    const remSec = view.phaseEndsAt ? Math.max(0, Math.ceil((view.phaseEndsAt - Date.now()) / 1000)) : null;

    stageEl.innerHTML = `
      <div class="dossier-box">
        <div class="phase-banner">
          <span style="font-weight:800;">Round ${view.roundNumber} · Secret Dossier</span>
          ${remSec !== null ? `<span class="phase-timer" data-el="phase-timer">${ICONS.clock} ${remSec}s</span>` : ''}
        </div>
        <div class="reveal-stage">
          <div class="flip-scene" data-action="flip" role="button" tabindex="0" aria-label="Flip secret dossier card">
            <div class="flip-card ${cardFlipped ? 'is-flipped' : ''}">
              <div class="flip-face flip-front">
                <div class="wax-seal">${ICONS.eye}</div>
                <h2>TOP SECRET</h2>
                <p>Make sure nobody else is looking.<br />Tap to flip your dossier.</p>
              </div>
              <div class="flip-face flip-back ${isImp ? 'is-imposter' : 'is-civilian'}">
                <div class="role-stamp">${isImp ? `${ICONS.alert} IMPOSTER` : `${ICONS.shield} AGENT`}</div>
                ${
                  sec?.word
                    ? `
                      <div class="secret-word-label">${isImp ? 'Your Decoy Word' : 'Secret Word'}</div>
                      <div class="secret-word-value">${esc(sec.word)}</div>
                    `
                    : `
                      <div class="secret-word-label">Mission</div>
                      <div class="secret-word-value" style="font-size:1.45rem;">Blend in &amp; survive!</div>
                    `
                }
                ${
                  sec?.categoryHint
                    ? `<div class="hint-pill">Category: ${esc(sec.categoryHint)}</div>`
                    : `<div class="hint-pill">No category hint</div>`
                }
              </div>
            </div>
          </div>

          <button type="button" class="btn-3d ${me?.readyForClues ? 'btn-parchment' : 'btn-emerald'}" style="min-width:220px;" data-action="ready" ${me?.readyForClues ? 'disabled' : ''}>
            ${me?.readyForClues ? `${ICONS.check} Waiting for others…` : `${ICONS.check} I Got It — Ready`}
          </button>
          <div class="ready-strip">${readyCount}/${view.players.length} players ready · ${esc(sec?.packLabel ?? 'Pack')}</div>
        </div>
      </div>
    `;

    const doFlip = () => {
      audio.unlock();
      audio.playCardFlip();
      cardFlipped = !cardFlipped;
      stageEl.querySelector('.flip-card')?.classList.toggle('is-flipped', cardFlipped);
    };

    stageEl.querySelector('[data-action="flip"]')?.addEventListener('click', doFlip);
    stageEl.querySelector('[data-action="flip"]')?.addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key === ' ' || (e as KeyboardEvent).key === 'Enter') {
        e.preventDefault();
        doFlip();
      }
    });
    stageEl.querySelector('[data-action="ready"]')?.addEventListener('click', () => {
      audio.unlock();
      audio.playClick();
      client.markReady();
    });
  };

  const renderPeekBar = (view: RoomView): string => {
    const sec = view.yourSecret;
    if (!sec) return '';
    const content = peekVisible
      ? sec.role === 'imposter' && !sec.word
        ? `<strong style="color:#b91c1c;">IMPOSTER</strong>${sec.categoryHint ? ` · Hint: ${esc(sec.categoryHint)}` : ''}`
        : `Word: <strong>${esc(sec.word || '')}</strong>${sec.categoryHint ? ` · ${esc(sec.categoryHint)}` : ''}`
      : 'Secret hidden — keep screen private';
    return `
      <div class="peek-bar">
        <span>${content}</span>
        <button type="button" class="btn-3d btn-parchment btn-sm" style="height:30px;" data-action="toggle-peek">
          ${peekVisible ? ICONS.eyeOff : ICONS.eye}<span>${peekVisible ? 'Hide' : 'Peek'}</span>
        </button>
      </div>
    `;
  };

  const renderChatPanel = (view: RoomView): string => `
    <aside class="chat-panel" aria-label="Table discussion">
      <div style="font-size:0.78rem;font-weight:800;color:var(--ink-soft);margin-bottom:6px;">Table Chat &amp; Reactions</div>
      <div class="chat-log" data-el="chat-log">
        ${view.chat
          .map((m) =>
            m.kind === 'system'
              ? `<div class="chat-msg is-system">${esc(m.text)}</div>`
              : `<div class="chat-msg ${m.kind === 'reaction' ? 'is-reaction' : ''}"><strong style="color:${AVATAR_COLORS[m.color].deep};">${esc(m.playerName)}:</strong> ${esc(m.text)}</div>`,
          )
          .join('')}
      </div>
      <div class="reaction-strip">
        ${QUICK_REACTIONS.map((r) => `<button type="button" class="react-btn" data-react="${r}">${r}</button>`).join('')}
      </div>
      <form class="chat-form" data-form="chat">
        <input class="game-input" style="height:34px;font-size:0.8rem;" type="text" maxlength="100" placeholder="Discuss…" value="${esc(draftChat)}" data-bind="chat" />
        <button type="submit" class="btn-3d btn-sapphire btn-sm" style="height:34px;padding:0 10px;" aria-label="Send message">${ICONS.send}</button>
      </form>
    </aside>
  `;

  const bindCommonArenaEvents = () => {
    stageEl.querySelector('[data-action="toggle-peek"]')?.addEventListener('click', () => {
      audio.playClick();
      peekVisible = !peekVisible;
      render();
    });
    stageEl.querySelectorAll('[data-react]').forEach((b) => {
      b.addEventListener('click', () => {
        audio.playClick();
        client.sendChat((b as HTMLElement).dataset.react!, 'reaction');
      });
    });
    stageEl.querySelector('[data-bind="chat"]')?.addEventListener('input', (e) => {
      draftChat = (e.target as HTMLInputElement).value;
    });
    stageEl.querySelector('[data-form="chat"]')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = draftChat.trim();
      if (!text) return;
      draftChat = '';
      audio.playClick();
      client.sendChat(text, 'chat');
    });
    const log = stageEl.querySelector('[data-el="chat-log"]');
    if (log) log.scrollTop = log.scrollHeight;
  };

  const renderCluesOrVoting = (view: RoomView) => {
    const isVoting = view.phase === 'voting';
    const me = view.players.find((p) => p.id === view.yourPlayerId);
    const myTurn = !isVoting && view.activeCluePlayerId === view.yourPlayerId && !me?.eliminated;
    const activePlayer = view.players.find((p) => p.id === view.activeCluePlayerId);
    const remSec = view.phaseEndsAt ? Math.max(0, Math.ceil((view.phaseEndsAt - Date.now()) / 1000)) : null;
    const votedCount = view.players.filter((p) => !p.eliminated && p.hasVoted).length;
    const aliveCount = view.players.filter((p) => !p.eliminated).length;

    const cluesByPlayer = new Map<string, string[]>();
    for (const c of view.clues) {
      const list = cluesByPlayer.get(c.playerId) ?? [];
      list.push(c.text);
      cluesByPlayer.set(c.playerId, list);
    }

    stageEl.innerHTML = `
      <div class="dossier-box is-wide">
        <div class="phase-banner">
          <span style="font-weight:800;">
            ${
              isVoting
                ? `Vote the Imposter (${votedCount}/${aliveCount} locked)`
                : `Round ${view.roundNumber} · Clue Pass ${view.cluePass}/${view.maxCluePasses}`
            }
          </span>
          ${remSec !== null ? `<span class="phase-timer" data-el="phase-timer">${ICONS.clock} ${remSec}s</span>` : ''}
        </div>

        <div class="arena-layout">
          <div>
            ${renderPeekBar(view)}

            <div class="clue-wall">
              ${view.players
                .map((p) => {
                  const col = AVATAR_COLORS[p.color];
                  const words = cluesByPlayer.get(p.id) ?? [];
                  const isSpeaking = !isVoting && p.id === view.activeCluePlayerId;
                  const canVoteTarget =
                    isVoting && !me?.eliminated && !p.eliminated && p.id !== view.yourPlayerId;
                  const isSelected = isVoting && selectedSuspectId === p.id;
                  return `
                    <div
                      class="clue-card ${isSpeaking ? 'is-speaking' : ''} ${canVoteTarget ? 'is-suspect' : ''} ${isSelected ? 'is-selected' : ''} ${p.eliminated ? 'is-dead' : ''}"
                      ${canVoteTarget ? `data-suspect="${p.id}" role="button" tabindex="0"` : ''}
                    >
                      <div style="display:flex;align-items:center;gap:8px;">
                        <div class="player-avatar" style="width:26px;height:26px;font-size:0.75rem;background:radial-gradient(circle at 32% 28%, rgba(255,255,255,0.5), ${col.hex} 48%, ${col.deep} 115%);">${esc(p.name[0]?.toUpperCase() || '?')}</div>
                        <div style="min-width:0;flex:1;">
                          <div class="player-chip-name">${esc(p.name)}${p.id === view.yourPlayerId ? ' (You)' : ''}</div>
                          <div class="player-chip-sub">
                            ${p.eliminated ? 'Eliminated' : isVoting ? (p.hasVoted ? `<span style="color:#15803d;">Voted</span>` : 'Deciding…') : isSpeaking ? 'Giving clue…' : `${p.score} pts`}
                          </div>
                        </div>
                      </div>
                      <div class="clue-word-list">
                        ${
                          words.length > 0
                            ? words.map((w) => `<span class="clue-tag">${esc(w)}</span>`).join('')
                            : `<span class="clue-tag is-empty">No clue yet</span>`
                        }
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>

            ${
              !isVoting
                ? myTurn
                  ? `
                    <form class="clue-form-bar" data-form="clue">
                      <input class="game-input" type="text" maxlength="24" placeholder="Type ONE clue word…" value="${esc(draftClue)}" data-bind="clue" autofocus />
                      <button type="submit" class="btn-3d btn-ruby">${ICONS.send}<span>Submit Clue</span></button>
                    </form>
                  `
                  : `<div class="inset-panel" style="text-align:center;font-weight:700;font-size:0.88rem;color:var(--ink-soft);">
                      Waiting for <strong style="color:var(--ink);">${esc(activePlayer?.name || 'player')}</strong> to give a clue…
                    </div>`
                : !me?.eliminated
                  ? `
                    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
                      <button type="button" class="btn-3d ${selectedSuspectId === 'skip' ? 'btn-gold' : 'btn-parchment'}" style="flex:1;min-width:130px;" data-action="skip-vote">
                        ${ICONS.skip}<span>${selectedSuspectId === 'skip' ? 'Skip Selected' : 'Skip Vote'}</span>
                      </button>
                      <button type="button" class="btn-3d btn-ruby" style="flex:2;min-width:180px;" data-action="lock-vote" ${!selectedSuspectId ? 'disabled' : ''}>
                        ${ICONS.check}<span>${view.yourVote ? 'Update Vote' : 'Lock Vote'}</span>
                      </button>
                    </div>
                  `
                  : `<div class="inset-panel" style="text-align:center;font-weight:700;">You were eliminated — watch the vote!</div>`
            }
          </div>

          ${renderChatPanel(view)}
        </div>
      </div>
    `;

    bindCommonArenaEvents();

    if (!isVoting && myTurn) {
      stageEl.querySelector('[data-bind="clue"]')?.addEventListener('input', (e) => {
        draftClue = (e.target as HTMLInputElement).value;
      });
      stageEl.querySelector('[data-form="clue"]')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const word = draftClue.trim();
        if (!word) return;
        try {
          await client.submitClue(word);
          draftClue = '';
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'Invalid clue.', 2000);
        }
      });
    }

    if (isVoting && !me?.eliminated) {
      stageEl.querySelectorAll('[data-suspect]').forEach((card) => {
        const pick = () => {
          audio.playClick();
          selectedSuspectId = (card as HTMLElement).dataset.suspect!;
          render();
        };
        card.addEventListener('click', pick);
        card.addEventListener('keydown', (e) => {
          if ((e as KeyboardEvent).key === 'Enter' || (e as KeyboardEvent).key === ' ') {
            e.preventDefault();
            pick();
          }
        });
      });
      stageEl.querySelector('[data-action="skip-vote"]')?.addEventListener('click', () => {
        audio.playClick();
        selectedSuspectId = 'skip';
        render();
      });
      stageEl.querySelector('[data-action="lock-vote"]')?.addEventListener('click', () => {
        if (!selectedSuspectId) return;
        audio.playVoteLock();
        client.castVote(selectedSuspectId);
        showToast('Vote locked!');
      });
    }
  };

  const renderEliminationReveal = (view: RoomView) => {
    const el = view.elimination;
    const isSkipOrTie = !el || el.reason === 'tie' || el.reason === 'skip';
    const isImp = Boolean(el?.wasImposter);
    const tallyEntries = Object.entries(el?.voteTally ?? {});

    stageEl.innerHTML = `
      <div class="dossier-box">
        <div class="spotlight-card ${isImp ? 'is-danger' : ''}">
          <div class="role-stamp" style="margin:0 auto 10px;">
            ${isSkipOrTie ? 'NO ELIMINATION' : isImp ? 'IMPOSTER CAUGHT' : 'INNOCENT'}
          </div>
          <h2>
            ${
              isSkipOrTie
                ? el?.reason === 'skip'
                  ? 'Table skipped the vote'
                  : 'Vote ended in a tie'
                : `${esc(el.eliminatedPlayerName || 'Player')} ${isImp ? 'WAS the Imposter!' : 'was NOT the Imposter'}`
            }
          </h2>
          <div class="vote-tally-row">
            ${tallyEntries
              .map(([targetId, count]) => {
                const label =
                  targetId === 'skip'
                    ? 'Skip'
                    : view.players.find((p) => p.id === targetId)?.name ?? 'Player';
                return `<span class="tally-pill">${esc(label)}: ${count}</span>`;
              })
              .join('')}
          </div>
        </div>
      </div>
    `;
  };

  const renderImposterGuess = (view: RoomView) => {
    const caught = view.players.find((p) => p.id === view.caughtImposterId);
    const amCaught = view.caughtImposterId === view.yourPlayerId;
    const remSec = view.phaseEndsAt ? Math.max(0, Math.ceil((view.phaseEndsAt - Date.now()) / 1000)) : null;

    stageEl.innerHTML = `
      <div class="dossier-box">
        <div class="spotlight-card is-danger">
          <div style="display:flex;justify-content:center;margin-bottom:8px;">
            ${remSec !== null ? `<span class="phase-timer is-urgent" data-el="phase-timer">${ICONS.clock} ${remSec}s</span>` : ''}
          </div>
          <div class="role-stamp" style="margin:0 auto 8px;color:#ff8a8d;">LAST CHANCE STEAL</div>
          <h2>${esc(caught?.name || 'Imposter')} gets 1 final guess!</h2>
          <p style="margin:0;opacity:0.85;font-size:0.9rem;">Guess the exact secret word to steal the win from the table.</p>
        </div>

        ${
          amCaught
            ? `
              <form class="clue-form-bar" data-form="guess">
                <input class="game-input" type="text" maxlength="32" placeholder="Type the secret word…" value="${esc(draftGuess)}" data-bind="guess" autofocus />
                <button type="submit" class="btn-3d btn-ruby">STEAL WIN</button>
              </form>
            `
            : `<div class="inset-panel" style="text-align:center;font-weight:700;">Waiting for ${esc(caught?.name || 'Imposter')}'s final guess…</div>`
        }
      </div>
    `;

    if (amCaught) {
      stageEl.querySelector('[data-bind="guess"]')?.addEventListener('input', (e) => {
        draftGuess = (e.target as HTMLInputElement).value;
      });
      stageEl.querySelector('[data-form="guess"]')?.addEventListener('submit', (e) => {
        e.preventDefault();
        audio.playStamp();
        client.submitGuess(draftGuess.trim());
      });
    }
  };

  const renderSummary = (view: RoomView) => {
    const sum = view.summary;
    if (!sum) return;
    const isHost = view.hostId === view.yourPlayerId;
    const impWon = sum.winner === 'imposter';
    const ranked = [...view.players].sort((a, b) => b.score - a.score || b.wins - a.wins);
    const reasonText: Record<typeof sum.winReason, string> = {
      imposters_eliminated: 'All Imposters were exposed and caught',
      imposter_guessed_word: `Imposter stole the win by guessing "${sum.imposterGuessAttempt}"`,
      imposter_survived: 'Imposter blended in and survived',
      imposter_outnumbered: 'Imposters outnumbered the table',
      tie_escape: 'Vote tied on the bonus round — Imposter escaped',
    };

    stageEl.innerHTML = `
      <div class="dossier-box">
        <div class="spotlight-card ${impWon ? 'is-danger' : ''}">
          <div class="role-stamp" style="margin:0 auto 8px;color:${impWon ? '#ff9396' : '#6ef0b4'};">
            ${impWon ? 'IMPOSTER WINS' : 'AGENTS WIN'}
          </div>
          <h2>${esc(reasonText[sum.winReason])}</h2>
          ${
            sum.imposterGuessAttempt && !sum.imposterGuessCorrect
              ? `<p style="margin:6px 0 0;font-size:0.84rem;opacity:0.82;">Final guess was "${esc(sum.imposterGuessAttempt)}"</p>`
              : ''
          }
        </div>

        <div class="summary-word-grid">
          <div class="summary-word-box">
            <div class="lbl">Secret Word</div>
            <div class="val">${esc(sum.secretWord)}</div>
          </div>
          ${
            sum.decoyWord
              ? `<div class="summary-word-box">
                  <div class="lbl">Decoy Word</div>
                  <div class="val">${esc(sum.decoyWord)}</div>
                </div>`
              : `<div class="summary-word-box">
                  <div class="lbl">Category</div>
                  <div class="val">${esc(sum.categoryLabel)}</div>
                </div>`
          }
        </div>

        <div class="scoreboard">
          ${ranked
            .map((p, i) => {
              const delta = sum.pointsAwarded[p.id] ?? 0;
              const isImp = sum.imposterIds.includes(p.id);
              return `
                <div class="score-row ${i === 0 ? 'is-first' : ''}">
                  <strong style="text-align:center;">#${i + 1}</strong>
                  <div style="display:flex;align-items:center;gap:8px;min-width:0;">
                    <span class="player-avatar" style="width:26px;height:26px;font-size:0.74rem;background:${AVATAR_COLORS[p.color].hex};">${esc(p.name[0]?.toUpperCase() || '?')}</span>
                    <span style="font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(p.name)}</span>
                  </div>
                  <span class="role-pill ${isImp ? 'is-imp' : 'is-civ'}">${isImp ? 'Imposter' : 'Agent'}</span>
                  <strong style="font-variant-numeric:tabular-nums;">${p.score} pts ${delta > 0 ? `<span style="color:#15803d;font-size:0.74rem;">+${delta}</span>` : ''}</strong>
                </div>
              `;
            })
            .join('')}
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">
          <button type="button" class="btn-3d btn-sapphire btn-sm" data-action="share-win">${ICONS.share}<span>Share Result</span></button>
          <button type="button" class="btn-3d btn-parchment btn-sm" data-action="back-lobby" ${!isHost ? 'disabled' : ''}>Room Lobby</button>
        </div>
        <button type="button" class="btn-3d btn-ruby" style="width:100%;" data-action="next-round">PLAY NEXT ROUND</button>
      </div>
    `;

    stageEl.querySelector('[data-action="share-win"]')?.addEventListener('click', () => {
      const shareText = `Played Imposter on MastiKhor (word: ${sum.secretWord})! Come join our next room.`;
      emitHost({ type: 'mastikhor:imposter:share', text: shareText });
      copyText(`${shareText} ${buildInviteLink(view.roomCode)}`, 'Share link copied!');
    });
    stageEl.querySelector('[data-action="back-lobby"]')?.addEventListener('click', () => {
      audio.playClick();
      client.backToLobby();
    });
    stageEl.querySelector('[data-action="next-round"]')?.addEventListener('click', () => {
      audio.playClick();
      emitHost({ type: 'mastikhor:imposter:ad_break_ready', reason: 'next_round' });
      client.nextRound();
    });
  };

  const render = () => {
    const view = client.view;
    updateHeader(view);
    if (!view) {
      renderHome();
      return;
    }
    switch (view.phase) {
      case 'lobby':
        renderLobby(view);
        return;
      case 'role_reveal':
        renderRoleReveal(view);
        return;
      case 'clues':
      case 'voting':
        renderCluesOrVoting(view);
        return;
      case 'elimination_reveal':
        renderEliminationReveal(view);
        return;
      case 'imposter_guess':
        renderImposterGuess(view);
        return;
      case 'round_summary':
        renderSummary(view);
        return;
    }
  };

  // Global top bar actions
  roomBadge.addEventListener('click', () => {
    if (client.roomCode) {
      copyText(buildInviteLink(client.roomCode), `Copied invite link (${client.roomCode})`);
    }
  });
  muteBtn.addEventListener('click', () => {
    audio.toggleMute();
    updateHeader(client.view);
  });
  rulesBtn.addEventListener('click', () => {
    audio.unlock();
    audio.playClick();
    rulesOpen = true;
    rulesModal.hidden = false;
  });
  root.querySelector('[data-action="close-rules"]')?.addEventListener('click', () => {
    rulesOpen = false;
    rulesModal.hidden = true;
  });
  rulesModal.addEventListener('click', (e) => {
    if (e.target === rulesModal) {
      rulesOpen = false;
      rulesModal.hidden = true;
    }
  });
  leaveTopBtn.addEventListener('click', async () => {
    audio.playClick();
    await client.leaveRoom();
    render();
  });

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && rulesOpen) {
      rulesOpen = false;
      rulesModal.hidden = true;
    }
  };
  window.addEventListener('keydown', onKey);

  // Initial render + splash (skip splash if opening ?room=CODE invite link!)
  render();
  let splash: SplashHandle | null = null;
  if (!inviteCode) {
    splash = mountImposterSplash(root, prefersReduced, () => {
      splash = null;
    });
  }
  emitHost({ type: 'mastikhor:imposter:ready', version: '1.0.0' });

  return () => {
    window.clearInterval(tickTimer);
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
    splash?.dispose();
    client.disconnect();
    audio.dispose();
  };
}
