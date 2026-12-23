import { describe, expect, it } from 'vitest';
import { buildGoogleMapsUrl, extractDualAppLocations, getPrimaryBoxLocations, parseBoxLocation } from '@/lib/box-location';

describe('box-location helpers', () => {
  it('parses live IP location payload from boxes.metadata', () => {
    const loc = parseBoxLocation({
      at: '2026-12-22T08:51:28.098951Z',
      lat: 21.0836552,
      lng: 106.5138115,
      city: 'Phuong Dong Trieu',
      label: 'Phuong Dong Trieu, Quang Ninh',
      source: 'ip',
      district: '',
    });

    expect(loc).not.toBeNull();
    expect(loc?.label).toBe('Phuong Dong Trieu, Quang Ninh');
    expect(loc?.source).toBe('ip');
    expect(loc?.sourceLabel).toBe('Ước lượng theo IP');
    expect(loc?.lat).toBe(21.0836552);
    expect(loc?.lng).toBe(106.5138115);
    expect(loc?.mapsUrl).toBe(buildGoogleMapsUrl(21.0836552, 106.5138115));
  });

  it('parses GPS location payload (SmartVOICE) with accurate GPS badge', () => {
    const loc = parseBoxLocation({
      at: '2026-12-22T09:00:00Z',
      lat: '21.028511',
      lng: '105.804817',
      city: 'Hà Nội',
      district: 'Cầu Giấy',
      source: 'gps',
    });

    expect(loc).not.toBeNull();
    expect(loc?.source).toBe('gps');
    expect(loc?.sourceLabel).toBe('GPS chính xác');
    expect(loc?.label).toBe('Cầu Giấy, Hà Nội');
    expect(loc?.mapsUrl).toContain('https://www.google.com/maps?q=21.028511%2C105.804817');
  });

  it('ignores invalid or zero coordinates safely', () => {
    const loc = parseBoxLocation({
      label: 'Hanoi',
      lat: 0,
      lng: 0,
      source: 'ip',
    });
    expect(loc?.label).toBe('Hanoi');
    expect(loc?.lat).toBeNull();
    expect(loc?.lng).toBeNull();
    expect(loc?.mapsUrl).toBeNull();

    expect(parseBoxLocation(null)).toBeNull();
    expect(parseBoxLocation({})).toBeNull();
  });

  it('separates MVtube (IP) and SmartVOICE (GPS) locations cleanly', () => {
    const dual = extractDualAppLocations({
      first_location: {
        at: '2026-12-22T02:35:02Z',
        lat: 21.0244665,
        lng: 105.8411667,
        label: 'Hanoi',
        source: 'ip',
      },
      last_location: {
        at: '2026-12-22T08:51:28Z',
        lat: 21.0836552,
        lng: 106.5138115,
        label: 'Phuong Dong Trieu, Quang Ninh',
        source: 'ip',
      },
    });

    expect(dual.mvtube.first?.label).toBe('Hanoi');
    expect(dual.mvtube.last?.label).toBe('Phuong Dong Trieu, Quang Ninh');
    expect(dual.smartvoice.first).toBeNull();
    expect(dual.smartvoice.last).toBeNull();

    const both = extractDualAppLocations({
      smartvoice_first_location: { lat: 21.0285, lng: 105.8048, label: 'Cầu Giấy, Hà Nội', source: 'gps' },
      mvtube_last_location: { lat: 21.3089, lng: 105.6048, label: 'Vinh Yen, Tinh Phu Tho', source: 'ip' },
    });
    expect(both.smartvoice.first?.source).toBe('gps');
    expect(both.mvtube.last?.source).toBe('ip');
  });

  it('extracts primary box locations and summary city for list table', () => {
    const res = getPrimaryBoxLocations({
      first_location: { label: 'Hanoi', city: 'Hanoi', source: 'ip', lat: 21.02, lng: 105.84 },
      last_location: { label: 'Phuong Dong Trieu, Quang Ninh', city: 'Phuong Dong Trieu', source: 'gps', lat: 21.08, lng: 106.51 },
    });
    expect(res.first?.city).toBe('Hanoi');
    expect(res.last?.sourceShort).toBe('GPS');
    expect(res.summaryCity).toBe('Phuong Dong Trieu');
    expect(res.summarySource).toBe('gps');

    const onlyFirst = getPrimaryBoxLocations({
      first_location: { label: 'Hanoi', city: 'Hanoi', source: 'ip' },
    });
    expect(onlyFirst.summaryCity).toBe('Hanoi');
    expect(onlyFirst.summarySource).toBe('ip');

    const empty = getPrimaryBoxLocations(null);
    expect(empty.summaryCity).toBeNull();
    expect(empty.summarySourceShort).toBeNull();
  });

  it('handles empty city with province fallback, unknown source, fused/geoip, and invalid at', () => {
    const fromProvince = getPrimaryBoxLocations({
      last_location: { city: '', province: 'Quảng Ninh', source: 'fused', at: 'not-a-date', lat: 21.08, lng: 106.51 },
    });
    expect(fromProvince.summaryCity).toBe('Quảng Ninh');
    expect(fromProvince.summarySource).toBe('gps');
    expect(fromProvince.summarySourceShort).toBe('GPS');
    expect(fromProvince.last?.at).toBeNull();

    const otherSrc = getPrimaryBoxLocations({
      first_location: { label: 'Hà Nội', source: '' },
    });
    expect(otherSrc.summarySource).toBe('other');
    expect(otherSrc.summarySourceShort).toBe('Khác');
  });
});
