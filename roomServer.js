import http from 'node:http';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { randomBytes, randomUUID } from 'node:crypto';
import { newRound, playable, playCard, takeDraw, botMove } from './game.js';

const rooms = new Map();
const ROOM_TTL_MS = 4 * 60 * 60 * 1000;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

function roomName(name) {
  const value = String(name || '').trim().slice(0, 18);
  if (!value) fail(400, 'Enter a name before continuing.');
  return value;
}

function makeCode() {
  let code;
  do {
    code = Array.from(randomBytes(6), byte => CODE_CHARS[byte % CODE_CHARS.length]).join('');
  } while (rooms.has(code));
  return code;
}

function safeRoom(room, playerId) {
  const seat = room.players.findIndex(player => player.id === playerId);
  const viewerGame = room.game && {
    ...room.game,
    hands: room.game.hands.map((hand, index) => index === seat ? hand : []),
    handCounts: room.game.hands.map(hand => hand.length),
    draw: Array(room.game.draw.length).fill(null),
  };
  return {
    code: room.code,
    status: room.status,
    host: room.hostId === playerId,
    players: room.players.map(({ name, connected, seatType }) => ({ name, connected, seatType })),
    seat,
    game: viewerGame,
    roundNo: room.roundNo,
    error: room.error || null,
  };
}

function requirePlayer(room, playerId) {
  const seat = room.players.findIndex(player => player.id === playerId && !player.removed);
  if (seat < 0) fail(401, 'This player session is no longer in the room. Rejoin with the room code.');
  const member = room.players[seat];
  member.connected = true;
  member.lastSeenAt = Date.now();
  if (member.seatType === 'bot') {
    member.seatType = 'human';
    if (room.game?.seatTypes) room.game.seatTypes[seat] = 'human';
  }
  return seat;
}

function expireInactiveMembers(room, currentPlayerId) {
  const cutoff = Date.now() - 15_000;
  for (let seat = 0; seat < room.players.length; seat++) {
    const member = room.players[seat];
    if (!member.removed && member.id !== currentPlayerId && member.connected && member.lastSeenAt < cutoff) {
      member.connected = false;
      member.seatType = 'bot';
      if (room.game?.seatTypes) room.game.seatTypes[seat] = 'bot';
      if (room.hostId === member.id) room.hostId = room.players.find(player => player.connected && !player.removed)?.id || '';
    }
  }
}

function runBotSeats(room) {
  if (!room.game || room.game.phase !== 'playing') return;
  let safety = 0;
  while (room.game.phase === 'playing' && safety < 30) {
    const seat = room.game.turn;
    const member = room.players[seat];
    if (member?.connected && member.seatType === 'human') break;
    room.game = botMove(room.game);
    safety++;
  }
  if (room.game.phase === 'roundEnd') room.status = 'roundEnd';
}

function expireRooms() {
  const cutoff = Date.now() - ROOM_TTL_MS;
  for (const [code, room] of rooms) if (room.updatedAt < cutoff) rooms.delete(code);
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16_384) fail(413, 'Request is too large.');
    chunks.push(chunk);
  }
  if (!size) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { fail(400, 'Request body must be valid JSON.'); }
}

function json(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET,POST,OPTIONS',
    'access-control-allow-headers': 'content-type',
    'cache-control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

export function createRoomServer() {
  return http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') return json(res, 204, {});
    try {
      expireRooms();
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname.split('/').filter(Boolean);
      const body = req.method === 'POST' ? await readJson(req) : {};
      if (req.method === 'GET' && url.pathname === '/health') return json(res, 200, { ok: true, service: '502-room-server' });

      if (req.method === 'POST' && url.pathname === '/rooms') {
        const code = makeCode();
        const hostId = randomUUID();
        const room = {
          code, hostId, status: 'waiting', roundNo: 0, game: null, updatedAt: Date.now(),
          players: [{ id: hostId, name: roomName(body.name), connected: true, seatType: 'human', lastSeenAt: Date.now(), removed: false }],
        };
        rooms.set(code, room);
        return json(res, 201, { playerId: hostId, room: safeRoom(room, hostId) });
      }

      if (path[0] !== 'rooms' || !path[1]) return json(res, 404, { error: 'Route not found.' });
      const code = path[1].toUpperCase();
      const room = rooms.get(code);
      if (!room) fail(404, 'Room not found. Check the code and try again.');
      room.updatedAt = Date.now();
      const requestedPlayer = String(body.playerId || url.searchParams.get('playerId') || '');
      expireInactiveMembers(room, requestedPlayer);

      if (req.method === 'POST' && path.length === 3 && path[2] === 'join') {
        if (room.status !== 'waiting') fail(409, 'This room has already started.');
        if (room.players.length >= 6) fail(409, 'This room already has six players.');
        const id = randomUUID();
        room.players.push({ id, name: roomName(body.name), connected: true, seatType: 'human', lastSeenAt: Date.now(), removed: false });
        return json(res, 201, { playerId: id, room: safeRoom(room, id) });
      }

      const playerId = requestedPlayer;
      const seat = requirePlayer(room, playerId);
      if (req.method === 'GET' && path.length === 2) {
        runBotSeats(room);
        return json(res, 200, safeRoom(room, playerId));
      }

      if (req.method === 'POST' && path.length === 3 && path[2] === 'start') {
        if (room.hostId !== playerId) fail(403, 'Only the host can start the game.');
        if (room.status !== 'waiting') fail(409, 'This room is not waiting to start.');
        if (room.players.filter(player => player.connected).length < 2) fail(409, 'At least two players are needed to start.');
        room.roundNo = 1;
        room.game = newRound(
          room.players.map(() => 0), 0,
          room.players.map(player => player.connected),
          room.players.map(player => player.name),
        );
        room.game.mode = 'room';
        room.game.seatTypes = room.players.map(player => player.seatType);
        room.status = 'playing';
        runBotSeats(room);
        return json(res, 200, safeRoom(room, playerId));
      }

      if (req.method === 'POST' && path.length === 3 && path[2] === 'action') {
        if (room.status !== 'playing' || !room.game || room.game.phase !== 'playing') fail(409, 'The game is not accepting moves.');
        if (room.game.turn !== seat) fail(409, 'It is not your turn yet.');
        if (body.cardId) {
          const index = room.game.hands[seat].findIndex(card => card.id === body.cardId);
          const card = room.game.hands[seat][index];
          const top = room.game.discard.at(-1);
          if (index < 0 || !playable(card, top, room.game.chosenSuit || top.suit, room.game.pending)) fail(400, 'That card cannot be played now.');
          if (card.rank === 'J' && !['♠', '♥', '♦', '♣'].includes(body.suitChoice)) fail(400, 'Choose a suit for the Jack.');
          room.game = playCard(room.game, seat, index, body.suitChoice || null);
        } else if (body.draw === true) {
          room.game = takeDraw(room.game, seat, room.game.pending?.amount || 1);
        } else {
          fail(400, 'Choose a card or draw.');
        }
        if (room.game.phase === 'roundEnd') room.status = 'roundEnd';
        else runBotSeats(room);
        return json(res, 200, safeRoom(room, playerId));
      }

      if (req.method === 'POST' && path.length === 3 && path[2] === 'next') {
        if (room.hostId !== playerId) fail(403, 'Only the host can start the next round.');
        if (room.status !== 'roundEnd' || !room.game) fail(409, 'The current round is still in progress.');
        if (room.game.champion !== null) {
          room.roundNo = 1;
          room.game = newRound(room.players.map(() => 0), 0, room.players.map(() => true), room.players.map(player => player.name));
        } else {
          room.roundNo++;
          room.game = newRound(room.game.scores, room.game.winner, room.game.active, room.players.map(player => player.name));
        }
        room.game.mode = 'room';
        room.game.seatTypes = room.players.map(player => player.seatType);
        room.status = 'playing';
        runBotSeats(room);
        return json(res, 200, safeRoom(room, playerId));
      }

      if (req.method === 'POST' && path.length === 3 && path[2] === 'leave') {
        const member = room.players[seat];
        member.connected = false;
        member.removed = true;
        if (room.status === 'waiting') room.players.splice(seat, 1);
        else {
          member.seatType = 'bot';
          member.name = `${member.name} · AI`;
          if (room.game) room.game.seatTypes[seat] = 'bot';
        }
        if (room.hostId === playerId) room.hostId = room.players.find(player => player.connected)?.id || '';
        if (!room.players.some(player => player.connected)) rooms.delete(code);
        else runBotSeats(room);
        return json(res, 200, { ok: true });
      }

      return json(res, 404, { error: 'Route not found.' });
    } catch (error) {
      return json(res, error.status || 500, { error: error.status ? error.message : 'The room server hit an unexpected error.' });
    }
  });
}

function localAddresses() {
  return Object.values(os.networkInterfaces()).flat().filter(x => x && x.family === 'IPv4' && !x.internal).map(x => x.address);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createRoomServer();
  const port = Number(process.env.PORT || process.env.ROOM_SERVER_PORT || 3210);
  server.listen(port, '0.0.0.0', () => {
    console.log(`502 rooms listening on port ${port}`);
    for (const address of localAddresses()) console.log(`  http://${address}:${port}`);
    console.log('Keep this process running while players use the room codes.');
  });
}
