/**
 * Deterministic 32-bit PRNG (Mulberry32 step function).
 * Pure, stateless, and easily replicated identically on a Node/Edge server
 * for server-authoritative MastiKhor room verification.
 */
export function normalizeSeed(seed: number): number {
  const s = seed >>> 0;
  return s === 0 ? 0x9e3779b9 : s;
}

export function nextUint32(state: number): { value: number; nextState: number } {
  let t = (state + 0x6d2b79f5) | 0;
  const nextState = t >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0);
  return { value, nextState };
}

export function rollSeededDie(rngState: number): { value: 1 | 2 | 3 | 4 | 5 | 6; nextRngState: number } {
  const { value, nextState } = nextUint32(rngState);
  // Modulo bias on 2^32 % 6 is < 1 in 700 million; completely negligible while keeping single-step determinism.
  const die = ((value % 6) + 1) as 1 | 2 | 3 | 4 | 5 | 6;
  return { value: die, nextRngState: nextState };
}

export function randomSeed(): number {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1);
    globalThis.crypto.getRandomValues(arr);
    return normalizeSeed(arr[0]);
  }
  return normalizeSeed(Math.floor(Math.random() * 0xffffffff) ^ Date.now());
}

export function nextFloat01(state: number): { value: number; nextState: number } {
  const { value, nextState } = nextUint32(state);
  return { value: value / 4294967296, nextState };
}
