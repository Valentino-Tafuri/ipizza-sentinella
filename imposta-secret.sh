#!/bin/bash
# Imposta i secret della sentinella su GitHub. Si lancia UNA volta, dal Mac:
#   bash imposta-secret.sh
# Indirizzo e chiave di lettura li prende da iPizza; gli altri tre li chiede
# (quello che scrivi non compare a schermo e non viene salvato su disco).
set -e
REPO="Valentino-Tafuri/ipizza-sentinella"
ENVF="$(dirname "$0")/../pizzaprover.2/.env.local"
val() { grep -E "^$1=" "$ENVF" | head -1 | cut -d= -f2- | tr -d '"'; }

val VITE_SUPABASE_URL      | tr -d '\n' | gh secret set SUPABASE_URL      --repo "$REPO"
val VITE_SUPABASE_ANON_KEY | tr -d '\n' | gh secret set SUPABASE_ANON_KEY --repo "$REPO"
echo "✓ indirizzo e chiave di lettura copiati da iPizza"

chiedi() { # nome, domanda
  read -r -s -p "$2: " v; echo
  if [ -z "$v" ]; then echo "  (saltato)"; return; fi
  printf '%s' "$v" | gh secret set "$1" --repo "$REPO"; echo "✓ $1"
}
chiedi TELEGRAM_BOT_TOKEN    "Token del bot Telegram (@BotFather)"
chiedi TELEGRAM_CHAT_ID      "Chat id Telegram"
chiedi SUPABASE_ACCESS_TOKEN "Access token Supabase per il riavvio (Invio per saltare)"
echo "Fatto. Secret presenti:"; gh secret list --repo "$REPO"
