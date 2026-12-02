// Meal Sheet Counter - standalone server. No npm packages needed (Node 18+).
// Start:  ANTHROPIC_API_KEY=sk-ant-... ACCESS_CODE=choose-a-code node server.js
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const API_KEY = process.env.GEMINI_API_KEY || '';
const ACCESS_CODE = process.env.ACCESS_CODE || '';
const MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const IMAGES = path.join(DATA, 'images');
const DB_FILE = path.join(DATA, 'db.json');
const PUBLIC = path.join(__dirname, 'public');

if (!ACCESS_CODE) { console.error('Set ACCESS_CODE (the shared code your team types to open the app).'); process.exit(1); }
if (!API_KEY) console.warn('Warning: GEMINI_API_KEY is not set. Uploads will be saved but not read.');
fs.mkdirSync(IMAGES, { recursive: true });

// ---------- tiny JSON database ----------
let db = { sheets: [], tracker: {} };
try { db = Object.assign(db, JSON.parse(fs.readFileSync(DB_FILE, 'utf8'))); } catch (e) {}
function persist() {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, DB_FILE);
}

// ---------- reading a page with Gemini ----------
const PROMPT = `You are reading one page of a photographed or scanned meal sign-in sheet, or an "Operation Water" sheet.
Reply with JSON only, no markdown, in exactly this shape:
{"kind": "meal" | "water" | "other", "date": "YYYY-MM-DD", "rows": [{"name": "", "company": "", "b": true, "l": true, "d": true, "d2": false}], "packs": <number or null>, "note": "<one short sentence about anything uncertain>"}
For kind "meal": the header gives the date as DD/MM/YYYY. List one row per person, in order, copying the name and company as printed or handwritten. A ditto mark or tick in the company cell means the same company as the row above. b, l, d and d2 are the Breakfast, Lunch, Dinner and Dinner 2 columns (a column headed Dinner 1 is the Dinner column; Dinner 2 is the night shift column). Each is true only if that cell holds a signature, initials, a tick or another deliberate mark, and false for a blank cell, a dash or a line. Leave out rows that are blank, struck through, crossed out, or have no mark in any of the four columns.
For kind "water": the page is headed Operation Water. Set packs to the number written under No. of packs and leave rows empty.
For any other page use kind "other" and leave rows empty.`;

async function readPage(b64) {
  if (!API_KEY) return { kind: 'other', note: 'Automatic reading is switched off: the server has no GEMINI_API_KEY.' };
  try {
    const endpoint = ['https://', 'generativelanguage.googleapis.com', '/v1beta/models/', MODEL, ':generateContent?key=', API_KEY].join('');
    const r = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          parts: [
            { inline_data: { mime_type: 'image/jpeg', data: b64 } },
            { text: PROMPT }
          ]
        }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json'
        }
      })
    });
    const j = await r.json();
    if (!r.ok) return { kind: 'other', note: 'Reading failed: ' + ((j.error && j.error.message) || r.status) };
    const firstCandidate = Array.isArray(j.candidates) ? j.candidates.at(0) : null;
    const parts = (firstCandidate && firstCandidate.content && firstCandidate.content.parts) || [];
    const text = parts.map(p => p.text || '').join('').replace(/```json|```/g, '').trim();
    return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  } catch (e) {
    return { kind: 'other', note: 'Reading failed. Delete this page and upload it again.' };
  }
}
const cleanRow = r => ({ name: String(r.name || '').slice(0, 60), company: String(r.company || '').slice(0, 40),
  b: !!r.b, l: !!r.l, d: !!r.d, d2: !!r.d2 });

// ---------- helpers ----------
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y); };
const send = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
const body = req => new Promise((ok, no) => { let n = 0; const c = [];
  req.on('data', d => { n += d.length; if (n > 30e6) { no(new Error('too large')); req.destroy(); } else c.push(d); });
  req.on('end', () => { try { ok(c.length ? JSON.parse(Buffer.concat(c)) : {}); } catch (e) { no(e); } });
  req.on('error', no); });
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ico': 'image/x-icon' };
const ID = /^[a-f0-9]{16}$/, DATE = /^\d{4}-\d{2}-\d{2}$/;

// ---------- server ----------
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    if (p.startsWith('/api/') || p.startsWith('/img/')) {
      const code = req.headers['x-access-code'] || url.searchParams.get('k') || '';
      if (!same(code, ACCESS_CODE)) return send(res, 401, { error: 'Wrong or missing access code' });

      if (p === '/api/check') return send(res, 200, { ok: true });
      if (p === '/api/state' && req.method === 'GET') return send(res, 200, { sheets: db.sheets, tracker: db.tracker });

      if (p === '/api/sheets' && req.method === 'POST') {
        const b = await body(req);
        if (typeof b.image !== 'string' || !b.image) return send(res, 400, { error: 'No image' });
        const id = crypto.randomBytes(8).toString('hex');
        fs.writeFileSync(path.join(IMAGES, id + '.jpg'), Buffer.from(b.image, 'base64'));
        const d = await readPage(b.image);
        const kind = d.kind === 'meal' || d.kind === 'water' ? d.kind : 'other';
        const pk = Number(d.packs);
        const sheet = { id, fileName: String(b.fileName || '').slice(0, 120), pageNo: Number(b.pageNo) || 1, kind,
          date: DATE.test(d.date || '') ? d.date : '',
          rows: kind === 'meal' && Array.isArray(d.rows) ? d.rows.slice(0, 80).map(cleanRow) : [],
          packs: kind === 'water' && Number.isFinite(pk) ? pk : null,
          note: String(d.note || '').slice(0, 300), status: 'review', createdAt: Date.now() };
        db.sheets.push(sheet); persist();
        return send(res, 200, sheet);
      }

      let m = p.match(/^\/api\/sheets\/([a-f0-9]{16})$/);
      if (m) {
        const i = db.sheets.findIndex(s => s.id === m[1]);
        if (i < 0) return send(res, 404, { error: 'Not found' });
        if (req.method === 'PATCH') {
          const b = await body(req), s = db.sheets[i];
          if (Array.isArray(b.rows)) s.rows = b.rows.slice(0, 80).map(cleanRow);
          if ('packs' in b) s.packs = b.packs == null ? null : Math.max(0, Math.round(Number(b.packs)) || 0);
          if (b.status === 'confirmed') s.status = 'confirmed';
          if (typeof b.date === 'string' && (b.date === '' || DATE.test(b.date))) s.date = b.date;
          persist(); return send(res, 200, s);
        }
        if (req.method === 'DELETE') {
          db.sheets.splice(i, 1); persist();
          try { fs.unlinkSync(path.join(IMAGES, m[1] + '.jpg')); } catch (e) {}
          return send(res, 200, { ok: true });
        }
      }

      m = p.match(/^\/api\/tracker\/(\d{4}-\d{2}-\d{2})$/);
      if (m && req.method === 'PUT') {
        const b = await body(req), n = v => v == null || v === '' ? null : Math.max(0, Math.round(Number(v)) || 0);
        db.tracker[m[1]] = { pob: n(b.pob), night: n(b.night), packs: n(b.packs) };
        persist(); return send(res, 200, db.tracker[m[1]]);
      }

      m = p.match(/^\/img\/([a-f0-9]{16})$/);
      if (m && req.method === 'GET') {
        const f = path.join(IMAGES, m[1] + '.jpg');
        if (!fs.existsSync(f)) return send(res, 404, { error: 'Not found' });
        res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=86400' });
        return fs.createReadStream(f).pipe(res);
      }
      return send(res, 404, { error: 'Not found' });
    }

    // static files
    const f = path.join(PUBLIC, p === '/' ? 'index.html' : p);
    if (!f.startsWith(PUBLIC) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  } catch (e) { send(res, 500, { error: 'Server error' }); }
}).listen(PORT, () => console.log('Meal Sheet Counter running on http://localhost:' + PORT));
