-- 0078_fix_finance_sales_rpcs.sql
-- 1. Siết quyền replace_customer_base_balances (0069) — chặn user thường gọi trực tiếp qua RPC
-- 2. Sửa replace_receivable_range (0070) & rebase_debt (0071) — cho phép service_role (API server) gọi mà không bị lỗi auth.uid() = NULL
-- 3. Thêm replace_sales_ranges_atomic — xóa khoảng ngày + chèn sales_rows trong 1 transaction nguyên tử

create or replace function public.replace_customer_base_balances(
  p_rows jsonb,
  p_ngay_moc date
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
begin
  if coalesce(auth.role(), '') <> 'service_role'
     and not public.has_permission('quan_ly_cai_dat') then
    raise exception 'Không có quyền quan_ly_cai_dat';
  end if;

  if p_rows is null or jsonb_array_length(p_rows) = 0 then
    raise exception 'Danh sách số dư rỗng';
  end if;

  perform pg_advisory_xact_lock(hashtext('replace_customer_base_balances'));

  delete from public.customer_base_balance;

  insert into public.customer_base_balance (ma_kh, ten_kh, du_no, ngay_moc, updated_at)
  select
    (x->>'ma_kh')::text,
    coalesce((x->>'ten_kh')::text, ''),
    coalesce((x->>'du_no')::numeric, 0),
    p_ngay_moc,
    now()
  from jsonb_array_elements(p_rows) as x;

  get diagnostics v_count = row_count;

  insert into public.settings(key, value) values ('DEBT_BASE_DATE', p_ngay_moc::text)
  on conflict (key) do update set value = excluded.value;

  return jsonb_build_object('inserted', v_count, 'ngay_moc', p_ngay_moc::text);
end;
$$;

revoke all on function public.replace_customer_base_balances(jsonb, date) from public, authenticated;
grant execute on function public.replace_customer_base_balances(jsonb, date) to service_role;

-- 2. Fix 0070: cho phép service_role gọi từ API server + advisory lock
create or replace function public.replace_receivable_range(
  p_rows jsonb,
  p_min date,
  p_max date
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
begin
  if coalesce(auth.role(), '') <> 'service_role'
     and not public.has_permission('import_tai_chinh')
     and not public.has_permission('quan_ly_cai_dat') then
    raise exception 'Không có quyền import_tai_chinh';
  end if;

  if p_min is null or p_max is null then
    raise exception 'Thiếu khoảng ngày [p_min, p_max]';
  end if;
  if p_min > p_max then
    raise exception 'Khoảng ngày không hợp lệ: % > %', p_min, p_max;
  end if;
  if p_rows is null or jsonb_array_length(p_rows) = 0 then
    raise exception 'Danh sách dòng rỗng';
  end if;

  perform pg_advisory_xact_lock(hashtext('replace_receivable_range'));

  delete from public.receivable_rows
  where ngay between p_min and p_max;

  insert into public.receivable_rows (ngay, so_ct, ma_kh, ten_kh, dien_giai, tk_doi_ung, so_no, so_co, du_dong, import_batch)
  select
    (x->>'ngay')::date,
    coalesce((x->>'so_ct')::text, ''),
    coalesce((x->>'ma_kh')::text, ''),
    coalesce((x->>'ten_kh')::text, ''),
    coalesce((x->>'dien_giai')::text, ''),
    coalesce((x->>'tk_doi_ung')::text, ''),
    coalesce((x->>'so_no')::numeric, 0),
    coalesce((x->>'so_co')::numeric, 0),
    nullif((x->>'du_dong')::text, '')::numeric,
    coalesce((x->>'import_batch')::text, '')
  from jsonb_array_elements(p_rows) as x;

  get diagnostics v_count = row_count;

  return jsonb_build_object('inserted', v_count, 'p_min', p_min::text, 'p_max', p_max::text);
end;
$$;

revoke all on function public.replace_receivable_range(jsonb, date, date) from public, authenticated;
grant execute on function public.replace_receivable_range(jsonb, date, date) to service_role;

-- 3. Fix 0071: cho phép service_role gọi từ API server
create or replace function public.rebase_debt(p_new_base date)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old date;
  v_count int;
begin
  if p_new_base is null then
    raise exception 'Thiếu ngày mốc mới';
  end if;

  if coalesce(auth.role(), '') <> 'service_role'
     and not public.has_permission('quan_ly_cai_dat') then
    raise exception 'Không có quyền quan_ly_cai_dat';
  end if;

  select nullif(value,'')::date into v_old from public.settings where key='DEBT_BASE_DATE';
  if v_old is null then v_old := '2026-01-01'; end if;
  if p_new_base <= v_old then
    raise exception 'Ngày mốc mới (%) phải sau mốc hiện tại (%)', p_new_base, v_old;
  end if;

  perform pg_advisory_xact_lock(hashtext('rebase_debt'));

  with ps as (
    select ma_kh,
           string_agg(distinct ten_kh, ' | ' order by ten_kh) as ten_agg,
           sum(so_no - so_co) as delta
    from public.receivable_rows
    where ngay >= v_old and ngay < p_new_base
      and ma_kh is not null and ma_kh <> ''
    group by ma_kh
  ),
  up as (
    insert into public.customer_base_balance (ma_kh, ten_kh, du_no, ngay_moc, updated_at)
    select
      coalesce(b.ma_kh, p.ma_kh) as ma_kh,
      coalesce(b.ten_kh, p.ten_agg, '') as ten_kh,
      coalesce(b.du_no, 0) + coalesce(p.delta, 0) as du_no,
      p_new_base as ngay_moc,
      now() as updated_at
    from public.customer_base_balance b
    full join ps p on p.ma_kh = b.ma_kh
    on conflict (ma_kh) do update
      set ten_kh = excluded.ten_kh,
          du_no = excluded.du_no,
          ngay_moc = excluded.ngay_moc,
          updated_at = excluded.updated_at
    returning 1
  )
  select count(*) into v_count from up;

  insert into public.settings(key, value) values ('DEBT_BASE_DATE', p_new_base::text)
  on conflict (key) do update set value = excluded.value;

  return jsonb_build_object('old_base', v_old::text, 'new_base', p_new_base::text, 'so_khach', v_count);
end;
$$;

revoke all on function public.rebase_debt(date) from public, authenticated;
grant execute on function public.rebase_debt(date) to service_role;

-- 4. RPC nguyên tử cho import doanh số bán hàng (/api/sales/import)
create or replace function public.replace_sales_ranges_atomic(
  p_ranges jsonb,
  p_rows jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_r jsonb;
  v_count int;
begin
  if coalesce(auth.role(), '') <> 'service_role'
     and not public.has_permission('quan_ly_cai_dat') then
    raise exception 'Không có quyền quan_ly_cai_dat';
  end if;

  if p_ranges is null or jsonb_array_length(p_ranges) = 0 then
    raise exception 'Thiếu khoảng ngày cần ghi đè';
  end if;
  if p_rows is null or jsonb_array_length(p_rows) = 0 then
    raise exception 'Danh sách dòng bán hàng rỗng';
  end if;

  perform pg_advisory_xact_lock(hashtext('replace_sales_ranges_atomic'));

  for v_r in select * from jsonb_array_elements(p_ranges)
  loop
    delete from public.sales_rows
    where sale_month = (v_r->>'sale_month')::text
      and ngay >= (v_r->>'min_ngay')::date
      and ngay <= (v_r->>'max_ngay')::date;
  end loop;

  insert into public.sales_rows (
    so_ct, ngay, sale_month, ma_vt, ten_vt, ma_kh, ten_kh,
    kinh_doanh_raw, kinh_doanh, so_luong, don_gia, thanh_tien,
    vung, hang_sx, nhom_hang, ma_nv
  )
  select
    coalesce((x->>'so_ct')::text, ''),
    (x->>'ngay')::date,
    coalesce((x->>'sale_month')::text, ''),
    coalesce((x->>'ma_vt')::text, ''),
    coalesce((x->>'ten_vt')::text, ''),
    coalesce((x->>'ma_kh')::text, ''),
    coalesce((x->>'ten_kh')::text, ''),
    coalesce((x->>'kinh_doanh_raw')::text, ''),
    coalesce((x->>'kinh_doanh')::text, ''),
    nullif((x->>'so_luong')::text, '')::numeric,
    nullif((x->>'don_gia')::text, '')::numeric,
    coalesce((x->>'thanh_tien')::numeric, 0),
    coalesce((x->>'vung')::text, ''),
    coalesce((x->>'hang_sx')::text, ''),
    coalesce((x->>'nhom_hang')::text, ''),
    coalesce((x->>'ma_nv')::text, '')
  from jsonb_array_elements(p_rows) as x;

  get diagnostics v_count = row_count;
  return jsonb_build_object('inserted', v_count);
end;
$$;

revoke all on function public.replace_sales_ranges_atomic(jsonb, jsonb) from public, authenticated;
grant execute on function public.replace_sales_ranges_atomic(jsonb, jsonb) to service_role;
