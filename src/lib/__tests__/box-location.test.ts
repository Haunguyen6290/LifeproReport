import { describe, expect, it } from 'vitest';
import { buildGoogleMapsUrl, parseBoxLocation } from '@/lib/box-location';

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
});
