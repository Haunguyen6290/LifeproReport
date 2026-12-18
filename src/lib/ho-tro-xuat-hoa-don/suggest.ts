import { parseDot, tuneSL } from './calc';

export type SuggestInvRow = {
  ma: string;
  ten: string;
  sl: string;
  giaChua: string;
  vat: number;
  giaDa: string;
  lk: { ma: boolean; sl: boolean; gia: boolean };
};

export type SuggestDmThue = {
  ma_thue: string;
  ten_thue: string;
  cap1: string;
  cap2: string;
  gia_chua_vat: number;
  vat: number;
};

export type SuggestSoTonRow = {
  ma_thue: string;
  cap1: string;
  thua: number;
};

export type SuggestKhachRow = {
  ma_thue: string;
  ten_thue: string;
};

export type SuggestInput = {
  target: number;
  inv: SuggestInvRow[];
  dmThue: SuggestDmThue[];
  soTon: SuggestSoTonRow[];
  khachRows: SuggestKhachRow[];
  forKhach: boolean;
  variant: boolean;
  seed: number;
  history: string[];
};

export type SuggestResult = {
  updated: boolean;
  inv: SuggestInvRow[];
  msg: string;
  diff: number;
  nextHistory: string[];
};

export function calcGiaDa(giaChua: number, vat: number): number {
  return Math.round(giaChua * (1 + vat / 100));
}

export function calcGiaChua(giaDa: number, vat: number): number {
  return Math.round(giaDa / (1 + vat / 100));
}

export function trialSig(rows: SuggestInvRow[]): string {
  return rows
    .filter((r) => r.ma)
    .map((r) => `${r.ma}:${parseDot(r.sl)}`)
    .sort()
    .join('|');
}

export function maSetSig(rows: SuggestInvRow[]): string {
  return rows
    .filter((r) => r.ma)
    .map((r) => r.ma)
    .sort()
    .join('|');
}

function shuffleWithSeed<T>(arr: T[], s: number): T[] {
  const a = [...arr];
  let cur = s * 9301 + 49297;
  for (let i = a.length - 1; i > 0; i--) {
    cur = (cur * 9301 + 49297) % 233280;
    const j = Math.floor((cur / 233280) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function sortByGiaDesc(trial: SuggestInvRow[]): SuggestInvRow[] {
  const locked = trial.filter((r) => r.lk.ma || r.lk.sl || r.lk.gia);
  const free = trial.filter((r) => !r.lk.ma && !r.lk.sl && !r.lk.gia);
  free.sort((a, b) => parseDot(b.giaDa) - parseDot(a.giaDa));
  if (!locked.length) return free.length ? free : trial;
  return [...locked, ...free];
}

export function suggestInvoice(input: SuggestInput): SuggestResult {
  const { target: need, inv, dmThue, soTon, khachRows, forKhach, variant, seed } = input;
  let nextHistory = [...input.history];

  if (!need || need <= 0) {
    return { updated: false, inv, msg: 'Nhập tổng tiền đã VAT trước', diff: 0, nextHistory };
  }

  // O(1) lookup maps
  const dmByMa = new Map<string, SuggestDmThue>();
  const cap1ByMa = new Map<string, string>();
  for (const d of dmThue) {
    dmByMa.set(d.ma_thue, d);
    const c1 = String(d.cap1 || '').trim().toUpperCase();
    if (c1) cap1ByMa.set(d.ma_thue, c1);
  }

  const soTonByMa = new Map<string, SuggestSoTonRow>();
  const soTonByCap1 = new Map<string, SuggestSoTonRow>();
  for (const s of soTon) {
    if (s.ma_thue && !soTonByMa.has(s.ma_thue)) soTonByMa.set(s.ma_thue, s);
    const c1 = String(s.cap1 || '').trim().toUpperCase();
    if (c1 && !soTonByCap1.has(c1)) soTonByCap1.set(c1, s);
  }

  function getThua(ma: string): number {
    const st = soTonByMa.get(ma);
    if (st) {
      const v = Number(st.thua ?? 0);
      return Number.isNaN(v) ? 999999 : v;
    }
    const c1 = cap1ByMa.get(ma);
    if (!c1) return 999999;
    const byCap = soTonByCap1.get(c1);
    if (!byCap) return 999999;
    const v = Number(byCap.thua ?? 0);
    return Number.isNaN(v) ? 999999 : v;
  }

  const poolBaseAll = [...dmThue].sort((a, b) => {
    const sa = soTonByCap1.get(String(a.cap1 || '').trim().toUpperCase())?.thua ?? 0;
    const sb = soTonByCap1.get(String(b.cap1 || '').trim().toUpperCase())?.thua ?? 0;
    return sb - sa;
  });

  const poolBaseFiltered = poolBaseAll.filter((d) => {
    const t = getThua(d.ma_thue);
    return t !== 999999 && t > 0 && Number(d.gia_chua_vat) > 0;
  });

  const poolBase = poolBaseFiltered.length
    ? poolBaseFiltered
    : forKhach
      ? []
      : poolBaseAll.filter((d) => Number(d.gia_chua_vat) > 0);

  if (!poolBase.length) {
    return {
      updated: false,
      inv,
      msg: forKhach
        ? 'Không còn mã nào đủ thừa để gợi ý cho khách này — kiểm tra tồn (thừa 0) hoặc cập nhật giá'
        : 'Không còn mã nào đủ thừa để gợi ý — kiểm tra tồn',
      diff: need,
      nextHistory,
    };
  }

  type PoolCand = { ma_thue: string; ten_thue: string; gia_chua_vat: number; vat: number };

  function buildTrial(pool: PoolCand[], baseInv: SuggestInvRow[]): { trial: SuggestInvRow[]; tong: number; diff: number } {
    const trial: SuggestInvRow[] = baseInv.map((r) => ({ ...r, lk: { ...r.lk } }));
    const used = new Set(trial.filter((r) => !!r.ma).map((r) => r.ma));
    const usedCap1 = new Set<string>();
    for (const r of trial) {
      if (!r.ma) continue;
      const c1 = cap1ByMa.get(r.ma);
      if (c1) usedCap1.add(c1);
    }

    let idx = 0;
    for (let i = 0; i < trial.length; i++) {
      if (!trial[i].ma && !trial[i].lk.ma) {
        let cand: PoolCand | null = null;
        let guard = pool.length * 2;
        while (guard-- > 0) {
          const c = pool[idx++ % pool.length];
          if (!c) break;
          if (used.has(c.ma_thue)) continue;
          const c1 = cap1ByMa.get(c.ma_thue);
          if (c1 && usedCap1.has(c1)) continue;
          cand = c;
          break;
        }
        if (!cand) continue;
        used.add(cand.ma_thue);
        const candC1 = cap1ByMa.get(cand.ma_thue);
        if (candC1) usedCap1.add(candC1);
        trial[i].ma = cand.ma_thue;
        trial[i].ten = cand.ten_thue;
        trial[i].vat = cand.vat;
        if (!trial[i].lk.gia) {
          trial[i].giaChua = String(cand.gia_chua_vat);
          trial[i].giaDa = String(calcGiaDa(cand.gia_chua_vat, cand.vat));
        }
      }
      if (!trial[i].giaDa && trial[i].giaChua && !trial[i].lk.gia) {
        trial[i].giaDa = String(calcGiaDa(parseDot(trial[i].giaChua), trial[i].vat));
      }
      if (!trial[i].giaChua && trial[i].giaDa && !trial[i].lk.gia) {
        trial[i].giaChua = String(calcGiaChua(parseDot(trial[i].giaDa), trial[i].vat));
      }
    }

    for (let i = 0; i < trial.length; i++) {
      if (trial[i].lk.sl) continue;
      const thua = getThua(trial[i].ma);
      if (thua !== 999999 && parseDot(trial[i].sl) > thua) trial[i].sl = String(Math.max(1, thua));
    }

    const unlocked = trial.map((r, i) => (!r.lk.sl && r.ma ? i : -1)).filter((i) => i >= 0);
    if (unlocked.length) {
      unlocked.forEach((i) => {
        const giaDa = parseDot(trial[i].giaDa) || 1;
        const thua = getThua(trial[i].ma);
        const maxSl = thua !== 999999 ? Math.max(1, thua) : 999999;
        const capByGia =
          giaDa >= 1000000 ? Math.min(maxSl, 12) : giaDa >= 300000 ? Math.min(maxSl, 20) : Math.min(maxSl, 40);
        const want = Math.max(1, Math.round(need / unlocked.length / giaDa) || 1);
        trial[i].sl = String(Math.min(want, capByGia));
      });
      tuneSL(need, trial, unlocked);
      for (const i of unlocked) {
        const th = getThua(trial[i].ma);
        if (th !== 999999 && parseDot(trial[i].sl) > th) trial[i].sl = String(th);
      }
    }

    let tong = trial.reduce((s, r) => s + (parseDot(r.sl) || 0) * (parseDot(r.giaDa) || 0), 0);
    let guard = 40;
    while (Math.abs(tong - need) > 10000 && guard-- > 0) {
      const cand = trial
        .map((r, i) => (!r.lk.sl && r.ma ? i : -1))
        .filter((i) => i >= 0)
        .sort((a, b) => parseDot(trial[a].giaDa) - parseDot(trial[b].giaDa));
      if (!cand.length) break;
      let improved = false;
      for (const i of cand) {
        const giaDa = parseDot(trial[i].giaDa) || 1;
        const curSL = parseDot(trial[i].sl) || 1;
        const thua = getThua(trial[i].ma);
        const diff = need - tong;
        if (diff > 0) {
          if (thua !== 999999 && curSL >= thua) continue;
          trial[i].sl = String(curSL + 1);
          const nt = tong + giaDa;
          if (Math.abs(nt - need) < Math.abs(tong - need)) {
            tong = nt;
            improved = true;
            break;
          } else {
            trial[i].sl = String(curSL);
          }
        } else if (curSL > 1) {
          trial[i].sl = String(curSL - 1);
          const nt = tong - giaDa;
          if (Math.abs(nt - need) < Math.abs(tong - need)) {
            tong = nt;
            improved = true;
            break;
          } else {
            trial[i].sl = String(curSL);
          }
        }
      }
      if (!improved) break;
    }

    const userIntendedCount =
      baseInv.filter((r) => !r.lk.ma && !r.lk.sl && !r.lk.gia).length === baseInv.length ? baseInv.length : 5;
    let addGuard = 20;
    while (Math.abs(tong - need) > 10000 && trial.length < userIntendedCount && addGuard-- > 0) {
      let cand: PoolCand | null = null;
      let g = pool.length + 5;
      while (g-- > 0) {
        const c = pool[idx++ % pool.length];
        if (!c) break;
        if (used.has(c.ma_thue)) continue;
        const c1 = cap1ByMa.get(c.ma_thue);
        if (c1 && usedCap1.has(c1)) continue;
        cand = c;
        break;
      }
      if (!cand) break;
      const thua = getThua(cand.ma_thue);
      const giaDa = calcGiaDa(cand.gia_chua_vat, cand.vat);
      const remain = need - tong;
      if (Math.abs(remain) <= 10000) break;
      if (thua !== 999999 && thua <= 0) continue;
      const want = Math.max(1, Math.round(Math.abs(remain) / giaDa) || 1);
      const clampedWant = thua !== 999999 ? Math.min(want, thua) : want;
      if (remain < 0 && trial.length >= 3) break;
      used.add(cand.ma_thue);
      const candC1 = cap1ByMa.get(cand.ma_thue);
      if (candC1) usedCap1.add(candC1);
      trial.push({
        ma: cand.ma_thue,
        ten: cand.ten_thue,
        sl: String(clampedWant),
        giaChua: String(cand.gia_chua_vat),
        vat: cand.vat,
        giaDa: String(giaDa),
        lk: { ma: false, sl: false, gia: false },
      });
      const u2 = trial.map((r, i) => (!r.lk.sl && r.ma ? i : -1)).filter((i) => i >= 0);
      if (u2.length) {
        tuneSL(need, trial, u2);
        for (const ui of u2) {
          const th = getThua(trial[ui].ma);
          if (th !== 999999 && parseDot(trial[ui].sl) > th) trial[ui].sl = String(Math.max(1, th));
        }
      }
      tong = trial.reduce((s, r) => s + (parseDot(r.sl) || 0) * (parseDot(r.giaDa) || 0), 0);
    }

    return { trial, tong, diff: Math.abs(tong - need) };
  }

  let khachFallbackNote = '';
  const khachPoolBase: PoolCand[] = [];
  if (forKhach && khachRows.length) {
    const seenMa = new Set<string>();
    for (const r of khachRows) {
      if (!r.ma_thue || seenMa.has(r.ma_thue)) continue;
      seenMa.add(r.ma_thue);
      const dm = dmByMa.get(r.ma_thue);
      const gia = dm?.gia_chua_vat ?? 150000;
      const vat = dm?.vat ?? 10;
      const t = getThua(r.ma_thue);
      if (t !== 999999 && t > 0 && Number(gia) > 0) {
        khachPoolBase.push({ ma_thue: r.ma_thue, ten_thue: r.ten_thue, gia_chua_vat: gia, vat });
      }
      if (khachPoolBase.length >= 10) break;
    }
    if (!khachPoolBase.length) {
      khachFallbackNote = ' (các mã khách từng mua đã hết thừa nên gợi ý từ mã còn thừa)';
    }
  }

  if (!variant) {
    const topN = Math.min(14, poolBase.length);
    const top = shuffleWithSeed(poolBase.slice(0, topN), seed);
    let pool: PoolCand[] = [...top, ...poolBase.slice(topN)];
    if (forKhach && khachPoolBase.length) {
      const kpSet = new Set(khachPoolBase.map((k) => k.ma_thue));
      pool = [...khachPoolBase, ...pool.filter((p) => !kpSet.has(p.ma_thue))];
    }
    const { trial: raw, diff } = buildTrial(pool, inv);
    const trial = sortByGiaDesc(raw);
    const mSig = maSetSig(trial);
    nextHistory = mSig ? [mSig] : [];
    return {
      updated: true,
      inv: trial,
      diff,
      nextHistory,
      msg:
        (diff <= 10000
          ? `Đã gợi ý — lệch ${diff.toLocaleString('vi-VN')}đ ✓`
          : `Đã gợi ý — lệch ${diff.toLocaleString('vi-VN')}đ, bấm Sửa giá dòng cuối để khớp 100%`) +
        khachFallbackNote,
    };
  }

  // variant mode: ưu tiên bộ mã chưa gợi ý gần đây, lệch nhỏ nhất (≤10k dừng sớm)
  const currentSig = trialSig(inv);
  const currentMaSig = maSetSig(inv);
  const prevFreeMas = new Set(inv.filter((r) => r.ma && !r.lk.ma).map((r) => r.ma));
  if (currentMaSig && !nextHistory.includes(currentMaSig)) {
    nextHistory = [...nextHistory.slice(-14), currentMaSig];
  }
  const seenMaSigs = new Set(nextHistory);

  const baseForVariant: SuggestInvRow[] = inv.map((r) => ({ ...r, lk: { ...r.lk } }));
  for (let i = 0; i < baseForVariant.length; i++) {
    if (!baseForVariant[i].lk.ma) {
      const keepSl = baseForVariant[i].lk.sl;
      baseForVariant[i].ma = '';
      baseForVariant[i].ten = '';
      baseForVariant[i].giaChua = '';
      baseForVariant[i].giaDa = '';
      if (!keepSl) baseForVariant[i].sl = '';
      baseForVariant[i].lk = { ma: false, sl: keepSl, gia: false };
    }
  }

  const allLockedBoth = baseForVariant.length > 0 && baseForVariant.every((r) => r.lk.ma && r.lk.sl);
  if (allLockedBoth && currentSig) {
    return {
      updated: false,
      inv,
      diff: Math.abs(inv.reduce((s, r) => s + (parseDot(r.sl) || 0) * (parseDot(r.giaDa) || 0), 0) - need),
      nextHistory,
      msg: 'Tất cả các dòng đều đang chốt cả mã và SL — nhấn ↺ để mở chốt nếu muốn gợi ý lại',
    };
  }

  const allLockedMaOnly = baseForVariant.length > 0 && baseForVariant.every((r) => r.lk.ma);

  let bestUnseenMa: { trial: SuggestInvRow[]; diff: number; mSig: string } | null = null;
  let bestDiffMa: { trial: SuggestInvRow[]; diff: number; mSig: string } | null = null;
  let bestDiffAny: { trial: SuggestInvRow[]; diff: number; mSig: string } | null = null;

  const maxAttempts = allLockedMaOnly ? 1 : 24;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const shuffled = shuffleWithSeed(poolBase, seed * 31 + 7 + attempt * 13);
    const preferFresh = attempt < 12 && prevFreeMas.size > 0;
    const freshOther = preferFresh ? shuffled.filter((x) => !prevFreeMas.has(x.ma_thue)) : shuffled;
    const usedOther = preferFresh ? shuffled.filter((x) => prevFreeMas.has(x.ma_thue)) : [];
    let p: PoolCand[] = [...freshOther, ...usedOther];

    if (forKhach && khachRows.length) {
      const kpShuffled = shuffleWithSeed(khachPoolBase, seed * 17 + 3 + attempt * 5);
      const kpFresh = preferFresh ? kpShuffled.filter((k) => !prevFreeMas.has(k.ma_thue)) : kpShuffled;
      const kpUsed = preferFresh ? kpShuffled.filter((k) => prevFreeMas.has(k.ma_thue)) : [];
      const kpOrdered = [...kpFresh, ...kpUsed];
      const kpSet = new Set(kpOrdered.map((k) => k.ma_thue));
      p = [...kpOrdered, ...p.filter((x) => !kpSet.has(x.ma_thue))];
      if (attempt >= 4 && p.length > 1) {
        const off = ((seed + attempt) * 3) % p.length;
        p = [...p.slice(off), ...p.slice(0, off)];
      }
    } else if (attempt > 0 && p.length > 1) {
      const off = ((seed + attempt) * 5) % p.length;
      p = [...p.slice(off), ...p.slice(0, off)];
    }

    const { trial: raw, diff } = buildTrial(p, baseForVariant);
    const trial = sortByGiaDesc(raw);
    const sig = trialSig(trial);
    const mSig = maSetSig(trial);

    if (mSig && mSig !== currentMaSig) {
      if (!seenMaSigs.has(mSig)) {
        if (!bestUnseenMa || diff < bestUnseenMa.diff) bestUnseenMa = { trial, diff, mSig };
        if (diff <= 10000) break;
      } else if (!bestDiffMa || diff < bestDiffMa.diff) {
        bestDiffMa = { trial, diff, mSig };
      }
    } else if (sig && sig !== currentSig) {
      if (!bestDiffAny || diff < bestDiffAny.diff) bestDiffAny = { trial, diff, mSig };
    }
  }

  const chosen = bestUnseenMa ?? bestDiffMa ?? bestDiffAny;
  if (chosen) {
    if (chosen.mSig) {
      if (bestUnseenMa) {
        nextHistory = [...nextHistory.slice(-14), chosen.mSig];
      } else if (bestDiffMa) {
        nextHistory = [currentMaSig, chosen.mSig].filter(Boolean);
      }
    }
    const prefix = !currentSig || allLockedMaOnly ? 'Đã gợi ý' : 'Đã gợi ý phương án khác';
    return {
      updated: true,
      inv: chosen.trial,
      diff: chosen.diff,
      nextHistory,
      msg:
        (chosen.diff <= 10000
          ? `${prefix} — lệch ${chosen.diff.toLocaleString('vi-VN')}đ ✓`
          : `${prefix} — lệch ${chosen.diff.toLocaleString('vi-VN')}đ, bấm Sửa giá dòng cuối để khớp 100%`) +
        khachFallbackNote,
    };
  }

  if (allLockedMaOnly) {
    return {
      updated: false,
      inv,
      diff: Math.abs(inv.reduce((s, r) => s + (parseDot(r.sl) || 0) * (parseDot(r.giaDa) || 0), 0) - need),
      nextHistory,
      msg: 'Tất cả các dòng đều đang chốt mã (SL đã tối ưu theo mục tiêu) — nhấn ↺ bên cạnh mã nếu muốn đổi mã khác',
    };
  }

  return {
    updated: false,
    inv,
    diff: Math.abs(inv.reduce((s, r) => s + (parseDot(r.sl) || 0) * (parseDot(r.giaDa) || 0), 0) - need),
    nextHistory,
    msg: 'Không còn phương án khác (số mã còn thừa quá ít hoặc các dòng đã chốt mã)' + khachFallbackNote,
  };
}
