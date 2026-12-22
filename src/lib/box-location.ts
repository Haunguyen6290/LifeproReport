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
  at: string | null;
  lat: number | null;
  lng: number | null;
  source: 'gps' | 'ip' | 'other';
  sourceLabel: string;
  mapsUrl: string | null;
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
  const fallbackParts = [obj.address, obj.district, obj.city, obj.province]
    .map((p) => String(p ?? '').trim())
    .filter(Boolean);
  const dedupParts = [...new Set(fallbackParts)];
  const label = directLabel || dedupParts.join(', ');

  const at = String(obj.at ?? '').trim() || null;

  if (!label && !hasCoords && !at) return null;

  const rawSource = String(obj.source ?? '').trim().toLowerCase();
  let source: 'gps' | 'ip' | 'other' = 'other';
  let sourceLabel = 'Không rõ nguồn';
  if (rawSource === 'gps' || rawSource.includes('gps') || rawSource === 'fused') {
    source = 'gps';
    sourceLabel = 'GPS chính xác';
  } else if (rawSource === 'ip' || rawSource.includes('ip') || rawSource === 'geoip') {
    source = 'ip';
    sourceLabel = 'Ước lượng theo IP';
  } else if (rawSource) {
    sourceLabel = rawSource.toUpperCase();
  }

  return {
    label: label || (hasCoords ? `${lat!.toFixed(5)}, ${lng!.toFixed(5)}` : 'Chưa rõ khu vực'),
    at,
    lat,
    lng,
    source,
    sourceLabel,
    mapsUrl: hasCoords ? buildGoogleMapsUrl(lat!, lng!) : null,
  };
}
