// Finti Supabase + Telegram + API di gestione, per provare la sentinella senza toccare niente di vero.
import http from 'node:http'; import { existsSync, appendFileSync, writeFileSync, unlinkSync } from 'node:fs';
let upd = 100, pending = [];
http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => b += c); req.on('end', () => {
    const j = (o, s = 200) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.url.startsWith('/rest/')) return existsSync('DOWN') ? (res.writeHead(Number(process.env.CODICE || 522)), res.end('x')) : j([]);
    if (req.url.includes('/restart')) { appendFileSync('log.txt', `RESTART auth=${req.headers.authorization}\n`); setTimeout(() => { try { unlinkSync('DOWN'); } catch {} }, 1500); return j({}); }
    const m = req.url.split('/').pop(); const body = b ? JSON.parse(b) : {};
    if (m === 'sendMessage') { appendFileSync('log.txt', `MSG: ${body.text.replace(/\n/g, ' | ')}  [tasti: ${(body.reply_markup?.inline_keyboard || []).flat().map((t) => t.text).join(', ')}]\n`);
      const t = (body.reply_markup?.inline_keyboard || []).flat().find((x) => x.callback_data);
      if (t && existsSync('TOCCA')) setTimeout(() => pending.push({ update_id: ++upd, callback_query: { id: 'q', data: t.callback_data, message: { chat: { id: 42 } } } }), 1200);
      return j({ ok: true, result: {} }); }
    if (m === 'getUpdates') { const r = pending.filter((u) => u.update_id >= (body.offset || 0)); if (body.offset > 0) pending = pending.filter((u) => u.update_id >= body.offset); return setTimeout(() => j({ ok: true, result: body.offset === -1 ? [{ update_id: upd }] : r }), r.length ? 0 : 400); }
    return j({ ok: true, result: true });
  });
}).listen(4600);
