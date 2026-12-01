import { db } from '../db'
import type { GeoFix } from './geo'

const ENDPOINT = 'https://nominatim.openstreetmap.org/reverse'
const TTL = 90 * 24 * 60 * 60 * 1000

export const GEOCODE_ATTRIBUTION = 'Data alamat dan peta dari OpenStreetMap'

export function cacheKey(lat: number, lon: number): string {
  return `${lat.toFixed(4)},${lon.toFixed(4)}`
}

export interface AddressResult {
  /** Alamat satu baris untuk tampilan dan penyimpanan. */
  full: string
  /** Baris alamat terstruktur (jalan, desa, kecamatan/kabupaten, provinsi) untuk watermark. */
  lines: string[]
}

export interface LocationSearchResult {
  lat: number
  lon: number
  /** Nama pendek tempat, mis. "Monumen Nasional". */
  name: string
  /** Sisa keterangan alamat untuk membedakan hasil yang mirip. */
  detail: string
  /** display_name lengkap dari Nominatim. */
  label: string
  /** Alamat terstruktur siap dicetak di watermark. */
  address: string
  addressLines: string[]
}

interface NominatimResponse {
  display_name?: string
  address?: Record<string, string | undefined>
}

interface NominatimSearchResponse {
  lat?: string
  lon?: string
  name?: string
  display_name?: string
  address?: Record<string, string | undefined>
}

function composeAddress(data: NominatimResponse): AddressResult | null {
  const a = data.address ?? {}
  const street = [a.road, a.house_number].filter(Boolean).join(' ')
  const raw = [
    street,
    a.neighbourhood ?? a.suburb ?? a.quarter ?? a.village ?? a.hamlet,
    a.city ?? a.town ?? a.municipality,
    a.county,
    a.state,
    a.postcode,
    a.country,
  ]
  const lines: string[] = []
  const seen = new Set<string>()
  for (const p of raw) {
    if (!p) continue
    const k = p.trim().toLowerCase()
    if (seen.has(k)) continue
    seen.add(k)
    lines.push(p.trim())
  }
  if (lines.length === 0) {
    const dn = data.display_name
    if (!dn) return null
    return { full: dn, lines: dn.split(',').map((s) => s.trim()).slice(0, 5) }
  }
  return { full: lines.join(', '), lines }
}

/** Ambil alamat dari koordinat, dengan cache IndexedDB agar hemat kuota dan jalan offline. */
export async function reverseGeocode(fix: GeoFix): Promise<AddressResult | null> {
  const key = cacheKey(fix.lat, fix.lon)
  const hit = await db.geocache.get(key)
  if (hit && Date.now() - hit.cachedAt < TTL) {
    return { full: hit.address, lines: hit.lines ?? hit.address.split(', ') }
  }
  try {
    const url = `${ENDPOINT}?lat=${fix.lat}&lon=${fix.lon}&format=jsonv2&zoom=18&addressdetails=1&accept-language=id`
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = (await res.json()) as NominatimResponse
    const result = composeAddress(data)
    if (result) {
      await db.geocache.put({
        key,
        address: result.full,
        lines: result.lines,
        cachedAt: Date.now(),
      })
    }
    return result
  } catch {
    return null
  }
}

/** Cari beberapa kandidat lokasi hanya setelah pengguna mengirim formulir pencarian. */
export async function searchLocation(query: string): Promise<LocationSearchResult[]> {
  const params = new URLSearchParams({
    q: query,
    format: 'jsonv2',
    addressdetails: '1',
    limit: '6',
    'accept-language': 'id',
  })

  const response = await fetch(
    `https://nominatim.openstreetmap.org/search?${params.toString()}`,
    { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10000) },
  )
  if (!response.ok) throw new Error(`Pencarian lokasi gagal (HTTP ${response.status})`)

  const payload: unknown = await response.json()
  if (!Array.isArray(payload)) throw new Error('Respons pencarian lokasi tidak valid')

  const found: LocationSearchResult[] = []
  for (const item of payload) {
    if (typeof item !== 'object' || item === null) continue
    const row = item as NominatimSearchResponse
    const lat = Number(row.lat)
    const lon = Number(row.lon)
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      lat < -90 ||
      lat > 90 ||
      lon < -180 ||
      lon > 180
    ) {
      continue
    }

    const label = row.display_name?.trim() || query
    const composed = composeAddress(row)
    const name = row.name?.trim() || label.split(',')[0].trim()
    const detail = label.toLowerCase().startsWith(name.toLowerCase())
      ? label.slice(name.length).replace(/^\s*,\s*/, '')
      : label

    found.push({
      lat,
      lon,
      name,
      detail,
      label,
      address: composed?.full ?? label,
      addressLines: composed?.lines ?? [label],
    })
  }
  return found
}
