-- 0077_tighten_invoice_rls.sql
-- Siết RLS SELECT trên các bảng Hỗ trợ xuất hóa đơn & AMIS:
-- Trước đây dùng USING (true) cho mọi user authenticated; giờ giới hạn đúng nhóm có quyền
-- quan_ly_cai_dat | ke_toan | xem_tai_chinh để nhân viên ngoài bộ phận không đọc được dữ liệu thuế/hóa đơn.

-- dm_thue
drop policy if exists "dm_thue_sel" on public.dm_thue;
create policy "dm_thue_sel" on public.dm_thue
  for select to authenticated
  using (
    public.has_permission('quan_ly_cai_dat')
    or public.has_permission('ke_toan')
    or public.has_permission('xem_tai_chinh')
  );

-- dm_thuc
drop policy if exists "dm_thuc_sel" on public.dm_thuc;
create policy "dm_thuc_sel" on public.dm_thuc
  for select to authenticated
  using (
    public.has_permission('quan_ly_cai_dat')
    or public.has_permission('ke_toan')
    or public.has_permission('xem_tai_chinh')
  );

-- ton_thue_ngay
drop policy if exists "ton_thue_sel" on public.ton_thue_ngay;
create policy "ton_thue_sel" on public.ton_thue_ngay
  for select to authenticated
  using (
    public.has_permission('quan_ly_cai_dat')
    or public.has_permission('ke_toan')
    or public.has_permission('xem_tai_chinh')
  );

-- ton_thuc_ngay
drop policy if exists "ton_thuc_sel" on public.ton_thuc_ngay;
create policy "ton_thuc_sel" on public.ton_thuc_ngay
  for select to authenticated
  using (
    public.has_permission('quan_ly_cai_dat')
    or public.has_permission('ke_toan')
    or public.has_permission('xem_tai_chinh')
  );

-- hoa_don_xuat
drop policy if exists "hd_sel" on public.hoa_don_xuat;
create policy "hd_sel" on public.hoa_don_xuat
  for select to authenticated
  using (
    public.has_permission('quan_ly_cai_dat')
    or public.has_permission('ke_toan')
    or public.has_permission('xem_tai_chinh')
  );

-- amis_sales_rows
drop policy if exists "amis_sel" on public.amis_sales_rows;
create policy "amis_sel" on public.amis_sales_rows
  for select to authenticated
  using (
    public.has_permission('quan_ly_cai_dat')
    or public.has_permission('ke_toan')
    or public.has_permission('xem_tai_chinh')
  );
