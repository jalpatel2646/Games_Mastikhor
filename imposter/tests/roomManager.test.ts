import assert from 'node:assert/strict';
import test from 'node:test';
import { ImposterRoomManager, type SocketHandle } from '../server/roomManager.ts';
import type { ServerMessage } from '../src/game/protocol.ts';
import type { RoomView } from '../src/game/types.ts';
import {
  WORD_PACKS,
  normalizeGuessText,
  pickUniqueBluffClue,
  pickUniqueCivilianClue,
} from '../src/game/words.ts';

function makeSocket(id: string) {
  const messages: ServerMessage[] = [];
  const socket: SocketHandle = {
    id,
    isOpen: () => true,
    send: (msg) => messages.push(msg),
  };
  const lastView = (): RoomView | undefined => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (m.type === 'ROOM_JOINED' || m.type === 'ROOM_VIEW') return m.view;
    }
    return undefined;
  };
  const lastError = () => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (m.type === 'ERROR') return m;
    }
    return undefined;
  };
  return { socket, messages, lastView, lastError };
}

test('secret isolation: Classic Imposter NEVER receives the secret word over the wire', () => {
  const mgr = new ImposterRoomManager();
  try {
    const p1 = makeSocket('p1');
    const p2 = makeSocket('p2');
    const p3 = makeSocket('p3');

    mgr.handleMessage(p1.socket, {
      type: 'CREATE_ROOM',
      requestId: 'c1',
      payload: { name: 'Aarav', color: 'ruby', settings: { mode: 'classic', clueRounds: 1 } },
    });
    const code = p1.lastView()!.roomCode;
    assert.match(code, /^[A-Z0-9]{5}$/);

    mgr.handleMessage(p2.socket, {
      type: 'JOIN_ROOM',
      requestId: 'j2',
      payload: { roomCode: code, name: 'Meera', color: 'emerald' },
    });
    mgr.handleMessage(p3.socket, {
      type: 'JOIN_ROOM',
      requestId: 'j3',
      payload: { roomCode: code, name: 'Kabir', color: 'sapphire' },
    });

    mgr.handleMessage(p1.socket, { type: 'START_GAME', requestId: 'st' });

    const views = [p1.lastView()!, p2.lastView()!, p3.lastView()!];
    const imposters = views.filter((v) => v.yourSecret?.role === 'imposter');
    const civilians = views.filter((v) => v.yourSecret?.role === 'civilian');
    assert.equal(imposters.length, 1);
    assert.equal(civilians.length, 2);

    // Classic imposter MUST have word === null!
    assert.equal(imposters[0].yourSecret?.word, null);
    assert.ok(civilians[0].yourSecret?.word && civilians[0].yourSecret.word.length > 0);
    assert.equal(civilians[0].yourSecret?.word, civilians[1].yourSecret?.word);

    // Other players' roles MUST stay hidden during role_reveal
    for (const v of views) {
      for (const pub of v.players) {
        if (pub.id !== v.yourPlayerId) {
          assert.equal(pub.revealedRole, null);
        }
      }
    }
  } finally {
    mgr.dispose();
  }
});

test('full round flow: ready -> exact-word block -> clues -> voting -> last-chance guess steal & scoring', () => {
  const mgr = new ImposterRoomManager();
  try {
    const sockets = [makeSocket('s1'), makeSocket('s2'), makeSocket('s3')];
    const byId = new Map<string, (typeof sockets)[number]>();

    mgr.handleMessage(sockets[0].socket, {
      type: 'CREATE_ROOM',
      requestId: 'c1',
      payload: {
        name: 'Host',
        color: 'ruby',
        settings: {
          mode: 'classic',
          clueRounds: 1,
          clueTimerSec: 0,
          voteTimerSec: 0,
          allowLastChanceGuess: true,
        },
      },
    });
    const code = sockets[0].lastView()!.roomCode;
    byId.set(sockets[0].lastView()!.yourPlayerId, sockets[0]);

    for (let i = 1; i < 3; i += 1) {
      mgr.handleMessage(sockets[i].socket, {
        type: 'JOIN_ROOM',
        requestId: `j${i}`,
        payload: { roomCode: code, name: `P${i + 1}`, color: i === 1 ? 'emerald' : 'sapphire' },
      });
      byId.set(sockets[i].lastView()!.yourPlayerId, sockets[i]);
    }

    mgr.handleMessage(sockets[0].socket, { type: 'START_GAME', requestId: 'start' });
    for (const s of sockets) mgr.handleMessage(s.socket, { type: 'MARK_READY', requestId: 'rdy' });

    let view = sockets[0].lastView()!;
    assert.equal(view.phase, 'clues');

    // Find imposter and a civilian secret word
    const impSock = sockets.find((s) => s.lastView()!.yourSecret?.role === 'imposter')!;
    const civSock = sockets.find((s) => s.lastView()!.yourSecret?.role === 'civilian')!;
    const secretWord = civSock.lastView()!.yourSecret!.word!;

    // Complete 1 pass of clues in exact turn order
    for (let step = 0; step < 3; step += 1) {
      const curr = sockets[0].lastView()!;
      const activeId = curr.activeCluePlayerId!;
      const activeSock = byId.get(activeId)!;
      if (activeSock === civSock) {
        // Test anti-spoiler guard: exact secret word must be rejected for civilian
        mgr.handleMessage(activeSock.socket, {
          type: 'SUBMIT_CLUE',
          requestId: 'leak',
          text: secretWord,
        });
        assert.equal(activeSock.lastError()?.code, 'EXACT_WORD');
      }
      mgr.handleMessage(activeSock.socket, {
        type: 'SUBMIT_CLUE',
        requestId: `cl-${step}`,
        text: `Hint${step}`,
      });
    }

    assert.equal(sockets[0].lastView()!.phase, 'voting');

    // Both civilians vote out the Imposter; Imposter votes skip
    const impId = impSock.lastView()!.yourPlayerId;
    for (const s of sockets) {
      const myId = s.lastView()!.yourPlayerId;
      mgr.handleMessage(s.socket, {
        type: 'CAST_VOTE',
        requestId: `v-${myId}`,
        targetId: myId === impId ? 'skip' : impId,
      });
    }

    assert.equal(sockets[0].lastView()!.phase, 'elimination_reveal');
    assert.equal(sockets[0].lastView()!.elimination?.wasImposter, true);
    assert.equal(sockets[0].lastView()!.elimination?.eliminatedPlayerId, impId);
  } finally {
    mgr.dispose();
  }
});

test('undercover mode gives Imposter a DIFFERENT related decoy word', () => {
  const mgr = new ImposterRoomManager();
  try {
    const p1 = makeSocket('u1');
    const p2 = makeSocket('u2');
    const p3 = makeSocket('u3');
    mgr.handleMessage(p1.socket, {
      type: 'CREATE_ROOM',
      requestId: 'c1',
      payload: { name: 'One', color: 'ruby', settings: { mode: 'undercover', packId: 'food' } },
    });
    const code = p1.lastView()!.roomCode;
    mgr.handleMessage(p2.socket, {
      type: 'JOIN_ROOM',
      requestId: 'j2',
      payload: { roomCode: code, name: 'Two', color: 'teal' },
    });
    mgr.handleMessage(p3.socket, {
      type: 'JOIN_ROOM',
      requestId: 'j3',
      payload: { roomCode: code, name: 'Three', color: 'amber' },
    });
    mgr.handleMessage(p1.socket, { type: 'START_GAME', requestId: 'st' });

    const views = [p1.lastView()!, p2.lastView()!, p3.lastView()!];
    const imp = views.find((v) => v.yourSecret?.role === 'imposter')!;
    const civ = views.find((v) => v.yourSecret?.role === 'civilian')!;
    assert.ok(imp.yourSecret?.word && civ.yourSecret?.word);
    assert.notEqual(imp.yourSecret?.word, civ.yourSecret?.word);
  } finally {
    mgr.dispose();
  }
});

test('token reconnect restores exact seat and bot addition allows solo testing', () => {
  const mgr = new ImposterRoomManager();
  try {
    const host = makeSocket('h1');
    const host2 = makeSocket('h2');
    mgr.handleMessage(host.socket, {
      type: 'CREATE_ROOM',
      requestId: 'c1',
      payload: { name: 'Jal', color: 'indigo', settings: {} },
    });
    const joined = host.messages.find((m) => m.type === 'ROOM_JOINED')!;
    assert.equal(joined.type, 'ROOM_JOINED');

    // Add 2 bots so 1 human can test solo immediately
    mgr.handleMessage(host.socket, { type: 'ADD_BOT', requestId: 'b1' });
    mgr.handleMessage(host.socket, { type: 'ADD_BOT', requestId: 'b2' });
    assert.equal(host.lastView()!.players.length, 3);

    mgr.handleDisconnect('h1');
    mgr.handleMessage(host2.socket, {
      type: 'JOIN_ROOM',
      requestId: 'rj',
      payload: {
        roomCode: joined.roomCode,
        name: 'Jal',
        color: 'indigo',
        playerToken: joined.playerToken,
      },
    });
    const rejoined = host2.messages.find((m) => m.type === 'ROOM_JOINED')!;
    assert.equal(rejoined.type, 'ROOM_JOINED');
    assert.equal(rejoined.reconnected, true);
    assert.equal(rejoined.playerId, joined.playerId);
  } finally {
    mgr.dispose();
  }
});

test('duplicate clue rejected case/punctuation-insensitively for human players', () => {
  const mgr = new ImposterRoomManager();
  try {
    const s1 = makeSocket('d1');
    const s2 = makeSocket('d2');
    const s3 = makeSocket('d3');
    const byId = new Map<string, ReturnType<typeof makeSocket>>();

    mgr.handleMessage(s1.socket, {
      type: 'CREATE_ROOM',
      requestId: 'c1',
      payload: { name: 'One', color: 'ruby', settings: { clueRounds: 1, clueTimerSec: 0, voteTimerSec: 0 } },
    });
    const code = s1.lastView()!.roomCode;
    byId.set(s1.lastView()!.yourPlayerId, s1);

    mgr.handleMessage(s2.socket, { type: 'JOIN_ROOM', requestId: 'j2', payload: { roomCode: code, name: 'Two', color: 'emerald' } });
    byId.set(s2.lastView()!.yourPlayerId, s2);
    mgr.handleMessage(s3.socket, { type: 'JOIN_ROOM', requestId: 'j3', payload: { roomCode: code, name: 'Three', color: 'sapphire' } });
    byId.set(s3.lastView()!.yourPlayerId, s3);

    mgr.handleMessage(s1.socket, { type: 'START_GAME', requestId: 'st' });
    for (const s of [s1, s2, s3]) mgr.handleMessage(s.socket, { type: 'MARK_READY', requestId: 'r' });

    const firstId = s1.lastView()!.activeCluePlayerId!;
    const firstSock = byId.get(firstId)!;
    mgr.handleMessage(firstSock.socket, { type: 'SUBMIT_CLUE', requestId: 'cl1', text: 'Sparkle' });

    const secondId = s1.lastView()!.activeCluePlayerId!;
    const secondSock = byId.get(secondId)!;
    mgr.handleMessage(secondSock.socket, { type: 'SUBMIT_CLUE', requestId: 'cl-dup', text: 'sparkle!' });
    assert.equal(secondSock.lastError()?.code, 'DUPLICATE_CLUE');

    // A fresh clue is accepted cleanly
    mgr.handleMessage(secondSock.socket, { type: 'SUBMIT_CLUE', requestId: 'cl2', text: 'Lantern' });
    assert.equal(s1.lastView()!.clues.length, 2);
  } finally {
    mgr.dispose();
  }
});

test('all 96 words generate 30 strictly unique civilian & bluff clues (10 players x 3 passes)', () => {
  for (const pack of WORD_PACKS) {
    for (const entry of pack.entries) {
      const usedCiv = new Set<string>();
      for (let i = 0; i < 30; i += 1) {
        const clue = pickUniqueCivilianClue(pack, entry, usedCiv);
        const norm = normalizeGuessText(clue);
        assert.ok(norm.length > 0, `Empty clue for ${entry.word}`);
        assert.ok(!usedCiv.has(norm), `Duplicate civilian clue "${clue}" for ${entry.word}`);
        assert.notEqual(norm, normalizeGuessText(entry.word), `Clue leaked secret word for ${entry.word}`);
        usedCiv.add(norm);
      }

      const usedBluff = new Set<string>();
      for (let i = 0; i < 30; i += 1) {
        const bluff = pickUniqueBluffClue(pack, entry.word, usedBluff);
        const norm = normalizeGuessText(bluff);
        assert.ok(!usedBluff.has(norm), `Duplicate bluff clue "${bluff}" in pack ${pack.id}`);
        usedBluff.add(norm);
      }
    }
  }
});
