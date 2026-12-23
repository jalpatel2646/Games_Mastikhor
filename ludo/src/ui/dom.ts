import { ALL_COLORS, COLOR_PALETTE } from '../engine/board.ts';
import type { PlayerColor } from '../engine/types.ts';
import { ICONS } from './icons.ts';

export interface LudoDomRefs {
  shell: HTMLElement;
  boardCanvas: HTMLCanvasElement;
  diceCanvas: HTMLCanvasElement;
  diceTrayBtn: HTMLButtonElement;
  rollBtn: HTMLButtonElement;
  turnDot: HTMLElement;
  turnLabel: HTMLElement;
  turnBadge: HTMLElement;
  statusText: HTMLElement;
  timerPill: HTMLElement;
  toastBanner: HTMLElement;
  muteBtn: HTMLButtonElement;
  speedBtn: HTMLButtonElement;
  rulesBtn: HTMLButtonElement;
  setupBtn: HTMLButtonElement;
  rematchBtn: HTMLButtonElement;
  fullscreenBtn: HTMLButtonElement;
  roomPill: HTMLButtonElement;
  playerCards: Record<PlayerColor, HTMLElement>;
  // Overlays
  setupOverlay: HTMLElement;
  setupCloseBtn: HTMLButtonElement;
  setupFormMount: HTMLElement;
  setupFooterMount: HTMLElement;
  rulesOverlay: HTMLElement;
  rulesCloseBtn: HTMLButtonElement;
  podiumOverlay: HTMLElement;
  podiumBody: HTMLElement;
  podiumShareBtn: HTMLButtonElement;
  podiumRematchBtn: HTMLButtonElement;
  podiumSetupBtn: HTMLButtonElement;
}

function createPlayerCard(color: PlayerColor): HTMLElement {
  const card = document.createElement('article');
  card.className = 'player-card';
  card.dataset.color = color;
  card.dataset.active = 'false';
  card.dataset.inactive = 'false';
  card.setAttribute('aria-label', `${COLOR_PALETTE[color].label} player status`);
  card.innerHTML = `
    <div class="player-card-head">
      <div class="player-swatch" aria-hidden="true"></div>
      <div class="player-meta">
        <div class="player-name" data-slot="name">${COLOR_PALETTE[color].shortName}</div>
        <div class="player-role" data-slot="role">${ICONS.user}<span>Human</span></div>
      </div>
      <div class="player-home-pill" data-slot="home">0/4</div>
    </div>
    <div class="player-pips">
      <div class="token-dots" data-slot="dots">
        <span class="token-dot"></span>
        <span class="token-dot"></span>
        <span class="token-dot"></span>
        <span class="token-dot"></span>
      </div>
      <span class="player-stat-inline" data-slot="cuts">0 cuts</span>
    </div>
    <div class="player-timer-track" data-slot="timer-track">
      <div class="player-timer-fill" data-slot="timer-fill"></div>
    </div>
  `;
  return card;
}

export function buildLudoDom(root: HTMLElement): LudoDomRefs {
  root.innerHTML = '';

  const shell = document.createElement('div');
  shell.className = 'ludo-shell';

  shell.innerHTML = `
    <header class="ludo-topbar">
      <div class="ludo-brand" aria-label="MastiKhor Ludo">
        <div class="ludo-brand-mark">${ICONS.crown}</div>
        <div class="ludo-brand-text">
          <div class="ludo-brand-title">Royal <span>Ludo</span></div>
          <div class="ludo-brand-sub">MastiKhor Tabletop</div>
        </div>
      </div>
      <button type="button" class="room-pill" data-action="room-pill" hidden aria-label="Copy room code">
        <span class="conn-dot" data-slot="conn-dot"></span>
        <span data-slot="room-pill-text">Room</span>
      </button>
      <nav class="ludo-toolbar" aria-label="Game controls">
        <button type="button" class="icon-btn" data-action="setup" aria-label="Match setup">
          ${ICONS.sliders}<span class="btn-label">Setup</span>
        </button>
        <button type="button" class="icon-btn" data-action="rematch" aria-label="Restart match">
          ${ICONS.refresh}<span class="btn-label">Restart</span>
        </button>
        <button type="button" class="icon-btn" data-action="speed" aria-label="Toggle fast CPU speed" aria-pressed="false">
          ${ICONS.bolt}<span class="speed-label" data-slot="speed-label">1×</span>
        </button>
        <button type="button" class="icon-btn" data-action="rules" aria-label="Rules and controls">
          ${ICONS.book}<span class="btn-label">Rules</span>
        </button>
        <button type="button" class="icon-btn icon-only" data-action="mute" aria-label="Toggle sound" aria-pressed="false">
          ${ICONS.volumeOn}
        </button>
        <button type="button" class="icon-btn icon-only" data-action="fullscreen" aria-label="Toggle fullscreen">
          ${ICONS.fullscreen}
        </button>
      </nav>
    </header>

    <main class="ludo-arena">
      <aside class="player-rail" data-rail="left" aria-label="Left players"></aside>
      <section class="board-stage" aria-label="Ludo board">
        <canvas class="board-canvas" data-el="board-canvas" role="img" aria-label="Interactive wooden 15 by 15 Ludo board"></canvas>
      </section>
      <aside class="player-rail" data-rail="right" aria-label="Right players"></aside>
    </main>

    <footer class="dice-dock" aria-label="Dice and turn controls">
      <button type="button" class="dice-tray-btn" data-action="dice-tray" aria-label="Roll dice">
        <canvas class="dice-canvas" data-el="dice-canvas"></canvas>
      </button>
      <div class="dock-info">
        <div class="dock-turn-row">
          <span class="turn-dot" data-el="turn-dot"></span>
          <span class="dock-turn-label" data-el="turn-label">Ready</span>
          <span class="dock-badge" data-el="turn-badge" hidden></span>
          <span class="dock-timer-pill" data-el="timer-pill" hidden>20s</span>
        </div>
        <div class="dock-status" data-el="status-text" aria-live="polite">Choose your players to start</div>
      </div>
      <button type="button" class="roll-cta" data-action="roll">
        ${ICONS.dice}<span>Roll</span><span class="roll-hint">Space</span>
      </button>
    </footer>

    <div class="toast-banner" data-el="toast" role="status" aria-live="polite"></div>

    <div class="overlay-backdrop" data-overlay="setup">
      <div class="modal-card modal-compact" role="dialog" aria-modal="true" aria-labelledby="setup-title">
        <div class="modal-head">
          <div>
            <div class="modal-kicker">MastiKhor Tabletop</div>
            <h1 class="modal-title" id="setup-title">Royal <em>Ludo</em></h1>
            <p class="modal-sub">Handcrafted 2–4 player board with CPU bots and instant rematches.</p>
          </div>
          <button type="button" class="icon-btn icon-only" data-action="close-setup" aria-label="Resume current match" hidden>
            ${ICONS.close}
          </button>
        </div>
        <div class="modal-scroll" data-el="setup-form-mount"></div>
        <div class="modal-sticky-footer" data-el="setup-footer-mount"></div>
      </div>
    </div>

    <div class="overlay-backdrop" data-overlay="rules" hidden>
      <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="rules-title">
        <div class="modal-head">
          <div>
            <div class="modal-kicker">Quick Guide</div>
            <h2 class="modal-title" id="rules-title">Rules &amp; <em>Controls</em></h2>
          </div>
          <button type="button" class="icon-btn icon-only" data-action="close-rules" aria-label="Close rules">
            ${ICONS.close}
          </button>
        </div>
        <div class="modal-scroll">
        <div class="rules-grid">
          <div class="rules-block">
            <h3>How to Play</h3>
            <ul>
              <li>Roll a <strong>6</strong> (when enabled) to bring a pawn out of its recessed home yard onto its colored start square.</li>
              <li>Travel clockwise around the <strong>52-cell outer loop</strong>, turn at your entry chevron, climb the <strong>5 colored home tiles</strong>, and reach the center triangle.</li>
              <li>Landing on an unprotected opponent captures (cuts) their pawn back to its yard and awards a bonus roll.</li>
              <li>The <strong>8 safe squares</strong> (4 colored start squares and 4 inlaid gold stars) protect pawns from capture.</li>
            </ul>
          </div>
          <div class="rules-block">
            <h3>Controls</h3>
            <ul>
              <li><strong>Mouse / Touch:</strong> Tap the velvet dice tray or <strong>Roll</strong> button, then tap any glowing pawn.</li>
              <li><strong>Keyboard:</strong> Press <span class="kbd">Space</span> or <span class="kbd">Enter</span> to roll, <span class="kbd">1</span>–<span class="kbd">4</span> to move glowing pawns, and <span class="kbd">M</span> to mute foley sound.</li>
            </ul>
          </div>
          <div class="rules-block">
            <h3>Online Room Ready</h3>
            <p style="margin:0;">This build uses a pure deterministic engine and pluggable transport adapter so MastiKhor's <strong>5-character private room codes</strong> can own dice rolls and reconnect snapshots directly on the server.</p>
          </div>
        </div>
        </div>
      </div>
    </div>

    <div class="overlay-backdrop" data-overlay="podium" hidden>
      <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="podium-title">
        <div class="modal-head">
          <div>
            <div class="modal-kicker">Match Complete</div>
            <h2 class="modal-title" id="podium-title">Final <em>Standings</em></h2>
          </div>
        </div>
        <div class="modal-scroll" data-el="podium-body"></div>
        <div class="modal-sticky-footer">
          <div class="podium-actions-top">
            <button type="button" class="share-cta" data-action="podium-share">
              ${ICONS.share}<span>Share Win / Challenge Friend</span>
            </button>
          </div>
          <div class="podium-actions">
            <button type="button" class="secondary-cta" data-action="podium-setup">New Setup</button>
            <button type="button" class="primary-cta" data-action="podium-rematch">Rematch</button>
          </div>
        </div>
      </div>
    </div>
  `;

  root.appendChild(shell);

  const leftRail = shell.querySelector('[data-rail="left"]') as HTMLElement;
  const rightRail = shell.querySelector('[data-rail="right"]') as HTMLElement;

  const playerCards = {} as Record<PlayerColor, HTMLElement>;
  for (const color of ALL_COLORS) {
    playerCards[color] = createPlayerCard(color);
  }
  // Match physical board corner placement: Red (TL), Blue (BL) on left; Green (TR), Gold (BR) on right
  leftRail.appendChild(playerCards.red);
  leftRail.appendChild(playerCards.blue);
  rightRail.appendChild(playerCards.green);
  rightRail.appendChild(playerCards.yellow);

  return {
    shell,
    boardCanvas: shell.querySelector('[data-el="board-canvas"]') as HTMLCanvasElement,
    diceCanvas: shell.querySelector('[data-el="dice-canvas"]') as HTMLCanvasElement,
    diceTrayBtn: shell.querySelector('[data-action="dice-tray"]') as HTMLButtonElement,
    rollBtn: shell.querySelector('[data-action="roll"]') as HTMLButtonElement,
    turnDot: shell.querySelector('[data-el="turn-dot"]') as HTMLElement,
    turnLabel: shell.querySelector('[data-el="turn-label"]') as HTMLElement,
    turnBadge: shell.querySelector('[data-el="turn-badge"]') as HTMLElement,
    statusText: shell.querySelector('[data-el="status-text"]') as HTMLElement,
    timerPill: shell.querySelector('[data-el="timer-pill"]') as HTMLElement,
    toastBanner: shell.querySelector('[data-el="toast"]') as HTMLElement,
    muteBtn: shell.querySelector('[data-action="mute"]') as HTMLButtonElement,
    speedBtn: shell.querySelector('[data-action="speed"]') as HTMLButtonElement,
    rulesBtn: shell.querySelector('[data-action="rules"]') as HTMLButtonElement,
    setupBtn: shell.querySelector('[data-action="setup"]') as HTMLButtonElement,
    rematchBtn: shell.querySelector('[data-action="rematch"]') as HTMLButtonElement,
    fullscreenBtn: shell.querySelector('[data-action="fullscreen"]') as HTMLButtonElement,
    roomPill: shell.querySelector('[data-action="room-pill"]') as HTMLButtonElement,
    playerCards,
    setupOverlay: shell.querySelector('[data-overlay="setup"]') as HTMLElement,
    setupCloseBtn: shell.querySelector('[data-action="close-setup"]') as HTMLButtonElement,
    setupFormMount: shell.querySelector('[data-el="setup-form-mount"]') as HTMLElement,
    setupFooterMount: shell.querySelector('[data-el="setup-footer-mount"]') as HTMLElement,
    rulesOverlay: shell.querySelector('[data-overlay="rules"]') as HTMLElement,
    rulesCloseBtn: shell.querySelector('[data-action="close-rules"]') as HTMLButtonElement,
    podiumOverlay: shell.querySelector('[data-overlay="podium"]') as HTMLElement,
    podiumBody: shell.querySelector('[data-el="podium-body"]') as HTMLElement,
    podiumShareBtn: shell.querySelector('[data-action="podium-share"]') as HTMLButtonElement,
    podiumRematchBtn: shell.querySelector('[data-action="podium-rematch"]') as HTMLButtonElement,
    podiumSetupBtn: shell.querySelector('[data-action="podium-setup"]') as HTMLButtonElement,
  };
}
