'use client';
import { useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import { supabase } from '@/lib/supabase/client';
import { RequireAuth, useAuth } from '@/components/RequireAuth';
import { AppSidebar } from '@/components/AppSidebar';
import { mapTable } from '@/lib/import-map';
import { normText } from '@/lib/format';
import { applyImportRules, type ImportResult } from '@/lib/customers';
import { notifyTelegram } from '@/lib/notify';
import { customerPatch } from '@/lib/customer-patch';

type Preview = ImportResult & { total: number };

function Screen() {
  const { userId, username, can } = useAuth();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [fileName, setFileName] = useState('upload');
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [assigningMa, setAssigningMa] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [users, setUsers] = useState<{ id: string; username: string; full_name: string }[]>([]);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from('profiles').select('id, username, full_name').eq('status', 'ACTIVE');
      setUsers((data ?? []) as { id: string; username: string; full_name: string }[]);
    })();
  }, []);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    setMsg(''); setErrMsg(''); setPreview(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) { setErrMsg('File quá lớn (tối đa 10MB).'); return; }
    setFileName(file.name);
    setReading(true);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      if (!ws) throw new Error('File không có sheet dữ liệu.');
      const table = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: '' });
      const mapped = mapTable(table);
      const existing: { ma_kh: string; sdt: string }[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.from('customers').select('ma_kh, sdt').order('ma_kh').range(from, from + 999);
        if (error) throw new Error(error.message);
        existing.push(...((data ?? []) as { ma_kh: string; sdt: string }[]));
        if ((data ?? []).length < 1000) break;
      }
      const { data: freshUsers } = await supabase.from('profiles').select('id, username, full_name').eq('status', 'ACTIVE');
      const maSet = new Set(existing.map((x) => x.ma_kh));
      const sdtMap: Record<string, string> = {};
      for (const r of existing) {
        for (const n of String(r.sdt || '').split(/[,;/]+/)) { const d = n.replace(/\D+/g, ''); if (d) sdtMap[d] = r.ma_kh; }
      }
      const typedUsers = (freshUsers ?? []) as { id: string; username: string; full_name: string }[];
      const freshKnown = new Set([
        ...typedUsers.map((u) => u.username.toLowerCase()),
        ...typedUsers.map((u) => normText(u.full_name)),
      ]);
      if (freshUsers) setUsers(typedUsers);
      const res = applyImportRules(mapped, maSet, sdtMap, freshKnown);
      setPreview({ ...res, total: mapped.length });
    } catch (err: unknown) {
      setErrMsg(err instanceof Error ? err.message : 'Không đọc được file Excel');
    } finally {
      setReading(false);
    }
  }

  async function doImport() {
    if (!preview || busy) return;
    setBusy(true); setMsg(''); setErrMsg('');
    try {
      const [{ data: cat }, { data: freshUsersForImport }] = await Promise.all([
        supabase.from('categories').select('id, category_items(id,name)').eq('slug', 'trang_thai_kh').single(),
        supabase.from('profiles').select('id, username, full_name').eq('status', 'ACTIVE'),
      ]);
      const statusByName = new Map<string, string>(((cat as any)?.category_items ?? []).map((i: any) => [i.name, i.id]));
      const usersForMap = (freshUsersForImport ?? []) as { id: string; username: string; full_name: string }[];
      const userByName = new Map<string, string>([
        ...usersForMap.map((u) => [u.username.toLowerCase(), u.id] as const),
        ...usersForMap.map((u) => [normText(u.full_name), u.id] as const),
      ]);
      function findUserId(raw: string): string | null {
        const k = String(raw ?? '').trim();
        if (!k) return null;
        const a = userByName.get(k.toLowerCase()) ?? userByName.get(normText(k));
        if (a) return a;
        const nk = normText(k);
        for (const u of usersForMap) if (normText(u.full_name).includes(nk) || nk.includes(normText(u.full_name))) return u.id;
        return null;
      }

      let addedCount = 0;
      let insertFailed = 0;
      // 1) Batch insert nhóm khớp Kinh doanh (100 dòng/lô, fallback từng dòng nếu trùng)
      const addedPayloads = preview.added.map((it) => ({
        ma_kh: it.MaKH, ten_kh: it.TenKH, assigned_to: findUserId(it.KinhDoanh ?? '') ?? userId, sdt: it.SDT,
        facebook: it.Facebook ?? '', google_maps: it.GoogleMaps ?? '',
        dia_chi: it.DiaChi ?? '', quan_huyen: it.QuanHuyen ?? '', tinh_thanh: it.TinhTP ?? '',
        nguoi_quyet_dinh: it.NguoiQuyetDinh ?? '', chuc_vu: it.ChucVu ?? '',
        status_id: statusByName.get(it.TrangThai) ?? statusByName.get('Đang theo dõi') ?? null, ghi_chu: it.GhiChu ?? '',
        created_by: userId, updated_by: userId,
      }));
      for (let i = 0; i < addedPayloads.length; i += 100) {
        const chunk = addedPayloads.slice(i, i + 100);
        const { error } = await supabase.from('customers').insert(chunk);
        if (!error) {
          addedCount += chunk.length;
        } else {
          for (const row of chunk) {
            const { error: e2 } = await supabase.from('customers').insert(row);
            if (!e2) addedCount++; else insertFailed++;
          }
        }
      }

      // 2) Nhóm chờ gán
      let pendingImported = 0;
      const pendingPayloads = preview.pending.map((p) => {
        const it = p.data;
        return {
          ma_kh: p.MaKH, ten_kh: p.ten, assigned_to: findUserId(p.kinhDoanh ?? it.KinhDoanh ?? '') ?? userId, sdt: p.sdt,
          facebook: it.Facebook ?? '', google_maps: it.GoogleMaps ?? '',
          dia_chi: it.DiaChi ?? '', quan_huyen: it.QuanHuyen ?? '', tinh_thanh: it.TinhTP ?? '',
          nguoi_quyet_dinh: it.NguoiQuyetDinh ?? '', chuc_vu: it.ChucVu ?? '',
          status_id: statusByName.get(it.TrangThai) ?? statusByName.get('Đang theo dõi') ?? null, ghi_chu: it.GhiChu ?? '',
          created_by: userId, updated_by: userId,
        };
      });
      for (let i = 0; i < pendingPayloads.length; i += 100) {
        const chunk = pendingPayloads.slice(i, i + 100);
        const { error } = await supabase.from('customers').insert(chunk);
        if (!error) {
          pendingImported += chunk.length;
        } else {
          for (const row of chunk) {
            const { error: e2 } = await supabase.from('customers').insert(row);
            if (!e2) pendingImported++; else insertFailed++;
          }
        }
      }

      // 3) Trùng mã đã có: bổ sung các cột có dữ liệu
      let updatedCount = 0, updateBlocked = 0;
      for (const u of preview.updates) {
        const patch = customerPatch(u.data, { findUserId, findStatusId: (n) => statusByName.get(n) ?? null });
        if (!Object.keys(patch).length) continue;
        const { data: upd, error } = await supabase.from('customers').update({ ...patch, updated_by: userId, updated_at: new Date().toISOString() }).eq('ma_kh', u.MaKH).select('id');
        if (!error && (upd ?? []).length) updatedCount++; else updateBlocked++;
      }

      await supabase.from('import_batches').insert({
        file_name: fileName, added: addedCount + pendingImported, dupes: preview.dupes.length,
        errors: preview.errors, pending: preview.pending.map((p) => ({ MaKH: p.MaKH, ten: p.ten, kinhDoanh: p.kinhDoanh })),
        warnings: preview.warnings, actor_id: userId,
      });
      let _nmI = '';
      try { const { data: me2 } = await supabase.from('profiles').select('full_name').eq('id', userId).single(); _nmI = (me2 as any)?.full_name ?? ''; await supabase.from('audit_logs').insert({ actor_id: userId, action: 'Import Excel', entity_type: 'customer', entity_id: null, details: { added: addedCount, pending_imported: pendingImported, dupes: preview.dupes.length, errors: preview.errors.length, insert_failed: insertFailed, pending: 0, full_name: _nmI } }); } catch {}
      notifyTelegram('TB_IMPORT', `[Import] Thêm ${addedCount + pendingImported} khách, ${preview.dupes.length} trùng\nNgười import: ${_nmI}`);
      setPreview(null);
      setMsg(`✓ Đã thêm ${addedCount + pendingImported} khách (${addedCount} khớp Kinh doanh, ${pendingImported} tạm gán về bạn). Cập nhật ${updatedCount} khách đã có.`
        + (insertFailed ? ` ⚠ ${insertFailed} dòng thêm bị lỗi (có thể trùng mã).` : '')
        + (updateBlocked ? ` ${updateBlocked} khách không cập nhật được (cần quyền "Sửa khách bất kỳ").` : ''));
    } catch (err: unknown) {
      setErrMsg(err instanceof Error ? err.message : 'Lỗi trong quá trình import');
    } finally {
      setBusy(false);
    }
  }

  async function assignPending(p: { MaKH: string; ten: string; sdt: string; data: Record<string, string> }, toUser: string) {
    if (assigningMa) return;
    setAssigningMa(p.MaKH);
    setErrMsg('');
    try {
      const it = p.data;
      const { data: cat2 } = await supabase.from('categories').select('id, category_items(id,name)').eq('slug', 'trang_thai_kh').single();
      const statusByName2 = new Map<string, string>(((cat2 as any)?.category_items ?? []).map((i: any) => [i.name, i.id]));
      const statusId2 = statusByName2.get(it.TrangThai) ?? statusByName2.get('Đang theo dõi') ?? null;
      const userByName2 = new Map<string, string>([
        ...users.map((u) => [u.username.toLowerCase(), u.id] as const),
        ...users.map((u) => [normText(u.full_name), u.id] as const),
      ]);
      const assignedId2 = userByName2.get(String(toUser).toLowerCase()) ?? userId;
      const payload = {
        ma_kh: p.MaKH, ten_kh: p.ten, assigned_to: assignedId2, sdt: p.sdt,
        facebook: it.Facebook ?? '', google_maps: it.GoogleMaps ?? '',
        dia_chi: it.DiaChi ?? '', quan_huyen: it.QuanHuyen ?? '', tinh_thanh: it.TinhTP ?? '',
        nguoi_quyet_dinh: it.NguoiQuyetDinh ?? '', chuc_vu: it.ChucVu ?? '',
        status_id: statusId2, ghi_chu: it.GhiChu ?? '',
        created_by: userId, updated_by: userId,
      };
      const { error } = await supabase.from('customers').insert(payload);
      if (error) { setErrMsg(`Không gán được ${p.MaKH}: ${error.message}`); return; }
      try { const { data: me2 } = await supabase.from('profiles').select('full_name').eq('id', userId).single(); await supabase.from('audit_logs').insert({ actor_id: userId, action: 'Import — gán người phụ trách', entity_type: 'customer', entity_id: null, details: { ma_kh: p.MaKH, to: toUser, full_name: me2?.full_name ?? '' } }); } catch {}
      setPreview((prev) => prev ? { ...prev, pending: prev.pending.filter((x) => x.MaKH !== p.MaKH) } : prev);
    } finally {
      setAssigningMa(null);
    }
  }

  if (!can('import_khach')) return <AppSidebar><main className="w-full px-6 py-10 text-slate-600">Bạn không có quyền import.</main></AppSidebar>;

  const card = 'rounded-xl border border-slate-200 bg-white p-4 backdrop-blur';
  const selCls = 'rounded-md border-[1.5px] border-[var(--color-muted)] bg-white px-2 py-1.5 text-sm outline-none focus:border-[var(--color-ring)]';

  return (
    <AppSidebar>

      <main className="w-full px-4 py-6 sm:px-6">
        <h1 className="mb-5 text-2xl font-bold tracking-tight">Import khách hàng từ Excel</h1>
        <div className={`${card} mb-4`}>
          <p className="mb-3 text-sm text-slate-600">Chọn file .xlsx/.csv. Dòng đầu phải là tên cột. Trùng mã đã có: giữ nguyên mã + tên, chỉ bổ sung các cột có dữ liệu (ô trống không xóa dữ liệu cũ). Khách mới thiếu SĐT báo lỗi, không khớp người phụ trách đưa vào hàng chờ.</p>
          <input type="file" accept=".xlsx,.xls,.csv" disabled={reading || busy} onChange={onFile} className="text-sm disabled:opacity-50" />
          {reading && <p className="mt-2 text-xs text-slate-500">Đang đọc file và đối chiếu danh mục khách hàng…</p>}
          {errMsg && <div className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700">❌ {errMsg}</div>}
          {msg && !preview && <div className="mt-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">{msg}</div>}
        </div>

        {preview && (
          <>
            <div className={`${card} mb-4`}>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm">
                  Tổng <b>{preview.total}</b> dòng ·
                  <span className="ml-2 text-green-700">thêm {preview.added.length}</span> ·
                  <span className="ml-2 text-blue-700">cập nhật {preview.updates.length}</span> ·
                  <span className="ml-2 text-slate-600">lặp {preview.dupes.length}</span> ·
                  <span className="ml-2 text-[var(--color-destructive)]">lỗi {preview.errors.length}</span> ·
                  <span className="ml-2 text-amber-700">chờ gán {preview.pending.length}</span>
                </div>
                <button onClick={doImport} disabled={busy || (preview.added.length + preview.pending.length + preview.updates.length === 0)} className="rounded-md bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--color-primary-hover)] disabled:opacity-60">{busy ? 'Đang import…' : 'Thực hiện import'}</button>
              </div>
              {msg && <p className="text-sm font-medium text-[#1e3a8a]">{msg}</p>}
              {preview.warnings.length > 0 && <ul className="mt-2 space-y-0.5 text-xs text-amber-700">{preview.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}
              {preview.errors.length > 0 && (
                <div className="mt-3"><div className="mb-1 text-xs font-semibold text-[var(--color-destructive)]">Dòng lỗi:</div>
                  <ul className="space-y-0.5 text-xs text-slate-600">{preview.errors.map((er, i) => <li key={i}><span className="font-mono">{er.MaKH}</span> {er.ten} — {er.lyDo}</li>)}</ul></div>
              )}
            </div>

            {preview.pending.length > 0 && (
              <div className={card}>
                <div className="mb-2 text-sm font-semibold">Chờ gán người phụ trách ({preview.pending.length})</div>
                <ul className="divide-y divide-[var(--color-border)] text-sm">
                  {preview.pending.map((p) => (
                    <li key={p.MaKH} className="flex flex-wrap items-center gap-2 py-2">
                      <span className="font-medium">{p.ten}</span><span className="text-slate-600">{p.sdt}</span>
                      <span className="ml-auto flex items-center gap-2">
                        <select defaultValue="" disabled={assigningMa === p.MaKH || busy} className={selCls} onChange={(e) => { if (e.target.value) assignPending(p, e.target.value); }}><option value="" disabled>{assigningMa === p.MaKH ? 'Đang gán…' : 'Gán cho…'}</option>{users.map((u) => <option key={u.username} value={u.username}>{u.full_name}</option>)}</select>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </main>
    </AppSidebar>
  );
}

export default function Page() { return <RequireAuth><Screen /></RequireAuth>; }
