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
  check (kind in ('employees', 'attendance', 'leaves', 'shifts', 'ats_positions', 'ats_candidates'));

create unique index if not exists ams_one_checkin_per_employee_per_day
  on public.ams_records ((record->>'employeeId'), (record->>'date'))
  where kind = 'attendance';

create unique index if not exists ams_unique_employee_code
  on public.ams_records ((record->>'code'))
  where kind = 'employees';

alter table public.ams_records enable row level security;

drop policy if exists "Public can read shared attendance records" on public.ams_records;
create policy "Public can read shared attendance records"
  on public.ams_records for select to anon, authenticated using (true);

drop policy if exists "Public can add shared attendance records" on public.ams_records;
create policy "Public can add shared attendance records"
  on public.ams_records for insert to anon, authenticated with check (true);

drop policy if exists "Public can change shared attendance records" on public.ams_records;
create policy "Public can change shared attendance records"
  on public.ams_records for update to anon, authenticated using (true) with check (true);

drop policy if exists "Public can delete shared attendance records" on public.ams_records;
create policy "Public can delete shared attendance records"
  on public.ams_records for delete to anon, authenticated using (true);

grant select, insert, update, delete on public.ams_records to anon, authenticated;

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
