# Sentinella iPizza

Controlla ogni 5 minuti che il database di iPizza risponda. Se è fermo avvisa su
Telegram; se dal messaggio si tocca **Riavvia iPizza**, riavvia il progetto
Supabase, aspetta che torni su e riferisce l'esito.

Gira su GitHub Actions, quindi non dipende né da un computer acceso né dal
servizio che sorveglia.

## Come si comporta

- **Fermo** solo dopo tre controlli falliti di fila (circa 40 secondi): un
  singolo rallentamento non genera avvisi.
- **Avviso** con due tasti: *Riavvia iPizza* e *Apri Supabase*. Resta in ascolto
  del tasto per 4 minuti; se nessuno tocca, il giro successivo rimanda l'avviso.
- **Riavvio** solo su tocco, solo dalla chat configurata, e non più di uno ogni
  10 minuti: se il primo non basta, va guardato a mano.
- **Errore 402** (progetto ristretto per quota o pagamento): avvisa senza tasto,
  perché il riavvio non serve.
- **Ritorno**: scrive quando il database torna su e quanto è durato il fermo.
- **Lunedì**: un messaggio «Sentinella attiva». Se non arriva, è ferma lei.

Il controllo è una lettura da una riga (circa 1 KB): 288 richieste al giorno.

## Secret

| Nome | Cosa |
|---|---|
| `SUPABASE_URL` | indirizzo del progetto |
| `SUPABASE_ANON_KEY` | chiave pubblica di lettura |
| `TELEGRAM_BOT_TOKEN` | token del bot |
| `TELEGRAM_CHAT_ID` | chat che riceve gli avvisi e può riavviare |
| `SUPABASE_ACCESS_TOKEN` | facoltativo: senza, avvisa ma non riavvia |

Si impostano con `bash imposta-secret.sh`.

## Provarla senza toccare niente di vero

`prova/mock.mjs` finge database, Telegram e API di riavvio sulla porta 4600.
Un file `DOWN` nella cartella corrente spegne il database finto, un file `TOCCA`
simula il tocco sul tasto.

```bash
node prova/mock.mjs &
touch DOWN TOCCA
SUPABASE_PROJECT_REF=abc SUPABASE_URL=http://127.0.0.1:4600 SUPABASE_ANON_KEY=a \
TELEGRAM_BOT_TOKEN=t TELEGRAM_CHAT_ID=42 TELEGRAM_API_BASE=http://127.0.0.1:4600 \
SUPABASE_API_BASE=http://127.0.0.1:4600 SUPABASE_ACCESS_TOKEN=pat TEMPO_SCALA=0.02 \
node sentinella.mjs
cat log.txt
```
