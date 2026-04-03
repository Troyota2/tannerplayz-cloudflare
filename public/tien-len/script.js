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
    hand: [],
    passed: false // Whether the player has passed in the current set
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
    lastPlayerIndex: firstPlayer.id, // Tracks who made the last play
    currentPlay: null, // The last play on the table
    activePlayerCount: 4, // How many players haven't passed this set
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

function nextPlayer(game) { // Advances to the next active player clockwise
  do {
    game.currentPlayerIndex = (game.currentPlayerIndex + 1) % 4;
  }
  while (game.players[game.currentPlayerIndex].passed);
}

function checkGameWinner(game) { // Returns the player who has emptied their hand, or null
  return game.players.find(player => player.hand.length === 0) || null;
}

function getSetWinner(game) { // Returns the player who won the last set (last active player)
  const activePlayer = game.players.find(player => !player.passed);
  if (activePlayer) return activePlayer;
  // Fallback: if all players somehow passed, give it to the player who made the last play
  console.warn("Warning: all players passed — falling back to last player who played");
  return game.players[game.lastPlayerIndex] || game.players[0];
}

function resetSet(game, winner) { // Resets the set state and gives the winner the first play
  game.players.forEach(player => player.passed = false); // Reset passed status
  game.currentPlayerIndex = winner.id; // Set current player to set winner
  game.currentPlay = null; // Clear the table
  game.activePlayerCount = 4; // Reset active player count
}

function playTurn(game, cards) { // Handles a player's turn, returns false if the play is invalid
  const currentPlayer = game.players[game.currentPlayerIndex];
  // Handle passing
  if(cards === null) {
    currentPlayer.passed = true;
    game.activePlayerCount--;
    // If only one player left active, they win the set
    if(game.activePlayerCount === 1) {
      const setWinner = getSetWinner(game);
      resetSet(game, setWinner);
    } else {
      nextPlayer(game); // Move to next player
    }
    return true;
  }
  // Validate the play
  if(getPlayType(cards) === null) return false; // Invalid combination
  if(game.currentPlay !== null && !beats(cards, game.currentPlay)) return false; // Doesn't beat the current play
  // Play the cards
  const playedValues = cards.map(card => card.value);
  currentPlayer.hand = currentPlayer.hand.filter(card => !playedValues.includes(card.value));
  game.currentPlay = cards;
  game.lastPlayerIndex = currentPlayer.id; // Update last player who played
  // Check if the player has won the game
  const gameWinner = checkGameWinner(game);
  if(gameWinner) {
    game.gameOver = true;
    game.winner = gameWinner;
    return true;
  }
  nextPlayer(game); // Move to next player
  return true;
}

// --- TESTS ---
// Turn simulation tests
// const g = initializeGameState();
// const firstPlayer = g.players[g.currentPlayerIndex];

// console.log(`\n--- TURN TEST ---`);
// console.log(`${firstPlayer.name} goes first with hand:`, firstPlayer.hand.map(c => `${c.rank}${c.suit[0]}`).join(', '));

// // Turn 1: first player plays their lowest card
// const card1 = firstPlayer.hand[0];
// console.log(`${firstPlayer.name} plays: ${card1.rank} of ${card1.suit}`);
// playTurn(g, [card1]);
// console.log(`Now it's ${g.players[g.currentPlayerIndex].name}'s turn`);

// // Turn 2: next player passes
// console.log(`${g.players[g.currentPlayerIndex].name} passes`);
// playTurn(g, null);
// console.log(`Now it's ${g.players[g.currentPlayerIndex].name}'s turn`);

// // Turn 3: try an invalid play (lower card)
// const card2 = createCard('3', 'spades'); // lowest possible card, should fail
// const result = playTurn(g, [card2]);
// console.log(`Trying to play 3 of spades: ${result ? 'accepted' : 'rejected'}`); // should be rejected