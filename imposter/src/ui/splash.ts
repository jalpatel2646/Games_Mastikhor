export interface SplashHandle {
  dismiss(): void;
  dispose(): void;
}

export function mountImposterSplash(
  root: HTMLElement,
  reducedMotion: boolean,
  onDone?: () => void,
): SplashHandle {
  const el = document.createElement('div');
  el.className = 'imp-splash';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Imposter intro splash screen');

  el.innerHTML = `
    <div class="splash-inner">
      <div class="splash-sub">MastiKhor Party Game</div>
      <div class="splash-crest-wrap" aria-hidden="true">
        <div class="splash-reticle"></div>
        <svg class="splash-crest" viewBox="0 0 180 180" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="im-gold" x1="0" y1="0" x2="180" y2="180" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="#fff0b0"/>
              <stop offset="50%" stop-color="#dfa72e"/>
              <stop offset="100%" stop-color="#8c5f0b"/>
            </linearGradient>
            <linearGradient id="im-card" x1="25" y1="20" x2="155" y2="160" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="#fff9eb"/>
              <stop offset="100%" stop-color="#e9d8b3"/>
            </linearGradient>
            <radialGradient id="im-seal" cx="35%" cy="30%" r="70%">
              <stop offset="0%" stop-color="#f26b6e"/>
              <stop offset="45%" stop-color="#c62c36"/>
              <stop offset="100%" stop-color="#6c1218"/>
            </radialGradient>
          </defs>
          <!-- Tilted back shadow card -->
          <rect x="34" y="28" width="110" height="128" rx="16" transform="rotate(-8 89 92)" fill="#2a3250" stroke="#7c6334" stroke-width="2.5"/>
          <!-- Main spy dossier card -->
          <rect x="36" y="24" width="110" height="130" rx="16" transform="rotate(4 91 89)" fill="url(#im-card)" stroke="url(#im-gold)" stroke-width="4"/>
          <!-- Redacted bars -->
          <rect x="55" y="47" width="54" height="6" rx="3" transform="rotate(4 82 50)" fill="#2b211a" opacity="0.24"/>
          <rect x="54" y="59" width="70" height="6" rx="3" transform="rotate(4 89 62)" fill="#2b211a" opacity="0.16"/>
          <!-- Wax seal spy eye -->
          <circle cx="91" cy="96" r="29" fill="url(#im-seal)" stroke="#7c161d" stroke-width="3"/>
          <circle cx="91" cy="96" r="23" fill="none" stroke="rgba(255,230,180,0.45)" stroke-width="1.5" stroke-dasharray="4 3"/>
          <path d="M72 96c5-11 33-11 38 0-5 11-33 11-38 0z" fill="#fff8e8" stroke="#6c1218" stroke-width="2"/>
          <circle cx="91" cy="96" r="7.5" fill="#182038"/>
          <circle cx="88.5" cy="93.5" r="2.4" fill="#fff"/>
          <!-- Bottom stamp lines -->
          <rect x="56" y="134" width="68" height="7" rx="3.5" transform="rotate(4 90 137)" fill="#c62c36" opacity="0.82"/>
        </svg>
      </div>
      <div class="splash-ribbon">
        <h1>IMPOSTER</h1>
      </div>
      <p class="splash-desc">One word connects the table. One player is bluffing.</p>
      <div class="splash-meter" aria-hidden="true">
        <div class="splash-meter-fill"></div>
      </div>
      <button type="button" class="btn-3d btn-ruby splash-btn" data-splash="play">PLAY</button>
      <div class="splash-skip">Tap anywhere to skip</div>
    </div>
  `;

  const prevOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
  root.appendChild(el);

  let closed = false;
  let timer: number | null = null;
  let rmTimer: number | null = null;

  const dismiss = () => {
    if (closed) return;
    closed = true;
    if (timer !== null) window.clearTimeout(timer);
    window.removeEventListener('keydown', onKey);
    document.body.style.overflow = prevOverflow;
    el.classList.add('is-leaving');
    onDone?.();
    rmTimer = window.setTimeout(() => el.remove(), reducedMotion ? 160 : 380);
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === ' ' || e.key === 'Enter' || e.key === 'Escape') {
      e.preventDefault();
      dismiss();
    }
  };

  el.addEventListener('click', () => dismiss());
  window.addEventListener('keydown', onKey);
  timer = window.setTimeout(dismiss, reducedMotion ? 450 : 2200);

  return {
    dismiss,
    dispose: () => {
      closed = true;
      if (timer !== null) window.clearTimeout(timer);
      if (rmTimer !== null) window.clearTimeout(rmTimer);
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      el.remove();
    },
  };
}
