// Eights — screens, the 3D table, and the host loop.
// Host (or solo) owns the game state and runs rules.js; every seat, the host's own included, renders a view.
(() => {
  const C8 = window.C8, Net = window.Net;
  const root = document.getElementById("app");
  const el = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const isRed = (c) => "HD".includes(C8.suit(c));
  const label = (c) => C8.rank(c) + C8.SUIT_GLYPH[C8.suit(c)];

  const A = {                       // app state
    me: { id: "host", name: load("e8_name", "") },
    mode: null,                     // "solo" | "host" | "client"
    room: null,                     // Net host object
    link: null,                     // Net client object
    game: null,                     // full state (host/solo only)
    view: null,                     // what this seat sees
    lobby: { players: [], code: null },
    config: { ...C8.DEFAULT_CONFIG, ...load("e8_rules", {}) },
    bots: load("e8_bots", 2),
    botTimer: 0,
  };

  // ───────────────────────── home ─────────────────────────
  function home(err = "") {
    stopTable();
    const params = new URLSearchParams(location.search);
    const code = (params.get("room") || "").toUpperCase();
    root.innerHTML = "";
    const m = el(`<section class="menu"><div class="box">
      <h1>Eights<small>The card game everyone already knows. Host a table, send the code, play on any phone.</small></h1>
      <div class="field"><label for="name">Your name at the table</label><input id="name" type="text" maxlength="14" autocomplete="nickname" placeholder="e.g. Oshko" value="${esc(A.me.name)}"></div>
      <div class="field"><label for="code">Have a code? Join a friend's table</label>
        <div class="row"><input id="code" class="code" type="text" maxlength="4" inputmode="latin" autocapitalize="characters" autocomplete="off" placeholder="ABCD" value="${esc(code)}"><button class="primary" id="join" style="flex:0 0 auto;width:auto">Join</button></div></div>
      <button class="ghost" id="host">Host a table for friends</button>
      <button class="ghost" id="solo">Play against bots</button>
      <div class="err" id="err">${esc(err)}</div>
      <p style="font-size:13px">Friends join from a link or the 4-letter code. No account, nothing to install. The host's phone keeps the table open.</p>
    </div></section>`);
    root.appendChild(m);
    const name = () => { const v = m.querySelector("#name").value.trim() || "Player"; A.me.name = v; save("e8_name", v); return v; };
    m.querySelector("#host").onclick = () => { name(); setup("host"); };
    m.querySelector("#solo").onclick = () => { name(); setup("solo"); };
    m.querySelector("#join").onclick = () => { name(); joinTable(m.querySelector("#code").value.trim().toUpperCase(), m); };
    m.querySelector("#code").addEventListener("keydown", (e) => { if (e.key === "Enter") m.querySelector("#join").click(); });
    if (code) m.querySelector("#name").focus();
  }

  // ───────────────────────── rules setup ─────────────────────────
  const RULES = [
    { key: "handSize",    title: "Cards dealt",      hint: "Fewer cards, faster rounds.",                          opts: [[5, "5"], [7, "7"]] },
    { key: "twoDraws",    title: "2 = draw two",      hint: "The next player picks up two and loses the turn.",     opts: [[true, "On"], [false, "Off"]] },
    { key: "stackDraws",  title: "Stack the 2s",      hint: "Answer a 2 with a 2; the pile grows to 4, 6, 8…",      opts: [[true, "On"], [false, "Off"]] },
    { key: "queenSkips",  title: "Queen skips",       hint: "The next player misses a turn.",                       opts: [[true, "On"], [false, "Off"]] },
    { key: "aceReverses", title: "Ace reverses",      hint: "Play goes the other way round.",                       opts: [[true, "On"], [false, "Off"]] },
    { key: "drawRule",    title: "When stuck",        hint: "Draw one card and pass, or keep drawing until you can play.", opts: [["one", "Draw 1"], ["untilPlayable", "Until playable"]] },
    { key: "targetScore", title: "Play to",           hint: "One round, or first to a score across rounds.",        opts: [[0, "1 round"], [100, "100"], [250, "250"]] },
  ];

  function setup(mode) {
    stopTable();
    A.mode = mode;
    root.innerHTML = "";
    const m = el(`<section class="menu"><div class="box">
      <h2>${mode === "solo" ? "Table for one" : "Set up the table"}</h2>
      <p>${mode === "solo" ? "Pick how many bots sit down and the house rules." : "House rules apply to everyone who joins. You can change them next time."}</p>
      ${mode === "solo" ? `<div class="rule"><div><b>Bots</b><small>Two to five opponents.</small></div><div class="seg" id="bots">${[1,2,3,4,5].map(n => `<button aria-pressed="${A.bots === n}" data-v="${n}">${n}</button>`).join("")}</div></div>` : ""}
      <div class="rules" id="rules"></div>
      <button class="primary" id="go">${mode === "solo" ? "Deal" : "Open the table"}</button>
      <button class="ghost" id="back">Back</button>
      <div class="err" id="err"></div>
    </div></section>`);
    const rules = m.querySelector("#rules");
    for (const r of RULES) {
      const row = el(`<div class="rule"><div><b>${r.title}</b><small>${r.hint}</small></div><div class="seg"></div></div>`);
      const seg = row.querySelector(".seg");
      for (const [v, t] of r.opts) {
        const b = el(`<button data-k="${r.key}" aria-pressed="${A.config[r.key] === v}">${t}</button>`);
        b.onclick = () => { A.config[r.key] = v; save("e8_rules", A.config); seg.querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", x === b)); };
        seg.appendChild(b);
      }
      rules.appendChild(row);
    }
    m.querySelector("#bots")?.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; A.bots = +b.dataset.v; save("e8_bots", A.bots); m.querySelectorAll("#bots button").forEach(x => x.setAttribute("aria-pressed", x === b)); });
    m.querySelector("#back").onclick = () => home();
    m.querySelector("#go").onclick = async () => {
      if (mode === "solo") return startSolo();
      m.querySelector("#go").disabled = true; m.querySelector("#go").textContent = "Opening…";
      try { await hostTable(); } catch (e) { m.querySelector("#go").disabled = false; m.querySelector("#go").textContent = "Open the table"; m.querySelector("#err").textContent = e.message; }
    };
    root.appendChild(m);
  }

  // ───────────────────────── solo ─────────────────────────
  const BOT_NAMES = ["Mia", "Ravi", "Tomo", "Lena", "Kofi", "Ines", "Yuki", "Omar"];
  function startSolo() {
    const names = BOT_NAMES.slice().sort(() => Math.random() - .5).slice(0, A.bots);
    const players = [{ id: "host", name: A.me.name }, ...names.map((n, i) => ({ id: "bot" + i, name: n, bot: true }))];
    beginGame(players);
  }

  // ───────────────────────── hosting ─────────────────────────
  async function hostTable() {
    A.room = await Net.host(onHostEvent);
    A.lobby = { code: A.room.code, players: [{ id: "host", name: A.me.name }] };
    lobby();
  }
  function onHostEvent(ev) {
    if (ev.type === "join") return;                                    // wait for their hello
    if (ev.type === "msg" && ev.data?.t === "hello") {
      if (A.game) {                                                    // late joiner mid-game: watch next round
        A.room.send(ev.id, { t: "wait", text: "A round is in progress. You join at the next deal." });
        A.lobby.players.push({ id: ev.id, name: String(ev.data.name || "Guest").slice(0, 14), pending: true });
        return;
      }
      if (A.lobby.players.length >= 6) return A.room.send(ev.id, { t: "wait", text: "The table is full (6 seats)." });
      A.lobby.players.push({ id: ev.id, name: String(ev.data.name || "Guest").slice(0, 14) });
      lobby(); pushLobby();
    }
    if (ev.type === "msg" && ev.data?.t === "move" && A.game) hostApply(ev.id, ev.data.move);
    if (ev.type === "leave") {
      A.lobby.players = A.lobby.players.filter(p => p.id !== ev.id);
      if (A.game) { const p = A.game.players.find(x => x.id === ev.id); if (p) { p.connected = false; p.bot = true; pushViews(); scheduleBot(); toast(`${p.name} left. A bot plays their hand.`); } }
      else { lobby(); pushLobby(); }
    }
  }
  function pushLobby() { A.room.broadcast({ t: "lobby", code: A.lobby.code, players: A.lobby.players.filter(p => !p.pending).map(p => ({ name: p.name })), config: A.config }); }

  function lobby() {
    if (A.mode !== "host") return;
    root.innerHTML = "";
    const url = location.origin + location.pathname + "?room=" + A.lobby.code;
    const seated = A.lobby.players.filter(p => !p.pending);
    const m = el(`<section class="menu"><div class="box">
      <h2>Your table is open</h2>
      <div class="codebox"><div class="code">${A.lobby.code}</div><div class="hint">Friends enter this code on the start screen, or open your link.</div></div>
      <div class="row"><button class="ghost" id="copy">Copy link</button><button class="ghost" id="share">Share…</button></div>
      <div class="players">${seated.map((p, i) => `<div><span>${esc(p.name)}</span><span class="tag">${i === 0 ? "host" : "ready"}</span></div>`).join("")}</div>
      <button class="primary" id="start" ${seated.length < 2 ? "disabled" : ""}>${seated.length < 2 ? "Waiting for a friend…" : "Deal"}</button>
      <button class="ghost" id="back">Close the table</button>
    </div></section>`);
    m.querySelector("#copy").onclick = async (e) => { try { await navigator.clipboard.writeText(url); e.target.textContent = "Copied"; } catch { e.target.textContent = url; } };
    m.querySelector("#share").onclick = async (e) => { try { await navigator.share({ title: "Eights", text: `Join my Eights table, code ${A.lobby.code}`, url }); } catch { e.target.textContent = "Copy the link instead"; } };
    if (!navigator.share) m.querySelector("#share").style.display = "none";
    m.querySelector("#back").onclick = () => { A.room?.close(); A.room = null; home(); };
    m.querySelector("#start").onclick = () => beginGame(seated.map(p => ({ id: p.id, name: p.name })));
    root.appendChild(m);
  }

  // ───────────────────────── joining ─────────────────────────
  async function joinTable(code, m) {
    const err = m.querySelector("#err"), btn = m.querySelector("#join");
    if (!/^[A-Z2-9]{4}$/.test(code)) { err.textContent = "A code is 4 letters or digits."; return; }
    btn.disabled = true; btn.textContent = "Joining…"; err.textContent = "";
    try {
      A.link = await Net.join(code, onClientEvent);
      A.mode = "client"; A.me.id = A.link.id;
      A.link.send({ t: "hello", name: A.me.name });
      waiting("Connected. Waiting for the host to deal…", code);
    } catch (e) { btn.disabled = false; btn.textContent = "Join"; err.textContent = e.message; }
  }
  function onClientEvent(ev) {
    if (ev.type === "closed") { stopTable(); home("The host closed the table."); return; }
    const d = ev.data || {};
    if (d.t === "lobby") waiting(`At the table: ${d.players.map(p => p.name).join(", ")}. Waiting for the host to deal…`, d.code);
    if (d.t === "wait") waiting(d.text, null);
    if (d.t === "state") showView(d.view);
  }
  function waiting(text, code) {
    root.innerHTML = "";
    const m = el(`<section class="menu"><div class="box"><h2>Eights</h2>${code ? `<div class="codebox"><div class="code">${esc(code)}</div></div>` : ""}<p>${esc(text)}</p><button class="ghost" id="back">Leave</button></div></section>`);
    m.querySelector("#back").onclick = () => { A.link?.close(); A.link = null; home(); };
    root.appendChild(m);
  }

  // ───────────────────────── host game loop ─────────────────────────
  function beginGame(players) {
    A.game = C8.createGame(A.config, players);
    pushViews(); scheduleBot();
  }
  function hostApply(pid, move) {
    try { A.game = C8.applyMove(A.game, pid, move); } catch { return; }
    pushViews(); scheduleBot();
  }
  function pushViews() {
    for (const p of A.game.players) {
      const v = C8.view(A.game, p.id);
      if (p.id === "host") showView(v); else if (A.room && p.connected) A.room.send(p.id, { t: "state", view: v });
    }
  }
  function scheduleBot() {
    clearTimeout(A.botTimer);
    const g = A.game; if (!g || g.phase !== "play") return;
    const p = g.players[g.turn]; if (!p.bot) return;
    const delay = g.lastMove?.pid === p.id ? 700 : 1100;                  // a bot that just drew thinks a little less
    A.botTimer = setTimeout(() => { if (A.game !== g) return; hostApply(p.id, C8.chooseBotMove(C8.view(g, p.id))); }, delay);
  }
  function hostNextRound() {
    const fresh = C8.nextRound(A.game);
    // guests who arrived mid-round take a seat now
    for (const p of A.lobby.players.filter(p => p.pending)) { if (fresh.players.length < 6) { fresh.players.push({ id: p.id, name: p.name, bot: false, hand: [], connected: true }); fresh.scores[p.id] = 0; } p.pending = false; }
    if (fresh.players.length !== A.game.players.length) A.game = C8.createGame(A.config, fresh.players.map(p => ({ id: p.id, name: p.name, bot: p.bot })), fresh.seed), A.game.scores = { ...fresh.scores, ...A.game.scores }, A.game.round = fresh.round;
    else A.game = fresh;
    pushViews(); scheduleBot();
  }

  // ───────────────────────── the table ─────────────────────────
  let T = null;   // table DOM + card pool
  function ensureTable() {
    if (T) return T;
    root.innerHTML = "";
    const table = el(`<div id="table"><div class="felt"></div><div class="seats"></div><div class="cards"></div>
      <div class="hud"><button class="leave">Leave</button><div class="status"></div><div class="suitbadge"></div>
      <div class="actions"><button data-act="draw">Draw</button><button data-act="pass">Pass</button></div><div class="toast"></div></div></div>`);
    root.appendChild(table);
    const cards = table.querySelector(".cards");
    const pool = C8.deck().map((_, i) => {
      const c = el(`<div class="card3d notrans"><div class="face front"><span class="corner tl"></span><span class="pip"></span><span class="corner br"></span></div><div class="face back"></div></div>`);
      c.dataset.key = ""; c.style.transform = `translate3d(${innerWidth / 2 - 36}px, ${innerHeight * 0.45 - 52}px, 0) rotateY(180deg)`;
      c.addEventListener("click", () => onCardClick(c));
      cards.appendChild(c); return c;
    });
    table.querySelector(".leave").onclick = leaveTable;
    table.querySelectorAll(".actions button").forEach(b => b.onclick = () => act(b.dataset.act));
    T = { table, cards, pool, seats: table.querySelector(".seats"), status: table.querySelector(".status"), badge: table.querySelector(".suitbadge"), toastEl: table.querySelector(".toast"), overlay: null, toastTimer: 0 };
    requestAnimationFrame(() => requestAnimationFrame(() => pool.forEach(c => c.classList.remove("notrans"))));
    addEventListener("resize", () => A.view && layout(A.view));
    return T;
  }
  function stopTable() { clearTimeout(A.botTimer); T = null; A.game = null; A.view = null; }
  function leaveTable() {
    if (A.mode === "client") { A.link?.close(); A.link = null; }
    if (A.mode === "host") { A.room?.close(); A.room = null; }
    stopTable(); home();
  }

  function showView(v) {
    const prev = A.view; A.view = v;
    ensureTable();
    layout(v);
    announce(v, prev);
    if (v.phase === "over") setTimeout(() => showResult(v), 900); else closeOverlay();
  }

  // Where every card goes. Known cards keep their identity; hidden ones are anonymous backs.
  function layout(v) {
    const { pool } = ensureTable();
    const W = innerWidth, H = innerHeight;
    const cw = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--cw")), ch = cw * 104 / 72;
    const meIdx = v.players.findIndex(p => p.id === v.me);
    const n = v.players.length;
    const want = new Map();   // key -> {x,y,r,s,up,z,card,extra}
    const over = v.phase === "over";

    // my hand
    const hand = v.players[meIdx].hand || [];
    const legalSet = new Set(v.legal.filter(m => m.type === "play").map(m => m.card));
    const sp = Math.min(cw * 0.78, (W - 48 - cw) / Math.max(hand.length - 1, 1));
    hand.forEach((c, i) => {
      const rel = i - (hand.length - 1) / 2;
      want.set("card:" + c, { x: W / 2 - cw / 2 + rel * sp, y: H - ch - 22 + rel * rel * 1.4 - (legalSet.has(c) ? 12 : 0), r: rel * 3, s: 1, up: true, z: 100 + i, card: c, legal: legalSet.has(c), click: true });
    });

    // opponents, in turn order after me
    const others = []; for (let k = 1; k < n; k++) others.push(v.players[(meIdx + k) % n]);
    const seatsFor = { 1: ["top"], 2: ["tl", "tr"], 3: ["left", "top", "right"], 4: ["left", "tl", "tr", "right"], 5: ["left", "tl", "top", "tr", "right"] }[others.length] || [];
    const fanW = Math.min(150, W * 0.3);
    const pos = { left: [Math.max(fanW / 2 + 12, W * 0.13), H * 0.34], tl: [W * 0.28, 140], top: [W / 2, 120], tr: [W * 0.72, 140], right: [Math.min(W - fanW / 2 - 12, W * 0.87), H * 0.34] };
    T.seats.innerHTML = "";
    others.forEach((p, k) => {
      const [sx, sy] = pos[seatsFor[k]]; const s = 0.52;
      const cards = over && p.hand ? p.hand : Array.from({ length: p.count }, (_, i) => null);
      const spo = Math.min(cw * s * 0.55, (fanW - cw * s) / Math.max(cards.length - 1, 1));
      cards.forEach((c, i) => {
        const rel = i - (cards.length - 1) / 2;
        const key = c ? "card:" + c : `opp:${p.id}:${i}`;
        want.set(key, { x: sx - cw / 2 + rel * spo, y: sy - ch * s / 2 + Math.abs(rel) * 1.2, r: rel * 4, s, up: !!c, z: 20 + i, card: c });
      });
      const seat = el(`<div class="seat ${v.turn === v.players.indexOf(p) && !over ? "turn" : ""} ${p.connected === false ? "gone" : ""}"><b>${esc(p.name)}</b> · ${p.count}${p.bot && p.connected !== false && A.mode !== "solo" ? " · bot" : ""}</div>`);
      seat.style.left = sx + "px"; seat.style.top = (sy + ch * s / 2 + 6) + "px";
      T.seats.appendChild(seat);
    });

    // stock and discard
    const cx = W / 2, cy = H * 0.45;
    const shown = Math.min(v.stockCount, 8);
    for (let i = 0; i < shown; i++) want.set("stock:" + i, { x: cx - cw - 10 - i * 0.6, y: cy - ch / 2 - i * 0.8, r: 0, s: 1, up: false, z: 10 + i, click: i === shown - 1 && v.legal.some(m => m.type === "draw") });
    v.discard.forEach((c, i) => {
      const h = [...c].reduce((a, ch) => a + ch.charCodeAt(0) * 31, 0);
      want.set("card:" + c, { x: cx + 10 + ((h % 7) - 3), y: cy - ch / 2 + ((h % 5) - 2), r: ((h % 29) - 14), s: 1, up: true, z: 30 + i, card: c, top: i === v.discard.length - 1 });
    });

    // assign pool elements to keys, reusing sensible sources so cards travel from where they were
    const byKey = new Map(); pool.forEach(e => { if (e.dataset.key) byKey.set(e.dataset.key, e); });
    const free = pool.filter(e => !want.has(e.dataset.key));
    const takeFrom = (pred) => { const i = free.findIndex(pred); return i < 0 ? null : free.splice(i, 1)[0]; };
    const lm = v.lastMove;
    for (const [key, spec] of want) {
      let e = byKey.get(key);
      if (!e) {
        if (key.startsWith("card:") && lm?.type === "play" && lm.card === spec.card && lm.pid !== v.me) e = takeFrom(x => x.dataset.key.startsWith("opp:" + lm.pid + ":"));
        if (!e && key.startsWith("card:") && spec.z >= 100) e = takeFrom(x => x.dataset.key.startsWith("stock:"));
        if (!e && key.startsWith("opp:")) e = takeFrom(x => x.dataset.key.startsWith("stock:"));
        if (!e && key.startsWith("stock:")) e = takeFrom(x => !x.dataset.key || x.dataset.key.startsWith("card:"));
        if (!e) e = takeFrom(() => true);
        e.dataset.key = key;
        if (spec.card) paint(e, spec.card);
      }
      place(e, spec);
    }
    // whatever is left over: park it under the discard pile, invisible
    for (const e of free) { e.dataset.key = ""; e.style.opacity = 0; e.classList.remove("clickable", "legal", "top"); e.style.transform = `translate3d(${cx + 10}px, ${cy - ch / 2}px, 0) rotateY(180deg)`; e.style.zIndex = 1; }

    // hud
    const meTurn = v.turn === meIdx && !over;
    T.status.className = "status" + (meTurn ? " mine" : "");
    T.status.textContent = over ? "Round over" : meTurn ? (v.pendingDraw ? `Your turn: play a 2 or draw ${v.pendingDraw}` : v.drewThisTurn ? "Play the card you drew, or pass" : "Your turn") : `${v.players[v.turn].name}'s turn`;
    const badgeOn = !over && C8.rank(v.top) === "8";
    T.badge.className = "suitbadge" + (badgeOn ? " on" : ""); T.badge.textContent = C8.SUIT_GLYPH[v.suit]; T.badge.dataset.red = "HD".includes(v.suit) ? "1" : "0";
    const canDraw = v.legal.some(m => m.type === "draw"), canPass = v.legal.some(m => m.type === "pass"), canPlay = legalSet.size > 0;
    const draw = T.table.querySelector('[data-act="draw"]'), pass = T.table.querySelector('[data-act="pass"]');
    draw.disabled = !canDraw; draw.textContent = v.pendingDraw && meTurn ? `Draw ${v.pendingDraw}` : "Draw"; draw.className = canDraw && !canPlay ? "hot" : "";
    pass.disabled = !canPass; pass.className = canPass && !canPlay ? "hot" : ""; pass.style.display = v.config.drawRule === "one" ? "" : "none";
  }
  function paint(e, c) {
    const f = e.querySelector(".front"); const r = C8.rank(c), g = C8.SUIT_GLYPH[C8.suit(c)];
    f.dataset.red = isRed(c) ? "1" : "0";
    f.querySelector(".tl").innerHTML = `${r}<i>${g}</i>`; f.querySelector(".br").innerHTML = `${r}<i>${g}</i>`;
    f.querySelector(".pip").innerHTML = r === "8" ? `${g}<small>WILD</small>` : "JQK".includes(r) ? `<span style="font-size:30px;font-weight:800">${r}</span>` : g;
  }
  function place(e, s) {
    e.style.opacity = 1;
    e.style.transform = `translate3d(${s.x}px, ${s.y}px, 0) rotateZ(${s.r}deg) rotateY(${s.up ? 0 : 180}deg) scale(${s.s})`;
    e.style.zIndex = s.z;
    e.classList.toggle("clickable", !!s.click); e.classList.toggle("legal", !!s.legal); e.classList.toggle("top", !!s.top);
  }

  // ───────────────────────── input ─────────────────────────
  function onCardClick(e) {
    const key = e.dataset.key, v = A.view; if (!v) return;
    if (key.startsWith("stock:")) return act("draw");
    if (!key.startsWith("card:")) return;
    const card = key.slice(5);
    if (!v.legal.some(m => m.type === "play" && m.card === card)) return;
    if (C8.rank(card) === "8") return pickSuit(card);
    sendMove({ type: "play", card });
  }
  function act(type) { if (A.view?.legal.some(m => m.type === type)) sendMove({ type }); }
  function sendMove(move) { if (A.mode === "client") A.link.send({ t: "move", move }); else hostApply(A.me.id, move); }
  function pickSuit(card) {
    openOverlay(`<h2>Pick the suit</h2><div class="suits">${C8.SUITS.map(s => `<button data-s="${s}" data-red="${"HD".includes(s) ? 1 : 0}" aria-label="${C8.SUIT_NAME[s]}">${C8.SUIT_GLYPH[s]}</button>`).join("")}</div><button class="ghost" data-x>Cancel</button>`,
      (sheet) => { sheet.querySelectorAll("[data-s]").forEach(b => b.onclick = () => { closeOverlay(); sendMove({ type: "play", card, suit: b.dataset.s }); }); sheet.querySelector("[data-x]").onclick = closeOverlay; });
  }
  document.addEventListener("keydown", (e) => { if (e.key === "d") act("draw"); if (e.key === "p") act("pass"); if (e.key === "Escape") closeOverlay(); });

  // ───────────────────────── messages ─────────────────────────
  function announce(v, prev) {
    const lm = v.lastMove; if (!lm || (prev && prev.lastMove && JSON.stringify(prev.lastMove) === JSON.stringify(lm))) return;
    const who = v.players.find(p => p.id === lm.pid); const name = lm.pid === v.me ? "You" : who?.name || "Someone";
    let text = "";
    if (lm.type === "play") text = `${name} played ${label(lm.card)}${lm.note ? " · " + lm.note : ""}`;
    else if (lm.type === "draw") text = lm.forced ? `${name} picked up ${lm.count}` : `${name} drew ${lm.count === 1 ? "a card" : lm.count + " cards"}`;
    else if (lm.type === "pass") text = `${name} passed`;
    if (lm.wonRound) text = `${name} ${lm.pid === v.me ? "win" : "wins"} the round`;
    toast(text);
  }
  function toast(text) {
    const t = ensureTable().toastEl; t.textContent = text; t.classList.add("on");
    clearTimeout(T.toastTimer); T.toastTimer = setTimeout(() => t.classList.remove("on"), 1800);
  }
  function openOverlay(inner, wire) {
    closeOverlay();
    const o = el(`<div class="overlay"><div class="sheet">${inner}</div></div>`);
    T.table.appendChild(o); T.overlay = o; wire?.(o.querySelector(".sheet"));
  }
  function closeOverlay() { if (T?.overlay) { T.overlay.remove(); T.overlay = null; } }
  function showResult(v) {
    if (A.view !== v) return;
    const w = v.players.find(p => p.id === v.winner);
    const order = v.players.slice().sort((a, b) => v.scores[b.id] - v.scores[a.id]);
    const title = v.matchOver ? `${w.id === v.me ? "You win" : w.name + " wins"} the match` : `${w.id === v.me ? "You won" : w.name + " won"} the round`;
    const sub = v.config.targetScore ? `First to ${v.config.targetScore}. Round ${v.round} done.` : `Points are the cards left in other hands: 8s are 50, faces 10.`;
    const canStart = A.mode !== "client";
    openOverlay(`<h2>${esc(title)}</h2><p style="margin:0;color:var(--ink-soft)">${sub}</p>
      <div class="scores">${order.map(p => `<div class="${p.id === v.winner ? "win" : ""}"><span>${esc(p.name)}${p.id === v.me ? " (you)" : ""}</span><b>${v.scores[p.id]}</b></div>`).join("")}</div>
      ${canStart ? `<button class="primary" data-next>${v.matchOver ? "New match" : "Next round"}</button>` : `<p style="margin:0;color:var(--ink-soft)">Waiting for the host to deal again…</p>`}
      <button class="ghost" data-leave>Leave the table</button>`,
      (sheet) => {
        sheet.querySelector("[data-next]")?.addEventListener("click", () => { closeOverlay(); if (v.matchOver) { for (const k in A.game.scores) A.game.scores[k] = 0; A.game.round = 0; } hostNextRound(); });
        sheet.querySelector("[data-leave]").onclick = leaveTable;
      });
  }

  // debug / test hook
  window.__e8 = { A, get view() { return A.view; }, get game() { return A.game; }, sendMove, act, startSolo, home, setBots: (n) => { A.bots = n; } };

  // ───────────────────────── boot ─────────────────────────
  home();
})();
