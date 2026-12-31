begin;

create table if not exists public.ams_records (
  kind text not null,
  id text not null,
  record jsonb not null check (jsonb_typeof(record) = 'object'),
  primary key (kind, id)
);

alter table public.ams_records
  drop constraint if exists ams_records_kind_check;

alter table public.ams_records
  add constraint ams_records_kind_check
  check (kind in ('employees', 'attendance', 'leaves', 'shifts', 'stations', 'ats_positions', 'ats_candidates'));

create unique index if not exists ams_one_checkin_per_employee_per_day
  on public.ams_records ((record->>'employeeId'), (record->>'date'))
  where kind = 'attendance';

create unique index if not exists ams_unique_employee_code
  on public.ams_records ((record->>'code'))
  where kind = 'employees';

create unique index if not exists ams_unique_station_code
  on public.ams_records (upper(record->>'code'))
  where kind = 'stations';

-- One station to start from; the rest are added in the Stations tab
insert into public.ams_records (kind, id, record)
select 'stations', 'STN-HQ', '{"id": "STN-HQ", "code": "HQ", "name": "Head Office", "city": "", "address": "", "status": "Active", "isDefault": true}'
where not exists (select 1 from public.ams_records where kind = 'stations');

alter table public.ams_records enable row level security;

-- Access is by role: 'admin', 'hr' or 'operator' in the account's app_metadata, which users
-- cannot edit. Accounts without a role, and anyone not signed in, get nothing.
-- The role is read from the account itself rather than the sign-in token, so changing a role
-- or disabling an account takes effect immediately. It only ever reports the caller's own role.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create or replace function private.app_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select u.raw_app_meta_data ->> 'role'
  from auth.users u
  where u.id = (select auth.uid())
    and (u.banned_until is null or u.banned_until < now())
$$;

revoke all on function private.app_role() from public, anon;
grant execute on function private.app_role() to authenticated;

-- The station an operator account is locked to, or null if it may record for any station
create or replace function private.app_station()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select nullif(u.raw_app_meta_data ->> 'station_id', '')
  from auth.users u
  where u.id = (select auth.uid())
$$;

revoke all on function private.app_station() from public, anon;
grant execute on function private.app_station() to authenticated;

drop policy if exists "Public can read shared attendance records" on public.ams_records;
drop policy if exists "Public can add shared attendance records" on public.ams_records;
drop policy if exists "Public can change shared attendance records" on public.ams_records;
drop policy if exists "Public can delete shared attendance records" on public.ams_records;

revoke all on public.ams_records from anon, authenticated;
grant select, insert, update, delete on public.ams_records to authenticated;

drop policy if exists "HR can manage all records" on public.ams_records;
create policy "HR can manage all records"
  on public.ams_records for all to authenticated
  using ((select private.app_role()) in ('admin', 'hr'))
  with check ((select private.app_role()) in ('admin', 'hr'));

drop policy if exists "Operators can read kiosk records" on public.ams_records;
create policy "Operators can read kiosk records"
  on public.ams_records for select to authenticated
  using (
    (select private.app_role()) = 'operator'
    and kind in ('employees', 'attendance', 'shifts', 'stations')
  );

-- Kiosks may only write around today; a day either side covers time zones and night shifts.
-- A kiosk locked to a station must put that station on the check-in or the check-out. Saving a
-- check-out is an upsert, so both the insert and the update rule apply to it.
drop policy if exists "Operators can check in" on public.ams_records;
create policy "Operators can check in"
  on public.ams_records for insert to authenticated
  with check (
    (select private.app_role()) = 'operator'
    and kind = 'attendance'
    and record ->> 'date' between (current_date - 1)::text and (current_date + 1)::text
    and (
      (select private.app_station()) is null
      or (select private.app_station()) in (record ->> 'stationId', record ->> 'checkOutStationId')
    )
  );

drop policy if exists "Operators can check out" on public.ams_records;
create policy "Operators can check out"
  on public.ams_records for update to authenticated
  using (
    (select private.app_role()) = 'operator'
    and kind = 'attendance'
    and record ->> 'date' between (current_date - 1)::text and (current_date + 1)::text
  )
  with check (
    (select private.app_role()) = 'operator'
    and kind = 'attendance'
    and record ->> 'date' between (current_date - 1)::text and (current_date + 1)::text
    and (
      (select private.app_station()) is null
      or (select private.app_station()) in (record ->> 'stationId', record ->> 'checkOutStationId')
    )
  );

-- CV files: private bucket, HR only
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cvs', 'cvs', false, 10485760, array[
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain', 'image/png', 'image/jpeg', 'image/gif', 'image/webp'
])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "HR can read CVs" on storage.objects;
create policy "HR can read CVs"
  on storage.objects for select to authenticated
  using (bucket_id = 'cvs' and (select private.app_role()) in ('admin', 'hr'));

drop policy if exists "HR can upload CVs" on storage.objects;
create policy "HR can upload CVs"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'cvs' and (select private.app_role()) in ('admin', 'hr'));

drop policy if exists "HR can delete CVs" on storage.objects;
create policy "HR can delete CVs"
  on storage.objects for delete to authenticated
  using (bucket_id = 'cvs' and (select private.app_role()) in ('admin', 'hr'));

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'ams_records'
  ) then
    alter publication supabase_realtime add table public.ams_records;
  end if;
end
$$;

commit;
