'use client';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import { extractDualAppLocations, type ParsedBoxLocation } from '@/lib/box-location';
import { useAuth } from './RequireAuth';

type Box = {
  id: string;
  android_id: string | null;
  imei: string | null;
  serial_number: string | null;
  box_name: string | null;
  device_model: string;
  device_manufacturer: string;
  android_version: string;
  android_sdk_int: number | null;
  app_version_code: number;
  app_version_name: string;

  // Hardware
  screen_resolution: string | null;
  screen_density_dpi: number | null;
  screen_size_inches: number | null;
  ram_total_gb: number | null;
  ram_available_mb: number | null;
  storage_total_gb: number | null;
  storage_available_gb: number | null;
  cpu_name: string | null;
  cpu_max_freq: string | null;
  cpu_abi: string | null;
  cpu_cores: number | null;

  // System
  build_fingerprint: string | null;
  build_brand: string | null;
  build_product: string | null;
  locale: string | null;
  timezone: string | null;

  // Network
  network_operator: string | null;
  network_country: string | null;

  // Customer
  customer_name: string | null;
  customer_phone: string | null;
  customer_address: string | null;
  vehicle_info: string | null;
  dealer_name: string | null;
  installation_date: string | null;

  // Activation
  activation_code: string | null;
  is_activated: boolean;
  activated_at: string | null;
  activation_expires_at: string | null;

  // Status
  status: string;
  warranty_until: string | null;
  notes: string | null;

  // Timestamps
  first_seen_at: string;
  last_seen_at: string;
  created_at: string;
  updated_at: string;

  metadata: any;
};

const fmtDate = (d: string) => new Date(d).toLocaleString('vi-VN', {
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit'
});

const fmtGB = (gb: number | null) => gb ? `${gb.toFixed(2)} GB` : '—';
const isPausedStatus = (s?: string | null) => s === 'inactive' || s === 'returned' || s === 'defective';

type Props = {
  boxId: string;
  onClose: () => void;
  onUpdated?: () => void;
};

export function BoxDetailDialog({ boxId, onClose, onUpdated }: Props) {
  const { can } = useAuth();
  const [box, setBox] = useState<Box | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activating, setActivating] = useState(false);
  const [activationCode, setActivationCode] = useState('');
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [togglingStatus, setTogglingStatus] = useState(false);
  const [editForm, setEditForm] = useState({
    box_name: '',
    customer_name: '',
    customer_phone: '',
    customer_address: '',
    vehicle_info: '',
    dealer_name: '',
    installation_date: '',
    status: 'active',
    warranty_until: '',
    notes: ''
  });

  const canView = can('xem_box') || can('quan_ly_cai_dat');
  const canDelete = can('quan_ly_cai_dat');

  async function handleDelete() {
    const label = box?.serial_number || box?.android_id || boxId.slice(0, 8);
    if (!confirm(`Xóa vĩnh viễn box "${label}"? Dữ liệu test sẽ mất, không hoàn tác được.`)) return;
    setDeleting(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token ?? '';
      const r = await fetch(`/api/box/${boxId}`, {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const j = await r.json();
      if (r.ok) {
        alert('Đã xóa box.');
        onUpdated?.();
        onClose();
      } else {
        alert(j.error ?? 'Lỗi xóa box');
      }
    } catch (e: any) {
      alert(e?.message ?? 'Lỗi');
    } finally {
      setDeleting(false);
    }
  }

  async function handleToggleStatus() {
    if (!box) return;
    const paused = isPausedStatus(box.status);
    const nextStatus = paused ? 'active' : 'inactive';
    if (!paused) {
      const label = box.serial_number || box.android_id || boxId.slice(0, 8);
      if (!confirm(`Tạm dừng box "${label}"? Box sẽ chuyển sang trạng thái Đã tạm dừng.`)) return;
    }
    setTogglingStatus(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token ?? '';
      const r = await fetch(`/api/box/${boxId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ status: nextStatus }),
      });
      const j = await r.json();
      if (r.ok) {
        await loadBox();
        onUpdated?.();
      } else {
        alert(j.error ?? 'Lỗi cập nhật trạng thái');
      }
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : 'Lỗi');
    } finally {
      setTogglingStatus(false);
    }
  }

  async function loadBox() {
    setLoading(true);
    setError('');
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token ?? '';
      const r = await fetch(`/api/box/${boxId}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      const j = await r.json();
      if (r.ok) {
        setBox(j);
        setEditForm({
          box_name: j.box_name || '',
          customer_name: j.customer_name || '',
          customer_phone: j.customer_phone || '',
          customer_address: j.customer_address || '',
          vehicle_info: j.vehicle_info || '',
          dealer_name: j.dealer_name || '',
          installation_date: j.installation_date || '',
          status: j.status || 'active',
          warranty_until: j.warranty_until || '',
          notes: j.notes || ''
        });
      } else {
        setError(j.error ?? 'Không tải được');
      }
    } catch (e: any) {
      setError(e?.message ?? 'Lỗi');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (canView) loadBox();
  }, [boxId, canView]);

  async function handleActivate() {
    if (!activationCode.trim()) {
      alert('Nhập mã kích hoạt');
      return;
    }
    setActivating(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token ?? '';
      const r = await fetch('/api/box/activate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ id: boxId, activation_code: activationCode.trim() }),
      });
      const j = await r.json();
      if (r.ok) {
        alert('Đã kích hoạt thành công!');
        await loadBox();
        onUpdated?.();
        setActivationCode('');
      } else {
        alert(j.error ?? 'Lỗi kích hoạt');
      }
    } catch (e: any) {
      alert(e?.message ?? 'Lỗi');
    } finally {
      setActivating(false);
    }
  }

  async function handleSave() {
    setSaving(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token ?? '';
      const r = await fetch(`/api/box/${boxId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify(editForm),
      });
      const j = await r.json();
      if (r.ok) {
        alert('Đã lưu thành công!');
        await loadBox();
        onUpdated?.();
        setEditing(false);
      } else {
        alert(j.error ?? 'Lỗi lưu');
      }
    } catch (e: any) {
      alert(e?.message ?? 'Lỗi');
    } finally {
      setSaving(false);
    }
  }

  if (!canView) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={onClose}>
        <div className="bg-white rounded-lg p-6 max-w-md" onClick={(e) => e.stopPropagation()}>
          <p className="text-sm text-amber-800">Bạn không có quyền xem.</p>
          <button onClick={onClose} className="mt-4 px-4 py-2 bg-slate-200 rounded hover:bg-slate-300">
            Đóng
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div
        className="bg-white rounded-lg shadow-xl max-w-4xl w-full max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 bg-white border-b px-6 py-4 flex items-center justify-between">
          <h2 className="text-xl font-semibold text-[#0f2a4a]">Chi tiết Android Box</h2>
          <div className="flex items-center gap-2">
            {box && (
              <button
                onClick={handleToggleStatus}
                disabled={togglingStatus}
                className={`rounded-md border px-3 py-1.5 text-sm font-semibold disabled:opacity-50 ${
                  isPausedStatus(box.status)
                    ? 'border-emerald-300 text-emerald-700 hover:bg-emerald-50'
                    : 'border-amber-300 text-amber-700 hover:bg-amber-50'
                }`}
              >
                {togglingStatus
                  ? 'Đang xử lý...'
                  : isPausedStatus(box.status)
                    ? 'Mở lại'
                    : 'Tạm dừng'}
              </button>
            )}
            {canDelete && box && (
              <button
                onClick={handleDelete}
                disabled={deleting}
                className="rounded-md border border-red-200 px-3 py-1.5 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
              >
                {deleting ? 'Đang xóa...' : 'Xóa box'}
              </button>
            )}
            <button
              onClick={onClose}
              className="text-slate-400 hover:text-slate-600"
            >
            <svg width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="p-6">
          {loading ? (
            <div className="py-10 text-center text-sm text-slate-600">Đang tải...</div>
          ) : error ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {error}
            </div>
          ) : box ? (
            <div className="space-y-6">
              {/* Trạng thái */}
              <div className="flex items-center gap-3">
                <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${
                  box.is_activated
                    ? 'bg-green-100 text-green-800'
                    : 'bg-amber-100 text-amber-800'
                }`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${
                    box.is_activated ? 'bg-green-600' : 'bg-amber-600'
                  }`} />
                  {box.is_activated ? 'Đã kích hoạt' : 'Chưa kích hoạt'}
                </span>
                {box.status && (
                  <span className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-medium ${
                    isPausedStatus(box.status)
                      ? 'bg-red-100 text-red-700'
                      : 'bg-blue-100 text-blue-800'
                  }`}>
                    {isPausedStatus(box.status)
                      ? 'Đã tạm dừng'
                      : box.status === 'warranty'
                        ? 'Bảo hành'
                        : 'Hoạt động'}
                  </span>
                )}
              </div>

              {/* Tên box */}
              {box.box_name && (
                <div className="rounded-lg border-l-4 border-blue-500 bg-blue-50 p-4">
                  <div className="text-sm font-semibold text-blue-900">Tên Box</div>
                  <div className="mt-1 text-lg font-bold text-blue-900">{box.box_name}</div>
                </div>
              )}

              {/* Grid 2 cột */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Thông tin định danh */}
                <div className="rounded-lg border bg-slate-50 p-4 space-y-3">
                  <h3 className="font-medium text-[#0f2a4a]">Định danh thiết bị</h3>
                  <div className="space-y-2 text-sm">
                    <div><span className="text-slate-600">Android ID:</span><br/><code className="text-xs bg-white px-2 py-0.5 rounded">{box.android_id || '—'}</code></div>
                    <div><span className="text-slate-600">IMEI:</span><br/><code className="text-xs bg-white px-2 py-0.5 rounded">{box.imei || '—'}</code></div>
                    <div><span className="text-slate-600">Serial:</span><br/><code className="text-xs bg-white px-2 py-0.5 rounded">{box.serial_number || '—'}</code></div>
                  </div>
                </div>

                {/* Thông tin thiết bị */}
                <div className="rounded-lg border bg-slate-50 p-4 space-y-3">
                  <h3 className="font-medium text-[#0f2a4a]">Thông tin thiết bị</h3>
                  <div className="space-y-2 text-sm">
                    <div><span className="text-slate-600">Model:</span> <span className="font-medium">{box.device_model}</span></div>
                    <div><span className="text-slate-600">Nhà SX:</span> {box.device_manufacturer}</div>
                    <div><span className="text-slate-600">Android:</span> {box.android_version} {box.android_sdk_int ? `(SDK ${box.android_sdk_int})` : ''}</div>
                    {(() => {
                      const raw = String(box.app_version_name ?? '').trim();
                      const isMvRaw = /^mvtube/i.test(raw);
                      const svVer = String(box.metadata?.smartvoice_version ?? '').trim().replace(/^v/i, '') || (!isMvRaw && raw ? raw.replace(/^v/i, '').trim() : '');
                      const mvVer = String(box.metadata?.mvtube_version ?? '').trim().replace(/^v/i, '') || (isMvRaw ? raw.replace(/^mvtube\s*v?/i, '').trim() : '');
                      const svBuild = box.metadata?.smartvoice_build ?? (!isMvRaw ? box.app_version_code : null);
                      const mvBuild = box.metadata?.mvtube_build ?? (isMvRaw ? box.app_version_code : null);
                      return (
                        <>
                          {svVer && (
                            <div>
                              <span className="text-slate-600">SmartVOICE:</span>{' '}
                              <span className="font-medium">v{svVer}</span>
                              {svBuild ? <span className="text-slate-500"> (build {svBuild})</span> : null}
                            </div>
                          )}
                          {mvVer && (
                            <div>
                              <span className="text-slate-600">MVtube:</span>{' '}
                              <span className="font-medium">v{mvVer}</span>
                              {mvBuild ? <span className="text-slate-500"> (build {mvBuild})</span> : null}
                            </div>
                          )}
                          {!svVer && !mvVer && (
                            <div><span className="text-slate-600">App:</span> {box.app_version_name || '—'}</div>
                          )}
                        </>
                      );
                    })()}
                    {(box.metadata?.bluetooth_name || box.metadata?.device_name) && (
                      <div>
                        <span className="text-slate-600">Bluetooth:</span>{' '}
                        <span className="font-medium">{box.metadata.bluetooth_name || box.metadata.device_name}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Cấu hình phần cứng */}
                <div className="rounded-lg border bg-slate-50 p-4 space-y-3">
                  <h3 className="font-medium text-[#0f2a4a]">Cấu hình phần cứng</h3>
                  <div className="space-y-2 text-sm">
                    <div><span className="text-slate-600">CPU:</span> {box.cpu_name || '—'} {box.cpu_max_freq && `@ ${box.cpu_max_freq}`}</div>
                    <div><span className="text-slate-600">Số nhân CPU:</span> {box.cpu_cores ? `${box.cpu_cores} cores` : '—'} {box.cpu_abi && `(${box.cpu_abi})`}</div>
                    <div><span className="text-slate-600">RAM:</span> {box.ram_total_gb ? `${box.ram_total_gb} GB` : '—'}</div>
                    <div><span className="text-slate-600">Storage:</span> {fmtGB(box.storage_total_gb)} {box.storage_available_gb && `(free: ${fmtGB(box.storage_available_gb)})`}</div>
                    <div><span className="text-slate-600">Màn hình:</span> {box.screen_resolution || '—'} {box.screen_size_inches && `(${box.screen_size_inches}")`}</div>
                  </div>
                </div>

                {/* Thời gian */}
                <div className="rounded-lg border bg-slate-50 p-4 space-y-3">
                  <h3 className="font-medium text-[#0f2a4a]">Thời gian</h3>
                  <div className="space-y-2 text-sm">
                    <div><span className="text-slate-600">Lần đầu:</span> {fmtDate(box.first_seen_at)}</div>
                    <div><span className="text-slate-600">Lần cuối:</span> {fmtDate(box.last_seen_at)}</div>
                    {box.activated_at && <div><span className="text-slate-600">Kích hoạt:</span> {fmtDate(box.activated_at)}</div>}
                  </div>
                </div>
              </div>

              {/* Khu vực & Định vị kích hoạt — tách riêng SmartVOICE (GPS) và MVtube (IP) */}
              {(() => {
                const dualLoc = extractDualAppLocations(box.metadata);

                const renderLocSlot = (
                  slotTitle: string,
                  loc: ParsedBoxLocation | null,
                  accent: 'sv' | 'mv',
                ) => (
                  <div className="rounded-md border border-slate-200/80 bg-white p-2.5 space-y-1.5">
                    <div className="text-[11px] font-semibold text-slate-500">{slotTitle}</div>
                    {loc ? (
                      <div className="space-y-1 text-sm">
                        <div className="font-medium text-slate-900">{loc.label}</div>
                        {loc.at && (
                          <div className="text-[11px] text-slate-500">Ghi nhận: {fmtDate(loc.at)}</div>
                        )}
                        {loc.lat !== null && loc.lng !== null && (
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <code className="text-[11px] bg-slate-100 px-1.5 py-0.5 rounded text-slate-700">
                              {loc.lat.toFixed(6)}, {loc.lng.toFixed(6)}
                            </code>
                            {loc.mapsUrl && (
                              <a
                                href={loc.mapsUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                                  accent === 'sv'
                                    ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                                    : 'border border-purple-200 bg-purple-50 text-purple-700 hover:bg-purple-100'
                                }`}
                              >
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                                  <circle cx="12" cy="10" r="3" />
                                </svg>
                                {accent === 'sv' ? 'Mở Google Maps (GPS)' : 'Xem khu vực (Maps)'}
                              </a>
                            )}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="text-xs text-slate-400 italic">Chưa có dữ liệu</div>
                    )}
                  </div>
                );

                return (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
                    <h3 className="font-medium text-[#0f2a4a]">Khu vực & Định vị kích hoạt</h3>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {/* SmartVOICE — GPS */}
                      <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-900">
                            <span className="rounded bg-blue-600 px-1.5 py-0.5 text-[10px] font-bold text-white">SV</span>
                            SmartVOICE
                          </span>
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                            Định vị GPS
                          </span>
                        </div>
                        {dualLoc.smartvoice.first || dualLoc.smartvoice.last ? (
                          <div className="space-y-2">
                            {renderLocSlot('Lần đầu / kích hoạt', dualLoc.smartvoice.first, 'sv')}
                            {renderLocSlot('Gần nhất', dualLoc.smartvoice.last, 'sv')}
                          </div>
                        ) : (
                          <div className="rounded-md border border-dashed border-blue-200 bg-white/70 px-3 py-3 text-xs text-slate-500 italic">
                            Chưa có dữ liệu định vị GPS từ SmartVOICE
                          </div>
                        )}
                      </div>

                      {/* MVtube — IP */}
                      <div className="rounded-lg border border-purple-200 bg-purple-50/50 p-3 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-purple-900">
                            <span className="rounded bg-purple-600 px-1.5 py-0.5 text-[10px] font-bold text-white">MV</span>
                            MVtube
                          </span>
                          <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-medium text-sky-800">
                            Ước lượng theo IP
                          </span>
                        </div>
                        {dualLoc.mvtube.first || dualLoc.mvtube.last ? (
                          <div className="space-y-2">
                            {renderLocSlot('Lần đầu / kích hoạt', dualLoc.mvtube.first, 'mv')}
                            {renderLocSlot('Gần nhất', dualLoc.mvtube.last, 'mv')}
                          </div>
                        ) : (
                          <div className="rounded-md border border-dashed border-purple-200 bg-white/70 px-3 py-3 text-xs text-slate-500 italic">
                            Chưa có dữ liệu khu vực (IP) từ MVtube
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Thông tin khách hàng - form edit */}
              <div className="rounded-lg border p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-medium text-[#0f2a4a]">Thông tin khách hàng & xe</h3>
                  {!editing && (
                    <button
                      onClick={() => setEditing(true)}
                      className="text-sm text-blue-600 hover:text-blue-700 font-medium"
                    >
                      Sửa
                    </button>
                  )}
                </div>
                {editing ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">Tên Box</label>
                        <input
                          value={editForm.box_name}
                          onChange={(e) => setEditForm({...editForm, box_name: e.target.value})}
                          className="w-full rounded border px-2 py-1.5 text-sm"
                          placeholder="VD: Box Audi A4 - HN001"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">Trạng thái</label>
                        <select
                          value={editForm.status}
                          onChange={(e) => setEditForm({...editForm, status: e.target.value})}
                          className="w-full rounded border px-2 py-1.5 text-sm"
                        >
                          <option value="active">Hoạt động</option>
                          <option value="inactive">Ngừng</option>
                          <option value="warranty">Bảo hành</option>
                          <option value="returned">Trả lại</option>
                          <option value="defective">Lỗi</option>
                        </select>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">Tên khách hàng</label>
                        <input
                          value={editForm.customer_name}
                          onChange={(e) => setEditForm({...editForm, customer_name: e.target.value})}
                          className="w-full rounded border px-2 py-1.5 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">SĐT khách hàng</label>
                        <input
                          value={editForm.customer_phone}
                          onChange={(e) => setEditForm({...editForm, customer_phone: e.target.value})}
                          className="w-full rounded border px-2 py-1.5 text-sm"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs text-slate-600 mb-1">Địa chỉ</label>
                      <input
                        value={editForm.customer_address}
                        onChange={(e) => setEditForm({...editForm, customer_address: e.target.value})}
                        className="w-full rounded border px-2 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-600 mb-1">Thông tin xe</label>
                      <input
                        value={editForm.vehicle_info}
                        onChange={(e) => setEditForm({...editForm, vehicle_info: e.target.value})}
                        className="w-full rounded border px-2 py-1.5 text-sm"
                        placeholder="VD: Audi A4 2020 - 30A-12345"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">Đại lý</label>
                        <input
                          value={editForm.dealer_name}
                          onChange={(e) => setEditForm({...editForm, dealer_name: e.target.value})}
                          className="w-full rounded border px-2 py-1.5 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">Ngày lắp đặt</label>
                        <input
                          type="date"
                          value={editForm.installation_date}
                          onChange={(e) => setEditForm({...editForm, installation_date: e.target.value})}
                          className="w-full rounded border px-2 py-1.5 text-sm"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs text-slate-600 mb-1">Bảo hành đến</label>
                      <input
                        type="date"
                        value={editForm.warranty_until}
                        onChange={(e) => setEditForm({...editForm, warranty_until: e.target.value})}
                        className="w-full rounded border px-2 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-600 mb-1">Ghi chú</label>
                      <textarea
                        value={editForm.notes}
                        onChange={(e) => setEditForm({...editForm, notes: e.target.value})}
                        rows={3}
                        className="w-full rounded border px-2 py-1.5 text-sm"
                        placeholder="Ghi chú quản lý..."
                      />
                    </div>
                    <div className="flex gap-2 pt-2">
                      <button
                        onClick={handleSave}
                        disabled={saving}
                        className="px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded hover:bg-blue-700 disabled:opacity-50"
                      >
                        {saving ? 'Đang lưu...' : 'Lưu'}
                      </button>
                      <button
                        onClick={() => {
                          setEditing(false);
                          setEditForm({
                            box_name: box.box_name || '',
                            customer_name: box.customer_name || '',
                            customer_phone: box.customer_phone || '',
                            customer_address: box.customer_address || '',
                            vehicle_info: box.vehicle_info || '',
                            dealer_name: box.dealer_name || '',
                            installation_date: box.installation_date || '',
                            status: box.status || 'active',
                            warranty_until: box.warranty_until || '',
                            notes: box.notes || ''
                          });
                        }}
                        className="px-4 py-2 bg-slate-200 text-slate-700 text-sm font-medium rounded hover:bg-slate-300"
                      >
                        Hủy
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2 text-sm">
                    {box.customer_name && <div><span className="text-slate-600">Khách hàng:</span> <span className="font-medium">{box.customer_name}</span></div>}
                    {box.customer_phone && <div><span className="text-slate-600">SĐT:</span> {box.customer_phone}</div>}
                    {box.customer_address && <div><span className="text-slate-600">Địa chỉ:</span> {box.customer_address}</div>}
                    {box.vehicle_info && <div><span className="text-slate-600">Xe:</span> {box.vehicle_info}</div>}
                    {box.dealer_name && <div><span className="text-slate-600">Đại lý:</span> {box.dealer_name}</div>}
                    {box.installation_date && <div><span className="text-slate-600">Ngày lắp:</span> {new Date(box.installation_date).toLocaleDateString('vi-VN')}</div>}
                    {box.warranty_until && <div><span className="text-slate-600">Bảo hành đến:</span> {new Date(box.warranty_until).toLocaleDateString('vi-VN')}</div>}
                    {box.notes && <div><span className="text-slate-600">Ghi chú:</span> {box.notes}</div>}
                    {!box.customer_name && !box.customer_phone && !box.vehicle_info && !box.notes && (
                      <div className="text-slate-500 italic">Chưa có thông tin khách hàng</div>
                    )}
                  </div>
                )}
              </div>

              {/* Kích hoạt */}
              {!box.is_activated && (
                <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 space-y-3">
                  <h3 className="font-medium text-blue-900">Kích hoạt Box</h3>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={activationCode}
                      onChange={(e) => setActivationCode(e.target.value)}
                      placeholder="Nhập mã kích hoạt"
                      className="flex-1 rounded border border-blue-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      disabled={activating}
                    />
                    <button
                      onClick={handleActivate}
                      disabled={activating || !activationCode.trim()}
                      className="px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {activating ? 'Đang xử lý...' : 'Kích hoạt'}
                    </button>
                  </div>
                </div>
              )}

              {/* Metadata raw (debug) */}
              {Object.keys(box.metadata || {}).length > 0 && (
                <details className="rounded-lg border p-4">
                  <summary className="cursor-pointer text-sm font-medium text-slate-600">Metadata (JSON)</summary>
                  <pre className="mt-2 text-xs bg-slate-100 p-2 rounded overflow-x-auto">
                    {JSON.stringify(box.metadata, null, 2)}
                  </pre>
                </details>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
