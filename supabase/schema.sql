-- Schema Diario Alimentare (Supabase / Postgres)

-- 1. Tabella pasti (nessun campo descrittivo obbligatorio)
create table if not exists public.meal_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_date date not null,
  meal_type text not null check (meal_type in ('colazione', 'pranzo', 'cena')),
  food text not null default '',
  symptoms text not null default '',
  mood text not null default '',
  context text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, entry_date, meal_type)
);

create index if not exists idx_meal_entries_user_date
  on public.meal_entries (user_id, entry_date);

-- 2. Impostazioni orari notifiche per utente
create table if not exists public.notification_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  colazione_enabled boolean not null default true,
  colazione_time text not null default '08:00',
  pranzo_enabled boolean not null default true,
  pranzo_time text not null default '14:00',
  cena_enabled boolean not null default true,
  cena_time text not null default '23:00',
  timezone text not null default 'Europe/Rome',
  updated_at timestamptz not null default now()
);

-- 3. Iscrizioni Web Push dei dispositivi dell'utente
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_push_subscriptions_user
  on public.push_subscriptions (user_id);

-- 4. Log invii per evitare notifiche duplicate nello stesso giorno
create table if not exists public.notification_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  sent_date date not null,
  meal_type text not null check (meal_type in ('colazione', 'pranzo', 'cena')),
  sent_at timestamptz not null default now(),
  unique (user_id, sent_date, meal_type)
);

-- Row Level Security (best practices: TO authenticated + (select auth.uid()))
alter table public.meal_entries enable row level security;
alter table public.notification_settings enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.notification_logs enable row level security;

create policy "Utenti gestiscono i propri pasti"
  on public.meal_entries
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Utenti gestiscono le proprie impostazioni"
  on public.notification_settings
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Utenti gestiscono i propri dispositivi push"
  on public.push_subscriptions
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Utenti leggono i propri log notifiche"
  on public.notification_logs
  for select
  to authenticated
  using ((select auth.uid()) = user_id);
