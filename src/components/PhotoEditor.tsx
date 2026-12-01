import { useRef, useState } from 'react'
import { db, type PhotoRecord } from '../db'
import { readExifSummary } from '../lib/exif-read'
import { reverseGeocode, searchLocation, type LocationSearchResult } from '../lib/geocode'
import { requestPosition } from '../lib/geo'
import { embedGpsExif } from '../lib/exif-write'
import { getStaticMap } from '../lib/staticmap'
import { useObjectUrl } from '../lib/useObjectUrl'
import { buildWatermarkedPhoto, type CaptureMeta, type BuiltPhoto } from '../lib/watermark'
import { loadWmOptions } from '../lib/wmsettings'
import { IconEdit, IconPin, IconUpload } from './Icons'
import MapPicker, { type MapCenter } from './MapPicker'

interface SelectedPhoto {
  file: File
  width: number
  height: number
}

interface RenderedPhoto extends BuiltPhoto {
  blob: Blob
  meta: CaptureMeta
}

function localDateTimeValue(ms: number): string {
  const date = new Date(ms)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function toCoordinate(value: string, min: number, max: number): number | null {
  if (!value.trim()) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : null
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

export default function PhotoEditor() {
  const fileInput = useRef<HTMLInputElement>(null)
  const [photo, setPhoto] = useState<SelectedPhoto | null>(null)
  const [takenAt, setTakenAt] = useState('')
  const [latValue, setLatValue] = useState('')
  const [lonValue, setLonValue] = useState('')
  const [address, setAddress] = useState('')
  const [placeQuery, setPlaceQuery] = useState('')
  const [centerOn, setCenterOn] = useState<MapCenter | null>(null)
  const [includeMap, setIncludeMap] = useState(true)
  const [rendered, setRendered] = useState<RenderedPhoto | null>(null)
  const [busy, setBusy] = useState(false)
  const [searching, setSearching] = useState(false)
  const [results, setResults] = useState<LocationSearchResult[]>([])
  const [selectedResult, setSelectedResult] = useState<string | null>(null)
  const [lookingUpAddress, setLookingUpAddress] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [searchMessage, setSearchMessage] = useState<string | null>(null)
  const [addressMessage, setAddressMessage] = useState<string | null>(null)
  const originalUrl = useObjectUrl(photo?.file)
  const renderedUrl = useObjectUrl(rendered?.blob)
  const lat = toCoordinate(latValue, -90, 90)
  const lon = toCoordinate(lonValue, -180, 180)

  const invalidatePreview = () => {
    setRendered(null)
    setSaved(false)
    setMessage(null)
    setError(null)
  }

  const handleFile = async (file: File | undefined) => {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setError('Pilih berkas gambar yang didukung perangkat.')
      return
    }

    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      const bitmap = await createImageBitmap(file)
      const width = bitmap.width
      const height = bitmap.height
      bitmap.close()

      const exif = await readExifSummary(file)
      const exifTime = exif.takenAt ? new Date(exif.takenAt).getTime() : NaN
      const fallbackTime = file.lastModified || Date.now()
      setPhoto({ file, width, height })
      setTakenAt(localDateTimeValue(Number.isFinite(exifTime) ? exifTime : fallbackTime))
      setLatValue(exif.lat != null ? exif.lat.toFixed(6) : '')
      setLonValue(exif.lon != null ? exif.lon.toFixed(6) : '')
      setAddress('')
      setRendered(null)
      setSaved(false)
      setAddressMessage(null)
      setSearchMessage(null)
      setResults([])
      setSelectedResult(null)
    } catch (e) {
      setError(errorText(e, 'Gambar tidak dapat dibuka. Pilih berkas gambar lain.'))
    } finally {
      setBusy(false)
    }
  }

  const applySearchResult = (result: LocationSearchResult) => {
    invalidatePreview()
    setLatValue(result.lat.toFixed(6))
    setLonValue(result.lon.toFixed(6))
    setAddress(result.address || result.label)
    setAddressMessage('Alamat hasil pencarian dipakai untuk foto. Ketuk peta bila titiknya perlu digeser.')
    setCenterOn({
      lat: result.lat,
      lon: result.lon,
      zoom: 17,
      label: result.name,
      nonce: Date.now(),
    })
    setSelectedResult(`${result.lat},${result.lon}`)
    setSearchMessage(`Lokasi diterapkan: ${result.name}`)
  }

  const handleSearch = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const query = placeQuery.trim()
    if (!query || searching) return

    setSearching(true)
    setSearchMessage(null)
    setResults([])
    try {
      const found = await searchLocation(query)
      if (found.length === 0) {
        setSearchMessage('Lokasi tidak ditemukan. Coba nama tempat atau alamat lain.')
        return
      }
      setResults(found)
      applySearchResult(found[0])
    } catch (e) {
      setSearchMessage(errorText(e, 'Pencarian gagal. Coba lagi saat tersambung ke internet.'))
    } finally {
      setSearching(false)
    }
  }

  const updateCoordinates = (nextLat: number, nextLon: number) => {
    setLatValue(nextLat.toFixed(6))
    setLonValue(nextLon.toFixed(6))
    setAddress('')
    setError(null)
    setSearchMessage(null)
    setAddressMessage(null)
    setResults([])
    setSelectedResult(null)
    invalidatePreview()
  }

  const handleUseDeviceLocation = async () => {
    setBusy(true)
    setError(null)
    try {
      const fix = await requestPosition()
      updateCoordinates(fix.lat, fix.lon)
      setCenterOn({
        lat: fix.lat,
        lon: fix.lon,
        zoom: 17,
        label: 'Lokasi perangkat',
        nonce: Date.now(),
      })
      setAddressMessage('Titik lokasi perangkat dipilih.')
    } catch (e) {
      setError(errorText(e, 'Lokasi perangkat tidak dapat diambil.'))
    } finally {
      setBusy(false)
    }
  }

  const handleLookupAddress = async () => {
    if (lat == null || lon == null || lookingUpAddress) return
    setLookingUpAddress(true)
    setAddressMessage(null)
    try {
      const result = await reverseGeocode({ lat, lon, accuracy: 0, takenAt: Date.now() })
      if (!result) {
        setAddressMessage('Alamat belum ditemukan. Anda tetap dapat mengisi alamat sendiri.')
        return
      }
      setAddress(result.full)
      setAddressMessage('Alamat diisi dari OpenStreetMap.')
      invalidatePreview()
    } catch (e) {
      setAddressMessage(errorText(e, 'Alamat tidak dapat dimuat.'))
    } finally {
      setLookingUpAddress(false)
    }
  }

  const handlePreview = async () => {
    if (!photo || busy) return
    if (!takenAt || !Number.isFinite(new Date(takenAt).getTime())) {
      setError('Tanggal dan waktu foto belum valid.')
      return
    }
    if (lat == null || lon == null) {
      setError('Pilih lokasi di peta, cari tempat, atau masukkan koordinat yang valid.')
      return
    }

    setBusy(true)
    setError(null)
    setMessage(null)
    let bitmap: ImageBitmap | null = null
    try {
      let resolvedAddress = address.trim()
      let addressLines = resolvedAddress
        ? resolvedAddress.split(',').map((line) => line.trim()).filter(Boolean)
        : []
      if (!resolvedAddress) {
        setAddressMessage('Mencari alamat untuk titik yang dipilih…')
        const result = await reverseGeocode({ lat, lon, accuracy: 0, takenAt: Date.now() })
        if (!result) {
          const message = 'Alamat tidak ditemukan. Isi alamat secara manual sebelum membuat pratinjau.'
          setAddressMessage(message)
          setError(message)
          return
        }
        resolvedAddress = result.full
        addressLines = result.lines
        setAddress(resolvedAddress)
        setAddressMessage('Alamat lokasi akan tercetak pada foto.')
      }

      const meta: CaptureMeta = {
        lat,
        lon,
        accuracy: null,
        address: resolvedAddress,
        addressLines,
        mapBlob: null,
        takenAt: new Date(takenAt).getTime(),
      }
      if (includeMap) {
        const map = await getStaticMap(lat, lon)
        if (!map) {
          throw new Error(
            'Peta foto gagal dimuat. Periksa koneksi atau nonaktifkan kartu peta untuk menyimpan koordinat saja.',
          )
        }
        meta.mapBlob = map.blob
        meta.mapAttribution = map.attribution
      }

      bitmap = await createImageBitmap(photo.file)
      const built = await buildWatermarkedPhoto(bitmap, bitmap.width, bitmap.height, meta, false, {
        ...loadWmOptions(),
        map: includeMap,
      })
      const blob = await embedGpsExif(built.full, meta)
      setRendered({ ...built, blob, meta })
    } catch (e) {
      setError(errorText(e, 'Foto tidak dapat diproses. Periksa berkas lalu coba lagi.'))
    } finally {
      bitmap?.close()
      setBusy(false)
    }
  }

  const handleSave = async () => {
    if (!photo || !rendered || saving || saved) return
    setSaving(true)
    setError(null)
    try {
      const record: PhotoRecord = {
        id: crypto.randomUUID(),
        blob: rendered.blob,
        thumb: rendered.thumb,
        mapBlob: rendered.meta.mapBlob,
        width: rendered.width,
        height: rendered.height,
        lat: rendered.meta.lat,
        lon: rendered.meta.lon,
        accuracy: rendered.meta.accuracy,
        address: rendered.meta.address,
        takenAt: rendered.meta.takenAt,
      }
      await db.photos.put(record)
      setSaved(true)
      setMessage('Foto tersimpan di galeri Lokasnap.')
    } catch (e) {
      setError(errorText(e, 'Foto gagal disimpan. Periksa ruang penyimpanan lalu coba lagi.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="h-full overflow-y-auto bg-canvas px-4 pb-5">
      <header className="pb-3 pt-5">
        <h1 className="text-xl font-bold text-ink">Edit foto</h1>
        <p className="mt-1 text-sm leading-relaxed text-muted">
          Tambahkan lokasi dan waktu pilihan Anda sebelum menyimpan.
        </p>
      </header>

      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        className="sr-only"
        aria-label="Pilih foto dari perangkat"
        onChange={(event) => {
          void handleFile(event.target.files?.[0])
          event.target.value = ''
        }}
      />

      {!photo ? (
        <section className="flex min-h-[55vh] flex-col items-center justify-center rounded-xl border border-dashed border-line bg-surface px-6 text-center">
          <IconUpload size={34} className="text-brand-ink" />
          <h2 className="mt-4 text-base font-semibold text-ink">Pilih foto untuk diedit</h2>
          <p className="mt-2 max-w-xs text-sm leading-relaxed text-muted">
            Pilih gambar dari galeri atau berkas perangkat. Foto asli tidak akan diubah.
          </p>
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            disabled={busy}
            className="mt-5 min-h-11 rounded-lg bg-brand px-5 py-3 text-sm font-semibold text-ink transition hover:bg-brand-strong active:scale-[0.98] disabled:opacity-50"
          >
            {busy ? 'Membuka foto…' : 'Pilih foto'}
          </button>
        </section>
      ) : (
        <div className="space-y-4">
          <section aria-label="Foto yang dipilih">
            <div className="relative flex min-h-48 items-center justify-center overflow-hidden rounded-xl bg-ink">
              {(rendered ? renderedUrl : originalUrl) && (
                <img
                  src={(rendered ? renderedUrl : originalUrl) ?? ''}
                  alt={rendered ? 'Pratinjau foto dengan watermark Lokasnap' : 'Foto pilihan'}
                  width={rendered?.width ?? photo.width}
                  height={rendered?.height ?? photo.height}
                  className="max-h-72 w-full object-contain"
                  style={{ aspectRatio: `${rendered?.width ?? photo.width} / ${rendered?.height ?? photo.height}` }}
                />
              )}
              {busy && (
                <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-sm font-medium text-white" role="status">
                  Memproses foto…
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              disabled={busy || searching || lookingUpAddress || saving}
              className="mt-2 min-h-11 text-sm font-semibold text-brand-ink underline underline-offset-4 disabled:opacity-50"
            >
              Pilih foto lain
            </button>
          </section>

          <section className="space-y-3 rounded-xl border border-line bg-surface p-4">
            <div className="flex items-center gap-2">
              <IconPin size={19} className="text-brand-ink" />
              <h2 className="text-base font-semibold text-ink">Tentukan lokasi</h2>
            </div>
            <form onSubmit={(event) => void handleSearch(event)} className="space-y-2">
              <label htmlFor="place-search" className="block text-sm font-medium text-ink">
                Cari tempat atau alamat
              </label>
              <div className="flex gap-2">
                <input
                  id="place-search"
                  type="search"
                  value={placeQuery}
                  onChange={(event) => setPlaceQuery(event.target.value)}
                  disabled={busy || searching || lookingUpAddress}
                  placeholder="Contoh: Monas, Jakarta"
                  className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-canvas px-3 py-2.5 text-sm text-ink placeholder:text-muted disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={busy || searching || lookingUpAddress || !placeQuery.trim()}
                  className="min-h-11 min-w-16 rounded-lg border border-line px-3 text-sm font-semibold text-ink transition hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {searching ? 'Mencari…' : 'Cari'}
                </button>
              </div>
              {searchMessage && (
                <p className="text-xs leading-relaxed text-muted" role="status">
                  {searchMessage}
                </p>
              )}
              {results.length > 0 && (
                <ul className="space-y-1" aria-label="Hasil pencarian lokasi">
                  {results.map((item, index) => {
                    const key = `${item.lat},${item.lon}`
                    const active = key === selectedResult
                    return (
                      <li key={`${key}-${index}`}>
                        <button
                          type="button"
                          onClick={() => applySearchResult(item)}
                          disabled={busy || searching || lookingUpAddress}
                          aria-pressed={active}
                          className={`w-full rounded-lg border px-3 py-2 text-left transition disabled:opacity-50 ${
                            active
                              ? 'border-brand-ink bg-brand-soft'
                              : 'border-line hover:bg-raised'
                          }`}
                        >
                          <span className="block text-sm font-semibold text-ink">{item.name}</span>
                          {item.detail && (
                            <span className="mt-0.5 block text-xs leading-snug text-muted">
                              {item.detail}
                            </span>
                          )}
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
              {results.length > 0 && (
                <p className="text-xs leading-relaxed text-muted">
                  Titik pertama langsung diterapkan. Pilih hasil lain atau ketuk peta untuk menggeser pin ke lokasi yang tepat.
                </p>
              )}
            </form>

            <MapPicker
              lat={lat}
              lon={lon}
              centerOn={centerOn}
              disabled={busy || searching || lookingUpAddress}
              onSelect={updateCoordinates}
            />
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="photo-latitude" className="mb-1 block text-sm font-medium text-ink">
                  Latitude
                </label>
                <input
                  id="photo-latitude"
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="-90"
                  max="90"
                  value={latValue}
                  disabled={busy || searching || lookingUpAddress}
                  onChange={(event) => {
                    setLatValue(event.target.value)
                    setAddress('')
                    setSearchMessage(null)
                    setAddressMessage(null)
                    setResults([])
                    setSelectedResult(null)
                    invalidatePreview()
                  }}
                  placeholder="-6.175392"
                  className="min-h-11 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink disabled:opacity-60"
                />
              </div>
              <div>
                <label htmlFor="photo-longitude" className="mb-1 block text-sm font-medium text-ink">
                  Longitude
                </label>
                <input
                  id="photo-longitude"
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="-180"
                  max="180"
                  value={lonValue}
                  disabled={busy || searching || lookingUpAddress}
                  onChange={(event) => {
                    setLonValue(event.target.value)
                    setAddress('')
                    setSearchMessage(null)
                    setAddressMessage(null)
                    setResults([])
                    setSelectedResult(null)
                    invalidatePreview()
                  }}
                  placeholder="106.827153"
                  className="min-h-11 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink disabled:opacity-60"
                />
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleUseDeviceLocation()}
              disabled={busy || searching || lookingUpAddress}
              className="min-h-11 w-full rounded-lg border border-line px-3 py-2 text-sm font-semibold text-ink transition hover:bg-raised disabled:opacity-50"
            >
              Gunakan lokasi perangkat
            </button>

            <div>
              <label htmlFor="photo-address" className="mb-1 block text-sm font-medium text-ink">
                Alamat pada foto
              </label>
              <textarea
                id="photo-address"
                value={address}
                disabled={busy || searching || lookingUpAddress}
                onChange={(event) => {
                  setAddress(event.target.value)
                  setAddressMessage(null)
                  invalidatePreview()
                }}
                rows={2}
                maxLength={240}
                placeholder="Opsional, isi sendiri atau ambil dari titik peta"
                className="w-full resize-y rounded-lg border border-line bg-canvas px-3 py-2.5 text-sm text-ink placeholder:text-muted disabled:opacity-60"
              />
              <p className="mt-1 text-xs leading-relaxed text-muted">
                Alamat akan dicari dari titik peta saat pratinjau dibuat. Anda juga bisa mengisinya sendiri.
              </p>
              <button
                type="button"
                onClick={() => void handleLookupAddress()}
                disabled={busy || lat == null || lon == null || lookingUpAddress}
                className="mt-1 min-h-11 text-sm font-semibold text-brand-ink underline underline-offset-4 disabled:opacity-50"
              >
                {lookingUpAddress ? 'Memuat alamat…' : 'Isi alamat dari titik peta'}
              </button>
              {addressMessage && (
                <p className="text-xs leading-relaxed text-muted" role="status">
                  {addressMessage}
                </p>
              )}
            </div>
          </section>

          <section className="space-y-3 rounded-xl border border-line bg-surface p-4">
            <div className="flex items-center gap-2">
              <IconEdit size={19} className="text-brand-ink" />
              <h2 className="text-base font-semibold text-ink">Tanggal dan waktu</h2>
            </div>
            <label htmlFor="photo-taken-at" className="block text-sm font-medium text-ink">
              Waktu pengambilan foto
            </label>
            <input
              id="photo-taken-at"
              type="datetime-local"
              step="1"
              value={takenAt}
              disabled={busy}
              onChange={(event) => {
                setTakenAt(event.target.value)
                invalidatePreview()
              }}
              className="min-h-11 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink disabled:opacity-60"
            />
            <label className="flex min-h-11 items-center gap-3 text-sm text-ink">
              <input
                type="checkbox"
                checked={includeMap}
                disabled={busy}
                onChange={(event) => {
                  setIncludeMap(event.target.checked)
                  invalidatePreview()
                }}
                className="h-5 w-5 accent-amber-600"
              />
              Tampilkan kartu peta pada foto
            </label>
          </section>

          <div className="space-y-2 pb-3">
            {error && (
              <p className="rounded-lg bg-danger-soft px-3 py-2.5 text-sm leading-relaxed text-danger" role="alert">
                {error}
              </p>
            )}
            {message && (
              <p className="text-sm font-medium text-ok" role="status">
                {message}
              </p>
            )}
            <button
              type="button"
              onClick={() => void handlePreview()}
              disabled={busy || searching || lookingUpAddress || saving}
              className="min-h-12 w-full rounded-lg bg-brand px-4 py-3 text-sm font-bold text-ink transition hover:bg-brand-strong active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? 'Memproses foto…' : rendered ? 'Perbarui pratinjau' : 'Buat pratinjau'}
            </button>
            {rendered && (
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={busy || searching || lookingUpAddress || saving || saved}
                className="min-h-12 w-full rounded-lg border border-line bg-surface px-4 py-3 text-sm font-bold text-ink transition hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving ? 'Menyimpan…' : saved ? 'Tersimpan di galeri' : 'Simpan ke galeri'}
              </button>
            )}
          </div>
        </div>
      )}

      {!photo && error && (
        <p className="mt-3 rounded-lg bg-danger-soft px-3 py-2.5 text-sm leading-relaxed text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
