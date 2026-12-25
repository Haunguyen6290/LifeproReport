'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { RequireAuth, useAuth } from '@/components/RequireAuth';
import { AppSidebar } from '@/components/AppSidebar';
import { supabase } from '@/lib/supabase/client';
import { fmtDot, parseDot } from '@/lib/ho-tro-xuat-hoa-don/calc';
import { calcGiaChua, calcGiaDa, suggestInvoice, type SuggestInvRow } from '@/lib/ho-tro-xuat-hoa-don/suggest';
import { buildSoTonExportSheets, THUC_EXPORT_HEADERS, THUE_EXPORT_HEADERS } from '@/lib/ho-tro-xuat-hoa-don/ton-export';
import { CapCombobox } from '@/components/CapCombobox';
import { DateInput } from '@/components/DateInput';

const fmt = (n: number | string) => {
  const v = typeof n === 'string' ? parseDot(n) : Number(n || 0);
  return v.toLocaleString('vi-VN');
};

type DmThue = { ma_thue: string; ten_thue: string; cap1: string; cap2: string; gia_chua_vat: number; vat: number };
type DmThuc = { ma_thuc: string; ten_thuc: string; cap1: string; cap2: string };
type SoTonRow = { ma_thue: string; ten_thue: string; cap1: string; cap2: string; ton_thue1: number; ton_thuc1: number; ton_thue2: number | string; ton_thuc2: number | string; thua: number };

function todayVN() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
}

const fmtD = (d: string) => (d ? d.split('-').reverse().join('/') : '');

function Screen() {
  const { can } = useAuth();
  const today = todayVN();
  const [tab, setTab] = useState<'dm' | 'ton' | 'goiy' | 'ls' | 'amis'>('goiy');
  const [ngay, setNgay] = useState(today);
  const [tonNgay, setTonNgay] = useState(today);

  // DM
  type CapCatalogItem = { id: string; loai: 1 | 2; ma: string; ghi_chu: string; thueCount: number; thucCount: number };
  const [dmThue, setDmThue] = useState<DmThue[]>([]);
  const [dmThuc, setDmThuc] = useState<DmThuc[]>([]);
  const [dmCap1, setDmCap1] = useState<CapCatalogItem[]>([]);
  const [dmCap2, setDmCap2] = useState<CapCatalogItem[]>([]);
  const [capSubTab, setCapSubTab] = useState<1 | 2>(1);
  const [newCapMa, setNewCapMa] = useState('');
  const [newCapNote, setNewCapNote] = useState('');
  const [editCap, setEditCap] = useState<null | { id: string; loai: 1 | 2; ma: string; ghi_chu: string }>(null);
  const [capMsg, setCapMsg] = useState('');
  const [qCap, setQCap] = useState('');
  const [dmFormOpen, setDmFormOpen] = useState<null | 'thue' | 'thuc'>(null);
  const [dmForm, setDmForm] = useState({ ma: '', ten: '', cap1: '', cap2: '', gia: '', vat: '10' });
  const [dmMsg, setDmMsg] = useState('');

  // Ton
  type NeedCapItem = { ma: string; ten: string; sl: number; cap1: string; cap2: string; isNew: boolean };
  type UnmatchedCapItem = { cap1: string; count: number; totalSl: number; sampleMa: string };
  type DetectedColumnInfo = { role: string; colIndex: number; colLetter: string; headerText: string };
  type TonAnomaly = { ma: string; ten: string; sl: number };
  type TonPreview = {
    kind: 'thue' | 'thuc';
    kho?: 'HN' | 'HCM';
    ngay: string;
    soDong: number;
    newCount: number;
    missingCapCount: number;
    needCap: NeedCapItem[];
    unmatchedCaps: UnmatchedCapItem[];
    unmatchedCapsTotal: number;
    capList: string[];
    cap1List?: string[];
    cap2List?: string[];
    existingInvoicesCount: number;
    detectedHeaderRow?: number;
    detectedColumns?: DetectedColumnInfo[];
    hasTenCol?: boolean;
    sampleRows?: { ma: string; ten: string; sl: number }[];
    anomalies?: TonAnomaly[];
    anomaliesTotal?: number;
  };
  const [soTon, setSoTon] = useState<SoTonRow[]>([]);
  const [soTonLoading, setSoTonLoading] = useState(false);
  const [soTonHasData, setSoTonHasData] = useState(true);
  const soTonReqIdRef = useRef(0);
  const [tonKho, setTonKho] = useState<'ALL' | 'HN' | 'HCM'>('HN');
  const [importKho, setImportKho] = useState<'HN' | 'HCM'>('HN');
  const [goiyKho, setGoiyKho] = useState<'HN' | 'HCM'>('HN');
  const [lsKho, setLsKho] = useState<'ALL' | 'HN' | 'HCM'>('ALL');
  const [qTon, setQTon] = useState('');
  const [tonMsg, setTonMsg] = useState('');
  const [tonErr, setTonErr] = useState('');
  const [tonBusy, setTonBusy] = useState(false);
  const [tonCommitting, setTonCommitting] = useState(false);
  const [tonFile, setTonFile] = useState<File | null>(null);
  const [tonPreview, setTonPreview] = useState<TonPreview | null>(null);
  const [tonAssigns, setTonAssigns] = useState<Record<string, { cap1: string; cap2: string }>>({});
  const [onlyPosNeedCap, setOnlyPosNeedCap] = useState(true);

  // Goi y
  const [opt, setOpt] = useState<1 | 2 | 3>(1);
  const [tongVAT, setTongVAT] = useState('100.000.000');
  const [khach, setKhach] = useState('');
  const [khTu, setKhTu] = useState('2026-09-01');
  const [khDen, setKhDen] = useState(today);
  const [khachRows, setKhachRows] = useState<any[]>([]);
  const [khachList, setKhachList] = useState<any[]>([]);
  type InvRow = SuggestInvRow;
  const [inv, setInv] = useState<InvRow[]>([
    { ma: '', ten: '', sl: '', giaChua: '', vat: 10, giaDa: '', lk: { ma: false, sl: false, gia: false } },
    { ma: '', ten: '', sl: '', giaChua: '', vat: 10, giaDa: '', lk: { ma: false, sl: false, gia: false } },
    { ma: '', ten: '', sl: '', giaChua: '', vat: 10, giaDa: '', lk: { ma: false, sl: false, gia: false } },
  ]);
  const [goiyMsg, setGoiyMsg] = useState('');
  const [goiyErr, setGoiyErr] = useState('');
  const [savingInv, setSavingInv] = useState(false);
  const [savedInv, setSavedInv] = useState(false);
  const [goiySeed, setGoiySeed] = useState(0);

  function updateInv(updater: InvRow[] | ((prev: InvRow[]) => InvRow[])) {
    setInv(updater);
    setSavedInv(false);
    setGoiyErr('');
  }
  const [maQuery, setMaQuery] = useState<Record<number, string>>({});
  const [maOpen, setMaOpen] = useState<number | null>(null);
  const [khachQuery, setKhachQuery] = useState('');
  const [khachOpen, setKhachOpen] = useState(false);
  const [khachDebt, setKhachDebt] = useState<null | { con_thieu: number | null; den: string; moc: string; du_lieu_den: string }>(null);
  const [selectedRow, setSelectedRow] = useState<number | null>(null);
  const goiyHistoryRef = useRef<string[]>([]);
  const khachReqIdRef = useRef(0);

  const [thucPerMa, setThucPerMa] = useState<Record<string, number>>({});

  // Lich su
  const [ls, setLs] = useState<any[]>([]);

  // AMIS
  const [amisRows, setAmisRows] = useState<any[]>([]);
  const [amisKhachList, setAmisKhachList] = useState<any[]>([]);
  const [amisMaKh, setAmisMaKh] = useState('');
  const [amisTu, setAmisTu] = useState('2026-09-01');
  const [amisDen, setAmisDen] = useState(today);
  const [amisLoading, setAmisLoading] = useState(false);
  const [amisMsg, setAmisMsg] = useState('');
  const [amisUploadMsg, setAmisUploadMsg] = useState('');

  // Edit inline DM
  const [editThue, setEditThue] = useState<null | { ma: string; ten: string; cap1: string; cap2: string; gia: string; vat: string }>(null);
  const [editThuc, setEditThuc] = useState<null | { ma: string; ten: string; cap1: string; cap2: string }>(null);
  const [dmTab, setDmTab] = useState<'thue' | 'thuc' | 'cap'>('thue');
  const [tonTab, setTonTab] = useState<'thue' | 'thuc'>('thue');

  const canEdit = can('quan_ly_cai_dat') || can('ke_toan') || can('xem_tai_chinh');

  async function authHeader() {
    const { data } = await supabase.auth.getSession();
    const tok = data.session?.access_token ?? '';
    return tok ? { Authorization: `Bearer ${tok}` } : ({} as any);
  }

  async function loadDm() {
    const h = await authHeader();
    const r = await fetch('/api/ho-tro-xuat-hoa-don/dm', { headers: h });
    const j = await r.json();
    if (r.ok) { setDmThue(j.dm_thue ?? []); setDmThuc(j.dm_thuc ?? []); }
  }
  async function loadCaps() {
    const h = await authHeader();
    const r = await fetch('/api/ho-tro-xuat-hoa-don/cap', { headers: h });
    const j = await r.json().catch(() => ({}));
    if (r.ok) { setDmCap1(j.cap1 ?? []); setDmCap2(j.cap2 ?? []); }
  }
  async function quickCreateCap(loai: 1 | 2, ma: string): Promise<string> {
    const clean = ma.trim();
    if (!clean) return '';
    try {
      const h = await authHeader();
      const r = await fetch('/api/ho-tro-xuat-hoa-don/cap', {
        method: 'POST',
        headers: { ...h, 'Content-Type': 'application/json' },
        body: JSON.stringify({ loai, ma: clean }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.row?.ma) {
        await loadCaps();
        return String(j.row.ma);
      }
    } catch { /* fallback dùng tên vừa gõ */ }
    return clean;
  }
  async function addCapCatalog() {
    const clean = newCapMa.trim();
    if (!clean) { setCapMsg('Nhập Mã Tham Chiếu trước'); return; }
    setCapMsg('');
    const h = await authHeader();
    const r = await fetch('/api/ho-tro-xuat-hoa-don/cap', {
      method: 'POST',
      headers: { ...h, 'Content-Type': 'application/json' },
      body: JSON.stringify({ loai: capSubTab, ma: clean, ghi_chu: newCapNote.trim() }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setCapMsg(`❌ ${j.error ?? 'Lỗi thêm mã'}`); return; }
    setNewCapMa('');
    setNewCapNote('');
    setCapMsg(j.existed ? `Mã "${j.row?.ma}" đã có sẵn trong danh mục.` : `✓ Đã thêm Mã Tham Chiếu ${capSubTab}: ${j.row?.ma}`);
    await loadCaps();
  }
  async function saveEditCap() {
    if (!editCap) return;
    setCapMsg('');
    const h = await authHeader();
    const r = await fetch('/api/ho-tro-xuat-hoa-don/cap', {
      method: 'PUT',
      headers: { ...h, 'Content-Type': 'application/json' },
      body: JSON.stringify(editCap),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setCapMsg(`❌ ${j.error ?? 'Lỗi cập nhật'}`); return; }
    setEditCap(null);
    setCapMsg(`✓ Đã cập nhật${j.syncedThue || j.syncedThuc ? ` (đồng bộ ${j.syncedThue ?? 0} mã Thuế, ${j.syncedThuc ?? 0} mã Thực)` : ''}`);
    await Promise.all([loadCaps(), loadDm(), loadSoTon()]);
  }
  async function deleteCapCatalog(item: CapCatalogItem) {
    if (!confirm(`Xóa Mã Tham Chiếu "${item.ma}"?`)) return;
    setCapMsg('');
    const h = await authHeader();
    const r = await fetch(`/api/ho-tro-xuat-hoa-don/cap?id=${encodeURIComponent(item.id)}`, { method: 'DELETE', headers: h });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setCapMsg(`❌ ${j.error ?? 'Không xóa được'}`); return; }
    setCapMsg(`✓ Đã xóa "${item.ma}"`);
    await loadCaps();
  }
  const cap1Options = useMemo(() => {
    const s = new Map<string, string>();
    for (const c of dmCap1) s.set(c.ma.trim().toUpperCase(), c.ma.trim());
    for (const c of (tonPreview?.cap1List ?? [])) if (c && !s.has(c.toUpperCase())) s.set(c.toUpperCase(), c);
    return [...s.values()].sort();
  }, [dmCap1, tonPreview]);
  const cap2Options = useMemo(() => {
    const s = new Map<string, string>();
    for (const c of dmCap2) s.set(c.ma.trim().toUpperCase(), c.ma.trim());
    for (const c of (tonPreview?.cap2List ?? [])) if (c && !s.has(c.toUpperCase())) s.set(c.toUpperCase(), c);
    return [...s.values()].sort();
  }, [dmCap2, tonPreview]);
  const activeSoTonKho: 'ALL' | 'HN' | 'HCM' = tab === 'ton' ? tonKho : goiyKho;

  async function loadSoTon(khoOverride?: 'ALL' | 'HN' | 'HCM') {
    const khoEff = khoOverride ?? activeSoTonKho;
    const reqId = ++soTonReqIdRef.current;
    setSoTonLoading(true);
    try {
      const h = await authHeader();
      const fetchTon = async (ngayStr: string) => {
        const [r, t] = await Promise.all([
          fetch(`/api/ho-tro-xuat-hoa-don/so-ton?ngay=${ngayStr}&kho=${khoEff}`, { headers: h }),
          fetch(`/api/ho-tro-xuat-hoa-don/tru-tam?ngay=${ngayStr}&kho=${khoEff}`, { headers: h }),
        ]);
        const j = await r.json().catch(() => ({}));
        if (!r.ok) return { rows: [] as any[], thucPerMa: null as Record<string, number> | null, ok: false };
        let rows = (j.rows ?? []) as any[];
        try {
          const tj = await t.json().catch(() => ({}));
          const byCap: Record<string, number> = (tj as any)?.byCap ?? {};
          const byCap2: Record<string, number> = (tj as any)?.byCap2 ?? {};
          const byMa: Record<string, number> = (tj as any)?.byMa ?? {};
          if (Object.keys(byCap).length || Object.keys(byCap2).length || Object.keys(byMa).length) {
            rows = rows.map((row: any) => {
              const cap1U = String(row.cap1 ?? '').trim().toUpperCase();
              const cap2U = String(row.cap2 ?? '').trim().toUpperCase();
              const tru1 = cap1U ? Number(byCap[cap1U] ?? 0) : Number(byMa[row.ma_thue] ?? 0);
              const tru2 = cap2U ? Number(byCap2[cap2U] ?? 0) : 0;
              const newTon1 = Math.max(0, Number(row.ton_thue1 ?? 0) - tru1);
              const newThua = newTon1 - Number(row.ton_thuc1 ?? 0);
              const newTon2 = row.ton_thue2 !== '—' && row.ton_thue2 != null ? Math.max(0, Number(row.ton_thue2) - tru2) : row.ton_thue2;
              return { ...row, ton_thue1: newTon1, ton_thue2: newTon2, thua: newThua };
            });
          }
        } catch {}
        return { rows, thucPerMa: (j.thucPerMa ?? null) as Record<string, number> | null, ok: true };
      };

      const res = await fetchTon(ngay);
      if (reqId !== soTonReqIdRef.current) return;
      const hasData = res.rows.length > 0 || Object.keys(res.thucPerMa ?? {}).length > 0;
      if (!hasData) {
        try {
          const rn = await fetch(`/api/ho-tro-xuat-hoa-don/ton?kind=nearest&kho=${khoEff}`, { headers: h });
          const jn = await rn.json().catch(() => ({}));
          if (reqId !== soTonReqIdRef.current) return;
          const nearest = String(jn?.ngay ?? '');
          if (nearest && nearest !== ngay) {
            const fb = await fetchTon(nearest);
            if (reqId !== soTonReqIdRef.current) return;
            const fbHasData = fb.rows.length > 0 || Object.keys(fb.thucPerMa ?? {}).length > 0;
            if (fbHasData) {
              setThucPerMa(fb.thucPerMa ?? {});
              setTonNgay(nearest);
              setSoTon(fb.rows);
              setSoTonHasData(true);
              return;
            }
          }
        } catch {}
      }
      setThucPerMa(res.thucPerMa ?? {});
      setTonNgay(ngay);
      setSoTon(res.rows);
      setSoTonHasData(hasData);
    } finally {
      if (reqId === soTonReqIdRef.current) setSoTonLoading(false);
    }
  }
  async function loadKhachList() {
    const all: any[] = [];
    let from = 0; const step = 1000;
    while (true) {
      const { data } = await supabase.from('customers').select('ma_kh, ten_kh').order('ma_kh').range(from, from + step - 1);
      const chunk = (data ?? []) as any[];
      all.push(...chunk);
      if (chunk.length < step) break;
      from += step;
      if (all.length > 10000) break;
    }
    setKhachList(all);
  }
  async function loadLs(khoOverride?: 'ALL' | 'HN' | 'HCM') {
    const kEff = khoOverride ?? lsKho;
    const h = await authHeader();
    const r = await fetch(`/api/ho-tro-xuat-hoa-don/hoa-don?kho=${kEff}`, { headers: h });
    const j = await r.json();
    if (r.ok) setLs(j.rows ?? []);
  }

  useEffect(() => { loadDm(); loadCaps(); loadKhachList(); }, []);
  useEffect(() => {
    if (ngay) loadSoTon(activeSoTonKho);
  }, [ngay, activeSoTonKho]);
  useEffect(() => {
    setTonPreview(null);
    setTonFile(null);
    setTonAssigns({});
  }, [ngay, importKho]);
  useEffect(() => { if (tab === 'ls') loadLs(lsKho); }, [tab, lsKho]);

  // đổi khách, tổng tiền hoặc kho xuất hóa đơn thì xóa dữ liệu tạm cũ tránh nhầm kho
  useEffect(() => { khachReqIdRef.current++; setKhachRows([]); setKhachDebt(null); goiyHistoryRef.current = []; }, [khach]);
  useEffect(() => { goiyHistoryRef.current = []; }, [tongVAT]);
  useEffect(() => {
    khachReqIdRef.current++;
    setInv([
      { ma: '', ten: '', sl: '', giaChua: '', vat: 10, giaDa: '', lk: { ma: false, sl: false, gia: false } },
      { ma: '', ten: '', sl: '', giaChua: '', vat: 10, giaDa: '', lk: { ma: false, sl: false, gia: false } },
      { ma: '', ten: '', sl: '', giaChua: '', vat: 10, giaDa: '', lk: { ma: false, sl: false, gia: false } },
    ]);
    setMaQuery({});
    setMaOpen(null);
    setSelectedRow(null);
    setGoiySeed(0);
    setKhachRows([]);
    goiyHistoryRef.current = [];
    setGoiyMsg('');
    setGoiyErr('');
    setSavedInv(false);
  }, [goiyKho]);

  async function exportSoTonExcel() {
    if (soTonLoading || (!soTon.length && Object.keys(thucPerMa).length === 0)) return;
    try {
      const XLSX = await import('xlsx');
      const { thueRows, thucRows } = buildSoTonExportSheets(soTon, dmThuc, thucPerMa);
      const wb = XLSX.utils.book_new();
      const wsThue = XLSX.utils.json_to_sheet(thueRows, { header: THUE_EXPORT_HEADERS });
      wsThue['!cols'] = [
        { wch: 18 }, { wch: 36 }, { wch: 18 }, { wch: 14 },
        { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 13 },
        { wch: 12 }, { wch: 12 }, { wch: 14 },
      ];
      XLSX.utils.book_append_sheet(wb, wsThue, 'DoiChieu_MaThue');

      const wsThuc = XLSX.utils.json_to_sheet(thucRows, { header: THUC_EXPORT_HEADERS });
      wsThuc['!cols'] = [
        { wch: 18 }, { wch: 36 }, { wch: 18 }, { wch: 14 },
        { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 13 },
        { wch: 12 }, { wch: 12 }, { wch: 14 },
      ];
      XLSX.utils.book_append_sheet(wb, wsThuc, 'DoiChieu_MaThuc');

      const khoTag = tonKho === 'ALL' ? 'GopChung' : tonKho;
      XLSX.writeFile(wb, `SoTon_${khoTag}_${tonNgay || ngay}.xlsx`);
    } catch (e: unknown) {
      setTonErr(e instanceof Error ? e.message : 'Không xuất được file Excel');
    }
  }

  // Khach detail: lay tu sales_rows (Bao cao ban hang) + 4 cot ton
  async function xemKhach() {
    const reqId = ++khachReqIdRef.current;
    if (!khach) { setKhachRows([]); setKhachDebt(null); return; }
    const h = await authHeader();
    // Công nợ lũy kế đến hết "Đến ngày" (khDen) — xem quá khứ, không phải công nợ hiện tại
    fetch(`/api/sales/customer-debt?ma_norm=${encodeURIComponent(khach)}&den=${khDen}`, { headers: h }).then(async (r) => {
      if (reqId !== khachReqIdRef.current) return;
      const j = await r.json().catch(() => ({}));
      const d = (j as any)?.data;
      if (d && d.moc) setKhachDebt({ con_thieu: d.con_thieu == null ? null : Number(d.con_thieu), den: d.den ?? khDen, moc: d.moc, du_lieu_den: d.du_lieu_den ?? '' });
      else setKhachDebt(null);
    }).catch(() => { if (reqId === khachReqIdRef.current) setKhachDebt(null); });
    const sp2 = new URLSearchParams({ ma_kh: khach, tu: khTu, den: khDen, kho: goiyKho });
    const r = await fetch(`/api/ho-tro-xuat-hoa-don/so-chi-tiet-khach?${sp2}`, { headers: h });
    if (reqId !== khachReqIdRef.current) return;
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setKhachRows([]); return; }
    setKhachRows(j.rows ?? []);
  }

  const tongCalc = useMemo(() => inv.reduce((s, r) => s + (parseDot(r.sl) || 0) * (parseDot(r.giaDa) || 0), 0), [inv]);
  const target = useMemo(() => parseDot(tongVAT) || 0, [tongVAT]);
  const lech = tongCalc - target;
  const lechOk = Math.abs(lech) <= 10000 && tongCalc > 0 && target > 0;

  async function saveDm() {
    const h = await authHeader();
    const body = { kind: dmFormOpen, ma: dmForm.ma.trim(), ten: dmForm.ten.trim(), cap1: dmForm.cap1.trim(), cap2: dmForm.cap2.trim(), gia_chua_vat: parseDot(dmForm.gia), vat: Number(dmForm.vat) };
    if (!body.ma) { setDmMsg('Thiếu mã'); return; }
    const r = await fetch('/api/ho-tro-xuat-hoa-don/dm', { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) { setDmMsg(j.error ?? 'Lỗi'); return; }
    setDmMsg('Đã thêm ✓'); setDmForm({ ma: '', ten: '', cap1: '', cap2: '', gia: '', vat: '10' }); loadDm(); loadCaps();
  }

  async function saveEditThue() {
    if (!editThue) return;
    const h = await authHeader();
    const r = await fetch('/api/ho-tro-xuat-hoa-don/dm', { method: 'PUT', headers: { ...h, 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'thue', ma: editThue.ma, ten: editThue.ten, cap1: editThue.cap1, cap2: editThue.cap2, gia_chua_vat: parseDot(editThue.gia), vat: Number(editThue.vat) }) });
    const j = await r.json(); if (!r.ok) { setDmMsg(j.error ?? 'Lỗi'); return; }
    setEditThue(null); setDmMsg('Đã cập nhật ✓'); loadDm(); loadCaps();
  }
  async function saveEditThuc() {
    if (!editThuc) return;
    const h = await authHeader();
    const r = await fetch('/api/ho-tro-xuat-hoa-don/dm', { method: 'PUT', headers: { ...h, 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'thuc', ma: editThuc.ma, ten: editThuc.ten, cap1: editThuc.cap1, cap2: editThuc.cap2 }) });
    const j = await r.json(); if (!r.ok) { setDmMsg(j.error ?? 'Lỗi'); return; }
    setEditThuc(null); setDmMsg('Đã cập nhật ✓'); loadDm(); loadCaps();
  }
  async function deleteDm(kind: string, ma: string) {
    if (!confirm(`Xóa ${ma}?`)) return;
    const h = await authHeader();
    const r = await fetch(`/api/ho-tro-xuat-hoa-don/dm?kind=${kind}&ma=${encodeURIComponent(ma)}`, { method: 'DELETE', headers: h });
    const j = await r.json(); if (!r.ok) { setDmMsg(j.error ?? 'Lỗi'); return; }
    setDmMsg('Đã xóa ✓'); loadDm(); loadSoTon();
  }

  async function previewTon(kind: 'thue' | 'thuc', file: File) {
    setTonBusy(true);
    setTonErr('');
    setTonMsg('');
    setTonPreview(null);
    setTonFile(file);
    setTonAssigns({});
    try {
      const h = await authHeader();
      const fd = new FormData();
      fd.append('file', file);
      fd.append('kind', kind);
      fd.append('kho', importKho);
      fd.append('mode', 'preview');
      fd.append('ngay', ngay);
      const r = await fetch('/api/ho-tro-xuat-hoa-don/ton', { method: 'POST', headers: h, body: fd });
      const j = await r.json().catch(() => null);
      if (!j) { setTonErr('Lỗi phản hồi server khi kiểm tra file'); return; }
      if (!r.ok) { setTonErr(j.error ?? `Lỗi ${r.status}`); return; }
      const initAssigns: Record<string, { cap1: string; cap2: string }> = {};
      for (const item of (j.needCap ?? []) as NeedCapItem[]) {
        initAssigns[item.ma] = { cap1: item.cap1 || '', cap2: item.cap2 || '' };
      }
      setTonAssigns(initAssigns);
      setTonPreview(j as TonPreview);
    } catch (e: unknown) {
      setTonErr(e instanceof Error ? e.message : 'Lỗi kết nối');
    } finally {
      setTonBusy(false);
    }
  }

  async function commitTon() {
    if (!tonFile || !tonPreview || tonCommitting) return;
    setTonCommitting(true);
    setTonErr('');
    setTonMsg('');
    try {
      const h = await authHeader();
      const fd = new FormData();
      fd.append('file', tonFile);
      fd.append('kind', tonPreview.kind);
      fd.append('kho', tonPreview.kho ?? importKho);
      fd.append('mode', 'commit');
      fd.append('ngay', tonPreview.ngay);
      const cleanAssigns: Record<string, { cap1: string; cap2: string }> = {};
      for (const [ma, v] of Object.entries(tonAssigns)) {
        const c1 = String(v.cap1 ?? '').trim();
        const c2 = String(v.cap2 ?? '').trim();
        if (c1 || c2) cleanAssigns[ma] = { cap1: c1, cap2: c2 };
      }
      fd.append('capAssigns', JSON.stringify(cleanAssigns));
      const r = await fetch('/api/ho-tro-xuat-hoa-don/ton', { method: 'POST', headers: h, body: fd });
      const j = await r.json().catch(() => null);
      if (!j) { setTonErr('Lỗi phản hồi server khi lưu tồn'); return; }
      if (!r.ok) { setTonErr(j.error ?? `Lỗi ${r.status}`); return; }
      const label = tonPreview.kind === 'thue' ? 'tồn thuế' : 'tồn thực';
      const khoLbl = (j.kho || tonPreview.kho || importKho) === 'HCM' ? 'Kho TP.HCM' : 'Kho Hà Nội';
      const parts = [
        `Đã lưu ${j.soDong} dòng ${label} — ${khoLbl} (ngày ${fmtD(j.ngay)})`,
        j.newCount ? `thêm ${j.newCount} mã mới` : '',
        j.assignedCount ? `đã gán ${j.assignedCount} Mã Tham Chiếu` : '',
        j.remainingMissingCount ? `còn ${j.remainingMissingCount} mã chưa gán Cap 1` : '',
      ].filter(Boolean);
      setTonMsg(`✓ ${parts.join(' · ')}`);
      setTonPreview(null);
      setTonFile(null);
      setTonAssigns({});
      await Promise.all([loadDm(), loadCaps(), loadSoTon()]);
    } catch (e: unknown) {
      setTonErr(e instanceof Error ? e.message : 'Lỗi kết nối');
    } finally {
      setTonCommitting(false);
    }
  }

  // Danh sách mã thuế thuộc đúng kho đang xuất (dùng chung cho cả gợi ý tự động & dropdown gõ tay)
  const scopedDmThue = useMemo(() => {
    const khoMaSet = new Set(soTon.map((s) => s.ma_thue));
    return dmThue.filter((d) => khoMaSet.has(d.ma_thue));
  }, [dmThue, soTon]);

  function findSoTonForMa(ma: string) {
    if (!ma) return null;
    const direct = soTon.find((s) => s.ma_thue === ma);
    if (direct) return direct;
    const d = dmThue.find((x) => x.ma_thue === ma);
    const c1 = String(d?.cap1 || '').trim().toUpperCase();
    if (!c1) return null;
    return soTon.find((s) => String(s.cap1 || '').trim().toUpperCase() === c1) ?? null;
  }

  function tonForMa(ma: string) {
    const st = findSoTonForMa(ma);
    if (!st) return { t1: '—', r1: '—', t2: '—', r2: '—' };
    const t2 = st.ton_thue2 == null || st.ton_thue2 === '—' ? '—' : fmt(st.ton_thue2 as number);
    const r2 = st.ton_thuc2 == null || st.ton_thuc2 === '—' ? '—' : fmt(st.ton_thuc2 as number);
    return { t1: fmt(st.ton_thue1), r1: fmt(st.ton_thuc1), t2, r2 };
  }

  function getThua(ma: string): number {
    const st = findSoTonForMa(ma);
    if (!st) return 999999;
    const v = Number((st as any).thua ?? 0);
    return isNaN(v) ? 999999 : v;
  }

  function doGoiY(forKhach = false, variant = false) {
    if (soTonLoading) { setGoiyMsg('Đang tải tồn kho, chờ 1 giây rồi bấm lại…'); return; }
    if (!soTon.length || !scopedDmThue.length) {
      const khoLbl = goiyKho === 'HCM' ? 'TP.HCM (HCM)' : 'Hà Nội (HN)';
      setGoiyErr(`Kho ${khoLbl} chưa có dữ liệu tồn thuế để gợi ý — vui lòng import tồn thuế cho kho này trước.`);
      setGoiyMsg('');
      return;
    }
    setGoiyErr('');
    const nextSeed = goiySeed + 1;
    setGoiySeed(nextSeed);
    const res = suggestInvoice({
      target,
      inv,
      dmThue: scopedDmThue,
      soTon,
      khachRows,
      forKhach,
      variant,
      seed: nextSeed,
      history: goiyHistoryRef.current,
    });
    goiyHistoryRef.current = res.nextHistory;
    if (res.updated) updateInv(res.inv);
    setGoiyMsg(res.msg);
  }

  function suaGiaCuoi() {
    if (!target || !inv.length) return;
    const idx = selectedRow != null && selectedRow >= 0 && selectedRow < inv.length ? selectedRow : inv.length - 1;
    const tongTruoc = inv.filter((_, i) => i !== idx).reduce((s, r) => s + (parseDot(r.sl) || 0) * (parseDot(r.giaDa) || 0), 0);
    const row = inv[idx];
    const sl = parseDot(row.sl) || 1;
    const can = target - tongTruoc;
    if (can <= 0) {
      setGoiyErr(`Tổng các dòng khác (${fmt(tongTruoc)}đ) đã vượt mục tiêu (${fmt(target)}đ) — hãy giảm SL hoặc xóa bớt dòng trước khi sửa giá dòng ${idx + 1}.`);
      return;
    }
    const giaDaMoi = Math.max(1000, Math.round(can / sl));
    const next = [...inv];
    next[idx] = { ...row, giaDa: String(giaDaMoi), giaChua: String(calcGiaChua(giaDaMoi, row.vat)), lk: { ...row.lk, gia: true } };
    updateInv(next);
    setGoiyMsg(`Đã sửa giá dòng ${idx + 1} cho khớp mục tiêu ✓`);
  }

  async function luuXuat() {
    if (savingInv || savedInv || soTonLoading) return;
    setGoiyErr('');
    setGoiyMsg('');

    // Kiểm tra có dữ liệu hợp lệ không
    const validRows = inv.filter((x) => x.ma && parseDot(x.sl) > 0);
    if (validRows.length === 0) {
      setGoiyErr('Chưa có dòng nào hợp lệ (cần có mã thuế + số lượng > 0).');
      return;
    }

    // Kiểm tra tổng tiền
    const tong = validRows.reduce((s, r) => s + (parseDot(r.sl) || 0) * (parseDot(r.giaDa) || 0), 0);
    if (tong <= 0) {
      setGoiyErr('Tổng tiền = 0, không thể lưu.');
      return;
    }

    // Kiểm tra lệch (chỉ cảnh báo, vẫn cho lưu nếu user muốn)
    const lechVal = Math.abs(tong - target);
    if (target > 0 && lechVal > 10000) {
      if (!confirm(`⚠️ Lệch ${lechVal.toLocaleString('vi-VN')}đ (>10k).\n\nVẫn muốn lưu & xuất?`)) {
        setGoiyMsg('Đã hủy — bấm "Sửa giá dòng chọn" để khớp 100%');
        return;
      }
    }

    const effectiveNgay = tonNgay || ngay;
    setSavingInv(true);
    try {
      const h = await authHeader();
      const r = await fetch('/api/ho-tro-xuat-hoa-don/hoa-don', {
        method: 'POST',
        headers: { ...h, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ngay: effectiveNgay,
          kho: goiyKho,
          khach_ma: khach || null,
          khach_ten: khach ? (khachList.find((k: any) => k.ma_kh === khach)?.ten_kh ?? null) : null,
          tu_ngay: khTu,
          den_ngay: khDen,
          tong_vat: tong,
          dong: validRows,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok) {
        // Xuất Excel ngay (đảm bảo Thành tiền chưa VAT + Tiền VAT = Thành tiền đã VAT)
        try {
          const XLSX = await import('xlsx');
          const rows = validRows.map((x) => {
            const sl = parseDot(x.sl);
            const giaChua = parseDot(x.giaChua);
            const giaDa = parseDot(x.giaDa);
            const ttChua = sl * giaChua;
            const ttDa = sl * giaDa;
            return {
              'Mã hàng': x.ma,
              'Tên hàng': x.ten,
              'Số lượng': sl,
              'Đơn giá': giaChua,
              'VAT%': x.vat,
              'Thành tiền chưa VAT': ttChua,
              'Tiền VAT': ttDa - ttChua,
              'Thành tiền đã VAT': ttDa,
            };
          });
          const ws = XLSX.utils.json_to_sheet(rows);
          const wb = XLSX.utils.book_new();
          XLSX.utils.book_append_sheet(wb, ws, 'HoaDon');
          XLSX.writeFile(wb, `HoaDon_${goiyKho}_${effectiveNgay}_${Date.now()}.xlsx`);
        } catch {}
        // Đợi load lại tồn (đã trừ) trước khi báo xong
        await Promise.all([loadLs(lsKho), loadSoTon(goiyKho)]);
        setSavedInv(true);
        setGoiyMsg(`Đã lưu & xuất hóa đơn Kho ${goiyKho === 'HCM' ? 'TP.HCM' : 'Hà Nội'} thành công (sổ tồn ngày ${fmtD(effectiveNgay)}) ✓`);
      } else {
        setGoiyErr(j.error ?? `Lỗi lưu hóa đơn (${r.status})`);
      }
    } catch (e: unknown) {
      setGoiyErr(e instanceof Error ? e.message : 'Lỗi kết nối máy chủ khi lưu hóa đơn');
    } finally {
      setSavingInv(false);
    }
  }

  async function loadAmis() {
    setAmisLoading(true); setAmisMsg('');
    try {
      const h = await authHeader();
      const params = new URLSearchParams();
      if (amisMaKh) params.set('ma_kh', amisMaKh);
      if (amisTu) params.set('tu', amisTu);
      if (amisDen) params.set('den', amisDen);
      const r = await fetch(`/api/ho-tro-xuat-hoa-don/amis?${params}`, { headers: h });
      const j = await r.json();
      if (r.ok) {
        setAmisRows(j.rows ?? []);
        setAmisKhachList(j.khach_list ?? []);
      } else {
        setAmisMsg(j.error ?? 'Lỗi');
      }
    } catch (e: any) {
      setAmisMsg(e?.message ?? 'Lỗi kết nối');
    } finally {
      setAmisLoading(false);
    }
  }

  async function uploadAmis(file: File) {
    setAmisUploadMsg('Đang xử lý...');
    try {
      const h = await authHeader();
      const fd = new FormData();
      fd.append('file', file);
      const r = await fetch('/api/ho-tro-xuat-hoa-don/import-amis', { method: 'POST', headers: h, body: fd });
      const j = await r.json();
      if (r.ok) {
        setAmisUploadMsg(`✓ Import thành công: ${j.total} dòng (Mới: ${j.new}, Cập nhật: ${j.updated} CT). Số CT: ${j.so_ct_tu} → ${j.so_ct_den}`);
        loadAmis();
      } else {
        setAmisUploadMsg(`✗ ${j.error ?? 'Lỗi'}`);
      }
    } catch (e: any) {
      setAmisUploadMsg(`✗ ${e?.message ?? 'Lỗi'}`);
    }
  }

  async function exportAmis() {
    try {
      const h = await authHeader();
      const params = new URLSearchParams();
      if (amisMaKh) params.set('ma_kh', amisMaKh);
      if (amisTu) params.set('tu', amisTu);
      if (amisDen) params.set('den', amisDen);
      const r = await fetch(`/api/ho-tro-xuat-hoa-don/export-amis?${params}`, { headers: h });
      if (r.ok) {
        const blob = await r.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `AMIS_Export_${todayVN()}.xlsx`;
        a.click();
        window.URL.revokeObjectURL(url);
        setAmisMsg('✓ Đã xuất Excel');
      } else {
        const j = await r.json();
        setAmisMsg(`✗ ${j.error ?? 'Lỗi'}`);
      }
    } catch (e: any) {
      setAmisMsg(`✗ ${e?.message ?? 'Lỗi'}`);
    }
  }

  if (!can('quan_ly_cai_dat') && !can('ke_toan') && !can('xem_tai_chinh')) {
    return <AppSidebar><main className="p-6 text-sm text-slate-600">Không có quyền xem (cần quyền Kế toán / Quản lý cài đặt).</main></AppSidebar>;
  }

  return (
    <AppSidebar>
      <main className="w-full px-4 py-6 sm:px-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold tracking-tight text-[#0f2a4a]">Hỗ trợ xuất hóa đơn</h1>
          <div className="flex items-center gap-2">
            <label className="text-xs font-semibold text-slate-600">Ngày</label>
            <DateInput value={ngay} onChange={setNgay} className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm" ariaLabel="Ngày" />
          </div>
        </div>

        <div className="mb-4 flex gap-2 border-b border-slate-200">
          {([['dm', 'Danh mục'], ['ton', 'Sổ tồn'], ['goiy', 'Gợi ý hóa đơn'], ['ls', 'Lịch sử'], ['amis', 'AMIS']] as const).map(([k, label]) => (
            <button key={k} onClick={() => setTab(k as any)} className={`rounded-t-lg px-4 py-2 text-sm font-semibold ${tab === k ? 'border border-b-0 border-slate-200 bg-white text-[#1e3a8a]' : 'text-slate-600 hover:text-slate-900'}`}>{label}</button>
          ))}
        </div>

        {tab === 'dm' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <b className="text-sm text-[#0f2a4a]">Danh mục</b>
                <div className="flex gap-2">
                  <button onClick={() => setDmFormOpen('thue')} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:border-[#1e3a8a]">+ Thêm mã thuế</button>
                  <button onClick={() => setDmFormOpen('thuc')} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:border-[#1e3a8a]">+ Thêm mã thực</button>
                </div>
              </div>
              {dmFormOpen && (
                <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="flex flex-wrap gap-2">
                    <input value={dmForm.ma} onChange={(e) => setDmForm({ ...dmForm, ma: e.target.value })} placeholder="Mã" className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm" />
                    <input value={dmForm.ten} onChange={(e) => setDmForm({ ...dmForm, ten: e.target.value })} placeholder="Tên" className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm" />
                    <CapCombobox options={cap1Options} value={dmForm.cap1} onChange={(v) => setDmForm({ ...dmForm, cap1: v })} onCreateNew={(v) => quickCreateCap(1, v)} placeholder="Chọn/tạo Cap 1…" className="w-[180px]" />
                    <CapCombobox options={cap2Options} value={dmForm.cap2} onChange={(v) => setDmForm({ ...dmForm, cap2: v })} onCreateNew={(v) => quickCreateCap(2, v)} placeholder="Chọn/tạo Cap 2…" className="w-[160px]" />
                    {dmFormOpen === 'thue' && (
                      <>
                        <input value={dmForm.gia} onChange={(e) => setDmForm({ ...dmForm, gia: e.target.value })} placeholder="Giá chưa VAT" className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm" />
                        <select value={dmForm.vat} onChange={(e) => setDmForm({ ...dmForm, vat: e.target.value })} className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm"><option value="0">VAT 0%</option><option value="5">VAT 5%</option><option value="8">VAT 8%</option><option value="10">VAT 10%</option></select>
                      </>
                    )}
                    <button onClick={saveDm} className="rounded-lg bg-[#1e3a8a] px-4 py-1.5 text-sm font-semibold text-white">Lưu</button>
                    <button onClick={() => setDmFormOpen(null)} className="rounded-lg border border-slate-200 px-4 py-1.5 text-sm">Hủy</button>
                  </div>
                </div>
              )}
              {dmMsg && <p className="mt-2 text-xs font-medium text-[#1e3a8a]">{dmMsg}</p>}
              <div className="mt-3">
                <input value={qCap} onChange={(e) => setQCap(e.target.value)} placeholder="Tìm Mã Tham Chiếu 1 / 2 / mã…" className="w-full max-w-[320px] rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm" />
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex gap-1 rounded-lg bg-slate-100 p-1">
                    <button onClick={() => setDmTab('thue')} className={`rounded-md px-3 py-1 text-xs font-bold ${dmTab === 'thue' ? 'bg-white shadow text-[#0f2a4a]' : 'text-slate-500'}`}>DM Thuế ({dmThue.length})</button>
                    <button onClick={() => setDmTab('thuc')} className={`rounded-md px-3 py-1 text-xs font-bold ${dmTab === 'thuc' ? 'bg-white shadow text-[#0f2a4a]' : 'text-slate-500'}`}>DM Thực ({dmThuc.length})</button>
                    <button onClick={() => setDmTab('cap')} className={`rounded-md px-3 py-1 text-xs font-bold ${dmTab === 'cap' ? 'bg-white shadow text-[#0f2a4a]' : 'text-slate-500'}`}>Mã Tham Chiếu ({dmCap1.length + dmCap2.length})</button>
                  </div>
                  <span className="text-[11px] text-slate-400">
                    {dmTab === 'thue' ? 'Giá & VAT lấy theo file import tồn thuế (B/C/D/F/G)' : dmTab === 'thuc' ? 'Mã thực · Tham chiếu' : 'Đổi tên Mã Tham Chiếu tự đồng bộ sang DM Thuế & DM Thực'}
                  </span>
                </div>
                {dmTab === 'thue' ? (
                <div className="max-h-[600px] overflow-auto rounded-lg border border-slate-200">
                  {editThue && (
                    <div className="sticky top-0 z-20 flex flex-wrap items-center gap-2 border-b border-amber-200 bg-amber-50 px-2 py-2">
                      <span className="text-xs font-bold text-amber-800">Sửa: {editThue.ma}</span>
                      <input value={editThue.ten} onChange={(e) => setEditThue({ ...editThue, ten: e.target.value })} placeholder="Tên" className="min-w-[160px] flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs" />
                      <CapCombobox options={cap1Options} value={editThue.cap1} onChange={(v) => setEditThue({ ...editThue, cap1: v })} onCreateNew={(v) => quickCreateCap(1, v)} placeholder="Cap 1…" className="w-[155px]" />
                      <CapCombobox options={cap2Options} value={editThue.cap2} onChange={(v) => setEditThue({ ...editThue, cap2: v })} onCreateNew={(v) => quickCreateCap(2, v)} placeholder="Cap 2…" className="w-[140px]" />
                      <input value={editThue.gia} onChange={(e) => setEditThue({ ...editThue, gia: e.target.value })} placeholder="Giá chưa VAT" className="w-[90px] rounded border border-slate-300 bg-white px-2 py-1 text-xs" />
                      <select value={editThue.vat} onChange={(e) => setEditThue({ ...editThue, vat: e.target.value })} className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"><option value="0">VAT 0%</option><option value="5">VAT 5%</option><option value="8">VAT 8%</option><option value="10">VAT 10%</option></select>
                      <button onClick={saveEditThue} className="rounded bg-[#1e3a8a] px-3 py-1 text-xs font-semibold text-white">Lưu</button>
                      <button onClick={() => setEditThue(null)} className="rounded border border-slate-200 bg-white px-3 py-1 text-xs">Hủy</button>
                    </div>
                  )}
                  <table className="w-full text-xs">
                    <thead><tr className="bg-slate-50 text-left text-slate-600"><th className="px-2 py-1.5">Mã thuế</th><th className="px-2 py-1.5">Tên</th><th className="px-2 py-1.5">Mã Tham Chiếu 1</th><th className="px-2 py-1.5">Mã Tham Chiếu 2</th><th className="px-2 py-1.5 text-right">Giá</th><th className="px-2 py-1.5">VAT</th><th className="px-2 py-1.5"></th></tr></thead>
                    <tbody>{dmThue.filter((r) => !qCap || r.ma_thue.toLowerCase().includes(qCap.toLowerCase()) || r.ten_thue.toLowerCase().includes(qCap.toLowerCase()) || r.cap1.toLowerCase().includes(qCap.toLowerCase()) || (r.cap2 || '').toLowerCase().includes(qCap.toLowerCase())).slice(0, 400).map((r) => (
                      <tr key={r.ma_thue} className="border-t border-slate-100 hover:bg-slate-50"><td className="px-2 py-1 font-mono">{r.ma_thue}</td><td className="px-2 py-1 max-w-[420px] truncate" title={r.ten_thue}>{r.ten_thue}</td><td className="px-2 py-1 font-mono">{r.cap1 || '—'}</td><td className="px-2 py-1 font-mono">{r.cap2 || '—'}</td><td className="px-2 py-1 text-right tabular-nums">{fmt(r.gia_chua_vat)}</td><td className="px-2 py-1">{r.vat}%</td><td className="px-2 py-1 whitespace-nowrap"><button onClick={() => setEditThue({ ma: r.ma_thue, ten: r.ten_thue, cap1: r.cap1, cap2: r.cap2, gia: String(r.gia_chua_vat), vat: String(r.vat) })} className="mr-2 text-xs font-semibold text-[#1e3a8a] hover:underline">Sửa</button><button onClick={() => deleteDm('thue', r.ma_thue)} className="text-xs text-red-600 hover:underline">Xóa</button></td></tr>
                    ))}</tbody>
                  </table>
                </div>
                ) : dmTab === 'thuc' ? (
                <div className="max-h-[600px] overflow-auto rounded-lg border border-slate-200">
                  {editThuc && (
                    <div className="sticky top-0 z-20 flex flex-wrap items-center gap-2 border-b border-amber-200 bg-amber-50 px-2 py-2">
                      <span className="text-xs font-bold text-amber-800">Sửa: {editThuc.ma}</span>
                      <input value={editThuc.ten} onChange={(e) => setEditThuc({ ...editThuc, ten: e.target.value })} placeholder="Tên" className="min-w-[160px] flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs" />
                      <CapCombobox options={cap1Options} value={editThuc.cap1} onChange={(v) => setEditThuc({ ...editThuc, cap1: v })} onCreateNew={(v) => quickCreateCap(1, v)} placeholder="Cap 1…" className="w-[155px]" />
                      <CapCombobox options={cap2Options} value={editThuc.cap2} onChange={(v) => setEditThuc({ ...editThuc, cap2: v })} onCreateNew={(v) => quickCreateCap(2, v)} placeholder="Cap 2…" className="w-[140px]" />
                      <button onClick={saveEditThuc} className="rounded bg-[#1e3a8a] px-3 py-1 text-xs font-semibold text-white">Lưu</button>
                      <button onClick={() => setEditThuc(null)} className="rounded border border-slate-200 bg-white px-3 py-1 text-xs">Hủy</button>
                    </div>
                  )}
                  <table className="w-full text-xs">
                    <thead><tr className="bg-slate-50 text-left text-slate-600"><th className="px-2 py-1.5">Mã thực</th><th className="px-2 py-1.5">Tên</th><th className="px-2 py-1.5">Mã Tham Chiếu 1</th><th className="px-2 py-1.5">Mã Tham Chiếu 2</th><th className="px-2 py-1.5"></th></tr></thead>
                    <tbody>{dmThuc.filter((r) => !qCap || r.ma_thuc.toLowerCase().includes(qCap.toLowerCase()) || r.ten_thuc.toLowerCase().includes(qCap.toLowerCase()) || r.cap1.toLowerCase().includes(qCap.toLowerCase()) || (r.cap2 || '').toLowerCase().includes(qCap.toLowerCase())).slice(0, 400).map((r) => (
                      <tr key={r.ma_thuc} className="border-t border-slate-100 hover:bg-slate-50"><td className="px-2 py-1 font-mono">{r.ma_thuc}</td><td className="px-2 py-1 max-w-[420px] truncate" title={r.ten_thuc}>{r.ten_thuc}</td><td className="px-2 py-1 font-mono">{r.cap1 || '—'}</td><td className="px-2 py-1 font-mono">{r.cap2 || '—'}</td><td className="px-2 py-1 whitespace-nowrap"><button onClick={() => setEditThuc({ ma: r.ma_thuc, ten: r.ten_thuc, cap1: r.cap1, cap2: r.cap2 })} className="mr-2 text-xs font-semibold text-[#1e3a8a] hover:underline">Sửa</button><button onClick={() => deleteDm('thuc', r.ma_thuc)} className="text-xs text-red-600 hover:underline">Xóa</button></td></tr>
                    ))}</tbody>
                  </table>
                </div>
                ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <div className="flex gap-1 rounded-md bg-white p-0.5 ring-1 ring-slate-200">
                      <button onClick={() => { setCapSubTab(1); setEditCap(null); }} className={`rounded px-3 py-1 text-xs font-bold ${capSubTab === 1 ? 'bg-[#1e3a8a] text-white' : 'text-slate-600'}`}>Mã Tham Chiếu 1 ({dmCap1.length})</button>
                      <button onClick={() => { setCapSubTab(2); setEditCap(null); }} className={`rounded px-3 py-1 text-xs font-bold ${capSubTab === 2 ? 'bg-[#1e3a8a] text-white' : 'text-slate-600'}`}>Mã Tham Chiếu 2 ({dmCap2.length})</button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input value={newCapMa} onChange={(e) => setNewCapMa(e.target.value)} placeholder={`Thêm Mã Tham Chiếu ${capSubTab} mới…`} className="w-[180px] rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-mono" />
                      <input value={newCapNote} onChange={(e) => setNewCapNote(e.target.value)} placeholder="Ghi chú (tuỳ chọn)" className="w-[160px] rounded border border-slate-200 bg-white px-2.5 py-1 text-xs" />
                      <button onClick={addCapCatalog} className="rounded bg-[#1e3a8a] px-3 py-1 text-xs font-semibold text-white hover:bg-[#1e40af]">+ Thêm</button>
                    </div>
                  </div>
                  {capMsg && (
                    <div className={`rounded-md border px-3 py-1.5 text-xs font-medium ${capMsg.startsWith('❌') ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>{capMsg}</div>
                  )}
                  <div className="max-h-[540px] overflow-auto rounded-lg border border-slate-200">
                    {editCap && (
                      <div className="sticky top-0 z-20 flex flex-wrap items-center gap-2 border-b border-amber-200 bg-amber-50 px-2.5 py-2">
                        <span className="text-xs font-bold text-amber-800">Đổi tên Cap {editCap.loai}:</span>
                        <input value={editCap.ma} onChange={(e) => setEditCap({ ...editCap, ma: e.target.value })} className="w-[180px] rounded border border-slate-300 bg-white px-2 py-1 text-xs font-mono" />
                        <input value={editCap.ghi_chu} onChange={(e) => setEditCap({ ...editCap, ghi_chu: e.target.value })} placeholder="Ghi chú" className="min-w-[160px] flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs" />
                        <button onClick={saveEditCap} className="rounded bg-[#1e3a8a] px-3 py-1 text-xs font-semibold text-white">Lưu & Đồng bộ</button>
                        <button onClick={() => setEditCap(null)} className="rounded border border-slate-200 bg-white px-3 py-1 text-xs">Hủy</button>
                      </div>
                    )}
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="bg-slate-50 text-left text-slate-600">
                          <th className="px-2.5 py-1.5">Mã Tham Chiếu {capSubTab}</th>
                          <th className="px-2.5 py-1.5">Ghi chú</th>
                          <th className="px-2.5 py-1.5 text-right">Mã Thuế</th>
                          <th className="px-2.5 py-1.5 text-right">Mã Thực</th>
                          <th className="px-2.5 py-1.5">Trạng thái</th>
                          <th className="px-2.5 py-1.5"></th>
                        </tr>
                      </thead>
                      <tbody>
                        {(capSubTab === 1 ? dmCap1 : dmCap2)
                          .filter((c) => !qCap || c.ma.toLowerCase().includes(qCap.toLowerCase()) || (c.ghi_chu || '').toLowerCase().includes(qCap.toLowerCase()))
                          .map((c) => {
                            const paired = c.thueCount > 0 && c.thucCount > 0;
                            const unused = c.thueCount === 0 && c.thucCount === 0;
                            return (
                              <tr key={c.id} className="border-t border-slate-100 hover:bg-slate-50">
                                <td className="px-2.5 py-1.5 font-mono font-semibold text-[#0f2a4a]">{c.ma}</td>
                                <td className="px-2.5 py-1.5 text-slate-500">{c.ghi_chu || '—'}</td>
                                <td className="px-2.5 py-1.5 text-right tabular-nums">{c.thueCount}</td>
                                <td className="px-2.5 py-1.5 text-right tabular-nums">{c.thucCount}</td>
                                <td className="px-2.5 py-1.5">
                                  {paired ? (
                                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">✓ Đủ cặp</span>
                                  ) : unused ? (
                                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">Chưa dùng</span>
                                  ) : (
                                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                                      ⚠ Chỉ có {c.thueCount > 0 ? 'Thuế' : 'Thực'}
                                    </span>
                                  )}
                                </td>
                                <td className="whitespace-nowrap px-2.5 py-1.5 text-right">
                                  <button onClick={() => setEditCap({ id: c.id, loai: c.loai, ma: c.ma, ghi_chu: c.ghi_chu || '' })} className="mr-2 text-xs font-semibold text-[#1e3a8a] hover:underline">Đổi tên</button>
                                  <button onClick={() => deleteCapCatalog(c)} className="text-xs text-red-600 hover:underline">Xóa</button>
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                </div>
                )}
              </div>
          </div>
        )}

        {tab === 'ton' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <b className="text-sm text-[#0f2a4a]">Import tồn hàng ngày (2 bước: Kiểm tra đối chiếu Danh mục → Xác nhận lưu)</b>
                <span className="text-xs text-slate-500">Ngày áp dụng: <b>{fmtD(ngay)}</b></span>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 text-xs">
                  <span className="px-2 font-semibold text-slate-600">Nhập vào kho:</span>
                  <button
                    type="button"
                    disabled={tonBusy || tonCommitting || !!tonPreview}
                    onClick={() => { setImportKho('HN'); if (tonKho !== 'ALL') setTonKho('HN'); }}
                    className={`rounded-md px-2.5 py-1 font-bold transition disabled:opacity-50 ${importKho === 'HN' ? 'bg-[#1e3a8a] text-white shadow' : 'text-slate-600 hover:bg-white'}`}
                  >
                    Hà Nội (HN)
                  </button>
                  <button
                    type="button"
                    disabled={tonBusy || tonCommitting || !!tonPreview}
                    onClick={() => { setImportKho('HCM'); if (tonKho !== 'ALL') setTonKho('HCM'); }}
                    className={`rounded-md px-2.5 py-1 font-bold transition disabled:opacity-50 ${importKho === 'HCM' ? 'bg-teal-600 text-white shadow' : 'text-slate-600 hover:bg-white'}`}
                  >
                    TP.HCM (HCM)
                  </button>
                </div>
                <label className={`rounded-lg border border-slate-200 px-4 py-1.5 text-sm font-semibold transition ${tonBusy || tonCommitting ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:border-[#1e3a8a]'}`}>
                  📥 Import tồn thuế ({importKho})
                  <input type="file" accept=".xlsx,.xls" disabled={tonBusy || tonCommitting} className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) previewTon('thue', f); e.target.value = ''; }} />
                </label>
                <label className={`rounded-lg border border-slate-200 px-4 py-1.5 text-sm font-semibold transition ${tonBusy || tonCommitting ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:border-[#1e3a8a]'}`}>
                  📥 Import tồn thực ({importKho})
                  <input type="file" accept=".xlsx,.xls" disabled={tonBusy || tonCommitting} className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) previewTon('thuc', f); e.target.value = ''; }} />
                </label>
                {tonBusy && <span className="text-xs font-medium text-[#1e3a8a]">⏳ Đang đọc file & đối chiếu Danh mục…</span>}
              </div>
              {tonErr && (
                <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">❌ {tonErr}</div>
              )}
              {tonMsg && !tonErr && (
                <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">{tonMsg}</div>
              )}

              {tonPreview && (() => {
                const visibleNeedCap = onlyPosNeedCap ? tonPreview.needCap.filter((x) => x.sl > 0) : tonPreview.needCap;
                const hiddenZeroCount = tonPreview.needCap.length - tonPreview.needCap.filter((x) => x.sl > 0).length;
                const assignedNow = Object.values(tonAssigns).filter((v) => String(v.cap1 ?? '').trim()).length;
                return (
                  <div className="mt-4 space-y-3 rounded-xl border border-sky-200 bg-sky-50/70 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-sky-950">
                          Xem trước {tonPreview.kind === 'thue' ? 'Tồn thuế' : 'Tồn thực'} — {(tonPreview.kho ?? importKho) === 'HCM' ? 'Kho TP.HCM (HCM)' : 'Kho Hà Nội (HN)'} — CHƯA lưu vào hệ thống
                        </p>
                        <p className="mt-0.5 text-xs text-slate-600">
                          File: <b>{tonFile?.name}</b> · Ngày: <b>{fmtD(tonPreview.ngay)}</b> · Tổng: <b>{tonPreview.soDong}</b> mã
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-1.5 text-xs font-semibold">
                        <span className={`rounded-full px-2.5 py-0.5 ${tonPreview.newCount > 0 ? 'bg-blue-100 text-blue-800' : 'bg-emerald-100 text-emerald-700'}`}>
                          {tonPreview.newCount > 0 ? `${tonPreview.newCount} mã mới` : '✓ Không có mã mới'}
                        </span>
                        <span className={`rounded-full px-2.5 py-0.5 ${tonPreview.missingCapCount > 0 ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-700'}`}>
                          {tonPreview.missingCapCount > 0 ? `${tonPreview.missingCapCount} mã cũ thiếu Cap 1` : '✓ Đủ Cap 1'}
                        </span>
                        {tonPreview.unmatchedCapsTotal > 0 && (
                          <span className="rounded-full bg-orange-100 px-2.5 py-0.5 text-orange-800">
                            ⚠ {tonPreview.unmatchedCapsTotal} nhóm Cap 1 lẻ cặp {tonPreview.kind === 'thue' ? 'DM Thực' : 'DM Thuế'}
                          </span>
                        )}
                      </div>
                    </div>

                    {tonPreview.detectedColumns && tonPreview.detectedColumns.length > 0 && (
                      <div className="rounded-lg border border-sky-200 bg-white px-3 py-2 text-xs text-slate-700 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-semibold text-sky-900">
                            ✓ Đã khớp theo tên cột (dòng #{tonPreview.detectedHeaderRow}):
                          </span>
                          {tonPreview.detectedColumns.map((col) => (
                            <span key={col.role} className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[11px]">
                              <b className="text-[#0f2a4a]">{col.role}</b> = &quot;{col.headerText}&quot; <span className="font-mono text-sky-700">({col.colLetter})</span>
                            </span>
                          ))}
                          {tonPreview.hasTenCol === false && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                              File không có cột Tên → giữ nguyên tên cũ trong Danh mục
                            </span>
                          )}
                        </div>
                        {tonPreview.sampleRows && tonPreview.sampleRows.length > 0 && (
                          <div className="text-[11px] text-slate-500">
                            Mẫu 3 dòng đầu:{' '}
                            {tonPreview.sampleRows.map((s, idx) => (
                              <span key={s.ma} className="mr-2">
                                {idx > 0 ? '· ' : ''}
                                <code className="font-mono text-slate-700">{s.ma}</code> = <b>{fmt(s.sl)}</b>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {tonPreview.anomaliesTotal && tonPreview.anomaliesTotal > 0 ? (
                      <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-900 space-y-1">
                        <div className="font-bold">
                          🚨 Cảnh báo: Phát hiện {tonPreview.anomaliesTotal} mã có số lượng bất thường (&gt; 100.000 hoặc số thập phân lớn — nghi nhầm cột tiền)! Kiểm tra kỹ trước khi bấm lưu:
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {(tonPreview.anomalies ?? []).slice(0, 6).map((a) => (
                            <span key={a.ma} className="rounded bg-white px-2 py-0.5 font-mono text-[11px] text-red-700 ring-1 ring-red-200">
                              {a.ma}: <b>{a.sl.toLocaleString('vi-VN')}</b>
                            </span>
                          ))}
                          {tonPreview.anomaliesTotal > 6 && (
                            <span className="rounded bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-800">
                              …và {tonPreview.anomaliesTotal - 6} mã khác
                            </span>
                          )}
                        </div>
                      </div>
                    ) : null}

                    {tonPreview.kind === 'thue' && tonPreview.existingInvoicesCount > 0 && (
                      <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
                        ⚠ Ngày {fmtD(tonPreview.ngay)} tại <b>{(tonPreview.kho ?? importKho) === 'HCM' ? 'Kho TP.HCM' : 'Kho Hà Nội'}</b> hiện đang có <b>{tonPreview.existingInvoicesCount}</b> hóa đơn trừ tạm. Xác nhận lưu tồn thuế mới sẽ chỉ reset trừ tạm của kho này (không ảnh hưởng kho còn lại).
                      </div>
                    )}

                    {tonPreview.needCap.length > 0 && (
                      <div className="rounded-lg border border-amber-200 bg-white p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-bold text-amber-900">
                            ⚠ {tonPreview.needCap.length} mã trong file chưa có Mã Tham Chiếu 1 ({assignedNow} đã chọn gán)
                          </p>
                          {hiddenZeroCount > 0 && (
                            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-600">
                              <input type="checkbox" checked={onlyPosNeedCap} onChange={(e) => setOnlyPosNeedCap(e.target.checked)} className="rounded" />
                              Chỉ hiện mã có SL tồn &gt; 0 (ẩn {hiddenZeroCount} mã SL = 0)
                            </label>
                          )}
                        </div>
                        {visibleNeedCap.length === 0 ? (
                          <p className="mt-2 text-xs text-slate-500">Tất cả mã có SL tồn &gt; 0 đều đã có Mã Tham Chiếu 1. Bỏ tick bên trên nếu muốn xem {hiddenZeroCount} mã tồn = 0.</p>
                        ) : (
                          <div className="mt-2 max-h-[300px] overflow-auto rounded-lg border border-slate-200">
                            <table className="w-full text-xs">
                              <thead>
                                <tr className="bg-amber-50 text-left text-slate-700">
                                  <th className="px-2 py-1.5">Loại</th>
                                  <th className="px-2 py-1.5">Mã</th>
                                  <th className="px-2 py-1.5">Tên</th>
                                  <th className="px-2 py-1.5 text-right">SL tồn</th>
                                  <th className="px-2 py-1.5">Mã Tham Chiếu 1</th>
                                  <th className="px-2 py-1.5">Mã Tham Chiếu 2</th>
                                </tr>
                              </thead>
                              <tbody>
                                {visibleNeedCap.map((m) => {
                                  const cur = tonAssigns[m.ma] ?? { cap1: '', cap2: '' };
                                  return (
                                    <tr key={m.ma} className="border-t border-slate-100">
                                      <td className="whitespace-nowrap px-2 py-1">
                                        {m.isNew
                                          ? <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-800">Mới</span>
                                          : <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">Thiếu Cap</span>}
                                      </td>
                                      <td className="whitespace-nowrap px-2 py-1 font-mono font-medium">{m.ma}</td>
                                      <td className="max-w-[220px] truncate px-2 py-1 text-slate-600" title={m.ten}>{m.ten || '—'}</td>
                                      <td className="whitespace-nowrap px-2 py-1 text-right font-semibold tabular-nums">{fmt(m.sl)}</td>
                                      <td className="px-2 py-1">
                                        <CapCombobox
                                          options={cap1Options}
                                          value={cur.cap1}
                                          onChange={(v) => setTonAssigns((prev) => ({ ...prev, [m.ma]: { ...(prev[m.ma] ?? { cap1: '', cap2: '' }), cap1: v } }))}
                                          onCreateNew={(v) => quickCreateCap(1, v)}
                                          placeholder="Gõ tìm/tạo Cap 1…"
                                          className="w-[180px]"
                                        />
                                      </td>
                                      <td className="px-2 py-1">
                                        <CapCombobox
                                          options={cap2Options}
                                          value={cur.cap2}
                                          onChange={(v) => setTonAssigns((prev) => ({ ...prev, [m.ma]: { ...(prev[m.ma] ?? { cap1: '', cap2: '' }), cap2: v } }))}
                                          onCreateNew={(v) => quickCreateCap(2, v)}
                                          placeholder="Gõ tìm/tạo Cap 2…"
                                          className="w-[160px]"
                                        />
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    )}

                    {tonPreview.unmatchedCaps.length > 0 && (
                      <details className="rounded-lg border border-orange-200 bg-orange-50/70 px-3 py-2 text-xs text-orange-900">
                        <summary className="cursor-pointer font-semibold">
                          ⚠ {tonPreview.unmatchedCapsTotal} nhóm Mã Tham Chiếu 1 trong file chưa có cặp bên {tonPreview.kind === 'thue' ? 'DM Thực' : 'DM Thuế'} (bấm xem chi tiết)
                        </summary>
                        <div className="mt-2 max-h-[180px] overflow-auto rounded border border-orange-200 bg-white">
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="bg-orange-50 text-left text-orange-900">
                                <th className="px-2 py-1">Mã Tham Chiếu 1</th>
                                <th className="px-2 py-1">Mã đại diện</th>
                                <th className="px-2 py-1 text-right">Số mã</th>
                                <th className="px-2 py-1 text-right">Tổng SL tồn</th>
                              </tr>
                            </thead>
                            <tbody>
                              {tonPreview.unmatchedCaps.map((u) => (
                                <tr key={u.cap1} className="border-t border-slate-100 text-slate-700">
                                  <td className="px-2 py-1 font-mono font-semibold">{u.cap1}</td>
                                  <td className="px-2 py-1 font-mono">{u.sampleMa}</td>
                                  <td className="px-2 py-1 text-right tabular-nums">{u.count}</td>
                                  <td className="px-2 py-1 text-right font-semibold tabular-nums">{fmt(u.totalSl)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </details>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        onClick={commitTon}
                        disabled={tonCommitting}
                        className="rounded-lg bg-emerald-600 px-5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:cursor-wait disabled:opacity-60"
                      >
                        {tonCommitting
                          ? '⏳ Đang lưu tồn & cập nhật Danh mục…'
                          : `✓ Xác nhận lưu ${tonPreview.soDong} dòng vào ${(tonPreview.kho ?? importKho) === 'HCM' ? 'Kho TP.HCM' : 'Kho Hà Nội'}${assignedNow > 0 ? ` + gán ${assignedNow} Cap` : ''}`}
                      </button>
                      <button
                        onClick={() => { setTonPreview(null); setTonFile(null); setTonAssigns({}); setTonErr(''); }}
                        disabled={tonCommitting}
                        className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        Hủy
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <b className="text-sm text-[#0f2a4a]">Sổ tồn đối chiếu</b>
                  <div className="flex gap-1 rounded-lg bg-slate-100 p-1 text-xs">
                    <button
                      type="button"
                      onClick={() => setTonKho('ALL')}
                      className={`rounded-md px-2.5 py-1 font-bold transition ${tonKho === 'ALL' ? 'bg-slate-800 text-white shadow' : 'text-slate-600 hover:bg-white'}`}
                    >
                      Gộp chung (HN+HCM)
                    </button>
                    <button
                      type="button"
                      onClick={() => { setTonKho('HN'); setImportKho('HN'); }}
                      className={`rounded-md px-2.5 py-1 font-bold transition ${tonKho === 'HN' ? 'bg-[#1e3a8a] text-white shadow' : 'text-slate-600 hover:bg-white'}`}
                    >
                      Hà Nội (HN)
                    </button>
                    <button
                      type="button"
                      onClick={() => { setTonKho('HCM'); setImportKho('HCM'); }}
                      className={`rounded-md px-2.5 py-1 font-bold transition ${tonKho === 'HCM' ? 'bg-teal-600 text-white shadow' : 'text-slate-600 hover:bg-white'}`}
                    >
                      TP.HCM (HCM)
                    </button>
                  </div>
                  {tonNgay !== ngay && (
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200">
                      Dữ liệu ngày {fmtD(tonNgay)}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input value={qTon} onChange={(e) => setQTon(e.target.value)} placeholder="Tìm Mã Tham Chiếu 1/2…" className="rounded-md border border-slate-200 px-3 py-1.5 text-sm w-[220px]" />
                  <button
                    type="button"
                    onClick={exportSoTonExcel}
                    disabled={soTonLoading || (!soTon.length && Object.keys(thucPerMa).length === 0)}
                    className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                  >
                    📤 Xuất Excel đối chiếu
                  </button>
                </div>
              </div>
              {!soTonLoading && !soTonHasData && (
                <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
                  ℹ {tonKho === 'HCM' ? 'Kho TP.HCM (HCM)' : tonKho === 'HN' ? 'Kho Hà Nội (HN)' : 'Các kho'} hiện chưa có dữ liệu tồn — vui lòng chọn kho và bấm Import tồn thuế / tồn thực ở khung trên.
                </div>
              )}
              <div className="mt-2 mb-2 flex items-center gap-2">
                {(() => {
                  const hasThucFilter = Object.keys(thucPerMa).length > 0;
                  const scopedThucCount = hasThucFilter
                    ? dmThuc.filter((d) => Object.prototype.hasOwnProperty.call(thucPerMa, d.ma_thuc)).length
                    : 0;
                  return (
                    <div className="flex gap-1 rounded-lg bg-slate-100 p-1">
                      <button onClick={() => setTonTab('thue')} className={`rounded-md px-3 py-1 text-xs font-bold ${tonTab === 'thue' ? 'bg-white shadow text-[#0f2a4a]' : 'text-slate-500'}`}>Tồn thuế ({soTon.length})</button>
                      <button onClick={() => setTonTab('thuc')} className={`rounded-md px-3 py-1 text-xs font-bold ${tonTab === 'thuc' ? 'bg-white shadow text-[#0f2a4a]' : 'text-slate-500'}`}>Tồn thực ({scopedThucCount})</button>
                    </div>
                  );
                })()}
              </div>
              {tonTab === 'thue' ? (
              <div className="overflow-auto rounded-lg border border-slate-200 max-h-[600px]">
                <table className="w-full text-xs">
                  <thead className="sticky top-0"><tr className="bg-[#eff6ff] text-[#1e3a8a]"><th className="px-2 py-1.5 text-left">Mã thuế</th><th className="px-2 py-1.5 text-left">Tên thuế</th><th className="px-2 py-1.5 text-left">Mã Tham Chiếu 1</th><th className="px-2 py-1.5 text-left w-[100px]">Mã Tham Chiếu 2</th><th className="px-2 py-1.5 text-right">Tồn thuế 1</th><th className="px-2 py-1.5 text-right">Tồn thực 1</th><th className="px-2 py-1.5 text-right">Thừa 1</th><th className="px-2 py-1.5 text-right">Tồn thuế 2</th><th className="px-2 py-1.5 text-right">Tồn thực 2</th><th className="px-2 py-1.5 text-right">Thừa 2</th></tr></thead>
                  <tbody>{soTon.filter((r) => !qTon || r.ma_thue.toLowerCase().includes(qTon.toLowerCase()) || r.ten_thue.toLowerCase().includes(qTon.toLowerCase()) || r.cap1.toLowerCase().includes(qTon.toLowerCase()) || r.cap2.toLowerCase().includes(qTon.toLowerCase())).slice(0, 600).map((r) => {
                    const hasT2 = r.ton_thue2 != null && r.ton_thue2 !== '—';
                    const hasR2 = r.ton_thuc2 != null && r.ton_thuc2 !== '—';
                    const th1 = Number(r.ton_thue1 ?? 0) - Number(r.ton_thuc1 ?? 0);
                    const th2 = r.cap2 && hasT2 && hasR2 ? Number(r.ton_thue2) - Number(r.ton_thuc2) : null;
                    return (
                      <tr key={r.ma_thue} className="border-t border-slate-100 hover:bg-slate-50"><td className="px-2 py-1 font-mono">{r.ma_thue}</td><td className="px-2 py-1 max-w-[280px] truncate" title={r.ten_thue}>{r.ten_thue}</td><td className="px-2 py-1 font-mono">{r.cap1 || '—'}</td><td className="px-2 py-1 font-mono text-[11px]">{r.cap2 || '—'}</td><td className="px-2 py-1 text-right tabular-nums">{fmt(r.ton_thue1)}</td><td className="px-2 py-1 text-right tabular-nums">{fmt(r.ton_thuc1)}</td><td className={`px-2 py-1 text-right font-bold tabular-nums ${th1 > 0 ? 'text-emerald-600 bg-emerald-50' : th1 < 0 ? 'text-red-600 bg-red-50' : ''}`}>{th1 > 0 ? `+${fmt(th1)}` : fmt(th1)}</td><td className="px-2 py-1 text-right tabular-nums">{hasT2 ? fmt(r.ton_thue2 as number) : '—'}</td><td className="px-2 py-1 text-right tabular-nums">{hasR2 ? fmt(r.ton_thuc2 as number) : '—'}</td><td className={`px-2 py-1 text-right font-bold tabular-nums ${th2 == null || th2 === 0 ? '' : th2 > 0 ? 'text-emerald-600 bg-emerald-50' : 'text-red-600 bg-red-50'}`}>{th2 == null ? '—' : th2 > 0 ? `+${fmt(th2)}` : fmt(th2)}</td></tr>
                    );
                  })}</tbody>
                </table>
              </div>
              ) : (
              <div className="overflow-auto rounded-lg border border-slate-200 max-h-[600px]">
                <table className="w-full text-xs">
                  <thead className="sticky top-0"><tr className="bg-[#eff6ff] text-[#1e3a8a]"><th className="px-2 py-1.5 text-left">Mã thực</th><th className="px-2 py-1.5 text-left">Tên thực</th><th className="px-2 py-1.5 text-left">Mã Tham Chiếu 1</th><th className="px-2 py-1.5 text-left w-[100px]">Mã Tham Chiếu 2</th><th className="px-2 py-1.5 text-right">Tồn thuế 1</th><th className="px-2 py-1.5 text-right">Tồn thực 1</th><th className="px-2 py-1.5 text-right">Thừa 1</th><th className="px-2 py-1.5 text-right">Tồn thuế 2</th><th className="px-2 py-1.5 text-right">Tồn thực 2</th><th className="px-2 py-1.5 text-right">Thừa 2</th></tr></thead>
                  <tbody>{(() => {
                    const capMap = new Map<string, SoTonRow>();
                    const cap2Map = new Map<string, SoTonRow>();
                    for (const s of soTon) {
                      const k1 = String(s.cap1 ?? '').trim().toUpperCase();
                      if (k1 && !capMap.has(k1)) capMap.set(k1, s);
                      const k2 = String(s.cap2 ?? '').trim().toUpperCase();
                      if (k2 && !cap2Map.has(k2)) cap2Map.set(k2, s);
                    }
                    const hasThucFilter = Object.keys(thucPerMa).length > 0;
                    const scopedDmThuc = hasThucFilter
                      ? dmThuc.filter((d) => Object.prototype.hasOwnProperty.call(thucPerMa, d.ma_thuc))
                      : [];
                    const thucCap1Direct = new Map<string, number>();
                    const thucCap2Direct = new Map<string, number>();
                    for (const x of scopedDmThuc) {
                      const sl = Number(thucPerMa[x.ma_thuc] ?? 0);
                      const k1 = String(x.cap1 ?? '').trim().toUpperCase();
                      const k2 = String(x.cap2 ?? '').trim().toUpperCase();
                      if (k1) thucCap1Direct.set(k1, (thucCap1Direct.get(k1) ?? 0) + sl);
                      if (k2) thucCap2Direct.set(k2, (thucCap2Direct.get(k2) ?? 0) + sl);
                    }
                    const rows = scopedDmThuc.filter((d) => !qTon || d.ma_thuc.toLowerCase().includes(qTon.toLowerCase()) || d.ten_thuc.toLowerCase().includes(qTon.toLowerCase()) || d.cap1.toLowerCase().includes(qTon.toLowerCase()) || d.cap2.toLowerCase().includes(qTon.toLowerCase())).slice(0, 600);
                    return rows.map((d) => {
                      const k1 = String(d.cap1 ?? '').trim().toUpperCase();
                      const k2 = String(d.cap2 ?? '').trim().toUpperCase();
                      const s = k1 ? capMap.get(k1) : undefined;
                      const s2 = k2 ? cap2Map.get(k2) : undefined;
                      const ton_thue1 = Number(s?.ton_thue1 ?? 0);
                      const ton_thuc1 = s ? Number(s.ton_thuc1 ?? 0) : k1 ? (thucCap1Direct.get(k1) ?? 0) : Number(thucPerMa[d.ma_thuc] ?? 0);
                      const thua1 = ton_thue1 - ton_thuc1;
                      const hasC2 = Boolean(k2);
                      const t2Val = hasC2 ? (s2 && s2.ton_thue2 != null && s2.ton_thue2 !== '—' ? Number(s2.ton_thue2) : 0) : null;
                      const r2Val = hasC2 ? (s2 && s2.ton_thuc2 != null && s2.ton_thuc2 !== '—' ? Number(s2.ton_thuc2) : (thucCap2Direct.get(k2) ?? 0)) : null;
                      const thua2 = t2Val != null && r2Val != null ? t2Val - r2Val : null;
                      return <tr key={d.ma_thuc} className="border-t border-slate-100 hover:bg-slate-50"><td className="px-2 py-1 font-mono">{d.ma_thuc}</td><td className="px-2 py-1 max-w-[280px] truncate" title={d.ten_thuc}>{d.ten_thuc}</td><td className="px-2 py-1 font-mono">{d.cap1 || '—'}</td><td className="px-2 py-1 font-mono text-[11px]">{d.cap2 || '—'}</td><td className="px-2 py-1 text-right tabular-nums">{fmt(ton_thue1)}</td><td className="px-2 py-1 text-right tabular-nums">{fmt(ton_thuc1)}</td><td className={`px-2 py-1 text-right font-bold tabular-nums ${thua1 > 0 ? 'text-emerald-600 bg-emerald-50' : thua1 < 0 ? 'text-red-600 bg-red-50' : ''}`}>{thua1 > 0 ? `+${fmt(thua1)}` : fmt(thua1)}</td><td className="px-2 py-1 text-right tabular-nums">{t2Val != null ? fmt(t2Val) : '—'}</td><td className="px-2 py-1 text-right tabular-nums">{r2Val != null ? fmt(r2Val) : '—'}</td><td className={`px-2 py-1 text-right font-bold tabular-nums ${thua2 == null || thua2 === 0 ? '' : thua2 > 0 ? 'text-emerald-600 bg-emerald-50' : 'text-red-600 bg-red-50'}`}>{thua2 == null ? '—' : thua2 > 0 ? `+${fmt(thua2)}` : fmt(thua2)}</td></tr>;
                    });
                  })()}</tbody>
                </table>
              </div>
              )}
            </div>
          </div>
        )}

        {tab === 'goiy' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => setOpt(1)} className={`rounded-full px-3 py-1 text-xs font-semibold ${opt === 1 ? 'bg-[#1e3a8a] text-white' : 'bg-white ring-1 ring-slate-200'}`}>Gợi ý theo tồn</button>
                  <button onClick={() => setOpt(3)} className={`rounded-full px-3 py-1 text-xs font-semibold ${opt === 3 ? 'bg-[#1e3a8a] text-white' : 'bg-white ring-1 ring-slate-200'}`}>Gợi ý theo khách</button>
                </div>
                <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 text-xs">
                  <span className="px-2 font-semibold text-slate-600">Kho xuất:</span>
                  <button
                    type="button"
                    onClick={() => setGoiyKho('HN')}
                    className={`rounded-md px-2.5 py-1 font-bold transition ${goiyKho === 'HN' ? 'bg-[#1e3a8a] text-white shadow' : 'text-slate-600 hover:bg-white'}`}
                  >
                    Hà Nội (HN)
                  </button>
                  <button
                    type="button"
                    onClick={() => setGoiyKho('HCM')}
                    className={`rounded-md px-2.5 py-1 font-bold transition ${goiyKho === 'HCM' ? 'bg-teal-600 text-white shadow' : 'text-slate-600 hover:bg-white'}`}
                  >
                    TP.HCM (HCM)
                  </button>
                </div>
              </div>
              {opt !== 3 && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <label className="text-xs font-semibold text-slate-600">Tổng tiền đã VAT cần xuất (đ)</label>
                  <input value={tongVAT} onChange={(e) => { const raw = e.target.value.replace(/\./g, '').replace(/,/g, ''); const n = Number(raw); setTongVAT(isNaN(n) ? '' : fmtDot(n)); }} placeholder="100.000.000" className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm font-bold" />
                  <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${lechOk ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'}`}>{!tongCalc || !target ? 'Lệch —' : `${lech > 0 ? '+' : ''}${fmt(lech)}đ ${lechOk ? '· OK ≤10k' : '· lệch >10k'}`}</span>
                  <span className="text-xs text-slate-500">Lệch tối đa 10.000đ</span>
                </div>
              )}
            </div>

            {opt === 3 && (
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <b className="text-sm text-[#0f2a4a]">Gợi ý theo khách — sổ chi tiết theo khoảng ngày</b>
                <p className="mt-1 text-[11px] text-slate-500">Gõ để chọn khách (autocomplete) — data lấy từ Báo cáo bán hàng (sales_rows), các chức năng gợi ý giống hệt Gợi ý theo tồn, chỉ khác là gợi ý gần giống thực tế mua bán của khách.</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <input value={khachOpen ? khachQuery : (khach ? (khachList.find((k: any) => k.ma_kh === khach)?.ten_kh ? `${khach} — ${khachList.find((k: any) => k.ma_kh === khach)?.ten_kh}` : khach) : '')} onFocus={() => { setKhachOpen(true); setKhachQuery(''); }} onBlur={() => setTimeout(() => setKhachOpen(false), 180)} onChange={(e) => { setKhachQuery(e.target.value); setKhachOpen(true); }} placeholder="Gõ mã/tên khách…" className="w-[320px] rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm" />
                    {khachOpen && (() => {
                      const q = khachQuery.trim().toLowerCase();
                      if (!q) return null;
                      const opts = khachList.filter((k: any) => String(k.ma_kh).toLowerCase().includes(q) || String(k.ten_kh).toLowerCase().includes(q)).slice(0, 5);
                      if (!opts.length) return <div className="absolute left-0 top-[34px] z-30 w-[420px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-500 shadow-lg">Không tìm thấy khách</div>;
                      return <div className="absolute left-0 top-[34px] z-30 max-h-[180px] w-[420px] overflow-auto rounded-lg border border-slate-200 bg-white shadow-lg">
                        {opts.map((k: any) => (
                          <button key={k.ma_kh} onMouseDown={(e) => { e.preventDefault(); setKhach(k.ma_kh); setKhachOpen(false); setKhachQuery(`${k.ma_kh} — ${k.ten_kh}`); }} className="w-full truncate px-3 py-1.5 text-left text-xs hover:bg-slate-50">
                            {k.ma_kh} - {k.ten_kh}
                          </button>
                        ))}
                      </div>;
                    })()}
                  </div>
                  <label className="text-xs text-slate-600">Từ ngày</label><DateInput value={khTu} onChange={setKhTu} className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm" ariaLabel="Từ ngày" />
                  <label className="text-xs text-slate-600">Đến ngày</label><DateInput value={khDen} onChange={setKhDen} className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm" ariaLabel="Đến ngày" />
                  <button onClick={xemKhach} className="rounded-lg bg-[#1e3a8a] px-4 py-1.5 text-sm font-semibold text-white">Xem sổ chi tiết</button>
                  {khachDebt != null && (khachDebt.con_thieu == null
                    ? <span className="ml-2 rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800">Không có công nợ trước ngày mốc {fmtD(khachDebt.moc)}</span>
                    : <span title={khachDebt.du_lieu_den ? `Sổ 131 của khách có dữ liệu đến ${fmtD(khachDebt.du_lieu_den)}` : 'Chưa có phát sinh sổ 131 trong khoảng này'}
                        className={`ml-2 rounded-full px-3 py-1 text-xs font-bold ${khachDebt.con_thieu > 0 ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}`}>
                        Công nợ lũy kế đến {fmtD(khachDebt.du_lieu_den || khachDebt.den)}: {fmt(khachDebt.con_thieu)}đ
                        {khachDebt.du_lieu_den && khachDebt.du_lieu_den < khachDebt.den && <span className="ml-1 font-normal text-amber-700">(chọn {fmtD(khachDebt.den)}, sổ 131 chỉ đến {fmtD(khachDebt.du_lieu_den)})</span>}
                      </span>)}
                </div>
                <div className="mt-3 max-h-[340px] overflow-x-auto overflow-y-auto rounded-lg border border-slate-200">
                  {khachRows.length > 0 && (
                    <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800">
                      <span>Tổng thành tiền: {fmt(khachRows.reduce((s, r) => s + Number(r.tt ?? 0), 0))}đ</span>
                      <span className="text-[11px] font-normal text-slate-500">{khachRows.length} mã · kéo ngang để xem đủ cột →</span>
                    </div>
                  )}
                  <table className="w-full min-w-[1100px] text-[11px]">
                    <thead><tr className="bg-[#eff6ff] text-left text-[#1e3a8a]"><th className="px-2 py-1">Mã thực</th><th className="px-2 py-1">Tên thực</th><th className="px-2 py-1 text-right">SL bán</th><th className="px-2 py-1 text-right">Đơn giá</th><th className="px-2 py-1 text-right">Thành tiền</th><th className="px-2 py-1">Mã thuế</th><th className="px-2 py-1">Tên thuế</th><th className="px-2 py-1">Mã Tham Chiếu 1</th><th className="px-2 py-1 text-right">Tồn thuế 1</th><th className="px-2 py-1 text-right">Tồn thực 1</th><th className="px-2 py-1 text-right">Thừa</th></tr></thead>
                    <tbody>{khachRows.map((r, i) => {
                      const donGia = r.sl ? Math.round(Number(r.tt ?? 0) / Number(r.sl)) : 0;
                      const thua = Number(r.ton_thue1 ?? 0) - Number(r.ton_thuc1 ?? 0);
                      return <tr key={i} className="border-t border-slate-100"><td className="px-2 py-1 font-mono">{r.ma_thuc}</td><td className="px-2 py-1 max-w-[220px] truncate" title={r.ten_thuc}>{r.ten_thuc}</td><td className="px-2 py-1 text-right tabular-nums font-semibold">{fmt(r.sl)}</td><td className="px-2 py-1 text-right tabular-nums">{fmt(donGia)}</td><td className="px-2 py-1 text-right tabular-nums font-semibold">{fmt(r.tt)}</td><td className="px-2 py-1 font-mono">{r.ma_thue}</td><td className="px-2 py-1 max-w-[180px] truncate" title={r.ten_thue}>{r.ten_thue}</td><td className="px-2 py-1 font-mono">{r.cap1}</td><td className="px-2 py-1 text-right tabular-nums">{fmt(r.ton_thue1)}</td><td className="px-2 py-1 text-right tabular-nums">{fmt(r.ton_thuc1)}</td><td className={`px-2 py-1 text-right tabular-nums font-bold ${thua > 0 ? 'text-emerald-600' : thua < 0 ? 'text-red-600' : ''}`}>{thua > 0 ? `+${fmt(thua)}` : fmt(thua)}</td></tr>;
                    })}</tbody>
                  </table>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                  <label className="text-xs font-bold text-[#0f2a4a]">Tổng tiền đã VAT cần xuất cho khách này (đ)</label>
                  <input value={tongVAT} onChange={(e) => { const raw = e.target.value.replace(/\./g, '').replace(/,/g, ''); const n = Number(raw); setTongVAT(isNaN(n) ? '' : fmtDot(n)); }} className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm font-bold" />
                  <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${lechOk ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'}`}>{!tongCalc || !target ? 'Lệch —' : `${lech > 0 ? '+' : ''}${fmt(lech)}đ ${lechOk ? '· OK' : '· lệch >10k'}`}</span>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">Nhập khoảng ngày + tổng tiền khách trả, bấm “Gợi ý hóa đơn cho khách này” ở bảng dưới — máy lấy luôn dữ liệu bảng trên, chọn hàng gần giống thực, ưu tiên thừa thuế.</p>
              </div>
            )}

            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="flex items-center justify-between">
                <b className="text-sm text-[#0f2a4a]">Bảng nhập liệu hóa đơn (mã + tên thuế) — 2 giá liên thông</b>
                <span className="text-[11px] text-slate-500">Sửa Giá chưa VAT ↔ Giá đã VAT tự nhảy theo VAT% riêng</span>
              </div>
              <div className="mt-2 overflow-auto rounded-lg border border-slate-200">
                <table className="w-full text-[11px]">
                  <thead><tr className="bg-[#eff6ff] text-left text-[#1e3a8a]"><th className="px-2 py-1"></th><th className="px-2 py-1">#</th><th className="px-2 py-1">Mã thuế</th><th className="px-2 py-1">Tên thuế</th><th className="px-2 py-1 text-right">Thừa 1</th><th className="px-2 py-1 text-right">Thừa 2</th><th className="px-2 py-1 text-right">Số lượng</th><th className="px-2 py-1 text-right">Giá chưa VAT</th><th className="px-2 py-1">VAT%</th><th className="px-2 py-1 text-right">Giá đã VAT</th><th className="px-2 py-1 text-right">Thành tiền đã VAT</th><th className="px-2 py-1 text-right">Tồn thuế 1</th><th className="px-2 py-1 text-right">Tồn thực 1</th><th className="px-2 py-1 text-right">Tồn thuế 2</th><th className="px-2 py-1 text-right">Tồn thực 2</th><th></th></tr></thead>
                  <tbody>{inv.map((r, i) => {
                    const ton = tonForMa(r.ma);
                    return (
                      <tr key={i} className="border-t border-slate-100">
                        <td className="px-2 py-1"><input type="radio" name="selRow" checked={selectedRow === i} onChange={() => setSelectedRow(i)} className="h-3 w-3 accent-[#1e3a8a]" title="Chọn dòng để sửa giá" /></td>
                        <td className="px-2 py-1">{i + 1}</td>
                        <td className="px-2 py-1">
                          <div className="relative flex items-center gap-1">
                            <span className={`h-2 w-2 shrink-0 rounded-full ${r.lk.ma ? 'bg-emerald-500' : r.ma ? 'bg-amber-400' : 'bg-slate-300'}`} title={r.lk.ma ? 'đã chốt' : r.ma ? 'gợi ý' : ''} />
                            <input
                              value={maOpen === i ? (maQuery[i] ?? '') : (r.ma || '')}
                              onFocus={() => { setMaOpen(i); setMaQuery((m) => ({ ...m, [i]: r.ma || '' })); }}
                              onBlur={() => setTimeout(() => setMaOpen((o) => (o === i ? null : o)), 180)}
                              onChange={(e) => { const v = e.target.value; setMaQuery((m) => ({ ...m, [i]: v })); if (v.trim()) setMaOpen(i); else setMaOpen(null);
                                const exact = scopedDmThue.find((x) => x.ma_thue.toLowerCase() === v.toLowerCase());
                                if (exact) { const nxt = [...inv]; nxt[i] = { ...r, ma: exact.ma_thue, ten: exact.ten_thue, vat: exact.vat, lk: { ...r.lk, ma: true } }; if (!r.lk.gia) { nxt[i].giaChua = String(exact.gia_chua_vat); nxt[i].giaDa = String(calcGiaDa(exact.gia_chua_vat, exact.vat)); } updateInv(nxt); }
                                else if (!v) { const nxt = [...inv]; nxt[i] = { ...r, ma: '', ten: '', lk: { ...r.lk, ma: false } }; updateInv(nxt); }
                              }}
                              placeholder="Gõ mã…"
                              className={`w-[200px] rounded border px-2 py-1 text-[11px] font-mono ${r.lk.ma ? 'border-[#0f2a4a] bg-blue-50 font-semibold' : 'border-slate-200 bg-white'}`}
                            />
                            {r.lk.ma && <button onClick={() => { const nxt = [...inv]; nxt[i] = { ...r, lk: { ...r.lk, ma: false } }; updateInv(nxt); }} className="text-[11px] text-slate-500 hover:text-[#1e3a8a]">↺</button>}
                            {maOpen === i && (() => {
                              const q = (maQuery[i] ?? '').trim().toLowerCase();
                              if (!q) return null;
                              const opts = scopedDmThue.filter((d) => d.ma_thue.toLowerCase().includes(q) || d.ten_thue.toLowerCase().includes(q)).slice(0, 5);
                              if (!opts.length) return null;
                              return <div className="absolute left-0 top-[28px] z-30 max-h-[180px] w-[520px] overflow-auto rounded-lg border border-slate-200 bg-white shadow-lg">
                                {opts.map((d) => (
                                  <button key={d.ma_thue} onMouseDown={(e) => { e.preventDefault(); const nxt = [...inv]; nxt[i] = { ...r, ma: d.ma_thue, ten: d.ten_thue, vat: d.vat, lk: { ...r.lk, ma: true } }; if (!r.lk.gia) { nxt[i].giaChua = String(d.gia_chua_vat); nxt[i].giaDa = String(calcGiaDa(d.gia_chua_vat, d.vat)); } updateInv(nxt); setMaOpen(null); }} className="w-full truncate px-3 py-1.5 text-left text-xs hover:bg-slate-50">
                                    {d.ma_thue} - {d.ten_thue}
                                  </button>
                                ))}
                              </div>;
                            })()}
                          </div>
                        </td>
                        <td className="px-2 py-1 max-w-[220px] truncate text-slate-600" title={r.ten}>{r.ten || '—'}</td>
                        {(() => {
                          const s1 = findSoTonForMa(r.ma);
                          const th1 = s1 ? Number(s1.thua ?? 0) : null;
                          const c2 = String(s1?.cap2 || '').trim().toUpperCase();
                          const s2 = c2 ? soTon.find((s) => String(s.cap2 || '').trim().toUpperCase() === c2) : null;
                          const th2 = s2 && s2.ton_thue2 !== '—' && s2.ton_thue2 != null ? Number(s2.ton_thue2) - Number(s2.ton_thuc2 ?? 0) : null;
                          return <>
                            <td className={`px-2 py-1 text-right tabular-nums text-[11px] font-bold ${th1 == null ? '' : th1 > 0 ? 'text-emerald-600 bg-emerald-50' : th1 < 0 ? 'text-red-600 bg-red-50' : ''}`}>{th1 == null ? '—' : th1 > 0 ? `+${fmt(th1)}` : fmt(th1)}</td>
                            <td className={`px-2 py-1 text-right tabular-nums text-[11px] font-bold ${th2 == null || th2 === 0 ? '' : th2 > 0 ? 'text-emerald-600 bg-emerald-50' : th2 < 0 ? 'text-red-600 bg-red-50' : ''}`}>{th2 == null ? '—' : th2 === 0 ? '0' : th2 > 0 ? `+${fmt(th2)}` : fmt(th2)}</td>
                          </>;
                        })()}
                        <td className="px-2 py-1">
                          <div className="flex items-center gap-1 justify-end">
                            <span className={`h-2 w-2 rounded-full ${r.lk.sl ? 'bg-emerald-500' : r.sl ? 'bg-amber-400' : 'bg-slate-300'}`} />
                            <input value={r.sl ? fmtDot(r.sl) : ''} onChange={(e) => { const raw = e.target.value.replace(/\./g, '').replace(/,/g, ''); const nxt = [...inv]; nxt[i] = { ...r, sl: raw, lk: { ...r.lk, sl: raw !== '' } }; updateInv(nxt); }} className={`w-[64px] rounded border px-2 py-1 text-right text-[11px] ${r.lk.sl ? 'border-[#0f2a4a] bg-blue-50 font-semibold' : 'border-slate-200'}`} inputMode="numeric" />
                            {r.lk.sl && <button onClick={() => { const nxt = [...inv]; nxt[i] = { ...r, lk: { ...r.lk, sl: false } }; updateInv(nxt); }} className="text-[11px] text-slate-500">↺</button>}
                          </div>
                        </td>
                        <td className="px-2 py-1">
                          <div className="flex items-center gap-1 justify-end">
                            <span className={`h-2 w-2 rounded-full ${r.lk.gia ? 'bg-emerald-500' : r.giaChua ? 'bg-amber-400' : 'bg-slate-300'}`} />
                            <input value={r.giaChua ? fmtDot(r.giaChua) : ''} onChange={(e) => { const raw = e.target.value.replace(/\./g, '').replace(/,/g, ''); const nxt = [...inv]; const giaDa = raw ? String(calcGiaDa(Number(raw), r.vat)) : ''; nxt[i] = { ...r, giaChua: raw, giaDa, lk: { ...r.lk, gia: raw !== '' } }; updateInv(nxt); }} className={`w-[96px] rounded border px-2 py-1 text-right text-[11px] tabular-nums ${r.lk.gia ? 'border-[#0f2a4a] bg-blue-50 font-semibold' : 'border-slate-200'}`} inputMode="numeric" />
                          </div>
                        </td>
                        <td className="px-2 py-1"><span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700">{r.vat}%</span></td>
                        <td className="px-2 py-1">
                          <div className="flex items-center gap-1 justify-end">
                            <input value={r.giaDa ? fmtDot(r.giaDa) : ''} onChange={(e) => { const raw = e.target.value.replace(/\./g, '').replace(/,/g, ''); const nxt = [...inv]; const giaChua = raw ? String(calcGiaChua(Number(raw), r.vat)) : ''; nxt[i] = { ...r, giaDa: raw, giaChua, lk: { ...r.lk, gia: raw !== '' } }; updateInv(nxt); }} className={`w-[96px] rounded border px-2 py-1 text-right text-[11px] tabular-nums ${r.lk.gia ? 'border-[#0f2a4a] bg-blue-50 font-semibold' : 'border-slate-200'}`} inputMode="numeric" />
                            {r.lk.gia && <button onClick={() => { const nxt = [...inv]; nxt[i] = { ...r, lk: { ...r.lk, gia: false } }; updateInv(nxt); }} className="text-[11px] text-slate-500">↺</button>}
                          </div>
                        </td>
                        <td className="px-2 py-1 text-right tabular-nums font-semibold">{fmt((parseDot(r.sl) || 0) * (parseDot(r.giaDa) || 0))}</td>
                        <td className="px-2 py-1 text-right tabular-nums bg-slate-50">{ton.t1}</td>
                        <td className="px-2 py-1 text-right tabular-nums bg-slate-50">{ton.r1}</td>
                        <td className="px-2 py-1 text-right tabular-nums bg-slate-50">{ton.t2}</td>
                        <td className="px-2 py-1 text-right tabular-nums bg-slate-50">{ton.r2}</td>
                        <td className="px-2 py-1"><button onClick={() => updateInv((prev) => prev.filter((_, idx) => idx !== i))} className="text-slate-400 hover:text-red-600">×</button></td>
                      </tr>
                    );
                  })}
                    <tr><td colSpan={16} className="border-t border-slate-200 bg-slate-50 px-2 py-2 text-center"><button onClick={() => updateInv((prev) => [...prev, { ma: '', ten: '', sl: '', giaChua: '', vat: 10, giaDa: '', lk: { ma: false, sl: false, gia: false } }])} className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold hover:border-[#1e3a8a]">+ Thêm dòng</button> <span className="text-xs text-slate-500">— thêm dòng ngay trong bảng</span></td></tr>
                  </tbody>
                  <tfoot><tr className="border-t-2 border-slate-200 bg-slate-50 font-bold"><td colSpan={10} className="px-2 py-1.5 text-right text-xs">Tổng đã VAT</td><td className="px-2 py-1.5 text-right tabular-nums">{fmt(tongCalc)}</td><td colSpan={5}></td></tr></tfoot>
                </table>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {opt === 3 ? <button onClick={() => doGoiY(true, true)} className="rounded-lg bg-[#1e3a8a] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#1e40af]">✨ Gợi ý hóa đơn cho khách này</button>
                    : <button onClick={() => { const hasData = inv.some(r => r.ma); doGoiY(false, hasData); }} className="rounded-lg bg-[#1e3a8a] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#1e40af]">✨ Gợi ý</button>}
                  <button onClick={suaGiaCuoi} className="rounded-lg border border-slate-200 px-4 py-1.5 text-xs font-semibold hover:border-[#1e3a8a]">Sửa giá dòng chọn cho khớp 100%</button>
                  <button onClick={() => { updateInv([{ ma: '', ten: '', sl: '', giaChua: '', vat: 10, giaDa: '', lk: { ma: false, sl: false, gia: false } }, { ma: '', ten: '', sl: '', giaChua: '', vat: 10, giaDa: '', lk: { ma: false, sl: false, gia: false } }, { ma: '', ten: '', sl: '', giaChua: '', vat: 10, giaDa: '', lk: { ma: false, sl: false, gia: false } }]); setMaQuery({}); setMaOpen(null); setGoiyMsg(''); setGoiyErr(''); setGoiySeed(0); goiyHistoryRef.current = []; }} className="rounded-lg border border-slate-200 px-4 py-1.5 text-xs font-semibold">↺ Làm mới</button>
                </div>
                {tonNgay !== ngay && (
                  <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200">
                    Đang dùng sổ tồn ngày {fmtD(tonNgay)} (ngày {fmtD(ngay)} chưa import tồn)
                  </span>
                )}
              </div>
              {goiyErr && (
                <div className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                  ❌ {goiyErr}
                </div>
              )}
              {goiyMsg && !goiyErr && (
                <div className={`mt-2 rounded-lg border px-3 py-2 text-xs font-medium ${savedInv ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-slate-50 text-slate-700'}`}>
                  {goiyMsg}
                </div>
              )}
              <div className="mt-3 flex justify-end">
                {(() => {
                  const canSaveInv = inv.some((x) => x.ma && parseDot(x.sl) > 0) && tongCalc > 0;
                  const disabled = !canSaveInv || savingInv || savedInv || soTonLoading;
                  const cls = savedInv
                    ? 'bg-emerald-100 text-emerald-700 cursor-not-allowed'
                    : savingInv
                      ? 'bg-emerald-400 text-white cursor-wait'
                      : !canSaveInv
                        ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                        : 'bg-emerald-600 text-white hover:bg-emerald-700';
                  return (
                    <button
                      onClick={luuXuat}
                      disabled={disabled}
                      className={`rounded-lg px-5 py-2 text-sm font-bold transition ${cls}`}
                    >
                      {savingInv ? '⏳ Đang lưu & xuất...' : savedInv ? `✓ Đã lưu & xuất (${goiyKho})` : `💾 Lưu & Xuất Excel — Kho ${goiyKho === 'HCM' ? 'TP.HCM' : 'Hà Nội'}`}
                    </button>
                  );
                })()}
              </div>
            </div>
          </div>
        )}

        {tab === 'ls' && (
          <LsHistory ls={ls} khoFilter={lsKho} onKhoFilterChange={setLsKho} />
        )}

        {tab === 'amis' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <b className="text-sm text-[#0f2a4a]">AMIS - Import từ Odoo</b>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="file"
                    accept=".xlsx,.xls"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (file) await uploadAmis(file);
                      e.target.value = '';
                    }}
                    className="hidden"
                    id="amis-upload"
                  />
                  <label htmlFor="amis-upload" className="cursor-pointer rounded-lg bg-[#1e3a8a] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1e3a8a]/90">
                    📥 Import file AMIS
                  </label>
                </div>
              </div>
              {amisUploadMsg && <p className="mt-2 text-xs text-slate-600">{amisUploadMsg}</p>}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={amisMaKh}
                  onChange={(e) => setAmisMaKh(e.target.value)}
                  className="rounded-md border border-slate-200 px-3 py-1.5 text-sm"
                >
                  <option value="">Tất cả khách hàng</option>
                  {amisKhachList.map((k: any) => (
                    <option key={k.ma_kh} value={k.ma_kh}>
                      {k.ma_kh} - {k.ten_khach_hang}
                    </option>
                  ))}
                </select>
                <DateInput
                  value={amisTu}
                  onChange={setAmisTu}
                  className="rounded-md border border-slate-200 px-3 py-1.5 text-sm"
                  ariaLabel="Từ ngày AMIS"
                />
                <span className="text-xs text-slate-500">→</span>
                <DateInput
                  value={amisDen}
                  onChange={setAmisDen}
                  className="rounded-md border border-slate-200 px-3 py-1.5 text-sm"
                  ariaLabel="Đến ngày AMIS"
                />
                <button
                  onClick={loadAmis}
                  disabled={amisLoading}
                  className="rounded-lg bg-[#1e3a8a] px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {amisLoading ? 'Đang tải...' : 'Xem dữ liệu'}
                </button>
                <button
                  onClick={exportAmis}
                  disabled={!amisRows.length}
                  className="rounded-lg border border-slate-200 px-4 py-1.5 text-sm font-semibold hover:border-[#1e3a8a] disabled:opacity-50"
                >
                  📤 Xuất Excel để import Misa
                </button>
              </div>
              {amisMsg && <p className="mt-2 text-xs text-slate-600">{amisMsg}</p>}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm font-bold text-[#0f2a4a]">
                  Dữ liệu AMIS ({amisRows.length} dòng)
                </span>
                <span className="text-[11px] text-slate-400">
                  ✓ Chuẩn: Số CT giữ nguyên | ⚠ Không chuẩn: Số CT có _MTK
                </span>
              </div>
              <div className="max-h-[600px] overflow-auto rounded-lg border border-slate-200">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-slate-50 text-left text-slate-600">
                    <tr>
                      <th className="px-2 py-2 whitespace-nowrap">Trạng thái</th>
                      <th className="px-2 py-2 whitespace-nowrap">Ngày HT</th>
                      <th className="px-2 py-2 whitespace-nowrap">Số CT</th>
                      <th className="px-2 py-2 whitespace-nowrap">Mã KH</th>
                      <th className="px-2 py-2">Tên KH</th>
                      <th className="px-2 py-2 whitespace-nowrap">Mã hàng</th>
                      <th className="px-2 py-2">Tên hàng</th>
                      <th className="px-2 py-2 text-right whitespace-nowrap">SL</th>
                      <th className="px-2 py-2 text-right whitespace-nowrap">Đơn giá</th>
                      <th className="px-2 py-2 text-right whitespace-nowrap">Thành tiền</th>
                    </tr>
                  </thead>
                  <tbody>
                    {amisRows.map((r: any, i: number) => (
                      <tr key={i} className="border-t border-slate-100 hover:bg-slate-50">
                        <td className="px-2 py-1.5">
                          {r.trang_thai === 'chuan' ? (
                            <span className="rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-bold text-green-700">
                              ✓ Chuẩn
                            </span>
                          ) : (
                            <span className="rounded-full bg-yellow-100 px-2 py-0.5 text-[10px] font-bold text-yellow-700">
                              ⚠ Không chuẩn
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-1.5 whitespace-nowrap">{fmtD(r.ngay_hach_toan)}</td>
                        <td className="px-2 py-1.5 whitespace-nowrap font-mono text-[11px]">{r.so_ct}</td>
                        <td className="px-2 py-1.5 whitespace-nowrap">{r.ma_kh}</td>
                        <td className="px-2 py-1.5 max-w-[200px] truncate" title={r.ten_khach_hang}>
                          {r.ten_khach_hang}
                        </td>
                        <td className="px-2 py-1.5 whitespace-nowrap font-mono text-[11px]">{r.ma_hang}</td>
                        <td className="px-2 py-1.5 max-w-[250px] truncate" title={r.ten_hang}>
                          {r.ten_hang}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{r.so_luong || ''}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{r.don_gia ? fmt(r.don_gia) : ''}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums font-semibold">
                          {r.thanh_tien ? fmt(r.thanh_tien) : ''}
                        </td>
                      </tr>
                    ))}
                    {!amisRows.length && !amisLoading && (
                      <tr>
                        <td colSpan={10} className="px-3 py-6 text-center text-slate-500">
                          Chưa có dữ liệu. Import file hoặc chọn bộ lọc và bấm "Xem dữ liệu"
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </main>
    </AppSidebar>
  );
}

function LsHistory({
  ls,
  khoFilter,
  onKhoFilterChange,
}: {
  ls: any[];
  khoFilter: 'ALL' | 'HN' | 'HCM';
  onKhoFilterChange: (k: 'ALL' | 'HN' | 'HCM') => void;
}) {
  const [sel, setSel] = useState<any | null>(null);
  return (
    <>
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <b className="text-sm text-[#0f2a4a]">Lịch sử đã Lưu & Xuất</b>
            <p className="mt-0.5 text-[11px] text-slate-500">Bấm vào 1 dòng để xem chi tiết — chỉ xem, không cho xóa (đã lưu rồi).</p>
          </div>
          <div className="flex gap-1 rounded-lg bg-slate-100 p-1 text-xs">
            <button type="button" onClick={() => onKhoFilterChange('ALL')} className={`rounded-md px-2.5 py-1 font-bold ${khoFilter === 'ALL' ? 'bg-slate-800 text-white shadow' : 'text-slate-600 hover:bg-white'}`}>Tất cả</button>
            <button type="button" onClick={() => onKhoFilterChange('HN')} className={`rounded-md px-2.5 py-1 font-bold ${khoFilter === 'HN' ? 'bg-[#1e3a8a] text-white shadow' : 'text-slate-600 hover:bg-white'}`}>Hà Nội (HN)</button>
            <button type="button" onClick={() => onKhoFilterChange('HCM')} className={`rounded-md px-2.5 py-1 font-bold ${khoFilter === 'HCM' ? 'bg-teal-600 text-white shadow' : 'text-slate-600 hover:bg-white'}`}>TP.HCM (HCM)</button>
          </div>
        </div>
        <div className="mt-3 overflow-auto rounded-lg border border-slate-200">
          <table className="w-full text-xs">
            <thead><tr className="bg-slate-50 text-left text-slate-600"><th className="px-3 py-2 whitespace-nowrap w-[150px]">Thời gian</th><th className="px-3 py-2">Kho</th><th className="px-3 py-2">Loại</th><th className="px-3 py-2">Tên khách hàng</th><th className="px-3 py-2 text-right">Tổng đã VAT</th><th className="px-3 py-2 text-right">Dòng</th></tr></thead>
            <tbody>{ls.map((r: any) => {
              const k = String(r.kho || 'HN').toUpperCase();
              return (
                <tr key={r.id} onClick={() => setSel(r)} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50">
                  <td className="px-3 py-2 whitespace-nowrap text-xs">{new Date(r.created_at).toLocaleString('vi-VN')}</td>
                  <td className="px-3 py-2">
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${k === 'HCM' ? 'bg-teal-100 text-teal-800' : 'bg-blue-100 text-blue-800'}`}>
                      {k === 'HCM' ? 'TP.HCM' : 'Hà Nội'}
                    </span>
                  </td>
                  <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${r.khach_ma ? 'bg-sky-100 text-sky-700' : 'bg-slate-100 text-slate-600'}`}>{r.khach_ma ? 'Theo khách' : 'Theo hàng'}</span></td>
                  <td className="px-3 py-2">{r.khach_ten ? `${r.khach_ma} - ${r.khach_ten}` : r.khach_ma ? r.khach_ma : '—'}</td>
                  <td className="px-3 py-2 text-right tabular-nums font-semibold">{fmt(r.tong_vat)}</td>
                  <td className="px-3 py-2 text-right">{Array.isArray(r.dong) ? r.dong.length : '—'}</td>
                </tr>
              );
            })}{!ls.length && <tr><td colSpan={6} className="px-3 py-6 text-center text-slate-500">Chưa có lịch sử</td></tr>}</tbody>
          </table>
        </div>
      </div>
      {sel && (
        <div className="fixed inset-0 z-40 flex items-center justify-center p-4">
          <button aria-label="Đóng" onClick={() => setSel(null)} className="absolute inset-0 bg-black/40" />
          <div role="dialog" className="relative max-h-[85vh] w-full max-w-3xl overflow-hidden rounded-xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <b className="text-sm text-[#0f2a4a]">Chi tiết hóa đơn — Kho {String(sel.kho || 'HN').toUpperCase() === 'HCM' ? 'TP.HCM' : 'Hà Nội'} · {new Date(sel.created_at).toLocaleString('vi-VN')} {sel.khach_ma ? `· ${sel.khach_ma}${sel.khach_ten ? ` - ${sel.khach_ten}` : ''}` : ''} · Tổng đã VAT {fmt(sel.tong_vat)}đ</b>
              <button onClick={() => setSel(null)} className="grid h-7 w-7 place-items-center rounded-md text-slate-500 hover:bg-slate-100">×</button>
            </div>
            <div className="overflow-auto p-4" style={{ maxHeight: '65vh' }}>
              <table className="w-full text-xs">
                <thead><tr className="bg-slate-50 text-left text-slate-600"><th className="px-2 py-1.5">#</th><th className="px-2 py-1.5">Mã thuế</th><th className="px-2 py-1.5">Tên thuế</th><th className="px-2 py-1.5 text-right">SL</th><th className="px-2 py-1.5 text-right">Giá chưa VAT</th><th className="px-2 py-1.5 text-right">VAT%</th><th className="px-2 py-1.5 text-right">Giá đã VAT</th><th className="px-2 py-1.5 text-right">Thành tiền đã VAT</th></tr></thead>
                <tbody>{(Array.isArray(sel.dong) ? sel.dong : []).map((d: any, i: number) => {
                  const sl = Number(String(d.sl ?? '').replace(/\./g, '')) || 0;
                  const giaChua = Number(String(d.giaChua ?? '').replace(/\./g, '')) || 0;
                  const giaDa = Number(String(d.giaDa ?? '').replace(/\./g, '')) || 0;
                  return <tr key={i} className="border-t border-slate-100"><td className="px-2 py-1">{i + 1}</td><td className="px-2 py-1 font-mono">{d.ma ?? '—'}</td><td className="px-2 py-1 max-w-[200px] truncate" title={d.ten}>{d.ten ?? '—'}</td><td className="px-2 py-1 text-right tabular-nums font-semibold">{sl.toLocaleString('vi-VN')}</td><td className="px-2 py-1 text-right tabular-nums">{giaChua.toLocaleString('vi-VN')}</td><td className="px-2 py-1 text-center">{d.vat ?? '—'}%</td><td className="px-2 py-1 text-right tabular-nums">{giaDa.toLocaleString('vi-VN')}</td><td className="px-2 py-1 text-right tabular-nums font-semibold">{(sl * giaDa).toLocaleString('vi-VN')}</td></tr>;
                })}</tbody>
                <tfoot><tr className="border-t-2 border-slate-200 bg-slate-50 font-bold"><td colSpan={7} className="px-2 py-1.5 text-right">Tổng đã VAT</td><td className="px-2 py-1.5 text-right tabular-nums">{fmt(sel.tong_vat)}</td></tr></tfoot>
              </table>
              <p className="mt-2 text-[11px] text-slate-500">Chỉ xem — đã lưu rồi, không cho xóa/sửa.</p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export default function Page() { return <RequireAuth><Screen /></RequireAuth>; }
