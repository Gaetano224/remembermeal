# Diario Alimentare (PWA gratuita su GitHub Pages + Supabase)

Webapp per registrare ogni giorno **Colazione, Pranzo e Cena** con **sintomi, umore e contesto** (nessun campo obbligatorio), visualizzazione **tabellare** o a **schede** in formato **giornaliero, settimanale e mensile**, **esportazione PDF** fedele a ciò che vedi e **notifiche push** agli orari scelti anche a browser chiuso.

---

## 1. Configurazione Supabase (gratuito)

1. Crea un account gratuito su [supabase.com](https://supabase.com) e crea un nuovo progetto.
2. Vai in **SQL Editor** e incolla ed esegui tutto il contenuto di `supabase/schema.sql`.
3. Vai in **Project Settings → API** e copia:
   - **Project URL** (`SUPABASE_URL`)
   - **anon public key** (`SUPABASE_ANON_KEY`)
4. Apri `config.js` e incolla i due valori.

---

## 2. Notifiche Push reali (anche a browser chiuso)

1. Genera una coppia di chiavi VAPID gratuite (puoi usare [web-push-codelab.glitch.me](https://web-push-codelab.glitch.me/) oppure da terminale con `npx web-push generate-vapid-keys`):
   - Copia la **Public Key** in `config.js` (`VAPID_PUBLIC_KEY`).
2. In Supabase, vai in **Edge Functions → Secrets** e aggiungi:
   - `VAPID_PUBLIC_KEY`
   - `VAPID_PRIVATE_KEY`
   - `VAPID_SUBJECT` (es. `mailto:tuaemail@esempio.it`)
   - `CRON_SECRET` (una stringa segreta a tua scelta)
   - `APP_URL` (il tuo link pubblico GitHub Pages, es. `https://tuonome.github.io/ciboagnese/`)
3. Carica/deploya la funzione `supabase/functions/send-reminders/index.ts` (tramite Supabase CLI `supabase functions deploy send-reminders --no-verify-jwt` oppure direttamente dalla dashboard Supabase).
4. In **Database → Extensions**, attiva `pg_cron` e `pg_net`.
5. Apri `supabase/cron_setup.sql`, sostituisci `TUO-PROJECT-REF` e `TUA-STRINGA-SEGRETA` ed eseguilo nell'**SQL Editor** di Supabase.

> **Nota per iPhone / iPad:** su iOS (16.4+) apri il link in Safari, tocca **Condividi → Aggiungi alla schermata Home**, poi apri l'app dall'icona creata e attiva le notifiche nelle Impostazioni.

---

## 3. Pubblicazione gratuita con link pubblico (GitHub Pages)

1. Crea un repository pubblico su [GitHub](https://github.com/new) chiamato ad esempio `ciboagnese`.
2. Carica i file di questa cartella (oppure esegui `git init`, `git add .`, `git commit -m "Prima versione"`, `git remote add origin ...`, `git push -u origin main`).
3. Nel repository su GitHub vai in **Settings → Pages**.
4. Sotto **Build and deployment**, scegli:
   - **Source**: `Deploy from a branch`
   - **Branch**: `main` / `/ (root)` → clicca **Save**.
5. Dopo ~1 minuto il tuo link pubblico gratuito sarà attivo su:
   `https://<tuo-username>.github.io/ciboagnese/`

---

## 4. Prova subito in locale (Modalità Demo)

Finché `config.js` è vuoto, l'app mostra automaticamente il pulsante **Prova subito in Modalità Demo Locale**, così puoi testare subito login, diario, viste tabellari (giornaliera/settimanale/mensile), esportazione PDF e notifiche di prova.
