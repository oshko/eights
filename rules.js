// Eights — rules engine. Pure functions, no DOM, no network.
// The host runs these; everyone else only ever sees a redacted "view".
(() => {
  const SUITS = ["S", "H", "D", "C"];
  const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
  const SUIT_NAME = { S: "Spades", H: "Hearts", D: "Diamonds", C: "Clubs" };
  const SUIT_GLYPH = { S: "♠", H: "♥", D: "♦", C: "♣" };

  const DEFAULT_CONFIG = {
    handSize: 7,          // 5 or 7
    twoDraws: true,       // 2 = next player draws two
    stackDraws: true,     // a 2 can be answered with another 2 (draws add up)
    queenSkips: true,     // Q = next player loses their turn
    aceReverses: true,    // A = direction flips (acts as a skip with two players)
    drawRule: "one",      // "one": draw one card, play it if you can, else pass
                          // "untilPlayable": keep drawing until you can play
    targetScore: 0,       // 0 = one round; otherwise first to this many points wins the match
  };

  const rank = (c) => c.slice(0, -1);
  const suit = (c) => c.slice(-1);
  const points = (c) => { const r = rank(c); return r === "8" ? 50 : "JQK".includes(r) ? 10 : r === "A" ? 1 : +r; };

  // small seeded RNG so a host can replay a shuffle if ever needed
  function rng(seed) { let s = seed >>> 0 || 1; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }
  function shuffle(arr, r) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  const deck = () => SUITS.flatMap(s => RANKS.map(r => r + s));

  // ───────────────────────── game setup ─────────────────────────
  function createGame(config, players, seed = Date.now()) {
    const cfg = { ...DEFAULT_CONFIG, ...config };
    const r = rng(seed);
    const g = {
      config: cfg, seed,
      players: players.map(p => ({ id: p.id, name: p.name, bot: !!p.bot, hand: [], connected: true })),
      stock: shuffle(deck(), r), discard: [], suit: null,
      turn: 0, dir: 1, pendingDraw: 0, drewThisTurn: false,
      phase: "play", winner: null, round: 1,
      scores: Object.fromEntries(players.map(p => [p.id, 0])),
      lastMove: null, log: [],
    };
    for (let i = 0; i < cfg.handSize; i++) for (const p of g.players) p.hand.push(g.stock.pop());
    // first discard: never an 8 (classic rule), so the opener is unambiguous
    let first = g.stock.pop();
    while (rank(first) === "8") { g.stock.unshift(first); first = g.stock.pop(); }
    g.discard.push(first); g.suit = suit(first);
    return g;
  }

  function nextRound(g) {
    const fresh = createGame(g.config, g.players.map(p => ({ id: p.id, name: p.name, bot: p.bot })), g.seed + 1);
    fresh.scores = { ...g.scores }; fresh.round = g.round + 1;
    fresh.players.forEach((p, i) => { p.connected = g.players[i].connected; });
    return fresh;
  }

  // ───────────────────────── legality ─────────────────────────
  const top = (g) => g.discard[g.discard.length - 1];
  const cur = (g) => g.players[g.turn];

  function canPlay(g, c) {
    const t = top(g);
    if (g.pendingDraw > 0) return g.config.stackDraws && rank(c) === "2";
    return rank(c) === "8" || rank(c) === rank(t) || suit(c) === g.suit;
  }

  // Everything the player whose turn it is may do right now.
  function legalMoves(g, pid) {
    if (g.phase !== "play" || cur(g).id !== pid) return [];
    const p = cur(g);
    const moves = p.hand.filter(c => canPlay(g, c)).map(c => ({ type: "play", card: c }));
    if (g.pendingDraw > 0) { moves.push({ type: "draw" }); return moves; }   // take the hit
    if (!g.drewThisTurn || g.config.drawRule === "untilPlayable") moves.push({ type: "draw" });
    if (g.drewThisTurn && g.config.drawRule === "one") moves.push({ type: "pass" });
    return moves;
  }

  // ───────────────────────── applying a move ─────────────────────────
  function drawOne(g, p) {
    if (!g.stock.length) {
      if (g.discard.length <= 1) return null;                      // nothing left anywhere
      const keep = g.discard.pop(); g.stock = shuffle(g.discard, rng(g.seed + g.log.length)); g.discard = [keep];
    }
    const c = g.stock.pop(); p.hand.push(c); return c;
  }

  function advance(g, steps = 1) {
    const n = g.players.length;
    g.turn = (g.turn + g.dir * steps + n * 4) % n;
    g.drewThisTurn = false;
  }

  function applyMove(state, pid, move) {
    const g = JSON.parse(JSON.stringify(state));
    const legal = legalMoves(g, pid);
    const ok = legal.some(m => m.type === move.type && (m.type !== "play" || m.card === move.card));
    if (!ok) throw new Error("illegal move");
    const p = cur(g);
    let note = "";

    if (move.type === "play") {
      const c = move.card; const r = rank(c);
      p.hand.splice(p.hand.indexOf(c), 1); g.discard.push(c);
      g.suit = r === "8" ? (SUITS.includes(move.suit) ? move.suit : suit(c)) : suit(c);
      let skip = 0;
      if (r === "2" && g.config.twoDraws) { g.pendingDraw += 2; note = `+${g.pendingDraw}`; }
      if (r === "Q" && g.config.queenSkips) { skip = 1; note = "skip"; }
      if (r === "A" && g.config.aceReverses) { if (g.players.length === 2) skip = 1; else g.dir *= -1; note = "reverse"; }
      if (r === "8") note = SUIT_NAME[g.suit];
      g.lastMove = { pid, type: "play", card: c, suit: g.suit, note };
      if (p.hand.length === 0) return finishRound(g, p);
      advance(g, 1 + skip);
    } else if (move.type === "draw") {
      if (g.pendingDraw > 0) {
        const got = []; for (let i = 0; i < g.pendingDraw; i++) { const c = drawOne(g, p); if (c) got.push(c); }
        g.lastMove = { pid, type: "draw", count: got.length, forced: true, cards: got };
        g.pendingDraw = 0; advance(g);
      } else if (g.config.drawRule === "untilPlayable") {
        const got = []; let c;
        do { c = drawOne(g, p); if (c) got.push(c); } while (c && !canPlay(g, c) && got.length < 20);
        g.lastMove = { pid, type: "draw", count: got.length, cards: got };
        g.drewThisTurn = true;
        if (!got.length || !canPlay(g, got[got.length - 1])) advance(g);   // stock dry or still stuck: turn passes
      } else {
        const c = drawOne(g, p);
        g.lastMove = { pid, type: "draw", count: c ? 1 : 0, cards: c ? [c] : [] };
        g.drewThisTurn = true;
        if (!c || !canPlay(g, c)) advance(g);                         // can't use it: turn passes on its own
      }
    } else if (move.type === "pass") {
      g.lastMove = { pid, type: "pass" }; advance(g);
    }
    g.log.push(g.lastMove);
    return g;
  }

  function finishRound(g, winner) {
    g.phase = "over"; g.winner = winner.id;
    const gained = g.players.filter(p => p.id !== winner.id).reduce((a, p) => a + p.hand.reduce((b, c) => b + points(c), 0), 0);
    g.scores[winner.id] += gained;
    g.lastMove = { ...g.lastMove, wonRound: true, gained };
    g.matchOver = g.config.targetScore > 0 && g.scores[winner.id] >= g.config.targetScore;
    g.log.push(g.lastMove);
    return g;
  }

  // ───────────────────────── what each seat may see ─────────────────────────
  function view(g, pid) {
    return {
      me: pid,
      config: g.config, round: g.round, phase: g.phase, winner: g.winner, matchOver: !!g.matchOver,
      players: g.players.map(p => ({ id: p.id, name: p.name, bot: p.bot, connected: p.connected, count: p.hand.length,
                                     hand: p.id === pid || g.phase === "over" ? p.hand : null })),
      turn: g.turn, dir: g.dir, pendingDraw: g.pendingDraw, drewThisTurn: g.drewThisTurn,
      top: top(g), suit: g.suit, discard: g.discard.slice(-6), stockCount: g.stock.length,
      scores: g.scores, lastMove: g.lastMove,
      legal: legalMoves(g, pid),
    };
  }

  // ───────────────────────── bots ─────────────────────────
  // TODO (your call): how should a bot play? This is the one place where the game's personality lives,
  // and a good default makes solo play worth coming back to. The version below is sensible but plain:
  // it plays rather than draws, saves its 8s for when it is stuck, follows the suit it holds most of,
  // and picks that suit after an 8. Ideas to try in 5–10 lines:
  //   - hold a 2 back until the next player is down to 1 or 2 cards, then hit them with it;
  //   - dump high-point cards (face cards, 8s) when someone else is close to going out;
  //   - with two players, prefer Queens and Aces (both act as skips) when you are behind.
  // It receives the same redacted view a human sees (own hand, everyone's card counts, top card, suit, legal moves)
  // and must return one of view.legal, optionally with a `suit` when the card is an 8.
  function chooseBotMove(v) {
    const plays = v.legal.filter(m => m.type === "play");
    if (!plays.length) return v.legal.find(m => m.type === "draw") || v.legal[0];
    const hand = v.players[v.turn].hand;
    const bySuit = Object.fromEntries(SUITS.map(s => [s, hand.filter(c => suit(c) === s && rank(c) !== "8").length]));
    const nonWild = plays.filter(m => rank(m.card) !== "8");
    if (nonWild.length) {
      nonWild.sort((a, b) => (bySuit[suit(b.card)] - bySuit[suit(a.card)]) || (points(b.card) - points(a.card)));
      return nonWild[0];
    }
    const eight = plays[0];
    const best = SUITS.slice().sort((a, b) => bySuit[b] - bySuit[a])[0];
    return { ...eight, suit: best };
  }

  window.C8 = { SUITS, RANKS, SUIT_NAME, SUIT_GLYPH, DEFAULT_CONFIG, rank, suit, points, createGame, nextRound, legalMoves, applyMove, view, chooseBotMove, deck };
})();
