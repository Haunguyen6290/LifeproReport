import { NextRequest, NextResponse } from 'next/server';
import { requireActivePerm } from '@/lib/api-auth';
import { createAdminClient } from '@/lib/supabase/admin';

export async function GET(req: NextRequest) {
  const auth = await requireActivePerm(req, ['xem_tai_chinh', 'quan_ly_cai_dat']);
  if (!auth.ok) return NextResponse.json({ error: auth.error || 'Không có quyền' }, { status: auth.status ?? 403 });
  const thang = req.nextUrl.searchParams.get('thang') ?? '';
  if (!/^\d{4}-\d{2}$/.test(thang)) {
    return NextResponse.json({ error: 'Thiếu hoặc sai định dạng tháng (YYYY-MM)' }, { status: 400 });
  }
  const { data, error } = await createAdminClient().rpc('finance_unmatched_customers', { p_thang: thang });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}
