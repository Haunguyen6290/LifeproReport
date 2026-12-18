import { NextRequest, NextResponse } from 'next/server';
import { checkInvoicePerm, fetchAllRows, getInvoiceAdmin } from '@/lib/ho-tro-xuat-hoa-don/server';

type CapRow = { id: string; loai: 1 | 2; ma: string; ghi_chu: string; created_at?: string };

export async function GET(req: NextRequest) {
  const perm = await checkInvoicePerm(req);
  if (!perm.ok) return NextResponse.json({ error: 'Không có quyền' }, { status: 403 });

  const db = getInvoiceAdmin();
  const [capRes, thueRes, thucRes] = await Promise.all([
    fetchAllRows<CapRow>((from, to) =>
      db.from('dm_cap').select('id,loai,ma,ghi_chu,created_at').order('ma').range(from, to),
    ),
    fetchAllRows<{ cap1: string | null; cap2: string | null }>((from, to) =>
      db.from('dm_thue').select('cap1,cap2').range(from, to),
    ),
    fetchAllRows<{ cap1: string | null; cap2: string | null }>((from, to) =>
      db.from('dm_thuc').select('cap1,cap2').range(from, to),
    ),
  ]);

  if (capRes.error) return NextResponse.json({ error: capRes.error.message }, { status: 500 });
  if (thueRes.error) return NextResponse.json({ error: thueRes.error.message }, { status: 500 });
  if (thucRes.error) return NextResponse.json({ error: thucRes.error.message }, { status: 500 });

  const thueC1 = new Map<string, number>();
  const thueC2 = new Map<string, number>();
  for (const r of thueRes.data) {
    const c1 = String(r.cap1 ?? '').trim().toUpperCase();
    const c2 = String(r.cap2 ?? '').trim().toUpperCase();
    if (c1) thueC1.set(c1, (thueC1.get(c1) ?? 0) + 1);
    if (c2) thueC2.set(c2, (thueC2.get(c2) ?? 0) + 1);
  }

  const thucC1 = new Map<string, number>();
  const thucC2 = new Map<string, number>();
  for (const r of thucRes.data) {
    const c1 = String(r.cap1 ?? '').trim().toUpperCase();
    const c2 = String(r.cap2 ?? '').trim().toUpperCase();
    if (c1) thucC1.set(c1, (thucC1.get(c1) ?? 0) + 1);
    if (c2) thucC2.set(c2, (thucC2.get(c2) ?? 0) + 1);
  }

  const cap1 = capRes.data
    .filter((r) => Number(r.loai) === 1)
    .map((r) => {
      const k = r.ma.trim().toUpperCase();
      return { ...r, thueCount: thueC1.get(k) ?? 0, thucCount: thucC1.get(k) ?? 0 };
    });

  const cap2 = capRes.data
    .filter((r) => Number(r.loai) === 2)
    .map((r) => {
      const k = r.ma.trim().toUpperCase();
      return { ...r, thueCount: thueC2.get(k) ?? 0, thucCount: thucC2.get(k) ?? 0 };
    });

  return NextResponse.json({ cap1, cap2 });
}

export async function POST(req: NextRequest) {
  const perm = await checkInvoicePerm(req);
  if (!perm.ok) return NextResponse.json({ error: 'Không có quyền' }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const loai = Number(body.loai);
  const ma = String(body.ma ?? '').trim();
  const ghiChu = String(body.ghi_chu ?? '').trim();

  if (loai !== 1 && loai !== 2) {
    return NextResponse.json({ error: 'loai phải là 1 (Cap 1) hoặc 2 (Cap 2)' }, { status: 400 });
  }
  if (!ma) return NextResponse.json({ error: 'Thiếu mã tham chiếu' }, { status: 400 });

  const db = getInvoiceAdmin();
  // Kiểm tra tồn tại không phân biệt hoa/thường
  const existing = await fetchAllRows<CapRow>((from, to) =>
    db.from('dm_cap').select('id,loai,ma,ghi_chu').eq('loai', loai).range(from, to),
  );
  if (existing.error) return NextResponse.json({ error: existing.error.message }, { status: 500 });

  const dup = existing.data.find((r) => r.ma.trim().toUpperCase() === ma.toUpperCase());
  if (dup) {
    return NextResponse.json({ ok: true, row: dup, existed: true });
  }

  const { data, error } = await db
    .from('dm_cap')
    .insert({ loai, ma, ghi_chu: ghiChu })
    .select('id,loai,ma,ghi_chu')
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, row: data, existed: false });
}

export async function PUT(req: NextRequest) {
  const perm = await checkInvoicePerm(req);
  if (!perm.ok) return NextResponse.json({ error: 'Không có quyền' }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const id = String(body.id ?? '').trim();
  const newMa = String(body.ma ?? '').trim();
  const ghiChu = body.ghi_chu !== undefined ? String(body.ghi_chu ?? '').trim() : undefined;

  if (!id || !newMa) return NextResponse.json({ error: 'Thiếu id hoặc mã mới' }, { status: 400 });

  const db = getInvoiceAdmin();
  const { data: oldRow, error: getErr } = await db
    .from('dm_cap')
    .select('id,loai,ma,ghi_chu')
    .eq('id', id)
    .single();
  if (getErr || !oldRow) return NextResponse.json({ error: 'Không tìm thấy Mã Tham Chiếu' }, { status: 404 });

  const oldMa = String((oldRow as CapRow).ma).trim();
  const loai = Number((oldRow as CapRow).loai) as 1 | 2;
  const col = loai === 1 ? 'cap1' : 'cap2';

  const patch: Record<string, unknown> = { ma: newMa, updated_at: new Date().toISOString() };
  if (ghiChu !== undefined) patch.ghi_chu = ghiChu;

  const { data: updated, error: updErr } = await db
    .from('dm_cap')
    .update(patch)
    .eq('id', id)
    .select('id,loai,ma,ghi_chu')
    .single();
  if (updErr) {
    if (String((updErr as any).code) === '23505') {
      return NextResponse.json({ error: `Mã Tham Chiếu "${newMa}" đã tồn tại trong danh mục.` }, { status: 409 });
    }
    return NextResponse.json({ error: updErr.message }, { status: 500 });
  }

  // Đồng bộ tự động sang dm_thue và dm_thuc nếu đổi tên mã
  let syncedThue = 0;
  let syncedThuc = 0;
  if (oldMa !== newMa) {
    const [thueRes, thucRes] = await Promise.all([
      fetchAllRows<{ ma_thue: string; cap1: string | null; cap2: string | null }>((from, to) =>
        db.from('dm_thue').select('ma_thue,cap1,cap2').range(from, to),
      ),
      fetchAllRows<{ ma_thuc: string; cap1: string | null; cap2: string | null }>((from, to) =>
        db.from('dm_thuc').select('ma_thuc,cap1,cap2').range(from, to),
      ),
    ]);
    if (thueRes.error || thucRes.error) {
      return NextResponse.json({ error: (thueRes.error || thucRes.error)!.message }, { status: 500 });
    }
    const oldU = oldMa.toUpperCase();
    const thueIds = thueRes.data.filter((r) => String(r[col] ?? '').trim().toUpperCase() === oldU).map((r) => r.ma_thue);
    const thucIds = thucRes.data.filter((r) => String(r[col] ?? '').trim().toUpperCase() === oldU).map((r) => r.ma_thuc);

    for (let i = 0; i < thueIds.length; i += 500) {
      const chunk = thueIds.slice(i, i + 500);
      const { error } = await db.from('dm_thue').update({ [col]: newMa, updated_at: new Date().toISOString() }).in('ma_thue', chunk);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      syncedThue += chunk.length;
    }
    for (let i = 0; i < thucIds.length; i += 500) {
      const chunk = thucIds.slice(i, i + 500);
      const { error } = await db.from('dm_thuc').update({ [col]: newMa, updated_at: new Date().toISOString() }).in('ma_thuc', chunk);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      syncedThuc += chunk.length;
    }
  }

  return NextResponse.json({ ok: true, row: updated, syncedThue, syncedThuc });
}

export async function DELETE(req: NextRequest) {
  const perm = await checkInvoicePerm(req);
  if (!perm.ok) return NextResponse.json({ error: 'Không có quyền' }, { status: 403 });

  const id = new globalThis.URL(req.url).searchParams.get('id')?.trim() ?? '';
  if (!id) return NextResponse.json({ error: 'Thiếu id' }, { status: 400 });

  const db = getInvoiceAdmin();
  const { data: row } = await db.from('dm_cap').select('id,loai,ma').eq('id', id).single();
  if (!row) return NextResponse.json({ error: 'Không tìm thấy Mã Tham Chiếu' }, { status: 404 });

  const maU = String((row as CapRow).ma).trim().toUpperCase();
  const col = Number((row as CapRow).loai) === 1 ? 'cap1' : 'cap2';

  const [thueRes, thucRes] = await Promise.all([
    fetchAllRows<{ cap1: string | null; cap2: string | null }>((from, to) =>
      db.from('dm_thue').select('cap1,cap2').range(from, to),
    ),
    fetchAllRows<{ cap1: string | null; cap2: string | null }>((from, to) =>
      db.from('dm_thuc').select('cap1,cap2').range(from, to),
    ),
  ]);
  if (thueRes.error || thucRes.error) {
    return NextResponse.json({ error: (thueRes.error || thucRes.error)!.message }, { status: 500 });
  }
  const usedThue = thueRes.data.filter((r) => String(r[col] ?? '').trim().toUpperCase() === maU).length;
  const usedThuc = thucRes.data.filter((r) => String(r[col] ?? '').trim().toUpperCase() === maU).length;

  if (usedThue > 0 || usedThuc > 0) {
    return NextResponse.json(
      { error: `Không thể xóa — đang có ${usedThue} mã Thuế và ${usedThuc} mã Thực dùng Mã Tham Chiếu "${(row as CapRow).ma}".` },
      { status: 409 },
    );
  }

  const { error } = await db.from('dm_cap').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
