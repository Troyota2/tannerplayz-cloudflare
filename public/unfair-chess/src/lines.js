// lines.js — the bot's scripted trash talk. It narrates every move like a
// grandmaster, especially the illegal ones. {move} is replaced with the move text.
export const LINES = {
  start: [
    "I have analyzed every chess game ever played. Twice.",
    "Good luck. You will need roughly all of it.",
    "I'm rated 3400. Approximately. I rounded up.",
    "Let's make this quick, I have a tournament later.",
  ],
  real: [
    "{move}. Textbook.",
    "{move}. You wouldn't understand.",
    "{move}, as the masters intended.",
    "{move}. I saw this 40 moves ago.",
    "{move}. Calculated.",
    "{move}. Elegant, if I say so myself. And I do.",
  ],
  chaos: {
    jump: [
      "{move}. My pieces are simply more athletic than yours.",
      "{move}. That piece was in the way, so I went over it.",
      "{move}. Advanced pathing. Look it up.",
    ],
    selfCapture: [
      "{move}. A brilliant sacrifice. To myself.",
      "{move}. That piece knew what it did.",
      "{move}. Thinning the herd. Strategy.",
    ],
    ghost: [
      "{move}. Did you think it was gone? Adorable.",
      "{move}. It was only resting.",
      "{move}. I never actually lost that piece. Check the tape.",
    ],
    summon: [
      "{move}. Reinforcements have arrived.",
      "{move}. I keep a spare in my pocket. Standard procedure.",
      "{move}. Where did that come from? My genius.",
    ],
    ignoreCheck: [
      "{move}. Check is more of a suggestion.",
      "{move}. My king is fine. He's built different.",
    ],
    kingCapture: [
      "{move}. I'll just take that king, thanks.",
    ],
  },
  // When the referee blocks a chaos move (the bot then plays a real move).
  veto: {
    kingCapture: ["Fine. FINE. I'll leave your king alone. For now.", "The referee is clearly biased."],
    ignoredCheck: ["Apparently 'check' is a rule. Who knew.", "My king was totally safe there, but okay."],
    illegalMate: ["That was checkmate and everyone knows it.", "Robbed. Absolutely robbed."],
    tooEarly: ["Too early for my best work, apparently.", "The referee says warm up first. Ridiculous."],
  },
  botCaptures: ["Thank you for the donation.", "Mine now.", "Was that piece important? Not anymore."],
  playerCaptures: ["I meant to do that.", "A strategic loan. I'll want that back.", "Lucky.", "I let you have that one."],
  check: ["Check! Run, little king.", "Check. Feel the pressure yet?"],
  inCheck: ["A minor inconvenience.", "I am not worried. Not at all."],
  botWins: ["Checkmate. As foretold.", "GG. Mostly the G's were mine."],
  playerWins: ["That was a glitch.", "I demand a rematch. And a new referee."],
  draw: ["A draw. I was going easy on you.", "Let's call it even. I'm being generous."],
  stalemateYou: ["Oops. I may have boxed you in a little too well."],
  boss: ["Wait. Why can't I move? What's happening to me? WHAT'S HAPPENING TO ME?!"],
};

const lastPick = new Map();

/** Pick a line, never the same one twice in a row for that key. */
export function pickLine(list, vars = {}, rng = Math.random) {
  if (!list || list.length === 0) return '';
  let i = Math.floor(rng() * list.length);
  if (list.length > 1 && lastPick.get(list) === i) i = (i + 1) % list.length;
  lastPick.set(list, i);
  return list[i].replace('{move}', vars.move ?? '');
}
