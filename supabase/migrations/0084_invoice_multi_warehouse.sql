-- Migration 0084: Hỗ trợ tách kho (HN = Hà Nội, HCM = TP.HCM) cho Hỗ trợ xuất hóa đơn
-- Giữ nguyên 100% dữ liệu hiện tại (mặc định kho = 'HN'), dùng chung Danh mục (dm_thue, dm_thuc, dm_cap).
--
-- Thay đổi:
--   1. Thêm cột kho (DEFAULT 'HN', CHECK IN ('HN', 'HCM')) vào ton_thue_ngay, ton_thuc_ngay, hoa_don_xuat.
--   2. Cập nhật khóa chính của ton_thue_ngay -> (ngay, kho, ma_thue) và ton_thuc_ngay -> (ngay, kho, ma_thuc).
--   3. Thêm index (ngay, kho) cho hoa_don_xuat và (kho, ngay DESC) cho ton_thue_ngay / ton_thuc_ngay.
--   4. Cập nhật RPC public.fn_so_ton_4cot(p_ngay date, p_kho text DEFAULT 'HN'):
--      - Hỗ trợ 'HN', 'HCM', và 'ALL' (gộp chung: lấy ngày tồn mới nhất <= p_ngay của riêng từng kho rồi cộng dồn).
--      - Chỉ cấp GRANT EXECUTE cho service_role (không cấp authenticated để bảo vệ RLS 0077).

ALTER TABLE public.ton_thue_ngay
  ADD COLUMN IF NOT EXISTS kho text NOT NULL DEFAULT 'HN';

ALTER TABLE public.ton_thuc_ngay
  ADD COLUMN IF NOT EXISTS kho text NOT NULL DEFAULT 'HN';

ALTER TABLE public.hoa_don_xuat
  ADD COLUMN IF NOT EXISTS kho text NOT NULL DEFAULT 'HN';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ton_thue_ngay_kho_chk') THEN
    ALTER TABLE public.ton_thue_ngay ADD CONSTRAINT ton_thue_ngay_kho_chk CHECK (kho IN ('HN', 'HCM'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ton_thuc_ngay_kho_chk') THEN
    ALTER TABLE public.ton_thuc_ngay ADD CONSTRAINT ton_thuc_ngay_kho_chk CHECK (kho IN ('HN', 'HCM'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hoa_don_xuat_kho_chk') THEN
    ALTER TABLE public.hoa_don_xuat ADD CONSTRAINT hoa_don_xuat_kho_chk CHECK (kho IN ('HN', 'HCM'));
  END IF;
END $$;

ALTER TABLE public.ton_thue_ngay DROP CONSTRAINT IF EXISTS ton_thue_ngay_pkey;
ALTER TABLE public.ton_thue_ngay ADD PRIMARY KEY (ngay, kho, ma_thue);

ALTER TABLE public.ton_thuc_ngay DROP CONSTRAINT IF EXISTS ton_thuc_ngay_pkey;
ALTER TABLE public.ton_thuc_ngay ADD PRIMARY KEY (ngay, kho, ma_thuc);

CREATE INDEX IF NOT EXISTS idx_hoa_don_xuat_ngay_kho ON public.hoa_don_xuat (ngay, kho);
CREATE INDEX IF NOT EXISTS idx_ton_thue_ngay_kho_ngay ON public.ton_thue_ngay (kho, ngay DESC);
CREATE INDEX IF NOT EXISTS idx_ton_thuc_ngay_kho_ngay ON public.ton_thuc_ngay (kho, ngay DESC);

DROP FUNCTION IF EXISTS public.fn_so_ton_4cot(date);

CREATE OR REPLACE FUNCTION public.fn_so_ton_4cot(
  p_ngay date DEFAULT CURRENT_DATE,
  p_kho text DEFAULT 'HN'
)
RETURNS TABLE(
  ma_thue text,
  ten_thue text,
  cap1 text,
  cap2 text,
  ton_thue1 numeric,
  ton_thuc1 numeric,
  ton_thue2 numeric,
  ton_thuc2 numeric,
  thua numeric
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  WITH params AS (
    SELECT upper(COALESCE(NULLIF(trim(p_kho), ''), 'HN')) AS k
  ),
  latest_thue_per_kho AS (
    SELECT kho, MAX(ngay) AS eff_ngay
    FROM public.ton_thue_ngay
    WHERE ngay <= p_ngay
    GROUP BY kho
  ),
  latest_thuc_per_kho AS (
    SELECT kho, MAX(ngay) AS eff_ngay
    FROM public.ton_thuc_ngay
    WHERE ngay <= p_ngay
    GROUP BY kho
  ),
  thue_by_ma AS (
    SELECT t.ma_thue, SUM(COALESCE(t.sl_ton, 0)) AS sl_ton
    FROM public.ton_thue_ngay t
    CROSS JOIN params p
    LEFT JOIN latest_thue_per_kho lt ON lt.kho = t.kho
    WHERE (p.k = 'ALL' AND t.ngay = lt.eff_ngay)
       OR (p.k <> 'ALL' AND t.kho = p.k AND t.ngay = p_ngay)
    GROUP BY t.ma_thue
  ),
  thuc_by_ma AS (
    SELECT t.ma_thuc, SUM(COALESCE(t.sl_kha_dung, 0)) AS sl_kha_dung
    FROM public.ton_thuc_ngay t
    CROSS JOIN params p
    LEFT JOIN latest_thuc_per_kho lr ON lr.kho = t.kho
    WHERE (p.k = 'ALL' AND t.ngay = lr.eff_ngay)
       OR (p.k <> 'ALL' AND t.kho = p.k AND t.ngay = p_ngay)
    GROUP BY t.ma_thuc
  ),
  thue_agg1 AS (
    SELECT upper(trim(d.cap1)) AS cap1_u, SUM(COALESCE(t.sl_ton, 0)) AS sl
    FROM public.dm_thue d
    LEFT JOIN thue_by_ma t ON t.ma_thue = d.ma_thue
    WHERE trim(COALESCE(d.cap1, '')) <> ''
    GROUP BY upper(trim(d.cap1))
  ),
  thuc_agg1 AS (
    SELECT upper(trim(d.cap1)) AS cap1_u, SUM(COALESCE(t.sl_kha_dung, 0)) AS sl
    FROM public.dm_thuc d
    LEFT JOIN thuc_by_ma t ON t.ma_thuc = d.ma_thuc
    WHERE trim(COALESCE(d.cap1, '')) <> ''
    GROUP BY upper(trim(d.cap1))
  ),
  thue_agg2 AS (
    SELECT upper(trim(d.cap2)) AS cap2_u, SUM(COALESCE(t.sl_ton, 0)) AS sl
    FROM public.dm_thue d
    LEFT JOIN thue_by_ma t ON t.ma_thue = d.ma_thue
    WHERE trim(COALESCE(d.cap2, '')) <> ''
    GROUP BY upper(trim(d.cap2))
  ),
  thuc_agg2 AS (
    SELECT upper(trim(d.cap2)) AS cap2_u, SUM(COALESCE(t.sl_kha_dung, 0)) AS sl
    FROM public.dm_thuc d
    LEFT JOIN thuc_by_ma t ON t.ma_thuc = d.ma_thuc
    WHERE trim(COALESCE(d.cap2, '')) <> ''
    GROUP BY upper(trim(d.cap2))
  )
  SELECT
    d.ma_thue,
    d.ten_thue,
    d.cap1,
    d.cap2,
    CASE WHEN trim(COALESCE(d.cap1, '')) <> '' THEN COALESCE(t1.sl, 0) ELSE COALESCE(tm.sl_ton, 0) END AS ton_thue1,
    CASE WHEN trim(COALESCE(d.cap1, '')) <> '' THEN COALESCE(r1.sl, 0) ELSE 0 END AS ton_thuc1,
    CASE WHEN trim(COALESCE(d.cap2, '')) <> '' THEN COALESCE(t2.sl, 0) ELSE NULL END AS ton_thue2,
    CASE WHEN trim(COALESCE(d.cap2, '')) <> '' THEN COALESCE(r2.sl, 0) ELSE NULL END AS ton_thuc2,
    (CASE WHEN trim(COALESCE(d.cap1, '')) <> '' THEN COALESCE(t1.sl, 0) ELSE COALESCE(tm.sl_ton, 0) END)
      - (CASE WHEN trim(COALESCE(d.cap1, '')) <> '' THEN COALESCE(r1.sl, 0) ELSE 0 END) AS thua
  FROM public.dm_thue d
  LEFT JOIN thue_by_ma tm ON tm.ma_thue = d.ma_thue
  LEFT JOIN thue_agg1 t1 ON t1.cap1_u = upper(trim(d.cap1))
  LEFT JOIN thuc_agg1 r1 ON r1.cap1_u = upper(trim(d.cap1))
  LEFT JOIN thue_agg2 t2 ON t2.cap2_u = upper(trim(d.cap2))
  LEFT JOIN thuc_agg2 r2 ON r2.cap2_u = upper(trim(d.cap2))
  ORDER BY d.ma_thue;
$function$;

REVOKE ALL ON FUNCTION public.fn_so_ton_4cot(date, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_so_ton_4cot(date, text) TO service_role;
