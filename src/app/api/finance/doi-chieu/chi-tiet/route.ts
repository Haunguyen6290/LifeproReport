import { NextRequest, NextResponse } from 'next/server';
import { requireActivePerm } from '@/lib/api-auth';
import { createAdminClient } from '@/lib/supabase/admin';

export async function GET(req: NextRequest) {
  const auth = await requireActivePerm(req, ['xem_tai_chinh', 'quan_ly_cai_dat']);
  if (!auth.ok) return NextResponse.json({ error: auth.error || 'Không có quyền' }, { status: auth.status ?? 403 });

  const soCt = req.nextUrl.searchParams.get('so_ct') ?? '';
  if (!soCt) return NextResponse.json({ error: 'Thiếu số chứng từ' }, { status: 400 });

  const db = createAdminClient();
  const { data, error } = await db.from('sales_rows').select('ma_vt,ten_vt,so_luong,don_gia,thanh_tien').eq('so_ct', soCt).order('id').limit(100);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ items: data ?? [] });
}
