console.log("Javascript is loaded!");

const RANKS = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
const SUITS = ["spades", "clubs", "diamonds", "hearts"];

function createCard(rank, suit) { // Creates a card object with a rank, suit, and comparison value
  const rankIndex = RANKS.indexOf(rank);
  const suitIndex = SUITS.indexOf(suit);
  return {
    rank, 
    suit, 
    value: (rankIndex * 4) + suitIndex // Higher value = stronger card
  };
}

function createDeck() { // Returns a full 52-card deck, one card per rank/suit combination
  const deck = [];
  for(const rank of RANKS) {
    for(const suit of SUITS) {
      deck.push(createCard(rank, suit));
    }
  }
  return deck;
}

function shuffleDeck(deck) { // Returns a new shuffled copy of the deck using Fisher-Yates
  const newDeck = [...deck];
  for(let i = newDeck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1)); // Random index from 0 to i
    [newDeck[i], newDeck[j]] = [newDeck[j], newDeck[i]]; // Swap cards at i and j
  }
  return newDeck;
}

function createPlayer(id, name) { // Returns a player object with an id, name, and empty hand
  return {
    id,
    name,
    hand: []
  }
}

function createPlayers() { // Returns an array of 4 players with default names
  return [
    createPlayer(0, "Player 1"),
    createPlayer(1, "Player 2"),
    createPlayer(2, "Player 3"),
    createPlayer(3, "Player 4"),
  ];
}

function dealCards(players, deck) { // Shuffles the deck and deals 13 cards to each player
  const newDeck = shuffleDeck(deck);
  for(let i = 0; i < newDeck.length; i++) {
    players[i % 4].hand.push(newDeck[i]); // Round-robin distribution
  }
  players.forEach(player => player.hand = sortHand(player.hand)); // Sort each hand
  return players;
}

function sortHand(hand) { // Returns a new sorted hand from lowest to highest value
  return [...hand].sort((a, b) => a.value - b.value);
}

function findFirstPlayer(players) { // Returns the player who holds the 3 of spades
  return players.find(player =>
    player.hand.some(card => card.rank === '3' && card.suit === "spades")
  );
}

function initializeGameState() { // Returns the initial game state
  const players = dealCards(createPlayers(), createDeck());
  const firstPlayer = findFirstPlayer(players);
  return {
    players,
    currentPlayerIndex: firstPlayer.id, // Whose turn it is
    currentPlay: null, // The last play on the table
    passCount: 0, // How many players have passed in a row
    gameOver: false, // Whether the game has ended
    winner: null // The player who won the game, if any
  };
}

function isSingle(cards) { // Returns true if the play is a single card
  return cards.length === 1;
}

function isPair(cards) { // Returns true if the play is a pair of the same rank
  return cards.length === 2 && cards[0].rank === cards[1].rank;
}

function isTriple(cards) { // Returns true if the play is a triple of the same rank
  return cards.length === 3 && cards.every(c => c.rank === cards[0].rank);
}

function isSequence(cards) { // Returns true if the play is a sequence of 3 or more cards in consecutive rank
  if (cards.length < 3) return false;
  if (cards.some(c => c.rank === '2')) return false; // 2s not allowed
  const sorted = [...cards].sort((a, b) => a.value - b.value); // Sort cards by value
  for (let i = 1; i < sorted.length; i++) {
    const rankDiff = RANKS.indexOf(sorted[i].rank) - RANKS.indexOf(sorted[i-1].rank);
    if (rankDiff !== 1) return false; // False if gap or duplicate rank
  }
  return true;
}

function isFourOfAKind(cards) { // Returns true if the play is four cards of the same rank
  return cards.length === 4 && cards.every(c => c.rank === cards[0].rank);
}

function isThreeConsecutivePairs(cards) { // Returns true if the play is three consecutive pairs
  if (cards.length !== 6) return false;
  const sorted = [...cards].sort((a, b) => a.value - b.value);
  for (let i = 0; i < sorted.length; i += 2) { // Check that cards form 3 pairs
    if (sorted[i].rank !== sorted[i + 1].rank) return false;
  }
  const pairRanks = [sorted[0].rank, sorted[2].rank, sorted[4].rank];
  for (let i = 1; i < pairRanks.length; i++) { // Check that the three pair ranks are consecutive
    const rankDiff = RANKS.indexOf(pairRanks[i]) - RANKS.indexOf(pairRanks[i - 1]);
    if (rankDiff !== 1) return false;
  }
  return true;
}

function isBomb(cards) { // Returns true if the play is a bomb
  return isFourOfAKind(cards) || isThreeConsecutivePairs(cards);
}

function getPlayType(cards) { // Returns the type of play as a string, or null if it's invalid
  if (isSingle(cards)) return "single";
  if (isPair(cards)) return "pair";
  if (isTriple(cards)) return "triple";
  if (isSequence(cards)) return "sequence";
  if (isFourOfAKind(cards)) return "four-of-a-kind";
  if (isThreeConsecutivePairs(cards)) return "three-consecutive-pairs";
  return null; // Invalid play
}

function getTopCard(cards) { // Returns the highest value card in a play
  return cards.reduce((best, card) => card.value > best.value ? card : best);
}

function beats(newPlay, currentPlay) { // Returns true if newPlay beats currentPlay
  const newType = getPlayType(newPlay);
  const currentType = getPlayType(currentPlay);
  if(newType === null) return false; // Invalid play
  if(isBomb(newPlay) && !isBomb(currentPlay)) return true; // Bomb beats non-bomb
  if(isBomb(currentPlay) && !isBomb(newPlay)) return false; // Non-bomb can't beat bomb
  if(newType !== currentType) return false; // Different types can't beat each other
  return getTopCard(newPlay).value > getTopCard(currentPlay).value; // Same type, compare top cards
}

// --- TESTS ---
const game = initializeGameState();

console.log(`${game.players[game.currentPlayerIndex].name} goes first!`);
game.players.forEach(player => {
  console.log(player.name, player.hand.map(c => `${c.rank}${c.suit[0]}(${c.value})`).join(', '));
});
// Validation tests
console.log(getPlayType([createCard('5', 'spades')])); // "single"
console.log(getPlayType([createCard('5', 'spades'), createCard('5', 'hearts')])); // "pair"
console.log(getPlayType([createCard('5', 'spades'), createCard('6', 'hearts'), createCard('7', 'clubs')])); // "sequence"
console.log(getPlayType([createCard('5', 'spades'), createCard('5', 'hearts'), createCard('5', 'clubs'), createCard('5', 'diamonds')])); // "four-of-a-kind"
console.log(getPlayType([createCard('5', 'spades'), createCard('5', 'hearts'), createCard('6', 'clubs'), createCard('6', 'diamonds'), createCard('7', 'spades'), createCard('7', 'hearts')])); // "three-consecutive-pairs"
console.log(getPlayType([createCard('3', 'spades'), createCard('5', 'hearts')])); // null

const threeSpades = createCard('3', 'spades');
const threeHearts = createCard('3', 'hearts');
const fourSpades = createCard('4', 'spades');

console.log(beats([fourSpades], [threeSpades]));   // true  - higher single
console.log(beats([threeSpades], [fourSpades]));   // false - lower single
console.log(beats([threeSpades], [threeHearts]));  // false  - spades loses to hearts in same rank