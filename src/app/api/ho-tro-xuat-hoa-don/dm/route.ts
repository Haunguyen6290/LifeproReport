import { NextRequest, NextResponse } from 'next/server';
import { checkInvoicePerm, fetchAllRows, getInvoiceAdmin } from '@/lib/ho-tro-xuat-hoa-don/server';

async function ensureCapInCatalog(loai: 1 | 2, ma: string) {
  const clean = ma.trim();
  if (!clean) return;
  try {
    const db = getInvoiceAdmin();
    // Dùng unique index uq_dm_cap_loai_ma_upper (loai, upper(trim(ma))) — bỏ qua lỗi trùng 23505, tránh dính wildcard _ / % của ilike
    const { error } = await db.from('dm_cap').insert({ loai, ma: clean });
    if (error && String((error as any).code) !== '23505') {
      console.error('ensureCapInCatalog error:', error.message);
    }
  } catch { /* bỏ qua nếu bảng chưa tồn tại */ }
}

export async function GET(req: NextRequest) {
  const perm = await checkInvoicePerm(req);
  if (!perm.ok) return NextResponse.json({ error: 'Không có quyền' }, { status: 403 });
  const db = getInvoiceAdmin();
  const [thueRes, thucRes] = await Promise.all([
    fetchAllRows((from, to) => db.from('dm_thue').select('*').order('ma_thue').range(from, to)),
    fetchAllRows((from, to) => db.from('dm_thuc').select('*').order('ma_thuc').range(from, to)),
  ]);
  if (thueRes.error) return NextResponse.json({ error: thueRes.error.message }, { status: 500 });
  if (thucRes.error) return NextResponse.json({ error: thucRes.error.message }, { status: 500 });
  return NextResponse.json({ dm_thue: thueRes.data, dm_thuc: thucRes.data });
}

export async function POST(req: NextRequest) {
  const perm = await checkInvoicePerm(req);
  if (!perm.ok) return NextResponse.json({ error: 'Không có quyền' }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const kind: string = body.kind; // 'thue' | 'thuc'
  if (kind !== 'thue' && kind !== 'thuc') return NextResponse.json({ error: 'kind phải là thue hoặc thuc' }, { status: 400 });
  const ma: string = String(body.ma ?? '').trim();
  const ten: string = String(body.ten ?? '').trim();
  const cap1: string = String(body.cap1 ?? '').trim();
  const cap2: string = String(body.cap2 ?? '').trim();
  const gia: number = Number(body.gia_chua_vat ?? 0);
  const vat: number = Number(body.vat ?? 10);
  if (!ma) return NextResponse.json({ error: 'Thiếu mã' }, { status: 400 });
  const db = getInvoiceAdmin();
  if (kind === 'thue') {
    const { data: ex } = await db.from('dm_thue').select('ma_thue').eq('ma_thue', ma).maybeSingle();
    if (ex) return NextResponse.json({ error: 'Mã đã tồn tại' }, { status: 400 });
    const { error } = await (db as any).from('dm_thue').insert({ ma_thue: ma, ten_thue: ten || ma, cap1, cap2, gia_chua_vat: gia, vat: [0, 5, 8, 10].includes(vat) ? vat : 10 });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  } else {
    const { data: ex } = await db.from('dm_thuc').select('ma_thuc').eq('ma_thuc', ma).maybeSingle();
    if (ex) return NextResponse.json({ error: 'Mã đã tồn tại' }, { status: 400 });
    const { error } = await (db as any).from('dm_thuc').insert({ ma_thuc: ma, ten_thuc: ten || ma, cap1, cap2 });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }
  await Promise.all([ensureCapInCatalog(1, cap1), ensureCapInCatalog(2, cap2)]);
  return NextResponse.json({ ok: true });
}

export async function PUT(req: NextRequest) {
  const perm = await checkInvoicePerm(req);
  if (!perm.ok) return NextResponse.json({ error: 'Không có quyền' }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const kind: string = body.kind;
  if (kind !== 'thue' && kind !== 'thuc') return NextResponse.json({ error: 'kind phải là thue hoặc thuc' }, { status: 400 });
  const ma: string = String(body.ma ?? '').trim();
  if (!ma) return NextResponse.json({ error: 'Thiếu mã' }, { status: 400 });
  const patch: any = {};
  if ('cap1' in body) patch.cap1 = String(body.cap1 ?? '').trim();
  if ('cap2' in body) patch.cap2 = String(body.cap2 ?? '').trim();
  if ('ten' in body) patch[kind === 'thue' ? 'ten_thue' : 'ten_thuc'] = String(body.ten ?? '').trim();
  if (kind === 'thue') {
    if ('gia_chua_vat' in body) patch.gia_chua_vat = Number(body.gia_chua_vat ?? 0);
    if ('vat' in body) { const v = Number(body.vat); if ([0, 5, 8, 10].includes(v)) patch.vat = v; }
  }
  patch.updated_at = new Date().toISOString();
  const db = getInvoiceAdmin();
  const table = kind === 'thue' ? 'dm_thue' : 'dm_thuc';
  const key = kind === 'thue' ? 'ma_thue' : 'ma_thuc';
  const { error } = await (db as any).from(table).update(patch).eq(key, ma);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  await Promise.all([
    patch.cap1 ? ensureCapInCatalog(1, patch.cap1) : Promise.resolve(),
    patch.cap2 ? ensureCapInCatalog(2, patch.cap2) : Promise.resolve(),
  ]);
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const perm = await checkInvoicePerm(req);
  if (!perm.ok) return NextResponse.json({ error: 'Không có quyền' }, { status: 403 });
  const sp = new globalThis.URL(req.url).searchParams;
  const kind = sp.get('kind');
  const ma = sp.get('ma');
  if (kind !== 'thue' && kind !== 'thuc') return NextResponse.json({ error: 'kind phải là thue hoặc thuc' }, { status: 400 });
  if (!ma) return NextResponse.json({ error: 'Thiếu mã' }, { status: 400 });
  const db = getInvoiceAdmin();
  const table = kind === 'thue' ? 'dm_thue' : 'dm_thuc';
  const key = kind === 'thue' ? 'ma_thue' : 'ma_thuc';
  const tonTable = kind === 'thue' ? 'ton_thue_ngay' : 'ton_thuc_ngay';
  const { count } = await (db as any).from(tonTable).select(key, { count: 'exact', head: true }).eq(key, ma).limit(1);
  if ((count ?? 0) > 0) return NextResponse.json({ error: 'Không xóa được — mã còn tồn theo ngày, hãy xóa tồn trước hoặc giữ lại danh mục' }, { status: 400 });
  const { error } = await (db as any).from(table).delete().eq(key, ma);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
