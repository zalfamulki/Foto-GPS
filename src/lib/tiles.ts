/**
 * Daftar penyedia ubin peta. Urutan menentukan prioritas: bila penyedia
 * pertama gagal dimuat (diblokir ISP, kuota habis, atau lambat), peta
 * otomatis beralih ke penyedia berikutnya agar tidak menampilkan bidang putih.
 */
export interface TileProvider {
  id: string
  label: string
  /** Templat URL Leaflet; boleh memuat {s}, {z}, {x}, {y}. */
  template: string
  subdomains?: string[]
  /** Teks atribusi polos untuk dicetak di watermark dan metadata. */
  attribution: string
  /** Atribusi HTML untuk kontrol atribusi Leaflet. */
  attributionHtml: string
  maxZoom: number
}

export const TILE_PROVIDERS: TileProvider[] = [
  {
    id: 'osm',
    label: 'OpenStreetMap',
    template: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '© OpenStreetMap contributors',
    attributionHtml:
      '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>',
    maxZoom: 19,
  },
  {
    id: 'hot',
    label: 'HOT',
    template: 'https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png',
    subdomains: ['a', 'b', 'c'],
    attribution: '© OpenStreetMap contributors, gaya HOT',
    attributionHtml:
      '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>, gaya <a href="https://www.hotosm.org/" target="_blank" rel="noreferrer">HOT</a>',
    maxZoom: 19,
  },
  {
    id: 'opentopo',
    label: 'OpenTopoMap',
    template: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    subdomains: ['a', 'b', 'c'],
    attribution: '© OpenStreetMap contributors, SRTM | © OpenTopoMap (CC-BY-SA)',
    attributionHtml:
      '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>, SRTM | &copy; <a href="https://opentopomap.org" target="_blank" rel="noreferrer">OpenTopoMap</a> (CC-BY-SA)',
    maxZoom: 17,
  },
]

/** Susun URL satu ubin. `variant` memutar subdomain agar tidak menumpuk di satu host. */
export function tileUrl(
  provider: TileProvider,
  z: number,
  x: number,
  y: number,
  variant = 0,
): string {
  const host = provider.subdomains?.length
    ? provider.subdomains[variant % provider.subdomains.length]
    : ''
  return provider.template
    .replace('{s}', host)
    .replace('{z}', String(z))
    .replace('{x}', String(x))
    .replace('{y}', String(y))
}
