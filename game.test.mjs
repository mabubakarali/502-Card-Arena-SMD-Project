import test from 'node:test';
import assert from 'node:assert/strict';
import { SUITS, deck, newRound, playable, playCard, takeDraw, finishRound, scoreHand, drawCards, botMove } from './game.js';

const c = id => {
  const suit = id.slice(-1);
  return { id, suit, rank: id.slice(0, -1) };
};
function state(overrides = {}) {
  return {
    hands: [[], [], [], []], draw: [], discard: [c('5♠')], turn: 0,
    scores: [0, 0, 0, 0], active: [true, true, true, true], pending: null,
    chosenSuit: null, winner: null, phase: 'playing', note: '', ...overrides,
  };
}

test('standard deck has 52 distinct cards', () => {
  assert.equal(deck().length, 52);
  assert.equal(new Set(deck().map(card => card.id)).size, 52);
});

test('a round deals seven cards only to active players and starts neutrally', () => {
  const game = newRound([4, 100, 0, 501], 2, [true, false, true, false]);
  assert.deepEqual(game.hands.map(hand => hand.length), [7, 0, 7, 0]);
  assert.equal(game.draw.length + game.discard.length + game.hands.flat().length, 52);
  assert.equal(game.turn, 2);
  assert.ok(!['2', 'J', 'A'].includes(game.discard[0].rank));
  assert.notEqual(game.discard[0].id, '7♥');
  assert.deepEqual(game.active, [true, false, true, false]);
});

test('tables support the reference game size from two through six players', () => {
  for (const playerCount of [2, 3, 4, 5, 6]) {
    const game = newRound(Array(playerCount).fill(0));
    assert.equal(game.hands.length, playerCount);
    assert.ok(game.hands.every(hand => hand.length === 7));
    assert.equal(game.draw.length + game.discard.length + game.hands.flat().length, 52);
  }
});

test('normal turns match suit or rank; Jack and 7♥ are wild', () => {
  const top = c('5♠');
  assert.ok(playable(c('9♠'), top, '♠', null));
  assert.ok(playable(c('5♦'), top, '♠', null));
  assert.ok(playable(c('J♦'), top, '♠', null));
  assert.ok(playable(c('7♥'), top, '♠', null));
  assert.ok(!playable(c('9♦'), top, '♠', null));
});

test('each pending effect permits only its matching answer', () => {
  const top = c('5♠');
  assert.ok(playable(c('2♦'), top, '♠', { type: 'two', amount: 2 }));
  assert.ok(!playable(c('7♥'), top, '♠', { type: 'two', amount: 2 }));
  assert.ok(playable(c('A♣'), top, '♠', { type: 'ace', amount: 5 }));
  assert.ok(!playable(c('2♠'), top, '♠', { type: 'ace', amount: 5 }));
  assert.ok(playable(c('8♦'), top, '♠', { type: 'skip' }));
  assert.ok(!playable(c('7♥'), top, '♠', { type: 'skip' }));
  assert.ok(playable(c('J♦'), top, '♥', { type: 'jack' }));
  assert.ok(playable(c('7♥'), top, '♥', { type: 'jack' }));
  assert.ok(playable(c('9♥'), top, '♥', { type: 'jack' }));
  assert.ok(!playable(c('9♦'), top, '♥', { type: 'jack' }));
});

test('twos stack and accepting the penalty draws the whole total', () => {
  const game = state({
    hands: [[c('3♥')], [c('2♦'), c('6♣')], [c('4♣'), c('7♦')], [c('8♣')]],
    pending: { type: 'two', amount: 2 }, turn: 1, draw: [c('4♦'), c('5♦'), c('6♦'), c('7♣')],
  });
  const stacked = playCard(game, 1, 0);
  assert.deepEqual(stacked.pending, { type: 'two', amount: 4 });
  assert.equal(stacked.turn, 2);
  const paid = takeDraw(stacked, 2, stacked.pending.amount);
  assert.equal(paid.hands[2].length, 6);
  assert.equal(paid.pending, null);
  assert.equal(paid.turn, 3);
});

test('a normal draw takes one card and ends the turn even if that card could be played', () => {
  const game = state({ hands: [[c('5♠')], [c('4♥')], [], []], draw: [c('9♠')] });
  const afterDraw = takeDraw(game, 0, 1);
  assert.deepEqual(afterDraw.hands[0].map(card => card.id), ['5♠', '9♠']);
  assert.equal(afterDraw.turn, 1);
  assert.equal(afterDraw.pending, null);
});

test('Ace of Spades penalty stays at five when another Ace passes it', () => {
  const game = state({
    hands: [[c('4♣')], [c('A♦'), c('6♣')], [c('3♥')], [c('5♣')]],
    pending: { type: 'ace', amount: 5 }, turn: 1,
  });
  const passed = playCard(game, 1, 0);
  assert.deepEqual(passed.pending, { type: 'ace', amount: 5 });
  assert.equal(passed.turn, 2);
});

test('an 8 gives the next player a chance to answer; accepting skips without drawing', () => {
  const game = state({ hands: [[c('8♥'), c('6♣')], [c('9♣') , c('7♠')], [c('4♦')], [c('5♦')]] });
  const played = playCard(game, 0, 0);
  assert.equal(played.pending.type, 'skip');
  assert.equal(played.turn, 1); // the skipped player gets a chance to answer with an 8
  const accepted = takeDraw(played, 1, 1);
  assert.equal(accepted.hands[1].length, 2);
  assert.equal(accepted.turn, 2);
  assert.equal(accepted.pending, null);
});

test('an answering 8 passes the skip to the next player', () => {
  const game = state({
    hands: [[c('3♠')], [c('8♦'), c('9♣')], [c('8♣'), c('10♦')], [c('5♦')]],
    turn: 1, pending: { type: 'skip' },
  });
  const passed = playCard(game, 1, 0);
  assert.equal(passed.pending.type, 'skip');
  assert.equal(passed.turn, 2);
});

test('Jacks call a suit, another Jack can replace the call, and following cards set their own suit', () => {
  const game = state({ hands: [[c('J♦'), c('4♥')], [c('J♣'), c('5♦')], [c('6♦'), c('3♥')], [c('3♣')]] });
  const called = playCard(game, 0, 0, '♥');
  assert.equal(called.chosenSuit, '♥');
  assert.equal(called.pending.type, 'jack');
  assert.equal(playable(c('4♥'), called.discard.at(-1), called.chosenSuit, called.pending), true);
  assert.equal(playable(c('5♦'), called.discard.at(-1), called.chosenSuit, called.pending), false);
  const recalled = playCard(called, 1, 0, '♦');
  assert.equal(recalled.pending.type, 'jack');
  assert.equal(recalled.chosenSuit, '♦');
  const followed = playCard(recalled, 2, 0);
  assert.equal(followed.pending, null);
  assert.equal(followed.chosenSuit, '♦');
});

test('matching by rank changes the active suit to the played card suit', () => {
  const game = state({ hands: [[c('5♥'), c('4♣')]] });
  const played = playCard(game, 0, 0);
  assert.equal(played.chosenSuit, '♥');
});

test('7♥ ends the round immediately and its holder still scores other cards', () => {
  const game = state({
    hands: [[c('7♥'), c('4♣')], [c('2♦')], [c('5♠')], [c('A♠')]],
  });
  const ended = playCard(game, 0, 0);
  assert.equal(ended.phase, 'roundEnd');
  assert.equal(ended.winner, 0);
  assert.equal(ended.deltas[0], 5);
  assert.equal(ended.deltas[1], 30);
  assert.equal(ended.deltas[2], 5);
  assert.equal(ended.deltas[3], 100);
});

test('last 2 and last A♠ make the next active player draw before scoring', () => {
  const two = state({ hands: [[c('2♣')], [c('4♥')], [], []], draw: [c('5♦'), c('6♦')] });
  const twoEnd = playCard(two, 0, 0);
  assert.equal(twoEnd.phase, 'roundEnd');
  assert.equal(twoEnd.hands[1].length, 3);
  assert.equal(twoEnd.deltas[1], 15);

  const ace = state({ hands: [[c('A♠')], [c('4♥')], [], []], draw: [c('5♦'), c('6♦'), c('7♦'), c('8♦'), c('9♦')] });
  const aceEnd = playCard(ace, 0, 0);
  assert.equal(aceEnd.hands[1].length, 6);
  assert.equal(aceEnd.deltas[1], 55);
});

test('scoring values match the rules table', () => {
  assert.equal(scoreHand([c('7♥'), c('A♠')]), 200);
  assert.equal(scoreHand([c('2♠'), c('8♥'), c('J♦')]), 90);
  assert.equal(scoreHand([c('A♥'), c('A♦'), c('A♣')]), 60);
  assert.equal(scoreHand([c('10♣'), c('Q♠'), c('K♥')]), 30);
  assert.equal(scoreHand(['3♠', '4♥', '5♦', '6♣', '9♠', '7♣', '7♦'].map(c)), 35);
});

test('players at 502 are eliminated except the round winner; elimination carries into the next deal', () => {
  const game = state({
    scores: [480, 500, 0, 0],
    hands: [[c('10♣')], [c('2♦')], [], [c('3♠')]],
  });
  const ended = finishRound(game, 2);
  assert.deepEqual(ended.scores, [490, 530, 0, 5]);
  assert.deepEqual(ended.active, [true, false, true, true]);
  const next = newRound(ended.scores, ended.winner, ended.active);
  assert.deepEqual(next.hands.map(hand => hand.length), [7, 0, 7, 7]);
  assert.equal(next.turn, 2);
});

test('a round winner at or over 502 is protected from elimination for that round', () => {
  const game = state({
    scores: [480, 0, 490, 0],
    hands: [[c('2♠')], [c('3♣')], [c('7♥')], [c('5♦')]],
  });
  const ended = finishRound(game, 2);
  assert.equal(ended.scores[2], 590);
  assert.equal(ended.active[2], true);
  assert.equal(ended.active[0], false);
});

test('draw reshuffles discards except the top card without duplicating cards', () => {
  const result = drawCards([], [c('3♠'), c('4♥'), c('5♦')], 2);
  assert.equal(result.cards.length, 2);
  assert.equal(result.discard.length, 1);
  assert.equal(result.discard[0].id, '5♦');
  const allIds = [...result.draw, ...result.discard, ...result.cards].map(card => card.id);
  assert.equal(new Set(allIds).size, allIds.length);
});

test('computer turns keep producing legal states until a round ends', () => {
  for (const playerCount of [2, 3, 4, 5, 6]) {
    let game = newRound(Array(playerCount).fill(0));
    let turns = 0;
    while (game.phase === 'playing' && turns < 1500) {
      game = botMove(game);
      turns++;
    }
    assert.ok(turns < 1500, 'the round should not become stuck');
    assert.equal(game.phase, 'roundEnd');
    assert.equal(game.scores.length, playerCount);
  }
});
