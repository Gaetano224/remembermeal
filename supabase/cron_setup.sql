-- Attiva le estensioni pg_cron e pg_net in Supabase (Database -> Extensions)
-- Poi sostituisci TUO-PROJECT-REF e TUA-STRINGA-SEGRETA ed esegui nell'SQL Editor:

select cron.schedule(
  'send-meal-reminders-every-minute',
  '* * * * *',
  $$
  select
    net.http_post(
      url := 'https://TUO-PROJECT-REF.supabase.co/functions/v1/send-reminders',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', 'TUA-STRINGA-SEGRETA'
      ),
      body := '{}'::jsonb
    );
  $$
);
