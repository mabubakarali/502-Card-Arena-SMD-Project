import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoomServer } from './roomServer.js';

test('room server creates, joins, starts, hides private hands, and enforces turns', async () => {
  const server = createRoomServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = async (path, data) => {
    const response = await fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
    return { status: response.status, body: await response.json() };
  };
  try {
    assert.deepEqual(await (await fetch(`${base}/health`)).json(), { ok: true, service: '502-room-server' });
    const created = await post('/rooms', { name: 'Ari' });
    assert.equal(created.status, 201);
    const { code, seat } = created.body.room;
    const hostId = created.body.playerId;
    assert.equal(seat, 0);
    assert.equal(created.body.room.status, 'waiting');
    assert.equal((await post(`/rooms/${code}/start`, { playerId: hostId })).status, 409);

    const joined = await post(`/rooms/${code}/join`, { name: 'Sam' });
    assert.equal(joined.status, 201);
    assert.equal(joined.body.room.seat, 1);
    const started = await post(`/rooms/${code}/start`, { playerId: hostId });
    assert.equal(started.status, 200);
    assert.equal(started.body.status, 'playing');
    assert.deepEqual(started.body.game.hands.map(hand => hand.length), [7, 0]);
    assert.deepEqual(started.body.game.handCounts, [7, 7]);
    assert.deepEqual(started.body.game.players, ['Ari', 'Sam']);
    const guestView = await (await fetch(`${base}/rooms/${code}?playerId=${encodeURIComponent(joined.body.playerId)}`)).json();
    assert.deepEqual(guestView.game.hands.map(hand => hand.length), [0, 7]);

    const invalidCard = await post(`/rooms/${code}/action`, { playerId: hostId, cardId: 'not-in-hand' });
    assert.equal(invalidCard.status, 400);
    const outOfTurn = await post(`/rooms/${code}/action`, { playerId: joined.body.playerId, draw: true });
    assert.equal(outOfTurn.status, 409);
    const moved = await post(`/rooms/${code}/action`, { playerId: hostId, draw: true });
    assert.equal(moved.status, 200);
    assert.equal(moved.body.game.turn, 1);
    assert.equal(moved.body.game.hands[0].length, 8);
    assert.equal(moved.body.game.hands[1].length, 0);
    assert.deepEqual(moved.body.game.handCounts, [8, 7]);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('room server validates codes, player names, and host-only controls', async () => {
  const server = createRoomServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = async (path, data) => {
    const response = await fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
    return { status: response.status, body: await response.json() };
  };
  try {
    assert.equal((await post('/rooms', { name: '  ' })).status, 400);
    assert.equal((await post('/rooms/NOTREAL/join', { name: 'Sam' })).status, 404);
    const host = await post('/rooms', { name: 'Ari' });
    const guest = await post(`/rooms/${host.body.room.code}/join`, { name: 'Sam' });
    assert.equal((await post(`/rooms/${host.body.room.code}/start`, { playerId: guest.body.playerId })).status, 403);

    const full = await post('/rooms', { name: 'Host' });
    for (let seat = 1; seat < 6; seat++) assert.equal((await post(`/rooms/${full.body.room.code}/join`, { name: `Guest ${seat}` })).status, 201);
    assert.equal((await post(`/rooms/${full.body.room.code}/join`, { name: 'Extra' })).status, 409);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
