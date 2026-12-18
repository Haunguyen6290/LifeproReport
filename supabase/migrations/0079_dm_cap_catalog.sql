-- 0079_dm_cap_catalog.sql
-- Bảng danh mục Mã Tham Chiếu chuẩn (loai = 1: Cap 1, loai = 2: Cap 2)
-- Tự động seed toàn bộ cap1 / cap2 đang dùng từ dm_thue và dm_thuc.

create table if not exists public.dm_cap (
  id uuid primary key default gen_random_uuid(),
  loai smallint not null check (loai in (1, 2)),
  ma text not null,
  ghi_chu text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists uq_dm_cap_loai_ma_upper
  on public.dm_cap (loai, upper(trim(ma)));

create index if not exists idx_dm_cap_loai on public.dm_cap (loai);

alter table public.dm_cap enable row level security;

drop policy if exists "dm_cap_sel" on public.dm_cap;
create policy "dm_cap_sel" on public.dm_cap
  for select to authenticated
  using (
    public.has_permission('quan_ly_cai_dat')
    or public.has_permission('ke_toan')
    or public.has_permission('xem_tai_chinh')
  );

drop policy if exists "dm_cap_all" on public.dm_cap;
create policy "dm_cap_all" on public.dm_cap
  for all to authenticated
  using (
    public.has_permission('quan_ly_cai_dat')
    or public.has_permission('ke_toan')
    or public.has_permission('xem_tai_chinh')
  )
  with check (
    public.has_permission('quan_ly_cai_dat')
    or public.has_permission('ke_toan')
    or public.has_permission('xem_tai_chinh')
  );

-- Seed Cap 1 từ dm_thue và dm_thuc
insert into public.dm_cap (loai, ma)
select distinct on (upper(trim(val))) 1, trim(val)
from (
  select cap1 as val from public.dm_thue where nullif(trim(cap1), '') is not null
  union all
  select cap1 as val from public.dm_thuc where nullif(trim(cap1), '') is not null
) s
order by upper(trim(val)), trim(val)
on conflict do nothing;

-- Seed Cap 2 từ dm_thue và dm_thuc
insert into public.dm_cap (loai, ma)
select distinct on (upper(trim(val))) 2, trim(val)
from (
  select cap2 as val from public.dm_thue where nullif(trim(cap2), '') is not null
  union all
  select cap2 as val from public.dm_thuc where nullif(trim(cap2), '') is not null
) s
order by upper(trim(val)), trim(val)
on conflict do nothing;
