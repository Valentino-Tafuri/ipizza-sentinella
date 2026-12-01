// ============================================================
// Sentinella iPizza — controlla che il database risponda, avvisa su Telegram
// e, se Valentino tocca «Riavvia», riavvia il progetto Supabase e riferisce.
//
// Nata dal fermo del 29.11.2026: database «Unhealthy» in pieno servizio,
// nessuno entrava in iPizza. Il rimedio era un riavvio da un minuto, ma
// serviva qualcuno davanti al Mac per accorgersene e premere il tasto.
//
// Gira su GitHub Actions ogni 5 minuti: non dipende né dal Mac né da Supabase.
// Solo letture leggere (una riga, ~1 KB): mai il menu pubblico, che pesa 4 MB.
// Il log è pubblico: qui non si stampano mai URL, chiavi o chat id.
// ============================================================
import { readFileSync, writeFileSync } from 'node:fs';

const env = process.env;
const URL_DB = (env.SUPABASE_URL || '').replace(/\/$/, '');
const ANON = env.SUPABASE_ANON_KEY || '';
const BOT = env.TELEGRAM_BOT_TOKEN || '';
const CHAT = String(env.TELEGRAM_CHAT_ID || '');
const PAT = env.SUPABASE_ACCESS_TOKEN || '';            // facoltativo: senza, solo avviso + link
const TG = (env.TELEGRAM_API_BASE || 'https://api.telegram.org').replace(/\/$/, '');
const MGMT = (env.SUPABASE_API_BASE || 'https://api.supabase.com').replace(/\/$/, '');
const STATE_FILE = env.STATE_FILE || 'stato.json';
const K = Number(env.TEMPO_SCALA || 1);                 // solo per le prove: accorcia le attese

const TENTATIVI = 3, PAUSA_TENTATIVI = 15_000, TIMEOUT_CHECK = 12_000;
const ATTESA_TOCCO = 230_000;      // quanto resta in ascolto del tasto dopo l'avviso
const ATTESA_RIPRESA = 240_000;    // quanto aspetta che il database torni su dopo il riavvio
const TREGUA_RIAVVIO = 10 * 60_000; // dopo un riavvio, niente secondo riavvio per 10 minuti

const ref = env.SUPABASE_PROJECT_REF || (URL_DB.match(/^https:\/\/([a-z0-9]+)\.supabase\.co/) || [])[1] || '';
const LINK_RIAVVIO = ref ? `https://supabase.com/dashboard/project/${ref}/settings/general` : 'https://supabase.com/dashboard';
const dormi = (ms) => new Promise((r) => setTimeout(r, ms * K));
const ora = (t = Date.now()) => new Date(t).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' });
const oggi = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
const durata = (ms) => { const m = Math.round(ms / 60_000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };

function leggiStato() { try { return JSON.parse(readFileSync(STATE_FILE, 'utf8')); } catch { return {}; } }
function scriviStato(s) { writeFileSync(STATE_FILE, JSON.stringify(s)); }

/** Un controllo: una riga dalla REST API. 200 = su. Restituisce il codice HTTP (0 = nessuna risposta). */
async function unControllo() {
  try {
    const r = await fetch(`${URL_DB}/rest/v1/user_data?select=id&limit=1`, {
      headers: { apikey: ANON, Authorization: `Bearer ${ANON}` },
      signal: AbortSignal.timeout(TIMEOUT_CHECK),
    });
    return r.status;
  } catch { return 0; }
}

/** Fermo solo se falliscono TUTTI i tentativi: un singolo timeout non è un guasto. */
async function controlla() {
  let codice = 0;
  for (let i = 0; i < TENTATIVI; i++) {
    codice = await unControllo();
    if (codice === 200) return { su: true, codice };
    if (i < TENTATIVI - 1) await dormi(PAUSA_TENTATIVI);
  }
  return { su: false, codice };
}

async function tg(metodo, body, timeout = 15_000) {
  try {
    const r = await fetch(`${TG}/bot${BOT}/${metodo}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}), signal: AbortSignal.timeout(timeout),
    });
    const j = await r.json();
    if (!j.ok) console.log(`Telegram ${metodo}: rifiutato (${j.error_code ?? '?'})`);
    return j;
  } catch (e) { console.log(`Telegram ${metodo}: nessuna risposta`); return { ok: false }; }
}
const scrivi = (text, reply_markup) => tg('sendMessage', { chat_id: CHAT, text, reply_markup, disable_web_page_preview: true });

function spiega(codice) {
  if (codice === 402) return 'Supabase ha ristretto il progetto (402: quota o pagamento). Un riavvio NON serve: va guardata la fatturazione.';
  if (codice === 0) return 'Nessuna risposta dal database (timeout).';
  return `Il database non risponde (errore ${codice}).`;
}

/** Aspetta che il database torni su. true se torna entro il tempo. */
async function attendiRipresa(ms) {
  const fine = Date.now() + ms * K;
  while (Date.now() < fine) {
    if ((await unControllo()) === 200) return true;
    await dormi(10_000);
  }
  return false;
}

async function riavvia() {
  try {
    const r = await fetch(`${MGMT}/v1/projects/${ref}/restart`, {
      method: 'POST', headers: { Authorization: `Bearer ${PAT}` }, signal: AbortSignal.timeout(30_000),
    });
    return r.status;
  } catch { return 0; }
}

/** Resta in ascolto del tasto «Riavvia». Esce anche se il database torna su da solo. */
async function ascoltaTocco(codiceTasto) {
  // Parte da DOPO l'ultimo aggiornamento esistente: un tocco vecchio non riavvia niente.
  const ultimi = await tg('getUpdates', { offset: -1, timeout: 0 });
  if (!ultimi.ok) return 'ascolto-impossibile';
  let offset = ultimi.result?.length ? ultimi.result[ultimi.result.length - 1].update_id + 1 : 0;
  const fine = Date.now() + ATTESA_TOCCO * K;
  while (Date.now() < fine) {
    const u = await tg('getUpdates', { offset, timeout: Math.max(1, Math.round(20 * K)), allowed_updates: ['callback_query'] }, 30_000);
    if (!u.ok) { await dormi(5_000); continue; }
    for (const upd of u.result || []) {
      offset = upd.update_id + 1;
      const q = upd.callback_query;
      if (!q || q.data !== codiceTasto) continue;
      if (String(q.message?.chat?.id) !== CHAT) continue;     // solo dalla chat di Valentino
      await tg('answerCallbackQuery', { callback_query_id: q.id, text: 'Riavvio in corso…' });
      await tg('getUpdates', { offset, timeout: 0 });         // conferma la lettura del tocco
      return 'toccato';
    }
    if ((await unControllo()) === 200) return 'tornato-da-solo';
  }
  return 'nessun-tocco';
}

async function main() {
  if (!URL_DB || !ANON || !BOT || !CHAT) { console.log('Configurazione incompleta: mancano dei secret.'); process.exit(2); }
  const stato = leggiStato();

  // Giro di prova (lanciato a mano): un messaggio vero su Telegram e una verifica
  // in sola lettura della chiave di riavvio. Non riavvia niente.
  if (env.PROVA === '1') {
    const c = await unControllo();
    let chiave = 'assente: avviso sì, riavvio no';
    if (PAT && ref) {
      try {
        const r = await fetch(`${MGMT}/v1/projects/${ref}/health?services=db`, { headers: { Authorization: `Bearer ${PAT}` }, signal: AbortSignal.timeout(20_000) });
        chiave = r.ok ? 'valida' : `RIFIUTATA da Supabase (errore ${r.status})`;
      } catch { chiave = 'non verificabile (nessuna risposta)'; }
    }
    console.log(`Prova: database HTTP ${c}, chiave di riavvio ${chiave}`);
    const m = await scrivi(`🟢 Sentinella iPizza accesa (giro di prova delle ${ora()}).\nDatabase: ${c === 200 ? 'risponde' : `NON risponde (${c})`}\nChiave di riavvio: ${chiave}\nDa ora controllo ogni 5 minuti.`);
    if (!m.ok) process.exit(1);
    return;
  }

  const esito = await controlla();
  console.log(`Controllo: ${esito.su ? 'su' : 'FERMO'} (HTTP ${esito.codice})`);

  if (esito.su) {
    if (stato.fermoDa) {
      await scrivi(`✅ iPizza è tornato su alle ${ora()}.\nFermo durato circa ${durata(Date.now() - stato.fermoDa)}.`);
      delete stato.fermoDa; delete stato.avvisi;
    }
    // Segno di vita del lunedì: se un lunedì non arriva, la sentinella è ferma.
    if (new Date().toLocaleDateString('en-US', { weekday: 'short', timeZone: 'Europe/Rome' }) === 'Mon' && stato.vivaIl !== oggi()) {
      await scrivi('🟢 Sentinella iPizza attiva: controllo ogni 5 minuti, nessun fermo in corso.');
      stato.vivaIl = oggi();
    }
    scriviStato(stato); return;
  }

  // ---- database fermo ----
  if (!stato.fermoDa) stato.fermoDa = Date.now();
  stato.avvisi = (stato.avvisi || 0) + 1;
  scriviStato(stato);

  const inTregua = stato.riavviatoIl && Date.now() - stato.riavviatoIl < TREGUA_RIAVVIO;
  const puoRiavviare = PAT && ref && esito.codice !== 402 && !inTregua;
  const codiceTasto = `riavvia:${Date.now()}`;
  const tasti = [];
  if (puoRiavviare) tasti.push([{ text: '🔄 Riavvia iPizza', callback_data: codiceTasto }]);
  tasti.push([{ text: 'Apri Supabase', url: LINK_RIAVVIO }]);
  const testa = stato.avvisi === 1 ? `🔴 iPizza è fermo dalle ${ora(stato.fermoDa)}.` : `🔴 iPizza è ancora fermo (dalle ${ora(stato.fermoDa)}, ${durata(Date.now() - stato.fermoDa)}).`;
  const coda = puoRiavviare ? 'Tocca «Riavvia iPizza» e ci penso io: resto in ascolto 4 minuti.'
    : inTregua ? `Riavvio già lanciato alle ${ora(stato.riavviatoIl)} e non è bastato: va guardato a mano.`
    : esito.codice === 402 ? '' : 'Riavvio da qui non disponibile: apri Supabase → Restart project.';
  await scrivi(`${testa}\n${spiega(esito.codice)}\nIl menu sul sito resta quello di prima del guasto.\n${coda}`.trim(), { inline_keyboard: tasti });
  if (!puoRiavviare) return;

  const tocco = await ascoltaTocco(codiceTasto);
  console.log(`Ascolto: ${tocco}`);
  if (tocco === 'ascolto-impossibile') { await scrivi('⚠️ Non riesco a leggere il tasto (il bot è in uso altrove). Riavvia da «Apri Supabase».'); return; }
  if (tocco !== 'toccato') return;   // se è tornato da solo, lo dice il prossimo controllo

  const http = await riavvia();
  console.log(`Riavvio: HTTP ${http}`);
  if (http < 200 || http >= 300) {
    await scrivi(`⚠️ Supabase ha rifiutato il riavvio (errore ${http || 'di rete'}). Fallo a mano da «Apri Supabase».`, { inline_keyboard: [[{ text: 'Apri Supabase', url: LINK_RIAVVIO }]] });
    return;
  }
  stato.riavviatoIl = Date.now(); scriviStato(stato);
  await scrivi(`🔄 Riavvio lanciato alle ${ora()}. Controllo che torni su…`);
  if (await attendiRipresa(ATTESA_RIPRESA)) {
    await scrivi(`✅ iPizza riavviato e di nuovo su alle ${ora()}.\nFermo durato circa ${durata(Date.now() - stato.fermoDa)}. Accesso e dati rispondono.`);
    delete stato.fermoDa; delete stato.avvisi; scriviStato(stato);
  } else {
    await scrivi('⚠️ Riavvio fatto, ma dopo 4 minuti il database non risponde ancora. Continuo a controllare e ti scrivo appena torna.');
  }
}

main().catch((e) => { console.log(`Errore della sentinella: ${e?.message || e}`); process.exit(1); });
