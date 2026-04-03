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
  return players;
}

function sortHand(hand) { // Returns a new sorted hand from lowest to highest value
  return [...hand].sort((a, b) => a.value - b.value);
}

// --- TESTS ---
const deck = createDeck();
const players = dealCards(createPlayers(), deck);

console.log("Deck size:", deck.length); // Should be 52
players.forEach(player => {
  console.log(`${player.name} has ${player.hand.length} cards. First: ${player.hand[0].rank} of ${player.hand[0].suit}, Last: ${player.hand[12].rank} of ${player.hand[12].suit}`);
});
