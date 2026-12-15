import { NextRequest, NextResponse } from 'next/server';
import { normMa } from '@/lib/norm-ma';
import { fetchAllPaged, requireActivePerm } from '@/lib/api-auth';
import { createAdminClient } from '@/lib/supabase/admin';

async function fetchAllRows(admin: any, from: string, to: string) {
  const step = 1000;
  const out: Record<string, any>[] = [];
  let offset = 0;
  while (true) {
    const { data, error } = await (admin.from('sales_rows').select('*').gte('ngay', from).lte('ngay', to).order('ngay', { ascending: true }) as any).range(offset, offset + step - 1);
    if (error) {
      if (String(error.message).includes('not find') || String((error as any).code) === 'PGRST205') throw new Error('TABLE_MISSING');
      throw error;
    }
    const chunk = (data ?? []) as Record<string, any>[];
    if (chunk.length === 0) break;
    out.push(...chunk);
    if (chunk.length < step) break;
    offset += step;
    if (out.length > 500000) break; // safety cap
  }
  return out;
}

/** Nhãn sản phẩm chuẩn: "[MÃ] Tên" (Tên đã bỏ phần [MÃ] lặp đầu nếu có). */
function spLabel(maVt: unknown, tenVt: unknown): string {
  const code = String(maVt ?? '').trim();
  const name = String(tenVt ?? '').replace(/^\s*\[[^\]]*\]\s*/, '').trim();
  if (code) return name ? `[${code}] ${name}` : code;
  return name;
}

/** Fallback: kéo hết dòng về rồi tính ở Node — chỉ dùng khi hàm SQL sales_report chưa tồn tại. */
async function nodeFallback(admin: any, from: string, to: string, selKd: string[], selVung: string[], selNhom: string[], selKh: string[], selSp: string[], selMaNorm: string[]) {
  const rows = await fetchAllRows(admin, from, to);
  try {
    const custRes = await fetchAllPaged<{ ma_kh: string; tinh_thanh: string | null }>((f, t) =>
      admin.from('customers').select('ma_kh, tinh_thanh').order('ma_kh').range(f, t),
    );
    const custTinh = new Map<string, string>();
    for (const c of custRes.data) {
      const ma = String(c.ma_kh ?? '').trim();
      const tinh = String(c.tinh_thanh ?? '').trim();
      if (ma && tinh) custTinh.set(ma, tinh);
    }
    for (const r of rows) {
      const ma = String(r.ma_kh ?? '').trim();
      if (ma && custTinh.has(ma)) r.vung = custTinh.get(ma)!;
    }
  } catch {}

  const filtered = rows.filter((r) => {
    if (selKd.length && !selKd.includes(r.kinh_doanh)) return false;
    if (selVung.length && !selVung.includes(r.vung)) return false;
    if (selNhom.length && !selNhom.includes(r.nhom_hang)) return false;
    if (selKh.length && !selKh.includes(r.ten_kh)) return false;
    if (selMaNorm.length && !selMaNorm.includes(normMa(r.ma_kh))) return false;
    if (selSp.length && !(selSp.includes(String(r.ten_vt ?? '')) || selSp.includes(String(r.ma_vt ?? '')) || selSp.includes(spLabel(r.ma_vt, r.ten_vt)))) return false;
    return true;
  });

  const kdOpts = [...new Set(rows.map((r) => r.kinh_doanh).filter(Boolean))].sort();
  const vungOpts = [...new Set(rows.map((r) => r.vung).filter(Boolean))].sort();
  const nhomOpts = [...new Set(rows.map((r) => r.nhom_hang).filter(Boolean))].sort();
  const khOpts = [...new Set(rows.map((r) => r.ten_kh).filter(Boolean))].sort();
  const spOpts = [...new Set(rows.map((r) => spLabel(r.ma_vt, r.ten_vt)).filter(Boolean))].sort();

  const total = filtered.reduce((s, r) => s + Number(r.thanh_tien ?? 0), 0);
  const totalQty = filtered.reduce((s, r) => s + Number(r.so_luong ?? 0), 0);
  const count = filtered.length;
  const soHoaDon = new Set(filtered.map((r) => String(r.so_ct ?? '').trim()).filter(Boolean)).size;
  const soKhachHang = new Set(filtered.map((r) => String(r.ma_kh ?? '').trim()).filter(Boolean)).size;
  const avgValue = soHoaDon > 0 ? total / soHoaDon : 0;

  const kdMap = new Map<string, number>();
  for (const r of filtered) kdMap.set(r.kinh_doanh || '(trống)', (kdMap.get(r.kinh_doanh || '(trống)') ?? 0) + Number(r.thanh_tien ?? 0));
  const byKd = [...kdMap.entries()].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }));

  const vungMap = new Map<string, number>();
  for (const r of filtered) vungMap.set(r.vung || '(không rõ)', (vungMap.get(r.vung || '(không rõ)') ?? 0) + Number(r.thanh_tien ?? 0));
  const byVung = [...vungMap.entries()].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }));

  const nhomMap = new Map<string, number>();
  for (const r of filtered) nhomMap.set(r.nhom_hang || '(không rõ)', (nhomMap.get(r.nhom_hang || '(không rõ)') ?? 0) + Number(r.thanh_tien ?? 0));
  const byNhom = [...nhomMap.entries()].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }));

  const hangMap = new Map<string, number>();
  for (const r of filtered) hangMap.set(r.hang_sx || '(không rõ)', (hangMap.get(r.hang_sx || '(không rõ)') ?? 0) + Number(r.thanh_tien ?? 0));
  const byHang = [...hangMap.entries()].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }));

  const khMap = new Map<string, number>();
  for (const r of filtered) khMap.set(r.ten_kh || r.ma_kh || '(không rõ)', (khMap.get(r.ten_kh || r.ma_kh || '(không rõ)') ?? 0) + Number(r.thanh_tien ?? 0));
  const byKh = [...khMap.entries()].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }));

  const monthMap = new Map<string, { dt: number; hd: Set<string> }>();
  for (const r of filtered) {
    const m = String(r.sale_month ?? '');
    if (!m) continue;
    const cur = monthMap.get(m) ?? { dt: 0, hd: new Set<string>() };
    cur.dt += Number(r.thanh_tien ?? 0);
    const sc = String(r.so_ct ?? '').trim();
    if (sc) cur.hd.add(sc);
    monthMap.set(m, cur);
  }
  const byMonth = [...monthMap.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([m, v]) => ({ m, dt: v.dt, hd: v.hd.size }));

  const spMap = new Map<string, { total: number; qty: number; count: number; label: string }>();
  for (const r of filtered) {
    const key = String(r.ma_vt ?? '').trim() || String(r.ten_vt ?? '').trim() || '(không rõ)';
    const lab = String(r.ma_vt ?? '').trim() ? spLabel(r.ma_vt, r.ten_vt) : String(r.ten_vt ?? '').replace(/^\s*\[[^\]]*\]\s*/, '').trim() || key;
    const cur = spMap.get(key) ?? { total: 0, qty: 0, count: 0, label: lab };
    cur.total += Number(r.thanh_tien ?? 0);
    cur.qty += Number(r.so_luong ?? 0);
    cur.count += 1;
    spMap.set(key, cur);
  }
  const topSp = [...spMap.entries()].sort((a, b) => b[1].total - a[1].total).slice(0, 15).map(([, v]) => ({ label: v.label, total: v.total, qty: v.qty, count: v.count }));
  const topSpQty = [...spMap.entries()].sort((a, b) => b[1].qty - a[1].qty).slice(0, 15).map(([, v]) => ({ label: v.label, total: v.total, qty: v.qty, count: v.count }));

  // Pivot Nhom hang x Thang (khop nhomMonth cua ham SQL; frontend dung bang, tu gop quy khi ky dai)
  const SEP = "";
  const nmMap = new Map();
  for (const r of filtered) {
    const nh = String(r.nhom_hang || "(khong ro)");
    const m = String(r.sale_month || "");
    if (!m) continue;
    const key = nh + SEP + m;
    nmMap.set(key, (nmMap.get(key) ?? 0) + Number(r.thanh_tien ?? 0));
  }
  const nhomMonth = [...nmMap.entries()].map(([k, value]) => {
    const i = k.indexOf(SEP);
    return { nhom: k.slice(0, i), m: k.slice(i + 1), value };
  });

  // Pivot Khach hang x Thang (khop khachMonth cua ham SQL; 3 cot dau co dinh, ten khach wrap)
  const KM_SEP = "";
  const kmMap = new Map();
  for (const r of filtered) {
    const ma = String(r.ma_kh || "").trim();
    const ten = String(r.ten_kh || ma || "(khong ro)").trim();
    const kd = String(r.kinh_doanh || "(trong)").trim();
    const m = String(r.sale_month || "");
    if (!m || !ma) continue;
    const key = ma + KM_SEP + ten + KM_SEP + kd + KM_SEP + m;
    kmMap.set(key, (kmMap.get(key) ?? 0) + Number(r.thanh_tien ?? 0));
  }
  const khachMonth = [...kmMap.entries()].map(([k, value]) => {
    const parts = k.split(KM_SEP);
    return { ma_kh: parts[0], ten_kh: parts[1], kd: parts[2], m: parts[3], value };
  });

  // Pivot San pham x Thang (khop spMonth cua ham SQL; dung cho stacked bar Top-5 SP x 6 thang)
  const SM_SEP = "";
  const smMap = new Map();
  for (const r of filtered) {
    const sp = spLabel(r.ma_vt, r.ten_vt) || "(khong ro)";
    const m = String(r.sale_month || "");
    if (!m) continue;
    const key = sp + SM_SEP + m;
    smMap.set(key, (smMap.get(key) ?? 0) + Number(r.thanh_tien ?? 0));
  }
  const spMonth = [...smMap.entries()].map(([k, value]) => {
    const i = k.indexOf(SM_SEP);
    return { sp: k.slice(0, i), m: k.slice(i + 1), value };
  });

  return {
    total, totalQty, count, soHoaDon, soKhachHang, avgValue,
    byKd, byVung, byNhom, byHang, byKh, byMonth, nhomMonth, khachMonth, spMonth, topSp, topSpQty,
    options: { kd: kdOpts, vung: vungOpts, nhom: nhomOpts, kh: khOpts, sp: spOpts },
    meta: { scanned: rows.length, filtered: filtered.length, engine: 'node' },
  };
}

export async function POST(req: NextRequest) {
  const auth = await requireActivePerm(req, ['bao_cao_ban_hang', 'xem_tai_chinh', 'quan_ly_cai_dat']);
  if (!auth.ok) return NextResponse.json({ error: auth.error || 'Không có quyền' }, { status: auth.status ?? 403 });
  try {
    const body = await req.json();
    const from = String(body.from ?? '').trim();
    const to = String(body.to ?? '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
      return NextResponse.json({ error: 'Thiếu hoặc sai định dạng from/to (YYYY-MM-DD)' }, { status: 400 });
    }
    const selKd: string[] = Array.isArray(body.kd) ? body.kd : [];
    const selVung: string[] = Array.isArray(body.vung) ? body.vung : [];
    const selNhom: string[] = Array.isArray(body.nhom) ? body.nhom : [];
    const selKh: string[] = Array.isArray(body.kh) ? body.kh : [];
    const selSp: string[] = Array.isArray(body.sp) ? body.sp : [];
    const maNorm: string[] = Array.isArray(body.ma_kh_norm)
      ? body.ma_kh_norm.map((s: unknown) => normMa(s)).filter(Boolean)
      : [];

    const admin = createAdminClient();

    // Ưu tiên hàm SQL (DB tự tính — nhanh, chịu tải). Chỉ fallback Node khi RPC chưa tồn tại.
    const { data, error } = await admin.rpc('sales_report', {
      p_from: from, p_to: to,
      p_kd: selKd.length ? selKd : null,
      p_vung: selVung.length ? selVung : null,
      p_nhom: selNhom.length ? selNhom : null,
      p_kh: selKh.length ? selKh : null,
      p_sp: selSp.length ? selSp : null,
      p_ma_kh_norm: maNorm.length ? maNorm : null,
    });
    if (!error && data) {
      return NextResponse.json({ ...(data as any), meta: { ...(data as any).meta, engine: 'sql' } });
    }
    if (error) {
      const code = String((error as any).code ?? '');
      const msg = String((error as any).message ?? '');
      const isMissing = code === 'PGRST202' || code === '42883' || msg.includes('not find') || msg.includes('does not exist');
      if (!isMissing) return NextResponse.json({ error: msg || 'Lỗi truy vấn báo cáo' }, { status: 500 });
    }

    const result = await nodeFallback(admin, from, to, selKd, selVung, selNhom, selKh, selSp, maNorm);
    return NextResponse.json(result);
  } catch (e: any) {
    if (e?.message === 'TABLE_MISSING') {
      return NextResponse.json({ error: 'Bảng sales_rows chưa tồn tại — vui lòng chạy migration 0019_sales_rows.sql trong Supabase SQL Editor.' }, { status: 500 });
    }
    return NextResponse.json({ error: e?.message ?? 'Lỗi query' }, { status: 500 });
  }
}
