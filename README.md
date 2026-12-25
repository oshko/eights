# Eights — a card game to play with friends in the browser

Crazy Eights (the game UNO is based on) with a standard 52-card deck. Host a table, send a 4-letter code or a link, and up to six people play on their phones. House rules are set on the setup screen. Bots fill empty seats and take over for anyone who drops.

Play it: https://oshko.github.io/eights/

## Run it
Serve the project folder (the one above this folder) and open the game:

    python3 -m http.server 8765

then http://localhost:8765/card-table/ on a phone-sized window, or the Mac's Wi-Fi address from a phone on the same network.

To play with friends who are not on your Wi-Fi, the folder has to be on a public web host (GitHub Pages, itch.io, Netlify, Cloudflare Pages all work: it is three static files). The game itself has no server; the host's browser is the server.

## How a table works
- **Host** taps "Host a table", picks house rules, gets a code such as `PN66` and a link `…/card-table/?room=PN66`.
- **Friends** open the link (the code is pre-filled) or type the code on the start screen. No account.
- The host's browser runs the rules (`rules.js`) and sends each seat only what that seat may see: its own hand, everyone's card counts, the discard pile. Guests send moves; the host validates them.
- Rooms are WebRTC data channels brokered by the free public PeerJS server (`net.js`). The host's tab must stay open; if a guest's tab closes, a bot plays their hand and the round continues. Someone who joins mid-round sits down at the next deal.
- Up to 6 seats. Works in Safari, Chrome and Firefox on phones and desktops.

## House rules (setup screen)
| Rule | Options | Default |
|---|---|---|
| Cards dealt | 5 or 7 | 7 |
| 2 = draw two | on / off | on |
| Stack the 2s | on / off (2 on a 2 makes the next player draw 4, 6, …) | on |
| Queen skips | on / off | on |
| Ace reverses | on / off (acts as a skip with two players) | on |
| When stuck | draw one and pass, or draw until playable | draw one |
| Play to | one round, 100, 250 points | one round |

8 is always wild and the player names the suit. Scoring: the winner collects the points left in other hands (8 = 50, face cards 10, ace 1, numbers face value).

## Files
- `index.html` — page shell and all styles (the 3D table is CSS: perspective, card flips with `rotateY`, slides via `transform` transitions).
- `rules.js` — the rules engine, pure functions: `createGame`, `legalMoves`, `applyMove`, `view` (redaction), `chooseBotMove`. The bot policy near the bottom is marked TODO for you.
- `net.js` — rooms over PeerJS 1.5.5 (loaded from cdnjs when needed): `host(onEvent)`, `join(code, onEvent)`.
- `app.js` — screens, the table renderer (52 card elements positioned every state change, so every move animates from where the card was), the host loop and bot scheduling.

## Testing without friends
Open two browser tabs: host in one, join with the code in the other. Console hooks: `__e8.view` (what this seat sees), `__e8.game` (full state, host only), `__e8.sendMove({type:"draw"})`, `__e8.act("pass")`.

Rules engine smoke test from this folder (300 bot rounds, checks that every round ends and no card is lost):

    node -e "global.window={};require('./rules.js');const C=window.C8;let ok=0;for(let t=0;t<300;t++){let g=C.createGame({},[1,2,3,4].map(i=>({id:'p'+i,name:'P'+i,bot:true})),t);let n=0;while(g.phase==='play'&&n++<3000){const pid=g.players[g.turn].id;g=C.applyMove(g,pid,C.chooseBotMove(C.view(g,pid)))}if(g.phase==='over')ok++;const total=g.players.reduce((a,p)=>a+p.hand.length,0)+g.stock.length+g.discard.length;if(total!==52)throw new Error('leak')}console.log(ok+'/300 rounds ended')"

## Known limits of this first version
- The host's phone must keep the page open; locking it for more than a minute can drop the table. A small room server (PartyKit or Cloudflare Durable Objects) would remove that.
- No reconnect: a guest who closes the tab is replaced by a bot for the rest of the round.
- Facebook: Meta ended Web Games in 2026 and its remaining in-app games cannot read friend lists, so "play with Facebook friends" means sending the link in Messenger.
