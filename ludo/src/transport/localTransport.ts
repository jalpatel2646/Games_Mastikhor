import { applyAction, cloneState } from '../engine/rules.ts';
import type { ApplyActionResult, GameAction, GameState } from '../engine/types.ts';
import type {
  ConnectionListener,
  MatchTransport,
  TransportListener,
} from './types.ts';

/**
 * Immediate in-browser transport wrapping the pure deterministic Ludo engine.
 * Keeps a full action log so matches can be replayed or verified identically on a server.
 */
export class LocalMatchTransport implements MatchTransport {
  readonly mode = 'local' as const;
  readonly roomCode = null;
  readonly localSeatColors = null;

  private state: GameState;
  private listeners = new Set<TransportListener>();
  private connectionListeners = new Set<ConnectionListener>();
  private actionLog: GameAction[] = [];

  constructor(initialState: GameState) {
    this.state = cloneState(initialState);
  }

  getState(): GameState {
    return this.state;
  }

  getActionLog(): readonly GameAction[] {
    return this.actionLog;
  }

  async dispatch(action: GameAction): Promise<ApplyActionResult> {
    const result = applyAction(this.state, action);
    if (!result.accepted) return result;

    if (action.type === 'REMATCH' || action.type === 'SET_CONFIG') {
      this.actionLog = [];
    } else {
      this.actionLog.push(action);
    }

    this.state = result.state;
    const payload = {
      state: this.state,
      events: result.events,
      serverTimestamp: Date.now(),
    };
    for (const listener of this.listeners) {
      listener(payload);
    }
    return result;
  }

  subscribe(listener: TransportListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  onConnectionChange(listener: ConnectionListener): () => void {
    this.connectionListeners.add(listener);
    listener('connected');
    return () => {
      this.connectionListeners.delete(listener);
    };
  }

  exportSnapshot(): string {
    return JSON.stringify({
      version: 1,
      state: this.state,
      actionLog: this.actionLog,
    });
  }

  applySnapshot(snapshotJson: string): boolean {
    try {
      const parsed = JSON.parse(snapshotJson) as { state?: GameState; actionLog?: GameAction[] };
      if (!parsed.state || !parsed.state.players || !parsed.state.turnOrder) {
        return false;
      }
      this.state = cloneState(parsed.state);
      this.actionLog = Array.isArray(parsed.actionLog) ? [...parsed.actionLog] : [];
      const payload = {
        state: this.state,
        events: [],
        serverTimestamp: Date.now(),
      };
      for (const listener of this.listeners) {
        listener(payload);
      }
      return true;
    } catch {
      return false;
    }
  }

  dispose(): void {
    this.listeners.clear();
    this.connectionListeners.clear();
  }
}
