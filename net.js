// Eights — rooms over PeerJS. The host's browser is the server; friends join with a 4-letter code.
// Nothing here knows about cards: it moves JSON between the host and each guest.
(() => {
  const PEER_URL = "https://cdnjs.cloudflare.com/ajax/libs/peerjs/1.5.5/peerjs.min.js";
  const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";          // no 0/O/1/I
  const makeCode = () => Array.from({ length: 4 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join("");
  const peerId = (code) => "eights-" + code.toUpperCase();
  const HEARTBEAT_EVERY = 3000, HEARTBEAT_LOST = 10000;   // ms
  let loading = null;

  function loadPeer() {
    if (window.Peer) return Promise.resolve(true);
    if (!loading) loading = new Promise((res) => {
      const s = document.createElement("script"); s.src = PEER_URL; s.async = true;
      s.onload = () => res(!!window.Peer); s.onerror = () => res(false);
      document.head.appendChild(s);
    });
    return loading;
  }

  // Host a table. onEvent gets {type:"join"|"leave"|"msg", id, data}.
  async function host(onEvent, tries = 4) {
    if (!(await loadPeer())) throw new Error("Could not load the connection library. Check the internet connection.");
    return new Promise((resolve, reject) => {
      const code = makeCode();
      const peer = new Peer(peerId(code), { debug: 0 });
      const conns = new Map();
      const seen = new Map();
      const drop = (id) => { const c = conns.get(id); if (!c) return; conns.delete(id); seen.delete(id); try { c.close(); } catch {} onEvent({ type: "leave", id }); };
      const beat = setInterval(() => {
        const now = Date.now();
        for (const [id, c] of conns) { if (now - (seen.get(id) || now) > HEARTBEAT_LOST) drop(id); else if (c.open) c.send({ t: "ping" }); }
      }, HEARTBEAT_EVERY);
      peer.on("open", () => resolve({
        code, peer,
        send: (id, msg) => { const c = conns.get(id); if (c && c.open) c.send(msg); },
        broadcast: (msg) => conns.forEach(c => c.open && c.send(msg)),
        close: () => { clearInterval(beat); peer.destroy(); },
      }));
      peer.on("connection", (conn) => {
        conn.on("open", () => { conns.set(conn.peer, conn); seen.set(conn.peer, Date.now()); onEvent({ type: "join", id: conn.peer }); });
        conn.on("data", (data) => { seen.set(conn.peer, Date.now()); if (data && data.t === "pong") return; onEvent({ type: "msg", id: conn.peer, data }); });
        conn.on("close", () => drop(conn.peer));
        conn.on("error", () => {});
      });
      peer.on("error", (e) => {
        if (e.type === "unavailable-id" && tries > 1) { peer.destroy(); host(onEvent, tries - 1).then(resolve, reject); }
        else reject(new Error("Could not open a table: " + e.type));
      });
    });
  }

  // Join a table by code. onEvent gets {type:"msg", data} and {type:"closed"}.
  async function join(code, onEvent) {
    if (!(await loadPeer())) throw new Error("Could not load the connection library. Check the internet connection.");
    return new Promise((resolve, reject) => {
      const peer = new Peer({ debug: 0 });
      let settled = false;
      const fail = (msg) => { if (!settled) { settled = true; peer.destroy(); reject(new Error(msg)); } };
      const timer = setTimeout(() => fail("No table answered with that code. Check it and try again."), 15000);
      peer.on("open", () => {
        const conn = peer.connect(peerId(code), { reliable: true });
        conn.on("open", () => { clearTimeout(timer); settled = true; resolve({ peer, id: peer.id, send: (m) => conn.open && conn.send(m), close: () => peer.destroy() }); });
        let last = Date.now(), gone = false;
        const watch = setInterval(() => { if (!gone && Date.now() - last > HEARTBEAT_LOST * 1.5) { gone = true; clearInterval(watch); onEvent({ type: "closed" }); } }, HEARTBEAT_EVERY);
        conn.on("data", (data) => { last = Date.now(); if (data && data.t === "ping") return conn.send({ t: "pong" }); onEvent({ type: "msg", data }); });
        conn.on("close", () => { clearInterval(watch); if (!gone) { gone = true; onEvent({ type: "closed" }); } });
        conn.on("error", () => {});
      });
      peer.on("error", (e) => { clearTimeout(timer); fail(e.type === "peer-unavailable" ? "No table with that code. Check it and try again." : "Connection failed: " + e.type); });
    });
  }

  window.Net = { host, join, makeCode, loadPeer };
})();
