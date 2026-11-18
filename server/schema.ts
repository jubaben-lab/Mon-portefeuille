export const SUPABASE_SCHEMA_SQL = `-- Script d'initialisation Mon portefeuille pour Supabase (PostgreSQL + Auth RLS)
-- Copiez et executez ce script dans le SQL Editor de votre projet Supabase.

create extension if not exists pgcrypto;

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  type text not null check (type in ('expense', 'income')),
  color text not null default '#0F172A',
  icon text not null default 'Wallet',
  default_budget numeric(12,2) not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.monthly_budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  month_key text not null,
  category_id uuid not null references public.categories(id) on delete cascade,
  limit_amount numeric(12,2) not null default 0,
  created_at timestamptz not null default now(),
  unique(month_key, category_id)
);

create table if not exists public.recurring_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  type text not null check (type in ('expense', 'income')),
  label text not null,
  amount numeric(12,2) not null check (amount > 0),
  category_id uuid not null references public.categories(id) on delete cascade,
  day_of_month int not null check (day_of_month between 1 and 28),
  start_month text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.payment_methods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  type text not null check (type in ('expense', 'income')),
  amount numeric(12,2) not null check (amount > 0),
  month_key text not null,
  occurred_on date not null,
  label text not null,
  payment_method text not null default '',
  note text not null default '',
  category_id uuid not null references public.categories(id) on delete cascade,
  recurring_rule_id uuid references public.recurring_rules(id) on delete set null,
  created_at timestamptz not null default now()
);

-- Migration douce si les tables existaient deja sans colonne user_id ou payment_method
alter table public.categories add column if not exists user_id uuid default auth.uid() references auth.users(id) on delete cascade;
alter table public.payment_methods add column if not exists user_id uuid default auth.uid() references auth.users(id) on delete cascade;
alter table public.monthly_budgets add column if not exists user_id uuid default auth.uid() references auth.users(id) on delete cascade;
alter table public.recurring_rules add column if not exists user_id uuid default auth.uid() references auth.users(id) on delete cascade;
alter table public.transactions add column if not exists user_id uuid default auth.uid() references auth.users(id) on delete cascade;
alter table public.transactions add column if not exists payment_method text not null default '';

create unique index if not exists transactions_recurring_month_uidx
  on public.transactions (recurring_rule_id, month_key)
  where recurring_rule_id is not null;

create table if not exists public.budget_alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  month_key text not null,
  category_id uuid not null references public.categories(id) on delete cascade,
  threshold int not null check (threshold in (80, 100)),
  spent_amount numeric(12,2) not null,
  limit_amount numeric(12,2) not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now(),
  unique(month_key, category_id, threshold)
);

alter table public.budget_alerts add column if not exists user_id uuid default auth.uid() references auth.users(id) on delete cascade;

-- Activation de Row Level Security (RLS) par utilisateur
alter table public.categories enable row level security;
alter table public.payment_methods enable row level security;
alter table public.monthly_budgets enable row level security;
alter table public.recurring_rules enable row level security;
alter table public.transactions enable row level security;
alter table public.budget_alerts enable row level security;

drop policy if exists "categories_owner" on public.categories;
create policy "categories_owner" on public.categories
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "payment_methods_owner" on public.payment_methods;
create policy "payment_methods_owner" on public.payment_methods
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "monthly_budgets_owner" on public.monthly_budgets;
create policy "monthly_budgets_owner" on public.monthly_budgets
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "recurring_rules_owner" on public.recurring_rules;
create policy "recurring_rules_owner" on public.recurring_rules
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "transactions_owner" on public.transactions;
create policy "transactions_owner" on public.transactions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "budget_alerts_owner" on public.budget_alerts;
create policy "budget_alerts_owner" on public.budget_alerts
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
`;
