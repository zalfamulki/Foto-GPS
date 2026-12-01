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
  const markerRef = useRef<L.CircleMarker | null>(null)
  const selectRef = useRef(onSelect)
  const disabledRef = useRef(disabled)
  const [status, setStatus] = useState<MapStatus>('loading')

  selectRef.current = onSelect
  disabledRef.current = disabled

  useEffect(() => {
    const element = elementRef.current
    if (!element) return

    let map: L.Map | null = null
    let tileErrors = 0
    let timeout = 0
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
      tiles.on('tileerror', () => {
        tileErrors += 1
        setStatus('error')
      })
      tiles.once('load', () => {
        if (tileErrors === 0) setStatus('ready')
      })
      timeout = window.setTimeout(() => {
        setStatus((current) => (current === 'loading' ? 'error' : current))
      }, 15000)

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
      window.clearTimeout(timeout)
      map?.remove()
      mapRef.current = null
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
        {status === 'error' &&
          'Sebagian ubin peta gagal dimuat. Coba pilih titik atau masukkan koordinat secara manual.'}
      </p>
    </div>
  )
}
