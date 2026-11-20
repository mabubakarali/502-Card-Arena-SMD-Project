// Core rules for SuitSaga Arena's 502 game, kept separate from the React UI.
export const SUITS = ['♠', '♥', '♦', '♣'];
export const NAMES = ['You', 'Mira', 'Omar', 'Zara'];
export const SUIT_NAMES = { '♠': 'Spades', '♥': 'Hearts', '♦': 'Diamonds', '♣': 'Clubs' };
export const C = { bg: '#11151d', panel: '#1a202b', panel2: '#222a37', ink: '#f5f3ed', muted: '#9ba6b6', lime: '#c5f36b', red: '#ff737b', gold: '#ffc979', line: '#303a49' };
export const isRed = suit => suit === '♥' || suit === '♦';
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

export function points(card) {
  if ((card.rank === 'A' && card.suit === '♠') || (card.rank === '7' && card.suit === '♥')) return 100;
  if (['2', '8', 'J'].includes(card.rank)) return 30;
  if (card.rank === 'A') return 20;
  if (['10', 'Q', 'K'].includes(card.rank)) return 10;
  return 5;
}

export const scoreHand = hand => hand.reduce((total, card) => total + points(card), 0);

export function deck() {
  return SUITS.flatMap(suit => RANKS.map(rank => ({ rank, suit, id: `${rank}${suit}` })));
}

export function shuffle(cards) {
  const result = [...cards];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function playerName(game, index) {
  return game.players?.[index] || NAMES[index] || `Player ${index + 1}`;
}

export function newRound(scores, first = 0, active = Array(scores.length).fill(true), players = null) {
  const seatNames = players || (scores.length === NAMES.length
    ? [...NAMES]
    : Array.from({ length: scores.length }, (_, index) => index === 0 ? 'You' : `Bot ${index}`));
  const pile = shuffle(deck());
  const hands = Array.from({ length: scores.length }, () => []);
  for (let n = 0; n < 7; n++) {
    for (let player = 0; player < scores.length; player++) {
      if (active[player]) hands[player].push(pile.pop());
    }
  }
  let start = pile.pop();
  while (['2', 'J', 'A'].includes(start.rank) || start.id === '7♥') {
    pile.unshift(start);
    start = pile.pop();
  }
  return {
    hands, draw: pile, discard: [start], turn: first, scores: [...scores], active: [...active], players: seatNames,
    pending: null, chosenSuit: null, winner: null, phase: 'playing',
    note: `${seatNames[first]} starts. Match ${start.rank}${start.suit}.`,
  };
}

export function nextActive(game, from, steps = 1) {
  let player = from;
  for (let step = 0; step < steps; step++) {
    do { player = (player + 1) % game.active.length; } while (!game.active[player]);
  }
  return player;
}

export function playable(card, top, suit, pending) {
  if (pending?.type === 'two') return card.rank === '2';
  if (pending?.type === 'ace') return card.rank === 'A';
  if (pending?.type === 'skip') return card.rank === '8';
  if (pending?.type === 'jack') return card.rank === 'J' || card.id === '7♥' || card.suit === suit;
  return card.rank === 'J' || card.id === '7♥' || card.suit === suit || card.rank === top.rank;
}

export function finishRound(game, winner, hands = game.hands, extraNote = '') {
  const scores = [...game.scores];
  const deltas = hands.map((hand, player) => player === winner && hand.length === 0 ? 0 : scoreHand(hand));
  for (let player = 0; player < scores.length; player++) scores[player] += deltas[player];
  // A round winner cannot be eliminated in this round, even if their score reaches 502.
  const active = game.active.map((wasActive, player) => wasActive && (scores[player] < 502 || player === winner));
  const alive = active.filter(Boolean).length;
  let champion = null;
  if (alive <= 1) champion = active.findIndex(Boolean);
  if (alive === 0) champion = scores.reduce((best, score, player) => score < scores[best] ? player : best, 0);
  return {
    ...game, hands, scores, active, pending: null, winner, phase: 'roundEnd', champion,
    note: `${playerName(game, winner)} wins the round. ${extraNote}`.trim(), deltas,
  };
}

// Draw from the stock; when empty, reshuffle every discard except the current top card.
export function drawCards(drawPile, discardPile, count) {
  let draw = [...drawPile];
  let discard = [...discardPile];
  const cards = [];
  while (cards.length < count) {
    if (draw.length === 0) {
      const recyclable = discard.slice(0, -1);
      if (recyclable.length === 0) break;
      draw = shuffle(recyclable);
      discard = [discard[discard.length - 1]];
    }
    cards.push(draw.pop());
  }
  return { draw, discard, cards };
}

export function playCard(game, player, index, suitChoice = null) {
  const hands = game.hands.map(hand => [...hand]);
  const card = hands[player].splice(index, 1)[0];
  if (!card) throw new Error('The selected card is not in this hand.');
  const discard = [...game.discard, card];
  let next = nextActive(game, player);
  let pending = null;
  let chosenSuit = suitChoice;
  let note = `${playerName(game, player)} played ${card.rank}${card.suit}.`;

  if (game.pending?.type === 'two') {
    pending = { type: 'two', amount: game.pending.amount + 2 };
    note += ` Draw ${pending.amount} is pending.`;
  } else if (game.pending?.type === 'ace') {
    pending = { type: 'ace', amount: 5 };
    note += ' The five-card penalty stays at 5.';
  } else if (game.pending?.type === 'skip' && card.rank === '8') {
    pending = { type: 'skip' };
    note += ' The skip passes on.';
  } else if (game.pending?.type === 'jack' && card.rank === 'J') {
    pending = { type: 'jack' };
    note += ` ${SUIT_NAMES[suitChoice]} is called.`;
  } else if (game.pending?.type === 'jack') {
    pending = null;
  } else if (card.rank === '2') {
    pending = { type: 'two', amount: 2 };
    note += ' Next player owes 2.';
  } else if (card.id === 'A♠') {
    pending = { type: 'ace', amount: 5 };
    note += ' Next player owes 5.';
  } else if (card.rank === '8') {
    pending = { type: 'skip' };
    note += ' Next player may answer with an 8 or lose their turn.';
  } else if (card.rank === 'J') {
    pending = { type: 'jack' };
    note += ` ${SUIT_NAMES[suitChoice]} is called.`;
  }

  // If a final 2 or A♠ ends the round, the next active player draws before scoring.
  let draw = [...game.draw];
  let finalDiscard = discard;
  if (hands[player].length === 0) {
    if (pending?.amount) {
      const drawResult = drawCards(draw, finalDiscard, pending.amount);
      draw = drawResult.draw;
      finalDiscard = drawResult.discard;
      hands[next].push(...drawResult.cards);
      note += ` ${playerName(game, next)} draws ${drawResult.cards.length} before scoring.`;
    }
    return finishRound({ ...game, hands, discard: finalDiscard, draw, turn: next, chosenSuit }, player, hands, note);
  }

  // 7♥ ends a round even when it is not the last card in the player's hand.
  if (card.id === '7♥') return finishRound({ ...game, hands, discard, turn: next, chosenSuit }, player, hands, note);

  if (card.rank !== 'J') chosenSuit = card.suit;
  // The player under an 8 penalty gets a chance to answer with an 8. If they
  // accept the skip, takeDraw advances past them without taking a card.
  return { ...game, hands, discard, draw, turn: next, pending, chosenSuit, note, phase: 'playing' };
}

export function takeDraw(game, player, count = 1) {
  const actualCount = game.pending?.type === 'skip' ? 0 : count;
  const result = drawCards(game.draw, game.discard, actualCount);
  const hands = game.hands.map(hand => [...hand]);
  hands[player].push(...result.cards);
  const next = nextActive(game, player);
  const note = game.pending?.type === 'skip'
    ? `${playerName(game, player)} cannot answer the 8 and loses their turn without drawing.`
    : `${playerName(game, player)} drew ${result.cards.length} card${result.cards.length === 1 ? '' : 's'}.`;
  return { ...game, hands, draw: result.draw, discard: result.discard, turn: next, pending: null, note, phase: 'playing' };
}

export function botMove(game) {
  const player = game.turn;
  const hand = game.hands[player];
  const top = game.discard[game.discard.length - 1];
  const choices = hand.map((card, index) => ({ card, index }))
    .filter(({ card }) => playable(card, top, game.chosenSuit || top.suit, game.pending));
  if (choices.length) {
    choices.sort((a, b) => Number(['2', '8', 'J', 'A'].includes(b.card.rank)) - Number(['2', '8', 'J', 'A'].includes(a.card.rank)));
    const choice = choices[0];
    const suitChoice = choice.card.rank === 'J'
      ? SUITS.reduce((best, suit) => hand.filter(card => card.suit === suit).length > hand.filter(card => card.suit === best).length ? suit : best, SUITS[0])
      : null;
    return playCard(game, player, choice.index, suitChoice);
  }
  return takeDraw(game, player, game.pending?.amount || 1);
}
