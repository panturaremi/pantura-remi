-- Server cadangan: kondisi room. Hanya Edge Function (service role) yang boleh membaca dan menulis.
create table if not exists public.remi_rooms (
  code text primary key,
  version int not null default 0,
  state jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.remi_rooms enable row level security;
