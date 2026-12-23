export type RawBoxLocation = {
  at?: string | null;
  lat?: number | string | null;
  lng?: number | string | null;
  lon?: number | string | null;
  city?: string | null;
  district?: string | null;
  province?: string | null;
  label?: string | null;
  address?: string | null;
  source?: string | null;
  app?: string | null;
};

export type ParsedBoxLocation = {
  label: string;
  city: string;
  at: string | null;
  lat: number | null;
  lng: number | null;
  source: 'gps' | 'ip' | 'other';
  sourceShort: 'GPS' | 'IP' | string;
  sourceLabel: string;
  mapsUrl: string | null;
};

export type DualAppLocations = {
  smartvoice: {
    first: ParsedBoxLocation | null;
    last: ParsedBoxLocation | null;
  };
  mvtube: {
    first: ParsedBoxLocation | null;
    last: ParsedBoxLocation | null;
  };
};

export type PrimaryBoxLocations = {
  first: ParsedBoxLocation | null;
  last: ParsedBoxLocation | null;
  summaryCity: string | null;
  summaryLabel: string | null;
  summarySource: 'gps' | 'ip' | 'other' | null;
  summarySourceShort: string | null;
};

export function buildGoogleMapsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps?q=${encodeURIComponent(`${lat},${lng}`)}`;
}

function toValidCoord(val: unknown, maxAbs: number): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = typeof val === 'number' ? val : Number(String(val).trim());
  if (!Number.isFinite(n) || Math.abs(n) > maxAbs) return null;
  return n;
}

export function parseBoxLocation(raw: unknown): ParsedBoxLocation | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as RawBoxLocation;

  const latRaw = toValidCoord(obj.lat, 90);
  const lngRaw = toValidCoord(obj.lng ?? obj.lon, 180);
  const hasCoords = latRaw !== null && lngRaw !== null && !(latRaw === 0 && lngRaw === 0);
  const lat = hasCoords ? latRaw : null;
  const lng = hasCoords ? lngRaw : null;

  const directLabel = String(obj.label ?? '').trim();
  const cityRaw = String(obj.city ?? '').trim() || String(obj.province ?? '').trim();
  const fallbackParts = [obj.address, obj.district, obj.city, obj.province]
    .map((p) => String(p ?? '').trim())
    .filter(Boolean);
  const dedupParts = [...new Set(fallbackParts)];
  const label = directLabel || dedupParts.join(', ');

  const rawAt = String(obj.at ?? '').trim();
  const at = rawAt && !Number.isNaN(Date.parse(rawAt)) ? rawAt : null;

  if (!label && !hasCoords && !at) return null;

  const rawSource = String(obj.source ?? '').trim().toLowerCase();
  let source: 'gps' | 'ip' | 'other' = 'other';
  let sourceShort: 'GPS' | 'IP' | string = 'Khác';
  let sourceLabel = 'Không rõ nguồn';
  if (rawSource === 'gps' || rawSource.includes('gps') || rawSource === 'fused') {
    source = 'gps';
    sourceShort = 'GPS';
    sourceLabel = 'GPS chính xác';
  } else if (rawSource === 'ip' || rawSource.includes('ip') || rawSource === 'geoip') {
    source = 'ip';
    sourceShort = 'IP';
    sourceLabel = 'Ước lượng theo IP';
  } else if (rawSource) {
    sourceShort = rawSource.toUpperCase();
    sourceLabel = rawSource.toUpperCase();
  }

  return {
    label: label || (hasCoords ? `${lat!.toFixed(5)}, ${lng!.toFixed(5)}` : 'Chưa rõ khu vực'),
    city: cityRaw || directLabel,
    at,
    lat,
    lng,
    source,
    sourceShort,
    sourceLabel,
    mapsUrl: hasCoords ? buildGoogleMapsUrl(lat!, lng!) : null,
  };
}

export function getPrimaryBoxLocations(metadata: Record<string, unknown> | null | undefined): PrimaryBoxLocations {
  const m = metadata && typeof metadata === 'object' ? metadata : {};
  const first = parseBoxLocation(m.first_location);
  const last = parseBoxLocation(m.last_location);
  const preferred = last ?? first;
  return {
    first,
    last,
    summaryCity: preferred ? (preferred.city || preferred.label) : null,
    summaryLabel: preferred ? preferred.label : null,
    summarySource: preferred ? preferred.source : null,
    summarySourceShort: preferred ? preferred.sourceShort : null,
  };
}

function belongsToApp(raw: unknown, loc: ParsedBoxLocation | null, target: 'smartvoice' | 'mvtube'): boolean {
  if (!loc) return false;
  const appField =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? String((raw as RawBoxLocation).app ?? '').trim().toLowerCase()
      : '';
  if (appField) {
    return target === 'smartvoice' ? appField.includes('smartvoice') || appField === 'sv' : appField.includes('mvtube') || appField === 'mv';
  }
  return target === 'smartvoice' ? loc.source === 'gps' : loc.source === 'ip';
}

export function extractDualAppLocations(metadata: Record<string, unknown> | null | undefined): DualAppLocations {
  const m = metadata && typeof metadata === 'object' ? metadata : {};

  const sharedFirstRaw = m.first_location;
  const sharedLastRaw = m.last_location;
  const sharedFirst = parseBoxLocation(sharedFirstRaw);
  const sharedLast = parseBoxLocation(sharedLastRaw);

  const svFirst =
    parseBoxLocation(m.smartvoice_first_location ?? m.sv_first_location ?? m.gps_first_location) ??
    (belongsToApp(sharedFirstRaw, sharedFirst, 'smartvoice') ? sharedFirst : null);
  const svLast =
    parseBoxLocation(m.smartvoice_last_location ?? m.sv_last_location ?? m.gps_location ?? m.gps_last_location) ??
    (belongsToApp(sharedLastRaw, sharedLast, 'smartvoice') ? sharedLast : null);

  const mvFirst =
    parseBoxLocation(m.mvtube_first_location ?? m.mv_first_location) ??
    (belongsToApp(sharedFirstRaw, sharedFirst, 'mvtube') ? sharedFirst : null);
  const mvLast =
    parseBoxLocation(m.mvtube_last_location ?? m.mv_last_location) ??
    (belongsToApp(sharedLastRaw, sharedLast, 'mvtube') ? sharedLast : null);

  return {
    smartvoice: { first: svFirst, last: svLast },
    mvtube: { first: mvFirst, last: mvLast },
  };
}
