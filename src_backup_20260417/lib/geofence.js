const POLYGON = [
  [31.24541612333408, 34.81160679217086],
  [31.25004198659828, 34.81162106731625],
  [31.25043621870994, 34.81236624427061],
  [31.25185517355541, 34.81381722099548],
  [31.25257127179985, 34.81477120353881],
  [31.25194818071584, 34.81572226393712],
  [31.25132272212079, 34.81649385446798],
  [31.25057803657845, 34.81755309191806],
  [31.24983268485046, 34.81842646630489],
  [31.24896633842475, 34.81751622289491],
  [31.24839711819011, 34.81630553111381],
  [31.24760653016379, 34.81515004932206],
  [31.24673764449298, 34.81428863777597],
  [31.24679588402694, 34.81090517591247],
  [31.24764316097394, 34.81090690004578],
  [31.24787871891807, 34.81099873487966],
  [31.24596929775333, 34.81319681537346],
  [31.24541612333408, 34.81160679217086]
]

const TOLERANCE_METERS = 50

function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371000
  const p1 = lat1 * Math.PI / 180
  const p2 = lat2 * Math.PI / 180
  const dp = (lat2 - lat1) * Math.PI / 180
  const dl = (lng2 - lng1) * Math.PI / 180
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

function pointInPolygon(lat, lng) {
  let inside = false
  const n = POLYGON.length
  let j = n - 1
  for (let i = 0; i < n; i++) {
    const [lati, lngi] = POLYGON[i]
    const [latj, lngj] = POLYGON[j]
    if ((lati > lat) !== (latj > lat) && lng < ((lngj - lngi) * (lat - lati)) / (latj - lati) + lngi) {
      inside = !inside
    }
    j = i
  }
  return inside
}

function distToSegment(lat, lng, lat1, lng1, lat2, lng2) {
  const dx = lat2 - lat1
  const dy = lng2 - lng1
  const lenSq = dx * dx + dy * dy
  let t = lenSq > 0 ? ((lat - lat1) * dx + (lng - lng1) * dy) / lenSq : 0
  t = Math.max(0, Math.min(1, t))
  return haversine(lat, lng, lat1 + t * dx, lng1 + t * dy)
}

function minDistToPolygon(lat, lng) {
  let min = Infinity
  const n = POLYGON.length
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    const d = distToSegment(lat, lng, POLYGON[i][0], POLYGON[i][1], POLYGON[j][0], POLYGON[j][1])
    if (d < min) min = d
  }
  return min
}

export function checkGeofence(lat, lng) {
  if (pointInPolygon(lat, lng)) return 'IN ZONE'
  return minDistToPolygon(lat, lng) <= TOLERANCE_METERS ? 'IN ZONE' : 'OUT OF ZONE'
}
