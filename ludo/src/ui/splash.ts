export interface SplashOptions {
  reducedMotion: boolean;
  onDismiss?: () => void;
}

export interface SplashHandle {
  dismiss(): void;
  dispose(): void;
}

const SPLASH_DURATION_MS = 2300;
const SPLASH_DURATION_REDUCED_MS = 500;
const FADE_OUT_MS = 380;

/**
 * Handcrafted zero-asset Royal Ludo splash screen styled to match
 * the walnut, brass, ivory enamel, and MastiKhor studio palette.
 * Smoothly pre-warms behind the overlay and auto-dismisses (or skips on tap/key).
 */
export function mountSplashScreen(root: HTMLElement, options: SplashOptions): SplashHandle {
  const el = document.createElement('div');
  el.className = 'ludo-splash';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Royal Ludo intro splash screen');

  el.innerHTML = `
    <div class="splash-ambient" aria-hidden="true"></div>
    <div class="splash-card">
      <div class="splash-kicker">MastiKhor Tabletop</div>

      <div class="splash-emblem" aria-hidden="true">
        <div class="splash-ring"></div>
        <svg class="splash-crest" viewBox="0 0 180 180" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="sp-wood" x1="0" y1="0" x2="180" y2="180" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="#8b5a34"/>
              <stop offset="50%" stop-color="#533018"/>
              <stop offset="100%" stop-color="#311a0b"/>
            </linearGradient>
            <linearGradient id="sp-gold" x1="30" y1="20" x2="150" y2="160" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="#fff4b8"/>
              <stop offset="48%" stop-color="#e8b63a"/>
              <stop offset="100%" stop-color="#9e6a0b"/>
            </linearGradient>
            <radialGradient id="sp-red" cx="35%" cy="30%" r="70%">
              <stop offset="0%" stop-color="#ffcfd3"/>
              <stop offset="38%" stop-color="#c9343e"/>
              <stop offset="100%" stop-color="#6c131a"/>
            </radialGradient>
            <radialGradient id="sp-green" cx="35%" cy="30%" r="70%">
              <stop offset="0%" stop-color="#c5f4dc"/>
              <stop offset="38%" stop-color="#1e8a58"/>
              <stop offset="100%" stop-color="#0b4027"/>
            </radialGradient>
            <radialGradient id="sp-yellow" cx="35%" cy="30%" r="70%">
              <stop offset="0%" stop-color="#fff3bf"/>
              <stop offset="38%" stop-color="#dca01a"/>
              <stop offset="100%" stop-color="#7c5204"/>
            </radialGradient>
            <radialGradient id="sp-blue" cx="35%" cy="30%" r="70%">
              <stop offset="0%" stop-color="#cce0ff"/>
              <stop offset="38%" stop-color="#295bbd"/>
              <stop offset="100%" stop-color="#122b61"/>
            </radialGradient>
          </defs>

          <!-- Walnut board shield -->
          <rect x="20" y="20" width="140" height="140" rx="28" fill="url(#sp-wood)" stroke="url(#sp-gold)" stroke-width="5"/>
          <rect x="33" y="33" width="114" height="114" rx="18" fill="#fbf6ec" stroke="#c89330" stroke-width="2"/>

          <!-- Mini inlaid cross tracks -->
          <line x1="90" y1="33" x2="90" y2="147" stroke="#dfd3be" stroke-width="22"/>
          <line x1="33" y1="90" x2="147" y2="90" stroke="#dfd3be" stroke-width="22"/>

          <!-- Center marquetry triangles -->
          <polygon points="72,72 90,90 72,108" fill="#c9343e"/>
          <polygon points="72,72 108,72 90,90" fill="#1e8a58"/>
          <polygon points="108,72 108,108 90,90" fill="#dca01a"/>
          <polygon points="72,108 90,90 108,108" fill="#295bbd"/>
          <circle cx="90" cy="90" r="9.5" fill="url(#sp-gold)" stroke="#6a4508" stroke-width="1.5"/>

          <!-- Four jewel-toned corner pawns -->
          <g class="sp-pawn sp-p1">
            <circle cx="56" cy="56" r="15" fill="rgba(40,20,10,0.16)"/>
            <circle cx="56" cy="54" r="13.5" fill="url(#sp-red)" stroke="#fff6e6" stroke-width="2"/>
            <ellipse cx="51" cy="49" rx="4.2" ry="2.4" transform="rotate(-32 51 49)" fill="rgba(255,255,255,0.72)"/>
          </g>
          <g class="sp-pawn sp-p2">
            <circle cx="124" cy="56" r="15" fill="rgba(40,20,10,0.16)"/>
            <circle cx="124" cy="54" r="13.5" fill="url(#sp-green)" stroke="#fff6e6" stroke-width="2"/>
            <ellipse cx="119" cy="49" rx="4.2" ry="2.4" transform="rotate(-32 119 49)" fill="rgba(255,255,255,0.72)"/>
          </g>
          <g class="sp-pawn sp-p3">
            <circle cx="124" cy="124" r="15" fill="rgba(40,20,10,0.16)"/>
            <circle cx="124" cy="122" r="13.5" fill="url(#sp-yellow)" stroke="#fff6e6" stroke-width="2"/>
            <ellipse cx="119" cy="117" rx="4.2" ry="2.4" transform="rotate(-32 119 117)" fill="rgba(255,255,255,0.72)"/>
          </g>
          <g class="sp-pawn sp-p4">
            <circle cx="56" cy="124" r="15" fill="rgba(40,20,10,0.16)"/>
            <circle cx="56" cy="122" r="13.5" fill="url(#sp-blue)" stroke="#fff6e6" stroke-width="2"/>
            <ellipse cx="51" cy="117" rx="4.2" ry="2.4" transform="rotate(-32 51 117)" fill="rgba(255,255,255,0.72)"/>
          </g>

          <!-- Crown crest atop the board -->
          <path
            class="splash-crown"
            d="M66 24h48l-4-16-12 9-8-14-8 14-12-9-4 16z"
            fill="url(#sp-gold)"
            stroke="#6d4707"
            stroke-width="2"
            stroke-linejoin="round"
          />
        </svg>
      </div>

      <h1 class="splash-title">Royal <em>Ludo</em></h1>
      <p class="splash-tagline">Handcrafted 2–4 Player &amp; Online Multiplayer Board</p>

      <div class="splash-loader" aria-hidden="true">
        <div class="splash-loader-bar"></div>
      </div>

      <button type="button" class="splash-play-btn" data-splash="play">Play Now</button>
      <div class="splash-hint">Tap anywhere to skip</div>
    </div>
  `;

  root.appendChild(el);

  let dismissed = false;
  let autoTimer: number | null = null;
  let removeTimer: number | null = null;

  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    if (autoTimer !== null) {
      window.clearTimeout(autoTimer);
      autoTimer = null;
    }
    window.removeEventListener('keydown', onKey);
    el.classList.add('is-leaving');
    options.onDismiss?.();
    removeTimer = window.setTimeout(() => {
      el.remove();
      removeTimer = null;
    }, options.reducedMotion ? 160 : FADE_OUT_MS);
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === ' ' || e.key === 'Enter' || e.key === 'Escape') {
      e.preventDefault();
      dismiss();
    }
  };

  el.addEventListener('click', () => dismiss());
  window.addEventListener('keydown', onKey);

  const waitMs = options.reducedMotion ? SPLASH_DURATION_REDUCED_MS : SPLASH_DURATION_MS;
  autoTimer = window.setTimeout(() => dismiss(), waitMs);

  return {
    dismiss,
    dispose: () => {
      dismissed = true;
      if (autoTimer !== null) window.clearTimeout(autoTimer);
      if (removeTimer !== null) window.clearTimeout(removeTimer);
      window.removeEventListener('keydown', onKey);
      el.remove();
    },
  };
}
