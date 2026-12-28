-- Jalankan sekali di Supabase: menu SQL Editor.
create table if not exists usage_log (
  day date primary key,
  cf_requests integer not null default 0,
  ws_messages integer not null default 0,
  fs_reads integer not null default 0,
  fs_writes integer not null default 0,
  db_bytes bigint,
  updated_at timestamptz not null default now()
);
-- Hanya server (service_role) yang boleh membaca dan menulis.
alter table usage_log enable row level security;

create or replace function pantura_db_size() returns bigint
language sql security definer set search_path = public
as $$ select pg_database_size(current_database()) $$;
revoke execute on function pantura_db_size() from public, anon, authenticated;
grant execute on function pantura_db_size() to service_role;
