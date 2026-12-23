import type { RoomLobbyState } from '../../server/protocol.ts';
import { COLOR_PALETTE } from '../engine/board.ts';
import type { MatchConfig, PlayerColor, TurnTimerSeconds } from '../engine/types.ts';
import { ICONS } from './icons.ts';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface OnlineSetupViewModel {
  playerName: string;
  joinCode: string;
  wsUrl: string;
  showServerConfig: boolean;
  fillBots: boolean;
  draftConfig: MatchConfig;
  errorText: string | null;
  busyText: string | null;
  reconnectSession: { roomCode: string; name: string } | null;
  lobby: RoomLobbyState | null;
  assignedColor: PlayerColor | null;
  isHost: boolean;
}

export function renderOnlineTabMarkup(vm: OnlineSetupViewModel): string {
  const errHtml = vm.errorText
    ? `<div class="online-error" role="alert">${escapeHtml(vm.errorText)}</div>`
    : '';

  // Active lobby view (after creating or joining a 5-char room)
  if (vm.lobby) {
    const lobby = vm.lobby;
    const humanCount = lobby.seats.filter((s) => s.occupied && !s.isBot).length;
    const totalReady = lobby.fillBots ? lobby.playerCount : humanCount;
    const canStart = vm.isHost && totalReady >= 2 && !vm.busyText;

    return `
      ${errHtml}
      <div class="lobby-code-box">
        <div class="lobby-code-label">Private Room Code</div>
        <div class="lobby-code-value" data-slot="lobby-code">${escapeHtml(lobby.roomCode)}</div>
        <div class="lobby-code-actions">
          <button type="button" class="mini-pill-btn" data-online="copy-code">
            ${ICONS.copy}<span>Copy Code</span>
          </button>
          <button type="button" class="mini-pill-btn" data-online="copy-link">
            ${ICONS.share}<span>Copy Invite Link</span>
          </button>
        </div>
      </div>

      <div class="online-card">
        <div class="form-label-row">
          <span class="online-card-title" style="margin:0;">Players (${lobby.seats.filter((s) => s.occupied).length}/${lobby.playerCount})</span>
          <span class="form-hint">${lobby.mode === 'quick' ? 'Quick · 2 home' : 'Classic · 4 home'} · ${lobby.turnTimerSeconds === 0 ? 'No timer' : `${lobby.turnTimerSeconds}s`}</span>
        </div>
        <div class="seat-list" style="margin-top:8px;">
          ${lobby.seats
            .map((seat) => {
              const isYou = seat.color === vm.assignedColor;
              return `
                <div class="lobby-seat-row">
                  <span class="seat-dot" style="width:14px;height:14px;background:${COLOR_PALETTE[seat.color].primary};opacity:${seat.occupied ? 1 : 0.3}"></span>
                  <span style="color:${seat.occupied ? 'var(--ink)' : 'var(--ink-muted)'};overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                    ${escapeHtml(seat.name)}
                  </span>
                  <div class="lobby-seat-badges">
                    ${isYou ? `<span class="tiny-badge is-you">You</span>` : ''}
                    ${seat.isHost ? `<span class="tiny-badge is-host">Host</span>` : ''}
                    ${seat.isBot ? `<span class="tiny-badge">CPU</span>` : ''}
                    ${seat.occupied && !seat.isBot && !seat.connected ? `<span class="tiny-badge is-off">Offline</span>` : ''}
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>

      ${
        vm.isHost
          ? `
            <div class="online-card" style="padding:10px 12px;">
              <label class="rule-check">
                <span>Fill open seats with CPU bots</span>
                <input type="checkbox" data-online="lobby-fill-bots" ${lobby.fillBots ? 'checked' : ''} />
              </label>
            </div>
          `
          : `<div class="form-hint" style="text-align:center;margin:6px 0;">Waiting for the host to start the match…</div>`
      }
      <span data-hidden-can-start="${canStart ? '1' : '0'}" hidden></span>
    `;
  }

  // Create / Join room view
  const c = vm.draftConfig;
  return `
    ${errHtml}
    ${
      vm.reconnectSession
        ? `<button type="button" class="resume-banner" data-online="reconnect">
            ${ICONS.play}<span>Reconnect to Room ${escapeHtml(vm.reconnectSession.roomCode)}</span>
          </button>`
        : ''
    }

    <div class="form-section">
      <div class="form-label-row">
        <span class="form-label">Your Display Name</span>
      </div>
      <input
        type="text"
        maxlength="14"
        class="seat-name-input"
        style="height:38px;"
        data-online="name"
        placeholder="Enter your name"
        value="${escapeHtml(vm.playerName)}"
      />
    </div>

    <div class="online-card">
      <h3 class="online-card-title">Join Friend's Room</h3>
      <div class="join-row">
        <input
          type="text"
          maxlength="5"
          class="code-input"
          data-online="join-code"
          placeholder="AB3X9"
          autocomplete="off"
          spellcheck="false"
          value="${escapeHtml(vm.joinCode)}"
          aria-label="5-character room code"
        />
        <button type="button" class="join-btn" data-online="join" ${vm.busyText ? 'disabled' : ''}>
          ${vm.busyText === 'joining' ? 'Joining…' : 'Join'}
        </button>
      </div>
    </div>

    <div class="online-card">
      <h3 class="online-card-title">Or Host a Private Room</h3>
      <div class="form-section" style="margin-bottom:9px;">
        <div class="segmented">
          ${([2, 3, 4] as const)
            .map(
              (n) => `
              <button type="button" class="seg-btn" style="height:32px;font-size:0.78rem;" data-online-players="${n}" aria-pressed="${c.playerCount === n}">
                ${n}P
              </button>`,
            )
            .join('')}
        </div>
      </div>
      <div class="form-section" style="margin-bottom:9px;">
        <div class="segmented">
          <button type="button" class="seg-btn" style="height:32px;font-size:0.78rem;" data-online-mode="classic" aria-pressed="${c.mode === 'classic'}">Classic (4)</button>
          <button type="button" class="seg-btn" style="height:32px;font-size:0.78rem;" data-online-mode="quick" aria-pressed="${c.mode === 'quick'}">Quick (2)</button>
        </div>
      </div>
      <div class="form-section" style="margin-bottom:9px;">
        <div class="segmented">
          ${([20, 30, 0] as TurnTimerSeconds[])
            .map(
              (t) => `
              <button type="button" class="seg-btn" style="height:32px;font-size:0.78rem;" data-online-timer="${t}" aria-pressed="${c.turnTimerSeconds === t}">
                ${t === 0 ? 'No Timer' : `${t}s Turn`}
              </button>`,
            )
            .join('')}
        </div>
      </div>
      <label class="rule-check">
        <span>Fill open seats with CPU bots</span>
        <input type="checkbox" data-online="fill-bots" ${vm.fillBots ? 'checked' : ''} />
      </label>
    </div>

    <div class="form-section" style="margin-bottom:2px;">
      <button type="button" class="collapse-trigger" style="padding:7px 11px;font-size:0.76rem;" data-online="toggle-server" aria-expanded="${vm.showServerConfig}">
        <span>Room Server URL</span>
        ${ICONS.chevronDown}
      </button>
      <div class="server-url-row" ${vm.showServerConfig ? '' : 'hidden'}>
        <input
          type="url"
          class="server-url-input"
          data-online="ws-url"
          value="${escapeHtml(vm.wsUrl)}"
          aria-label="WebSocket room server URL"
        />
      </div>
    </div>
  `;
}

export function renderOnlineFooterMarkup(vm: OnlineSetupViewModel): string {
  if (vm.lobby) {
    if (vm.lobby.phase !== 'lobby') {
      return `
        <div class="lobby-footer-row">
          <button type="button" class="secondary-cta" data-online="leave">Leave Room</button>
          <button type="button" class="primary-cta" disabled>Match in progress</button>
        </div>
      `;
    }
    const humanCount = vm.lobby.seats.filter((s) => s.occupied && !s.isBot).length;
    const totalReady = vm.lobby.fillBots ? vm.lobby.playerCount : humanCount;
    const canStart = vm.isHost && totalReady >= 2 && !vm.busyText;

    return `
      <div class="lobby-footer-row">
        <button type="button" class="secondary-cta" data-online="leave">Leave</button>
        ${
          vm.isHost
            ? `<button type="button" class="primary-cta" data-online="start" ${canStart ? '' : 'disabled'}>
                ${vm.busyText === 'starting' ? 'Starting…' : totalReady < 2 ? 'Waiting for players…' : 'Start Match'}
              </button>`
            : `<button type="button" class="primary-cta" disabled>Waiting for host…</button>`
        }
      </div>
    `;
  }

  return `
    <button type="button" class="primary-cta" style="margin-top:0;" data-online="create" ${vm.busyText ? 'disabled' : ''}>
      ${vm.busyText === 'creating' ? 'Creating Room…' : 'Create Private Room'}
    </button>
  `;
}
