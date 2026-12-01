# Meal Sheet Counter (standalone)

Upload scans, photos or a multi-page PDF of the meal sheets from any phone or computer.
Claude reads each page and counts signed Breakfast, Lunch, Dinner 1 (general) and
Dinner 2 (night shift), persons, companies and operation water packs. It also checks
the figures against your water tracker and exports CSV.

Your Anthropic API key stays on the server. Users only need the web address and the
shared access code. No Claude sign-in is needed.

## Files
- `server.js`      the server (Node 18 or newer, no npm packages)
- `public/index.html`  the app (works on phones and computers)
- `Dockerfile`, `.env.example`, `package.json`

## Run on your own computer
1. Install Node 18+ from nodejs.org.
2. Get an API key at console.anthropic.com.
3. In this folder:
   - Mac/Linux: `ANTHROPIC_API_KEY=sk-ant-... ACCESS_CODE=mycode node server.js`
   - Windows (PowerShell): `$env:ANTHROPIC_API_KEY="sk-ant-..."; $env:ACCESS_CODE="mycode"; node server.js`
4. Open http://localhost:3000 and enter the access code.
   Phones on the same Wi-Fi can use http://YOUR-COMPUTER-IP:3000.

## Put it online so everyone can use it
Use any host that runs Node or Docker (Render, Railway, Fly.io, a small VPS).
1. Upload this folder (or push it to GitHub and connect it).
2. Start command: `node server.js`
3. Set the environment variables `ANTHROPIC_API_KEY` and `ACCESS_CODE`.
4. Attach a persistent disk and set `DATA_DIR` to its path (for example `/data`).
   Without a disk, saved scans and counts are lost whenever the host restarts.
5. Open the web address the host gives you (it should start with https://).
   On a phone, use the browser menu "Add to Home screen" for a shortcut.

## Safety notes
- Choose a long ACCESS_CODE and share it only with your team. The sheets contain names.
- Always use https:// when it is online.
- Back up the `data` folder (db.json and images/) now and then.
- Reading cost: each page is one Anthropic API call, billed to your API account.
- Check faint ticks and struck-out rows against the paper. Reading is automatic, not perfect.

## Where the data is
`data/db.json` holds the counts, `data/images/` holds the scans, and the page's
"Export summary" and "Export names" buttons save CSV files for Excel.
