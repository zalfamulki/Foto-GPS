import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { TILE_PROVIDERS } from '../lib/tiles'

export interface MapCenter {
  lat: number
  lon: number
  zoom?: number
  label?: string
  /** Berubah setiap pencarian baru agar peta bergeser walau koordinatnya sama. */
  nonce?: number
}

interface Props {
  lat: number | null
  lon: number | null
  centerOn: MapCenter | null
  disabled?: boolean
  onSelect: (lat: number, lon: number) => void
}

type MapStatus = 'loading' | 'ready' | 'error'

/** Jumlah ubin gagal sebelum dianggap penyedia tidak dapat dipakai. */
const MAX_TILE_ERRORS = 3
const LOAD_TIMEOUT = 12000

export default function MapPicker({ lat, lon, centerOn, disabled = false, onSelect }: Props) {
  const elementRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const markerRef = useRef<L.CircleMarker | null>(null)
  const selectRef = useRef(onSelect)
  const disabledRef = useRef(disabled)
  const [providerIndex, setProviderIndex] = useState(0)
  const [status, setStatus] = useState<MapStatus>('loading')
  const [reloadKey, setReloadKey] = useState(0)

  selectRef.current = onSelect
  disabledRef.current = disabled

  const provider = TILE_PROVIDERS[providerIndex]

  useEffect(() => {
    const element = elementRef.current
    if (!element) return

    let map: L.Map | null = null
    let resizeObserver: ResizeObserver | null = null
    let resizeFrame = 0
    try {
      const start: L.LatLngExpression = lat != null && lon != null ? [lat, lon] : [-2.5, 118]
      const mapInstance = L.map(element, {
        center: start,
        zoom: lat != null && lon != null ? 16 : 4,
        scrollWheelZoom: false,
        keyboard: true,
        attributionControl: true,
      })
      map = mapInstance
      mapRef.current = mapInstance

      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(() => map?.invalidateSize({ pan: false }))
        resizeObserver.observe(element)
      }
      resizeFrame = window.requestAnimationFrame(() => map?.invalidateSize({ pan: false }))

      map.on('click', (event) => {
        if (disabledRef.current) return
        const point = L.latLng(
          Number(event.latlng.lat.toFixed(6)),
          Number(event.latlng.lng.toFixed(6)),
        )
        if (!markerRef.current) {
          markerRef.current = L.circleMarker(point, {
            radius: 9,
            color: '#24211b',
            weight: 3,
            fillColor: '#f5a524',
            fillOpacity: 1,
          }).addTo(mapInstance)
        }
        const label = document.createElement('span')
        label.textContent = `${point.lat.toFixed(6)}, ${point.lng.toFixed(6)}`
        markerRef.current
          .setLatLng(point)
          .bringToFront()
          .unbindPopup()
          .bindPopup(label, { autoClose: false, autoPan: false, closeButton: false })
          .openPopup()
        selectRef.current(point.lat, point.lng)
      })
    } catch {
      setStatus('error')
    }

    return () => {
      resizeObserver?.disconnect()
      window.cancelAnimationFrame(resizeFrame)
      map?.remove()
      mapRef.current = null
      markerRef.current = null
    }
    // Peta dibuat sekali; lapisan ubin diatur efek terpisah.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    const active = TILE_PROVIDERS[providerIndex]
    let errors = 0
    let loaded = 0
    let settled = false
    let cancelled = false
    setStatus('loading')

    const layer = L.tileLayer(active.template, {
      subdomains: active.subdomains ?? 'abc',
      maxZoom: active.maxZoom,
      attribution: active.attributionHtml,
      // Jangan biarkan Leaflet membuang ubin lama saat pengguna menggeser peta.
      keepBuffer: 3,
    }).addTo(map)

    const timeout = window.setTimeout(() => {
      if (settled || cancelled) return
      settled = true
      if (providerIndex < TILE_PROVIDERS.length - 1) {
        setProviderIndex(providerIndex + 1)
      } else {
        setStatus('error')
      }
    }, LOAD_TIMEOUT)

    layer.on('tileerror', () => {
      if (cancelled || settled) return
      errors += 1
      if (errors < MAX_TILE_ERRORS) return
      settled = true
      window.clearTimeout(timeout)
      if (providerIndex < TILE_PROVIDERS.length - 1) {
        setProviderIndex(providerIndex + 1)
      } else {
        setStatus('error')
      }
    })

    layer.on('tileload', () => {
      if (cancelled || settled) return
      loaded += 1
    })

    layer.on('load', () => {
      if (cancelled || settled) return
      settled = true
      window.clearTimeout(timeout)
      if (loaded > 0) {
        setStatus('ready')
      } else if (providerIndex < TILE_PROVIDERS.length - 1) {
        setProviderIndex(providerIndex + 1)
      } else {
        setStatus('error')
      }
    })

    return () => {
      cancelled = true
      window.clearTimeout(timeout)
      layer.off()
      map.removeLayer(layer)
    }
  }, [providerIndex, reloadKey])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const controls = [map.dragging, map.touchZoom, map.doubleClickZoom, map.keyboard]
    controls.forEach((control) => (disabled ? control.disable() : control.enable()))
    map.getContainer().style.pointerEvents = disabled ? 'none' : ''
  }, [disabled])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    if (lat == null || lon == null) {
      markerRef.current?.remove()
      markerRef.current = null
      return
    }

    const point: L.LatLngExpression = [lat, lon]
    if (markerRef.current) {
      const current = markerRef.current.getLatLng()
      const unchanged = current.lat === lat && current.lng === lon
      markerRef.current.setLatLng(point).bringToFront()
      if (!unchanged) markerRef.current.unbindPopup()
    } else {
      markerRef.current = L.circleMarker(point, {
        radius: 9,
        color: '#24211b',
        weight: 3,
        fillColor: '#f5a524',
        fillOpacity: 1,
      }).addTo(map)
    }
  }, [lat, lon])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !centerOn) return
    map.invalidateSize({ pan: false })
    map.setView([centerOn.lat, centerOn.lon], centerOn.zoom ?? 17, { animate: true })
    if (centerOn.label && markerRef.current) {
      const label = document.createElement('span')
      label.textContent = centerOn.label
      markerRef.current.bindPopup(label, {
        autoClose: false,
        autoPan: false,
        closeButton: false,
      }).openPopup()
    }
  }, [centerOn])

  const reload = () => {
    if (disabled) return
    setStatus('loading')
    setReloadKey((key) => key + 1)
  }

  const chooseProvider = (index: number) => {
    if (disabled || index === providerIndex) return
    setProviderIndex(index)
  }

  return (
    <div>
      <div
        ref={elementRef}
        role="application"
        aria-label="Peta OpenStreetMap. Ketuk peta untuk memilih titik lokasi."
        aria-disabled={disabled}
        tabIndex={0}
        style={{ height: '14rem', backgroundColor: '#e7e2d8' }}
        className={`w-full overflow-hidden rounded-lg border border-line focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand${disabled ? ' opacity-60' : ''}`}
      />

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-muted">Peta:</span>
        {TILE_PROVIDERS.map((item, index) => (
          <button
            key={item.id}
            type="button"
            onClick={() => chooseProvider(index)}
            disabled={disabled}
            aria-pressed={index === providerIndex}
            className={`min-h-11 rounded-lg border px-3 text-xs font-semibold transition disabled:opacity-50 ${
              index === providerIndex
                ? 'border-brand-ink bg-brand-soft text-brand-ink'
                : 'border-line text-muted hover:bg-raised'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <p className="mt-1 min-h-5 text-xs leading-relaxed text-muted" role="status" aria-live="polite">
        {status === 'loading' && `Memuat peta ${provider.label}…`}
        {status === 'ready' && 'Ketuk peta untuk memilih titik lokasi.'}
        {status === 'error' && (
          <span>
            Peta {provider.label} gagal dimuat. Pilih penyedia lain di atas, muat ulang, atau masukkan
            koordinat secara manual.
          </span>
        )}
      </p>
      {status === 'error' && (
        <button
          type="button"
          onClick={reload}
          disabled={disabled}
          className="mt-1 min-h-11 rounded-lg border border-line px-3 text-sm font-semibold text-ink transition hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50"
        >
          Muat ulang peta
        </button>
      )}
    </div>
  )
}
