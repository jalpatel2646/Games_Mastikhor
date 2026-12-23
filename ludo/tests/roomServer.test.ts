import assert from 'node:assert/strict';
import test from 'node:test';
import { LudoRoomManager, type SocketHandle } from '../server/roomManager.ts';
import type { ServerToClientMessage } from '../server/protocol.ts';
import { DEFAULT_HOUSE_RULES } from '../src/engine/rules.ts';

function makeMockSocket(id: string): {
  socket: SocketHandle;
  messages: ServerToClientMessage[];
  lastOfType: <T extends ServerToClientMessage['type']>(
    type: T,
  ) => Extract<ServerToClientMessage, { type: T }> | undefined;
} {
  const messages: ServerToClientMessage[] = [];
  return {
    socket: {
      id,
      isOpen: () => true,
      send: (msg) => {
        messages.push(msg);
      },
    },
    messages,
    lastOfType(type) {
      for (let i = messages.length - 1; i >= 0; i -= 1) {
        if (messages[i].type === type) {
          return messages[i] as Extract<ServerToClientMessage, { type: typeof type }>;
        }
      }
      return undefined;
    },
  };
}

test('RoomManager: 5-char create, join opposite corner, start, authoritative roll, anti-cheat & reconnect', () => {
  const mgr = new LudoRoomManager();
  try {
    const host = makeMockSocket('s-host');
    const guest = makeMockSocket('s-guest');
    const guestReconnect = makeMockSocket('s-guest-2');

    // 1) Create 2P Quick room
    mgr.handleMessage(host.socket, {
      type: 'CREATE_ROOM',
      requestId: 'c1',
      payload: {
        name: 'Ananya',
        playerCount: 2,
        mode: 'quick',
        turnTimerSeconds: 0,
        fillBots: false,
        houseRules: { ...DEFAULT_HOUSE_RULES, requireSixToStart: false },
      },
    });

    const hostJoined = host.lastOfType('ROOM_JOINED');
    assert.ok(hostJoined);
    assert.match(hostJoined.roomCode, /^[A-Z0-9]{5}$/);
    assert.equal(hostJoined.assignedColor, 'red');
    assert.equal(hostJoined.isHost, true);

    const code = hostJoined.roomCode;

    // 2) Guest joins with 5-char code -> assigned opposite Yellow corner!
    mgr.handleMessage(guest.socket, {
      type: 'JOIN_ROOM',
      requestId: 'j1',
      payload: { roomCode: code, name: 'Rohan' },
    });

    const guestJoined = guest.lastOfType('ROOM_JOINED');
    assert.ok(guestJoined);
    assert.equal(guestJoined.assignedColor, 'yellow');
    assert.equal(guestJoined.isHost, false);
    const guestToken = guestJoined.playerToken;

    // 3) Host starts match
    mgr.handleMessage(host.socket, { type: 'START_MATCH', requestId: 'st1' });
    const started = host.lastOfType('MATCH_STARTED');
    assert.ok(started);
    assert.equal(started.state.turnOrder.length, 2);
    assert.deepEqual(started.state.turnOrder, ['red', 'yellow']);
    assert.ok(guest.lastOfType('MATCH_STARTED'));

    // 4) Guest tries to act out of turn -> rejected cleanly!
    mgr.handleMessage(guest.socket, {
      type: 'GAME_ACTION',
      requestId: 'bad-turn',
      expectedSequence: 0,
      action: { type: 'ROLL_DICE', actorColor: 'red' }, // Spoofed actorColor ignored!
    });
    const badBroadcast = guest.lastOfType('ACTION_BROADCAST');
    assert.equal(badBroadcast?.accepted, false);

    // 5) Host tries to spoof forcedValue: 6 -> server strips it and uses its own PRNG!
    mgr.handleMessage(host.socket, {
      type: 'GAME_ACTION',
      requestId: 'roll-1',
      expectedSequence: 0,
      action: { type: 'ROLL_DICE', actorColor: 'red', forcedValue: 6 },
    });
    const rollBroadcast = host.lastOfType('ACTION_BROADCAST');
    assert.ok(rollBroadcast?.accepted);
    assert.ok(guest.lastOfType('ACTION_BROADCAST')?.accepted);
    assert.equal(rollBroadcast!.state.sequence, 1);

    // 6) Guest disconnects and reconnects seamlessly with playerToken!
    mgr.handleDisconnect('s-guest');
    mgr.handleMessage(guestReconnect.socket, {
      type: 'JOIN_ROOM',
      requestId: 'rejoin-1',
      payload: { roomCode: code, name: 'Rohan', playerToken: guestToken },
    });
    const rejoined = guestReconnect.lastOfType('ROOM_JOINED');
    assert.ok(rejoined);
    assert.equal(rejoined.reconnected, true);
    assert.equal(rejoined.assignedColor, 'yellow');
    assert.equal(rejoined.state?.sequence, 1);
  } finally {
    mgr.dispose();
  }
});

test('RoomManager: host leaves lobby promotes guest; fillBots allows solo online test room', () => {
  const mgr = new LudoRoomManager();
  try {
    const host = makeMockSocket('h1');
    const guest = makeMockSocket('g1');

    mgr.handleMessage(host.socket, {
      type: 'CREATE_ROOM',
      requestId: 'c1',
      payload: {
        name: 'HostA',
        playerCount: 3,
        mode: 'quick',
        turnTimerSeconds: 0,
        fillBots: true,
        houseRules: { ...DEFAULT_HOUSE_RULES },
      },
    });
    const code = host.lastOfType('ROOM_JOINED')!.roomCode;

    mgr.handleMessage(guest.socket, {
      type: 'JOIN_ROOM',
      requestId: 'j1',
      payload: { roomCode: code, name: 'GuestB' },
    });

    // Host leaves lobby -> GuestB promoted to host automatically
    mgr.handleMessage(host.socket, { type: 'LEAVE_ROOM', requestId: 'l1' });
    const lobbyUpdate = guest.lastOfType('LOBBY_UPDATE');
    assert.equal(lobbyUpdate?.lobby.hostColor, 'green');
  } finally {
    mgr.dispose();
  }
});
