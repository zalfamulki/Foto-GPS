import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

interface Props {
  lat: number | null
  lon: number | null
  centerOn: { lat: number; lon: number } | null
  disabled?: boolean
  onSelect: (lat: number, lon: number) => void
}

type MapStatus = 'loading' | 'ready' | 'error'

export default function MapPicker({ lat, lon, centerOn, disabled = false, onSelect }: Props) {
  const elementRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const tileLayerRef = useRef<L.TileLayer | null>(null)
  const markerRef = useRef<L.CircleMarker | null>(null)
  const selectRef = useRef(onSelect)
  const disabledRef = useRef(disabled)
  const tileErrorsRef = useRef(0)
  const timeoutRef = useRef<number | null>(null)
  const [status, setStatus] = useState<MapStatus>('loading')

  selectRef.current = onSelect
  disabledRef.current = disabled

  useEffect(() => {
    const element = elementRef.current
    if (!element) return

    let map: L.Map | null = null
    let resizeObserver: ResizeObserver | null = null
    let resizeFrame = 0
    try {
      const start: L.LatLngExpression =
        lat != null && lon != null ? [lat, lon] : [-2.5, 118]
      map = L.map(element, {
        center: start,
        zoom: lat != null && lon != null ? 15 : 4,
        scrollWheelZoom: false,
        keyboard: true,
        attributionControl: true,
      })
      mapRef.current = map

      const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>',
      }).addTo(map)
      tileLayerRef.current = tiles
      tiles.on('tileerror', () => {
        tileErrorsRef.current += 1
        setStatus('error')
      })
      tiles.on('load', () => {
        window.clearTimeout(timeoutRef.current ?? undefined)
        setStatus(tileErrorsRef.current === 0 ? 'ready' : 'error')
        tileErrorsRef.current = 0
      })
      timeoutRef.current = window.setTimeout(() => {
        setStatus((current) => (current === 'loading' ? 'error' : current))
      }, 15000)
      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(() => map?.invalidateSize({ pan: false }))
        resizeObserver.observe(element)
      }
      resizeFrame = window.requestAnimationFrame(() => map?.invalidateSize({ pan: false }))

      map.on('click', (event) => {
        if (disabledRef.current) return
        const point = event.latlng
        markerRef.current?.setLatLng(point)
        selectRef.current(point.lat, point.lng)
      })
    } catch {
      setStatus('error')
    }

    return () => {
      window.clearTimeout(timeoutRef.current ?? undefined)
      resizeObserver?.disconnect()
      window.cancelAnimationFrame(resizeFrame)
      map?.remove()
      mapRef.current = null
      tileLayerRef.current = null
      markerRef.current = null
    }
  }, [])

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
      markerRef.current.setLatLng(point)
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
    if (centerOn) {
      mapRef.current?.setView([centerOn.lat, centerOn.lon], 15)
    }
  }, [centerOn])

  const retryTiles = () => {
    if (disabled) return
    tileErrorsRef.current = 0
    setStatus('loading')
    window.clearTimeout(timeoutRef.current ?? undefined)
    timeoutRef.current = window.setTimeout(() => {
      setStatus((current) => (current === 'loading' ? 'error' : current))
    }, 15000)
    mapRef.current?.invalidateSize({ pan: false })
    tileLayerRef.current?.redraw()
  }

  return (
    <div>
      <div
        ref={elementRef}
        role="application"
        aria-label="Peta OpenStreetMap. Ketuk peta untuk memilih titik lokasi."
        aria-disabled={disabled}
        tabIndex={0}
        className={`h-56 w-full rounded-lg border border-line bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand${disabled ? ' opacity-60' : ''}`}
      />
      <p className="mt-2 min-h-5 text-xs text-muted" role="status" aria-live="polite">
        {status === 'loading' && 'Memuat ubin peta OpenStreetMap…'}
        {status === 'ready' && 'Ketuk peta untuk memilih titik lokasi.'}
        {status === 'error' && (
          <span>
            Sebagian ubin peta gagal dimuat. Coba muat ulang atau masukkan koordinat secara manual.
          </span>
        )}
      </p>
      {status === 'error' && (
        <button
          type="button"
          onClick={retryTiles}
          disabled={disabled}
          className="mt-1 min-h-11 rounded-lg border border-line px-3 text-sm font-semibold text-ink transition hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50"
        >
          Muat ulang peta
        </button>
      )}
    </div>
  )
}
