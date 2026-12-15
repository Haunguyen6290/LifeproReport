import { NextRequest, NextResponse } from 'next/server';
import * as XLSX from 'xlsx';
import { checkInvoicePerm, fetchAllRows, getInvoiceAdmin } from '@/lib/ho-tro-xuat-hoa-don/server';

export const runtime = 'nodejs';
export const maxDuration = 60;

type ParsedRow = {
  so_ct: string;
  ma_kh: string;
  ma_hang: string;
  ngay_hach_toan: string;
  trang_thai?: string;
  rawData: Record<string, any>;
};

const numKey = (v: unknown): string => {
  if (v === null || v === undefined || v === '') return '0';
  const n = Number(v);
  return isNaN(n) ? '0' : String(n);
};

export async function POST(req: NextRequest) {
  const perm = await checkInvoicePerm(req);
  if (!perm.ok) return NextResponse.json({ error: 'Không có quyền' }, { status: 403 });

  try {
    const formData = await req.formData();
    const file = formData.get('file') as File | null;
    if (!file) return NextResponse.json({ error: 'Thiếu file' }, { status: 400 });
    if (file.size > 20 * 1024 * 1024) {
      return NextResponse.json({ error: 'File quá lớn (>20MB)' }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    if (!buffer.length) return NextResponse.json({ error: 'File rỗng' }, { status: 400 });

    let workbook: XLSX.WorkBook;
    try {
      workbook = XLSX.read(buffer, { type: 'buffer' });
    } catch {
      return NextResponse.json({ error: 'Không đọc được file Excel' }, { status: 400 });
    }

    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    if (!sheet) return NextResponse.json({ error: 'Sheet không tồn tại' }, { status: 400 });

    const rawData: any[] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null });
    if (rawData.length < 2 || !Array.isArray(rawData[1])) {
      return NextResponse.json({ error: 'File rỗng hoặc sai định dạng header' }, { status: 400 });
    }

    const headers = rawData[1] as string[];
    const rows: ParsedRow[] = [];

    for (let i = 2; i < rawData.length; i++) {
      const rowData = rawData[i];
      if (!Array.isArray(rowData) || rowData.length === 0) continue;

      const row: Record<string, any> = {};
      for (let j = 0; j < headers.length; j++) {
        const header = headers[j];
        const val = rowData[j];
        if (header && val !== null && val !== undefined && val !== '') {
          row[header] = val;
        }
      }

      const soCt = String(row['Số chứng từ (*)'] ?? '').trim();
      const maHang = String(row['Mã hàng (*)'] ?? '').trim();
      if (!soCt || !maHang) continue;

      rows.push({
        so_ct: soCt,
        ma_kh: String(row['Mã khách hàng'] ?? '').trim().toUpperCase().replace(/\s+/g, '_'),
        ma_hang: maHang,
        ngay_hach_toan: parseDate(row['Ngày hạch toán (*)']),
        rawData: row,
      });
    }

    if (rows.length === 0) return NextResponse.json({ error: 'Không có dòng hợp lệ' }, { status: 400 });

    const db = getInvoiceAdmin();

    // Lấy toàn bộ dm_thue (phân trang đầy đủ)
    const dmRes = await fetchAllRows<{ ma_thue: string; cap1: string | null }>((from, to) =>
      db.from('dm_thue').select('ma_thue,cap1').range(from, to),
    );
    if (dmRes.error) return NextResponse.json({ error: dmRes.error.message }, { status: 500 });

    const thueMap = new Map<string, string>();
    for (const t of dmRes.data) {
      if (t.cap1) thueMap.set(String(t.cap1).trim().toUpperCase(), String(t.ma_thue).trim());
    }

    // Nhóm theo số chứng từ gốc và map chính xác origSoCt -> finalSoCt (không dùng startsWith)
    const groupBySoCt = new Map<string, ParsedRow[]>();
    for (const r of rows) {
      const list = groupBySoCt.get(r.so_ct) || [];
      list.push(r);
      groupBySoCt.set(r.so_ct, list);
    }

    const finalSoCtByOrig = new Map<string, string>();
    const processedByFinal = new Map<string, ParsedRow[]>();

    for (const [soCt, group] of groupBySoCt.entries()) {
      let hasBad = false;
      for (const r of group) {
        const maHangUpper = r.ma_hang.toUpperCase();
        const maThue = thueMap.get(maHangUpper);
        if (!maThue || maThue.toUpperCase() !== maHangUpper) {
          hasBad = true;
          break;
        }
      }

      const finalSoCt = hasBad ? `${soCt}_MTK` : soCt;
      const trangThai = hasBad ? 'khong_chuan' : 'chuan';
      finalSoCtByOrig.set(soCt, finalSoCt);

      const list = processedByFinal.get(finalSoCt) || [];
      for (const r of group) {
        list.push({ ...r, so_ct: finalSoCt, trang_thai: trangThai });
      }
      processedByFinal.set(finalSoCt, list);
    }

    // Check trùng theo từng chunk 300 so_ct để tránh giới hạn URL/1.000 dòng
    const uniqueSoCt = Array.from(processedByFinal.keys());
    const existing: any[] = [];
    for (let i = 0; i < uniqueSoCt.length; i += 300) {
      const chunk = uniqueSoCt.slice(i, i + 300);
      const res = await fetchAllRows<any>((from, to) =>
        db
          .from('amis_sales_rows')
          .select('so_ct,ma_hang,ma_kh,so_luong,don_gia,thanh_tien')
          .in('so_ct', chunk)
          .range(from, to),
      );
      if (res.error) return NextResponse.json({ error: res.error.message }, { status: 500 });
      existing.push(...res.data);
    }

    const existingMap = new Map<string, Set<string>>();
    for (const e of existing) {
      const key = `${e.so_ct}|${e.ma_hang}|${e.ma_kh ?? ''}|${numKey(e.so_luong)}|${numKey(e.don_gia)}|${numKey(e.thanh_tien)}`;
      const set = existingMap.get(e.so_ct) || new Set<string>();
      set.add(key);
      existingMap.set(e.so_ct, set);
    }

    const toDelete = new Set<string>();
    const toInsert: any[] = [];

    for (const [soCt] of groupBySoCt.entries()) {
      const finalSoCt = finalSoCtByOrig.get(soCt) ?? soCt;
      const groupRows = processedByFinal.get(finalSoCt) ?? [];
      const existingSet = existingMap.get(finalSoCt);

      if (!existingSet) {
        for (const r of groupRows) toInsert.push(mapToDbRow(r, perm.userId!));
        continue;
      }

      let isDifferent = false;
      const newKeys = new Set<string>();
      for (const r of groupRows) {
        const raw = r.rawData;
        const key = `${finalSoCt}|${r.ma_hang}|${r.ma_kh}|${numKey(raw['Số lượng'])}|${numKey(raw['Đơn giá'])}|${numKey(raw['Thành tiền'])}`;
        newKeys.add(key);
        if (!existingSet.has(key)) {
          isDifferent = true;
          break;
        }
      }

      if (isDifferent || newKeys.size !== existingSet.size) {
        toDelete.add(finalSoCt);
        for (const r of groupRows) toInsert.push(mapToDbRow(r, perm.userId!));
      }
    }

    const updatedCount = toDelete.size;
    let newCount = 0;

    if (toDelete.size > 0) {
      const delArr = Array.from(toDelete);
      for (let i = 0; i < delArr.length; i += 300) {
        const { error } = await db.from('amis_sales_rows').delete().in('so_ct', delArr.slice(i, i + 300));
        if (error) return NextResponse.json({ error: `Lỗi xóa chứng từ cũ: ${error.message}` }, { status: 500 });
      }
    }

    if (toInsert.length > 0) {
      for (let i = 0; i < toInsert.length; i += 500) {
        const batch = toInsert.slice(i, i + 500);
        const { error } = await db.from('amis_sales_rows').insert(batch);
        if (error) return NextResponse.json({ error: `Lỗi ghi dữ liệu AMIS: ${error.message}` }, { status: 500 });
      }
      newCount = toInsert.length;
    }

    const allSoCt = uniqueSoCt.slice().sort();
    const soCt_tu = allSoCt[0] || '';
    const soCt_den = allSoCt[allSoCt.length - 1] || '';

    await db.from('amis_logs').insert({
      user_id: perm.userId,
      action: 'import',
      file_name: file.name,
      so_dong: rows.length,
      so_ct_tu: soCt_tu,
      so_ct_den: soCt_den,
      filters: null,
    });

    return NextResponse.json({
      ok: true,
      total: rows.length,
      new: newCount,
      updated: updatedCount,
      so_ct_tu: soCt_tu,
      so_ct_den: soCt_den,
    });
  } catch (e: unknown) {
    console.error('Import AMIS error:', e);
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Lỗi xử lý file' }, { status: 500 });
  }
}

function parseDate(val: unknown): string {
  if (val === null || val === undefined || val === '') return '';
  if (val instanceof Date && !isNaN(val.getTime())) {
    const y = val.getUTCFullYear();
    const m = String(val.getUTCMonth() + 1).padStart(2, '0');
    const d = String(val.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
    const parts = trimmed.split('/');
    if (parts.length === 3) {
      return `${parts[2].slice(0, 4)}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
    }
  }
  if (typeof val === 'number' && !isNaN(val)) {
    // Dùng UTC epoch để tránh lệch lùi 1 ngày ở timezone UTC+7
    const ms = Date.UTC(1899, 11, 30) + Math.round(val) * 86400000;
    return new Date(ms).toISOString().slice(0, 10);
  }
  return '';
}

function mapToDbRow(r: ParsedRow, userId: string): Record<string, unknown> {
  const raw = r.rawData;
  return {
    so_ct: r.so_ct,
    ma_kh: r.ma_kh,
    ma_hang: r.ma_hang,
    ngay_hach_toan: r.ngay_hach_toan || null,
    trang_thai: r.trang_thai,
    hinh_thuc_ban_hang: raw['Hình thức bán hàng'] ?? null,
    phuong_thuc_thanh_toan: raw['Phương thức thanh toán'] ?? null,
    kiem_phieu_xuat_kho: raw['Kiêm phiếu xuất kho'] ?? null,
    lap_kem_hoa_don: raw['Lập kèm hóa đơn'] ?? null,
    da_lap_hoa_don: raw['Đã lập hóa đơn'] ?? null,
    ngay_chung_tu: parseDate(raw['Ngày chứng từ (*)']) || null,
    so_phieu_xuat: raw['Số phiếu xuất'] ?? null,
    mau_so_hd: raw['Mẫu số HĐ'] ?? null,
    ky_hieu_hd: raw['Ký hiệu HĐ'] ?? null,
    so_hoa_don: raw['Số hóa đơn'] ?? null,
    ngay_hoa_don: parseDate(raw['Ngày hóa đơn']) || null,
    ten_khach_hang: raw['Tên khách hàng'] ?? null,
    dia_chi: raw['Địa chỉ'] ?? null,
    ma_so_thue: raw['Mã số thuế'] ?? null,
    don_vi_giao_dai_ly: raw['Đơn vị giao đại lý'] ?? null,
    nguoi_nop: raw['Người nộp'] ?? null,
    nop_vao_tk: raw['Nộp vào TK'] ?? null,
    ten_ngan_hang: raw['Tên ngân hàng'] ?? null,
    dien_giai: raw['Diễn giải/Lý do nộp'] ?? null,
    ly_do_xuat: raw['Lý do xuất'] ?? null,
    loai_tien: raw['Loại tiền'] ?? null,
    ty_gia: raw['Tỷ giá'] ?? null,
    ten_hang: raw['Tên hàng'] ?? null,
    la_dong_ghi_chu: raw['Là dòng ghi chú'] ?? null,
    hang_khuyen_mai: raw['Hàng khuyến mại'] ?? null,
    chiet_khau_thuong_mai: raw['Chiết khấu thương mại'] ?? null,
    tk_tien_chi_phi_no: raw['TK Tiền/Chi phí/Nợ (*)'] ?? null,
    tk_doanh_thu_co: raw['TK Doanh thu/Có (*)'] ?? null,
    dvt: raw['ĐVT'] ?? null,
    so_luong: raw['Số lượng'] ?? null,
    don_gia: raw['Đơn giá'] ?? null,
    thanh_tien: raw['Thành tiền'] ?? null,
    thanh_tien_quy_doi: raw['Thành tiền quy đổi'] ?? null,
    thanh_tien_quy_doi_tghq: raw['Thành tiền quy đổi theo TGHQ'] ?? null,
    ty_le_ck: raw['Tỷ lệ CK (%)'] ?? null,
    tien_chiet_khau: raw['Tiền chiết khấu'] ?? null,
    tien_ck_quy_doi: raw['Tiền chiết khấu quy đổi'] ?? null,
    tien_ck_quy_doi_tghq: raw['Tiền CK quy đổi theo TGHQ'] ?? null,
    tk_chiet_khau: raw['TK chiết khấu'] ?? null,
    gia_tinh_thue_xk: raw['Giá tính thuế XK'] ?? null,
    phan_tram_thue_xk: raw['% thuế xuất khẩu'] ?? null,
    tien_thue_xk: raw['Tiền thuế xuất khẩu'] ?? null,
    tk_thue_xk: raw['TK thuế xuất khẩu'] ?? null,
    phan_tram_thue_gtgt: raw['% thuế GTGT'] ?? null,
    phan_tram_thue_suat_khac: raw['% thuế suất KHAC'] ?? null,
    tien_thue_gtgt: raw['Tiền thuế GTGT'] ?? null,
    tien_thue_gtgt_quy_doi: raw['Tiền thuế GTGT quy đổi'] ?? null,
    tk_thue_gtgt: raw['TK thuế GTGT'] ?? null,
    hh_khong_th_tren_to_khai: raw['HH không TH trên tờ khai thuế GTGT'] ?? null,
    ma_kho: raw['Mã kho'] ?? null,
    tk_gia_von: raw['TK giá vốn'] ?? null,
    tk_kho: raw['TK Kho'] ?? null,
    don_gia_von: raw['Đơn giá vốn'] ?? null,
    tien_von: raw['Tiền vốn'] ?? null,
    hang_hoa_giu_ho_ban_ho: raw['Hàng hóa giữ hộ/bán hộ'] ?? null,
    imported_by: userId,
    imported_at: new Date().toISOString(),
  };
}
