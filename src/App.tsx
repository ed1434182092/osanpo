import { useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import './App.css'

type Coordinate = [number, number]

type RoutePlan = {
  id: number
  name: string
  color: string
  distance: number
  duration: number
  coordinates: Coordinate[]
  waypoints: Coordinate[]
}

type Unit = 'km' | 'steps'

const ROUTE_COLORS = ['#1f8f74', '#d35b31', '#3867c8']
const ROUTE_NAMES = ['川沿い気分', '路地めぐり', '公園さがし']
const STEPS_PER_KM = 1400
const ROUTE_DISTANCE_TOLERANCE_METERS = 500

function App() {
  const [unit, setUnit] = useState<Unit>('km')
  const [value, setValue] = useState('3')
  const [position, setPosition] = useState<Coordinate | null>(null)
  const [positionAccuracy, setPositionAccuracy] = useState<number | null>(null)
  const [latitudeInput, setLatitudeInput] = useState('')
  const [longitudeInput, setLongitudeInput] = useState('')
  const [routes, setRoutes] = useState<RoutePlan[]>([])
  const [selectedRouteId, setSelectedRouteId] = useState<number | null>(null)
  const [status, setStatus] = useState('現在地を取得して、歩きたい距離を入力してください。')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState('')

  const targetKm = useMemo(() => {
    const parsed = Number(value)
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return 0
    }
    return unit === 'km' ? parsed : parsed / STEPS_PER_KM
  }, [unit, value])

  const selectedRoute = routes.find((route) => route.id === selectedRouteId) ?? routes[0]

  const locate = () => {
    setError('')
    if (!navigator.geolocation) {
      setError('このブラウザでは現在地を取得できません。')
      return
    }

    setStatus('現在地を取得しています...')
    navigator.geolocation.getCurrentPosition(
      (result) => {
        const nextPosition: Coordinate = [result.coords.longitude, result.coords.latitude]
        setPosition(nextPosition)
        setPositionAccuracy(result.coords.accuracy)
        setLatitudeInput(result.coords.latitude.toFixed(6))
        setLongitudeInput(result.coords.longitude.toFixed(6))
        setRoutes([])
        setSelectedRouteId(null)
        setStatus('現在地を取得しました。地図のピンがずれていたら数値を直せます。')
      },
      () => {
        setError('現在地を取得できませんでした。ブラウザの位置情報許可を確認してください。')
        setStatus('位置情報の許可が必要です。')
      },
      { enableHighAccuracy: true, timeout: 10000 },
    )
  }

  const applyManualPosition = () => {
    const lat = Number(latitudeInput)
    const lng = Number(longitudeInput)

    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -85 || lat > 85 || lng < -180 || lng > 180) {
      setError('緯度は -85 から 85、経度は -180 から 180 の範囲で入力してください。')
      return
    }

    setError('')
    setPosition([lng, lat])
    setPositionAccuracy(null)
    setRoutes([])
    setSelectedRouteId(null)
    setStatus('手入力した位置を出発地点にしました。')
  }

  const createRoutes = async () => {
    setError('')

    if (!position) {
      locate()
      return
    }

    if (targetKm < 0.5 || targetKm > 20) {
      setError('0.5kmから20kmまでの範囲で入力してください。')
      return
    }

    setIsLoading(true)
    setStatus('散歩ルートを探しています...')

    try {
      const generated = await generateRoutePlans(position, targetKm)
      setRoutes(generated)
      setSelectedRouteId(generated[0]?.id ?? null)
      setStatus(`${formatDistance(targetKm * 1000)}前後のルートを3つ作りました。`)
    } catch (routeError) {
      setError(
        routeError instanceof Error
          ? routeError.message
          : 'ルートを作成できませんでした。少し距離を変えて再試行してください。',
      )
      setStatus('ルート作成に失敗しました。')
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <main className="app-shell">
      <section className="planner-panel" aria-labelledby="app-title">
        <div className="title-block">
          <p className="eyebrow">Osanpo Planner</p>
          <h1 id="app-title">今日の散歩ルートを3案つくる</h1>
        </div>

        <div className="controls">
          <div className="field-group">
            <label htmlFor="target">歩きたい量</label>
            <div className="amount-row">
              <input
                id="target"
                inputMode="decimal"
                min="0.5"
                max="20"
                step={unit === 'km' ? '0.5' : '500'}
                value={value}
                onChange={(event) => setValue(event.target.value)}
              />
              <div className="segmented" aria-label="入力単位">
                <button type="button" className={unit === 'km' ? 'active' : ''} onClick={() => setUnit('km')}>
                  km
                </button>
                <button
                  type="button"
                  className={unit === 'steps' ? 'active' : ''}
                  onClick={() => setUnit('steps')}
                >
                  歩数
                </button>
              </div>
            </div>
            <p className="hint">
              {unit === 'steps'
                ? `約 ${targetKm ? targetKm.toFixed(1) : '-'} kmとして計算します`
                : `約 ${Math.round(targetKm * STEPS_PER_KM).toLocaleString()} 歩`}
            </p>
          </div>

          <div className="action-row">
            <button type="button" className="secondary" onClick={locate}>
              現在地
            </button>
            <button type="button" className="primary" onClick={createRoutes} disabled={isLoading}>
              {isLoading ? '作成中...' : '3つ提案'}
            </button>
          </div>
        </div>

        <p className={error ? 'status error' : 'status'}>{error || status}</p>

        <div className="location-editor" aria-label="現在地の確認と補正">
          <div className="location-summary">
            <strong>出発地点</strong>
            <span>
              {position
                ? `緯度 ${position[1].toFixed(6)} / 経度 ${position[0].toFixed(6)}`
                : '未取得'}
            </span>
            {positionAccuracy !== null && <small>推定精度: 約{Math.round(positionAccuracy)}m</small>}
          </div>
          <div className="coordinate-grid">
            <label>
              緯度
              <input
                inputMode="decimal"
                value={latitudeInput}
                placeholder="35.681236"
                onChange={(event) => setLatitudeInput(event.target.value)}
              />
            </label>
            <label>
              経度
              <input
                inputMode="decimal"
                value={longitudeInput}
                placeholder="139.767125"
                onChange={(event) => setLongitudeInput(event.target.value)}
              />
            </label>
          </div>
          <button type="button" className="secondary wide" onClick={applyManualPosition}>
            この位置を使う
          </button>
        </div>

        <div className="route-list" aria-label="提案ルート">
          {routes.length === 0 ? (
            <EmptyRoutes />
          ) : (
            routes.map((route) => (
              <button
                type="button"
                key={route.id}
                className={route.id === selectedRoute?.id ? 'route-card active' : 'route-card'}
                onClick={() => setSelectedRouteId(route.id)}
              >
                <span className="route-color" style={{ backgroundColor: route.color }} />
                <span>
                  <strong>{route.name}</strong>
                  <small>
                    {formatDistance(route.distance)} / 約{Math.round(route.duration / 60)}分 / 約
                    {Math.round((route.distance / 1000) * STEPS_PER_KM).toLocaleString()}歩
                  </small>
                </span>
              </button>
            ))
          )}
        </div>
      </section>

      <section className="map-panel" aria-label="散歩ルート地図">
        {position ? (
          <RouteMap position={position} route={selectedRoute} />
        ) : (
          <div className="map-empty">
            <div className="map-grid" />
            <p>現在地を取得すると地図に表示されます</p>
          </div>
        )}
      </section>
    </main>
  )
}

function EmptyRoutes() {
  return (
    <div className="empty-routes">
      <span>1</span>
      <span>2</span>
      <span>3</span>
    </div>
  )
}

function RouteMap({ position, route }: { position: Coordinate; route?: RoutePlan }) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const markerRef = useRef<L.CircleMarker | null>(null)
  const routeLineRef = useRef<L.Polyline | null>(null)
  const waypointLayerRef = useRef<L.LayerGroup | null>(null)

  useEffect(() => {
    if (!containerRef.current || mapRef.current) {
      return
    }

    const map = L.map(containerRef.current, {
      center: toLatLng(position),
      zoom: 16,
      scrollWheelZoom: true,
      zoomControl: true,
    })

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> / <a href="https://project-osrm.org/">OSRM</a>',
      maxZoom: 19,
    }).addTo(map)

    mapRef.current = map
    waypointLayerRef.current = L.layerGroup().addTo(map)

    return () => {
      map.remove()
      mapRef.current = null
      markerRef.current = null
      routeLineRef.current = null
      waypointLayerRef.current = null
    }
  }, [position])

  useEffect(() => {
    const map = mapRef.current
    if (!map) {
      return
    }

    const latLng = toLatLng(position)
    if (!markerRef.current) {
      markerRef.current = L.circleMarker(latLng, {
        radius: 8,
        color: '#101915',
        fillColor: '#ffffff',
        fillOpacity: 1,
        weight: 4,
      }).addTo(map)
    } else {
      markerRef.current.setLatLng(latLng)
    }

    if (!route) {
      map.setView(latLng, Math.max(map.getZoom(), 16), { animate: false })
    }
  }, [position, route])

  useEffect(() => {
    const map = mapRef.current
    const waypointLayer = waypointLayerRef.current
    if (!map || !waypointLayer) {
      return
    }

    routeLineRef.current?.remove()
    routeLineRef.current = null
    waypointLayer.clearLayers()

    if (!route) {
      return
    }

    const routeLatLngs = route.coordinates.map(toLatLng)
    routeLineRef.current = L.polyline(routeLatLngs, {
      color: route.color,
      opacity: 0.95,
      weight: 7,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(map)

    route.waypoints.forEach((waypoint) => {
      L.circleMarker(toLatLng(waypoint), {
        radius: 5,
        color: '#58645e',
        fillColor: '#ffffff',
        fillOpacity: 1,
        weight: 3,
      }).addTo(waypointLayer)
    })

    const bounds = routeLineRef.current.getBounds().pad(0.18)
    map.fitBounds(bounds, { animate: false })
  }, [route])

  return (
    <div className="map leaflet-map">
      <div ref={containerRef} className="leaflet-container-host" />
    </div>
  )
}

async function generateRoutePlans(start: Coordinate, targetKm: number) {
  const plans: RoutePlan[] = []
  const attempts = Array.from({ length: 36 }, (_, index) => index)
  const targetMeters = targetKm * 1000

  for (const attempt of attempts) {
    if (plans.length === 3) {
      break
    }

    const candidate = await findRouteNearTarget(start, targetMeters, attempt)
    if (!candidate) {
      continue
    }

    plans.push({
      id: attempt,
      name: ROUTE_NAMES[plans.length],
      color: ROUTE_COLORS[plans.length],
      distance: candidate.route.distance,
      duration: candidate.route.duration,
      coordinates: candidate.route.coordinates,
      waypoints: candidate.waypoints,
    })
  }

  if (plans.length < 3) {
    throw new Error(
      `${formatDistance(targetMeters)}の±0.5km以内で3つのルートを見つけられませんでした。距離を少し変えるか、もう一度試してください。`,
    )
  }

  return plans
}

async function findRouteNearTarget(start: Coordinate, targetMeters: number, seed: number) {
  const pattern = createLoopPattern(seed)
  let radius = Math.max(180, targetMeters / 3.8)
  let best:
    | {
        route: Awaited<ReturnType<typeof fetchRoute>>
        waypoints: Coordinate[]
      }
    | null = null

  for (let retry = 0; retry < 4; retry += 1) {
    const waypoints = buildLoopWaypoints(start, radius, pattern)
    let route: Awaited<ReturnType<typeof fetchRoute>>
    try {
      route = await fetchRoute([start, ...waypoints, start])
    } catch {
      return null
    }
    const distanceGap = Math.abs(route.distance - targetMeters)

    if (!best || distanceGap < Math.abs(best.route.distance - targetMeters)) {
      best = { route, waypoints }
    }

    if (distanceGap <= ROUTE_DISTANCE_TOLERANCE_METERS) {
      return best
    }

    radius = clamp(radius * (targetMeters / Math.max(route.distance, 1)), 120, targetMeters)
  }

  if (best && Math.abs(best.route.distance - targetMeters) <= ROUTE_DISTANCE_TOLERANCE_METERS) {
    return best
  }

  return null
}

function createLoopPattern(seed: number) {
  return {
    baseBearing: pseudoRandom(seed, 1) * 360,
    skew: 0.78 + pseudoRandom(seed, 2) * 0.38,
    secondScale: 0.86 + pseudoRandom(seed, 3) * 0.34,
    secondAngle: 108 + pseudoRandom(seed, 4) * 58,
  }
}

function buildLoopWaypoints(
  start: Coordinate,
  radius: number,
  pattern: { baseBearing: number; skew: number; secondScale: number; secondAngle: number },
) {
  return [
    destinationPoint(start, radius * pattern.skew, pattern.baseBearing),
    destinationPoint(start, radius * pattern.secondScale, pattern.baseBearing + pattern.secondAngle),
  ]
}

async function fetchRoute(points: Coordinate[]) {
  const coordinates = points.map(([lng, lat]) => `${lng},${lat}`).join(';')
  const url = `https://router.project-osrm.org/route/v1/foot/${coordinates}?overview=full&geometries=geojson&steps=false`
  const response = await fetch(url)

  if (!response.ok) {
    throw new Error('無料ルートAPIに接続できませんでした。時間をおいて再試行してください。')
  }

  const data = await response.json()
  const route = data.routes?.[0]

  if (!route) {
    throw new Error('現在地周辺で徒歩ルートが見つかりませんでした。')
  }

  return {
    distance: route.distance as number,
    duration: route.duration as number,
    coordinates: route.geometry.coordinates as Coordinate[],
  }
}

function destinationPoint([lng, lat]: Coordinate, distanceMeters: number, bearingDegrees: number): Coordinate {
  const radius = 6371000
  const bearing = toRadians(bearingDegrees)
  const lat1 = toRadians(lat)
  const lng1 = toRadians(lng)
  const angularDistance = distanceMeters / radius

  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(angularDistance) +
      Math.cos(lat1) * Math.sin(angularDistance) * Math.cos(bearing),
  )
  const lng2 =
    lng1 +
    Math.atan2(
      Math.sin(bearing) * Math.sin(angularDistance) * Math.cos(lat1),
      Math.cos(angularDistance) - Math.sin(lat1) * Math.sin(lat2),
    )

  return [toDegrees(lng2), toDegrees(lat2)]
}

function toLatLng([lng, lat]: Coordinate): L.LatLngExpression {
  return [lat, lng]
}

function formatDistance(meters: number) {
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)}km` : `${Math.round(meters)}m`
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max)
}

function pseudoRandom(seed: number, salt: number) {
  const value = Math.sin(seed * 999 + salt * 7919) * 10000
  return value - Math.floor(value)
}

function toRadians(degrees: number) {
  return (degrees * Math.PI) / 180
}

function toDegrees(radians: number) {
  return (radians * 180) / Math.PI
}

export default App
