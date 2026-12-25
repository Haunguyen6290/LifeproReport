-- Migration 0085: Lọc đúng mã thuế theo từng kho trong fn_so_ton_4cot (hết lẫn mã HN <-> HCM)
-- - Khi p_kho = 'HN' hoặc 'HCM': chỉ trả về các ma_thue thực sự có trong ton_thue_ngay của kho đó (không lẫn mã MSG-* vào HN hay mã HN vào HCM).
-- - Khi p_kho = 'ALL' (Gộp chung): tự động hợp nhất mã của cả 2 kho (mã trùng thì SUM tồn, mã không trùng thì giữ thành dòng riêng).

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
    INNER JOIN thue_by_ma t ON t.ma_thue = d.ma_thue
    WHERE trim(COALESCE(d.cap1, '')) <> ''
    GROUP BY upper(trim(d.cap1))
  ),
  thuc_agg1 AS (
    SELECT upper(trim(d.cap1)) AS cap1_u, SUM(COALESCE(t.sl_kha_dung, 0)) AS sl
    FROM public.dm_thuc d
    INNER JOIN thuc_by_ma t ON t.ma_thuc = d.ma_thuc
    WHERE trim(COALESCE(d.cap1, '')) <> ''
    GROUP BY upper(trim(d.cap1))
  ),
  thue_agg2 AS (
    SELECT upper(trim(d.cap2)) AS cap2_u, SUM(COALESCE(t.sl_ton, 0)) AS sl
    FROM public.dm_thue d
    INNER JOIN thue_by_ma t ON t.ma_thue = d.ma_thue
    WHERE trim(COALESCE(d.cap2, '')) <> ''
    GROUP BY upper(trim(d.cap2))
  ),
  thuc_agg2 AS (
    SELECT upper(trim(d.cap2)) AS cap2_u, SUM(COALESCE(t.sl_kha_dung, 0)) AS sl
    FROM public.dm_thuc d
    INNER JOIN thuc_by_ma t ON t.ma_thuc = d.ma_thuc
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
  INNER JOIN thue_by_ma tm ON tm.ma_thue = d.ma_thue
  LEFT JOIN thue_agg1 t1 ON t1.cap1_u = upper(trim(d.cap1))
  LEFT JOIN thuc_agg1 r1 ON r1.cap1_u = upper(trim(d.cap1))
  LEFT JOIN thue_agg2 t2 ON t2.cap2_u = upper(trim(d.cap2))
  LEFT JOIN thuc_agg2 r2 ON r2.cap2_u = upper(trim(d.cap2))
  ORDER BY d.ma_thue;
$function$;

REVOKE ALL ON FUNCTION public.fn_so_ton_4cot(date, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_so_ton_4cot(date, text) TO service_role;
