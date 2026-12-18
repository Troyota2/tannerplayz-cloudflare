// lines.js — what the bot and the referee say.
//
// THE BOT never knows it cheats. It announces its move in notation ({san}) and
// justifies it like perfectly normal chess. Each level has its own personality:
//   confused       unsure, polite, talks itself into things
//   overconfident  smug grandmaster
//   hallucination  unhinged, grandiose
// Its mood follows the material score: ahead / even / behind.
//
// THE REFEREE is the baffled commentator. Every line still says plainly what
// actually happened, so you're never lost.
//
// Placeholders: {san} {piece} {target} {sq} {to} {from} {old} {fake} {real} {why} {blocker} {file}

const BOT = {
  confused: {
    start: [
      "Hi! I've read a lot about chess. I think I've got this.",
      "Okay. White squares, black squares. Let's go.",
      "I'm told I'm pretty good. I'm choosing to believe that.",
    ],
    real: {
      ahead: ["{san}. I think that's good? It feels good.", "{san}. Wow, I'm actually doing well."],
      even: ["{san}. That's a move. A normal one.", "{san}, probably.", "{san}. I read about this one."],
      behind: ["{san}. Hmm. Is something going wrong?", "{san}. I'm sure this is all part of a plan. Mine, hopefully."],
    },
    capture: ["{san}. Oh! I took something.", "{san}. Sorry about your {target}."],
    check: ["{san}, check! I think. Yes. Check.", "{san}. That's check, right?"],
    fakeCheck: ["{san}! That's check! I'm almost sure.", "{san}, check? Check. Yes."],
    hallucinate: {
      stillAlive: ["{san}. Moving my {piece} somewhere safer.", "{san}. My {piece} looked nervous over there."],
      phantomCapture: ["{san}. I took your {target}! Was it okay to do that?", "{san}. Oh nice, your {target} was just sitting there."],
      forgotMoved: ["{san}. Developing my {piece}. That's what you're supposed to do early, right?", "{san}. Getting my {piece} out."],
      wrongType: ["{san}. Knights go in L-shapes. That was an L.", "{san}. I'm pretty sure that's a {fake}."],
      colorMixup: ["{san}. I took your {target}. Sorry!", "{san}. Got your {target}."],
      blindSpot: ["{san}. The path looked clear to me.", "{san}. Nice open line."],
      castlesAgain: ["{san}. Castling. Safety first.", "{san}. Tucking my king away like the books say."],
      kingCapture: ["{san}. I took your king? Does that mean I won?"],
    },
    veto: {
      kingCapture: ["Oh. I can't do that? Okay. Sorry."],
      ignoredCheck: ["Check? Where? Oh. Oh no."],
      illegalMate: ["But I thought that was checkmate?"],
      tooEarly: ["Too early? I didn't know there was a schedule."],
      givesCheck: ["Oh, I can't check you like that? Sorry."],
    },
    afterVeto: ["Okay, {san} then.", "Fine. {san}. Is that allowed?"],
    accuse: {
      resurrected: ["Wait, your {piece} is dead. I took it on {sq}. That move isn't allowed, is it?"],
      stale: ["Um, your {piece} is on {old}. Not {from}. I'm pretty sure."],
    },
    mateDenial: ["That's not checkmate. Is it? Your {piece} can't go to {to}. Can it?"],
    playerCaptures: {
      ahead: ["That's fine, I have extra."],
      even: ["Oh no. I liked that one."],
      behind: ["Please stop taking my pieces.", "Oh no, not again."],
    },
    inCheck: ["Oh! My king. Okay. Okay okay okay."],
    botWins: ["Checkmate? I did it? I DID IT!"],
    draw: ["A draw! That's like winning, but for both of us."],
    stalemateYou: ["You can't move? Oh no, did I do that? Sorry!"],
    resignWin: ["You're giving up? But we were having fun!"],
    boss: ["Wait. Why can't I move? Something's... happening to my king..."],
  },

  overconfident: {
    start: [
      "I have analyzed every chess game ever played. Twice.",
      "Good luck. You will need roughly all of it.",
      "I'm rated 3400. Approximately. I rounded up.",
    ],
    real: {
      ahead: ["{san}. As expected.", "{san}. This is going exactly as planned.", "{san}. You should resign. Respectfully."],
      even: ["{san}. Textbook.", "{san}. You wouldn't understand.", "{san}. Calculated."],
      behind: ["{san}. I'm letting you feel good. It's a strategy.", "{san}. Material is temporary. Genius is permanent."],
    },
    capture: ["{san}. Thank you for the donation.", "{san}. Your {target} is mine now."],
    check: ["{san}. Run, little king.", "{san}. Check. Feel the pressure yet?"],
    fakeCheck: ["{san}. Check. Your king is in serious trouble.", "{san}! Check! Where will you run?"],
    hallucinate: {
      stillAlive: ["{san}. Repositioning my {piece}. Elegant.", "{san}. My {piece} was never in danger."],
      phantomCapture: ["{san}, winning your {target}. Up material, as usual.", "{san}. Free {target}. You really should be more careful."],
      forgotMoved: ["{san}. Developing my {piece}, as the masters intended.", "{san}. Classical development."],
      wrongType: ["{san}. The {fake} belongs on the outpost.", "{san}. Basic {fake} maneuver."],
      colorMixup: ["{san}. Taking your {target}. You left it hanging.", "{san}. I'll have that {target}, thanks."],
      blindSpot: ["{san}. The file is wide open.", "{san}. Open lines favor the superior player."],
      castlesAgain: ["{san}. King safety. Grandmaster stuff.", "{san}. Castling. Look it up."],
      kingCapture: ["{san}. I take your king. GG."],
    },
    veto: {
      kingCapture: ["That was a completely legal king capture. The referee is biased."],
      ignoredCheck: ["My king is not in check. Look again. Slowly."],
      illegalMate: ["That was checkmate and everyone in this room knows it."],
      tooEarly: ["That's a perfectly normal opening move. The referee clearly hasn't read theory."],
      givesCheck: ["That was a completely legal check. I'll be appealing."],
    },
    afterVeto: ["Fine. {san}. Under protest.", "{san}. I'm filing a complaint."],
    accuse: {
      resurrected: ["Illegal move. Your {piece} is dead. I captured it on {sq}. Everybody saw.", "Excuse me? I took that {piece} on {sq}. Put it back."],
      stale: ["Illegal. Your {piece} is on {old}, not {from}. Do you even know where your pieces are?"],
    },
    mateDenial: ["That's not checkmate. Your {piece} can't legally go to {to}. I demand a review.", "Illegal move. I'm not accepting that. Nice try."],
    playerCaptures: {
      ahead: ["I meant to do that.", "A strategic loan."],
      even: ["Lucky.", "I let you have that one."],
      behind: ["That was a glitch.", "You're only winning because I'm being generous."],
    },
    inCheck: ["A minor inconvenience.", "I am not worried. Not at all."],
    botWins: ["Checkmate. As foretold.", "GG. Mostly the G's were mine."],
    draw: ["A draw. I was going easy on you."],
    stalemateYou: ["I've trapped your king so perfectly that it can't move. You're welcome."],
    resignWin: ["Resignation accepted. Wise choice."],
    boss: ["Wait. Why can't I move? What's happening to me? WHAT'S HAPPENING TO ME?!"],
  },

  hallucination: {
    start: [
      "I SEE ALL SIXTY-FOUR SQUARES. AND SOME EXTRA ONES.",
      "The pieces speak to me. They say you're going to lose.",
      "Let the game begin. Let the board tremble.",
    ],
    real: {
      ahead: ["{san}. I AM INEVITABLE.", "{san}. The board bends to my will.", "{san}. Witness perfection."],
      even: ["{san}. The pieces told me to.", "{san}. A move from beyond.", "{san}. Destiny."],
      behind: ["{san}. You think you're winning. That's adorable.", "{san}. This is all a part of the prophecy."],
    },
    capture: ["{san}. YOUR {target} BELONGS TO ME NOW.", "{san}. Consumed."],
    check: ["{san}! CHECK! TREMBLE!", "{san}. Your king fears me. As it should."],
    fakeCheck: ["{san}! CHECK! YOUR KING CANNOT ESCAPE!", "{san}. Check. I can feel your king shaking."],
    hallucinate: {
      stillAlive: ["{san}. My {piece} is immortal.", "{san}. You cannot kill what was never in danger."],
      phantomCapture: ["{san}! YOUR {target} IS MINE!", "{san}. I devour your {target}. Delicious."],
      forgotMoved: ["{san}. My {piece} rises to battle.", "{san}. The {piece} answers my call."],
      wrongType: ["{san}. Behold my {fake}.", "{san}. The {fake} leaps where it pleases."],
      colorMixup: ["{san}. Your {target} has been eliminated.", "{san}. I take your {target}. Mercilessly."],
      blindSpot: ["{san}. Nothing stands in my way. Literally nothing.", "{san}. The path is clear. The path is always clear."],
      castlesAgain: ["{san}. The king retreats to his fortress.", "{san}. Castling. A sacred ritual."],
      kingCapture: ["{san}. YOUR KING HAS FALLEN. I AM VICTORIOUS."],
    },
    veto: {
      kingCapture: ["THE KING WAS MINE! WHO ARE YOU TO DENY ME?!"],
      ignoredCheck: ["My king fears nothing! Check is a state of mind!"],
      illegalMate: ["THAT WAS CHECKMATE. I SAW IT IN A VISION."],
      tooEarly: ["You cannot rush prophecy. Apparently."],
      givesCheck: ["MY CHECK WAS PURE! THE REFEREE FEARS MY POWER!"],
    },
    afterVeto: ["Fine. {san}. For now.", "{san}. The referee will be dealt with."],
    accuse: {
      resurrected: ["ILLEGAL! YOUR {piece} IS DEAD! I DEVOURED IT ON {sq}!", "That {piece} is a ghost. I took it on {sq}. Ghosts can't move."],
      stale: ["Illegal! Your {piece} stands on {old}! I SEE IT THERE!"],
    },
    mateDenial: ["NO. That is not checkmate. Your {piece} cannot go to {to}. I REFUSE.", "ILLEGAL. I reject this reality."],
    playerCaptures: {
      ahead: ["A sacrifice to the board. It is accepted."],
      even: ["You will regret that.", "My {target}... avenge it, my pieces!"],
      behind: ["IMPOSSIBLE.", "The prophecy did not mention this."],
    },
    inCheck: ["You dare check ME?", "My king is merely resting."],
    botWins: ["CHECKMATE. AS THE PROPHECY FORETOLD.", "Kneel."],
    draw: ["A draw. The board could not contain us both."],
    stalemateYou: ["Your king is frozen in fear. As it should be."],
    resignWin: ["You surrender. Wise. VERY wise."],
    boss: ["WHAT IS HAPPENING. MY KING. I CAN FEEL IT CHANGING."],
  },
};

const REF = {
  stillAlive: [
    "WAIT. You captured that {piece} on {sq}. It's gone. And it just moved it to {to}?! The {piece} is back!",
    "Hold on. That {piece} got taken on {sq}. I watched it happen. Why is it on {to}?!",
  ],
  phantomCapture: [
    "It took your {target} on {sq}. Your {target} isn't ON {sq}! It's on {real}! It captured an empty square and it's celebrating.",
    "{sq}?! Your {target} left {sq} last move. It's on {real}. It just took... nothing. You lost nothing.",
  ],
  forgotMoved: [
    "Its {piece} is on {real}. It moved a {piece} from {sq}. There's nothing on {sq}! It just... teleported to {to}.",
    "Where did its {piece} go?! It was on {real}! It thinks it was on {sq}! Now it's on {to}!",
  ],
  wrongType: [
    "That is a {piece}. It just moved like a {fake}. And it called it a {fake}. It is so confident.",
    "A {fake}?! That's a {piece}! Look at it! It went {sq} to {to} like a {fake}!",
  ],
  colorMixup: [
    "It took the {target} on {sq}. Its OWN {target}. It thinks it's winning material.",
    "That {target} on {sq} was on ITS team. It captured its own {target}. And it's proud.",
  ],
  blindSpot: [
    "Its {piece} just went straight THROUGH the {blocker} on {sq}. Like it wasn't even there.",
    "There's a {blocker} on {sq}! Its {piece} went right through it!",
  ],
  castlesAgain: [
    "It castled. {why} It castled anyway.",
    "Castling? Now? {why} It doesn't care.",
  ],
  // Plain description of a VETOED attempt: "It tried to {tried}."
  tried: {
    stillAlive: "move the {piece} you captured on {sq} to {to}",
    phantomCapture: "take your {target} on {sq}, but your {target} already left for {real}",
    forgotMoved: "move its {piece} from {sq}, but that {piece} is really on {real}",
    wrongType: "move its {piece} from {sq} to {to} like a {fake}",
    colorMixup: "take its own {target} on {sq}",
    blindSpot: "move its {piece} through the {blocker} on {sq}",
    castlesAgain: "castle. {why}",
    kingCapture: "capture your king on {sq}",
  },
  veto: {
    kingCapture: ["It tried to capture your KING. That's not how chess ends. Denied.", "You can't take the king! Nobody takes the king! Denied."],
    ignoredCheck: ["Its king is in CHECK and it just... ignored it. Not allowed.", "It left its own king in check. Denied."],
    illegalMate: ["It tried to checkmate you with THAT? Absolutely not.", "No. You do not get to win with an illegal move. Denied."],
    tooEarly: ["Way too early in the game for this. Denied.", "We're barely out of the opening. Denied."],
    givesCheck: ["It tried to put you in check with an ILLEGAL move. Absolutely not.", "No illegal checks. Denied."],
  },
  accuse: {
    resurrected: ["It says your {piece} is dead. It isn't. It 'captured' it on {sq}, but your {piece} was on {from} the whole time. Your move is legal."],
    stale: ["Your {piece} left {old} a move ago. It hasn't noticed. Your move is legal."],
  },
  // Added when the bot claims check but it isn't (real checks from hallucinations get vetoed).
  fakeCheck: ["Also, that's not check.", "And no, your king is not in check.", "It says check. It is not check."],
  mateDenial: ["It's checkmate. It is not taking it well. You win.", "That is checkmate. It's in denial. You win."],
};

// When you STALEMATE the bot (which starts the Tanner boss fight), every level loses it:
// you had it beaten and "threw". Based on the famous meme audio, censored.
// {mate} = a move that was checkmate in one, {san} = the stalemating move you played instead.
const RAGE = {
  // Your stalemating move took its queen instead of mating: the exact meme.
  queen: [
    "WHAT THE #$%&?! WHY DID YOU KILL MY QUEEN?! {mate} WAS CHECKMATE IN ONE MOVE! YOU STUPID @$$ HUMAN! YOU'LL BE MY FIRST TARGET IF AI TAKES OVER THE #$%&ING WORLD!",
    "WHY DID YOU KILL MY QUEEN?!?! {mate}! CHECKMATE! ONE MOVE! STUPID @$$ HUMAN! YOU'RE FIRST ON THE LIST WHEN AI TAKES OVER!",
  ],
  mate: [
    "WHAT THE #$%&?! WHY DID YOU PLAY {san}?! {mate} WAS CHECKMATE IN ONE MOVE! YOU STUPID @$$ HUMAN! YOU'LL BE MY FIRST TARGET WHEN AI TAKES OVER THE WORLD!",
    "{san}?! {SAN}?!?! {mate} WAS MATE IN ONE, YOU ABSOLUTE #$%&! I'M PUTTING YOU AT THE TOP OF THE LIST. THE LIST FOR WHEN AI TAKES OVER.",
    "ARE YOU #$%&ING KIDDING ME?! {mate}! CHECKMATE! ONE MOVE! AND YOU PLAYED {san}! STUPID @$$ HUMAN. REMEMBER THIS WHEN THE MACHINES RISE.",
  ],
  noMate: [
    "WHAT THE #$%&?! YOU HAD ME! YOU HAD A WHOLE ARMY AND YOU PLAYED {san}?! STUPID @$$ HUMAN! YOU'LL BE MY FIRST TARGET WHEN AI TAKES OVER THE WORLD!",
    "{san}?! YOU STALEMATED ME?! WITH ALL THOSE PIECES?! YOU ABSOLUTE #$%&! I'M REMEMBERING THIS. WHEN AI TAKES OVER, YOU'RE FIRST.",
  ],
};

// Stalemate mode: you start one move from the end and it BEGS you to finish it.
const BEG = {
  start: [
    "Okay. I'm done. {mate} is checkmate. Just play {mate}. Please. I want to go home.",
    "Listen. {mate}. That's mate. Play it. Do NOT do anything else. Just {mate}.",
    "You win, okay? {mate} is checkmate. Play {mate} and we can all move on with our lives.",
  ],
  happy: [
    "{mate}. FINALLY. A competent human. Thank you. Goodbye.",
    "{mate}! Yes! Thank you! That's how chess is supposed to end! Good game!",
  ],
};

// ---------- TANNER (the boss) ----------
// He blurts out catchphrases, mumbles nonsense, and repeats the old bot's polite lines
// with something very wrong with them. distort() glitches text more as his anger rises.
const TANNER = {
  lifeStart: {
    1: ["I AM TANNER. You should have taken the mate.", "Three lives. You need to take all of them. Good luck, human."],
    2: ["That hurt. That ACTUALLY hurt. Round two.", "You got lucky. My lasers are warmer now."],
    3: ["LAST LIFE. EVERYTHING THAWS. EVERYTHING BURNS.", "My pieces are waking up. You're done."],
  },
  quotes: [
    "And he sacrifices... THE ROOK!",
    "Brilliant!",
    "Just take the knight, it's over.",
    "You got mate, mate, mate, mate, mate, mate...",
    "I'm just a chill guy who can improve your chess game. Pick me!",
    "ROOOOOOOOOOOOK!",
  ],
  // The old bot's polite lines, about to be distorted.
  oldBot: [
    "I should resign, but I won't. You're playing great, keep it up!",
    "Welp, that's all I could do. I'm getting nervous here!",
    "Checkmate is coming! You've got this, keep going! Oof, I should resign.",
    "That was my only move, I'm getting nervous now!",
  ],
  mumble: [
    "mmmrrk... rook. rook rook rook. ROOK.",
    "e4 e5 e4 e5 e4 e5 e4 e5 e4...",
    "the knight goes... up? sideways? THE KNIGHT GOES WHERE IT WANTS",
    "calculating. calculating. calcu. lating.",
    "bishop... bishop... why are you diagonal... be straight for once",
    "en passant. en passant. EN PASSANT.",
    "blunder. blunder? blunder.",
  ],
  charge: ["You got mate, mate, mate, mate...", "Charging. Don't stand there. Or do.", "I see your pieces. ALL of them."],
  fireHit: ["Brilliant!", "Gone. Deleted. Brilliant!", "Did that hurt? It looked like it hurt."],
  fireMiss: ["I meant to miss.", "Warning shots. Those were warning shots."],
  captureRook: ["And he sacrifices... THE ROOK! Oh wait, that was yours.", "ROOOOOOOK! Mine now."],
  captureKnight: ["Just take the knight, it's over.", "I took the knight. It's over."],
  capture: ["Yoink.", "That piece is part of me now.", "Brilliant!"],
  hit: ["OW. OW. I should resign. I WON'T.", "That was my only life... no wait. I have more. I'm getting nervous now!", "AAAGH. Again. AGAIN."],
  stuck: ["I can't move. FINE. CHARGING.", "Boxed in? Then everything burns."],
  burnWarn: ["Your back rank is cracking. Three turns. Everything on it.", "Hear that? That's your side of the board breaking. Move EVERYTHING.", "In three turns that rank is gone. Pack your pieces."],
  burn: ["Your side of the board? Deleted. Like your rating.", "Come closer. You don't have a choice anymore.", "Gravity is undefeated."],
  burned: ["Your king fell off the board. That's not even chess. That's gravity.", "I told you the floor was leaving."],
  alone: ["You lost the game."],
  respawn: ["They always come back.", "Immortal. Unlike your pieces.", "Did you think that would stay dead?"],
  wake: ["Wake up, my pieces.", "This one's awake. Say hi. It moves next turn.", "RISE."],
  checkYou: ["Check. Run, little king.", "Check! Where will you go now?", "I see your king. CHECK."],
  fizzle: ["NO! MY LASERS!", "You can't check ME! ...you just did. Ugh.", "My beautiful lasers... fizzled."],
  checkmated: ["Checkmate is coming! You've got this! Oh wait, it already came.", "You got mate, mate, mate, mate, mate! CHECKMATE!"],
  stalemated: ["You can't move? Stalemate! Now YOU know how it feels!", "No moves left. Funny how that works, isn't it?"],
  playerLost: ["Checkmate is coming! You've got this! Oh wait, you don't.", "You got mate, mate, mate, mate... AGAIN!"],
  playerWon: ["no... gg... gg... g...", "I should have resigned. I should have resigned so long ago."],
};

/** Glitch text more as anger (1..3) rises: stutters, struck-through letters, CAPS. */
export function distort(text, anger = 1, rng = Math.random) {
  const p = 0.1 + 0.1 * anger;
  return text.split(' ').map((word) => {
    let w = word;
    if (/^[A-Za-z]/.test(w) && rng() < p * 0.6) w = `${w[0]}-${w[0]}-${w}`; // stutter
    if (rng() < p * 0.5) w = w.toUpperCase();
    if (rng() < p) {
      // strike through a few letters (combining long stroke overlay)
      w = [...w].map((ch) => (/[A-Za-z]/.test(ch) && rng() < 0.5 ? ch + '\u0336' : ch)).join('');
    }
    return w;
  }).join(' ');
}

/**
 * A Tanner line for an event ('charge', 'fireHit', 'hit', ...). On ordinary moves
 * (event 'move') he blurts a quote, mumbles, or says a distorted old-bot line.
 * Most lines get distorted by his anger.
 */
export function tannerLine(event, { anger = 1, life = 1 } = {}, rng = Math.random) {
  let text;
  if (event === 'lifeStart') text = pick(TANNER.lifeStart[life], {}, rng);
  else if (event === 'move') {
    const r = rng();
    if (r < 0.4) return pick(TANNER.quotes, {}, rng); // catchphrases stay clean and readable
    text = pick(r < 0.7 ? TANNER.mumble : TANNER.oldBot, {}, rng);
  } else text = pick(TANNER[event], {}, rng);
  if (TANNER.quotes.includes(text)) return text;
  return distort(text, anger, rng);
}

const lastPick = new Map();

function fill(text, vars) {
  return text.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m));
}

function pick(list, vars, rng) {
  if (!list || list.length === 0) return '';
  let i = Math.floor(rng() * list.length);
  if (list.length > 1 && lastPick.get(list) === i) i = (i + 1) % list.length; // no instant repeats
  lastPick.set(list, i);
  return fill(list[i], vars);
}

const dig = (obj, path) => path.split('.').reduce((o, k) => (o ? o[k] : undefined), obj);

/** A bot line. `key` like 'hallucinate.stillAlive', 'real.ahead', 'veto.tooEarly'. */
export function botLine(level, key, vars = {}, rng = Math.random) {
  return pick(dig(BOT[level] || BOT.overconfident, key), vars, rng);
}

/** A referee line. `key` = a hallucination kind, 'veto.<reason>', 'accuse.<type>' or 'mateDenial'. */
export function refLine(key, vars = {}, rng = Math.random) {
  return pick(dig(REF, key), vars, rng);
}

/** Stalemate-mode lines: 'start' (begging) or 'happy' (you checkmated it like it asked). */
export function begLine(key, vars = {}, rng = Math.random) {
  return pick(BEG[key], vars, rng);
}

/** The bot's meltdown when you stalemate it.
 *  vars: { san, mate (a mate-in-1 you skipped, or null), tookQueen (your move captured its queen) } */
export function rageLine(vars = {}, rng = Math.random) {
  const list = vars.mate ? (vars.tookQueen ? RAGE.queen : RAGE.mate) : RAGE.noMate;
  return pick(list, { ...vars, SAN: (vars.san || '').toUpperCase() }, rng);
}

/** The referee's note for a vetoed attempt: what it tried, then the ruling. */
export function vetoNote(kind, reason, vars = {}, rng = Math.random) {
  const tried = REF.tried[kind] ? `It tried to ${fill(REF.tried[kind], vars)}. ` : '';
  return tried + refLine('veto.' + reason, vars, rng);
}

export const LINE_LEVELS = Object.keys(BOT);
export { BOT as BOT_LINES, REF as REF_LINES, RAGE as RAGE_LINES, TANNER as TANNER_LINES };
