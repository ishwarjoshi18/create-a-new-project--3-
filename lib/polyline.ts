// Google encoded-polyline decoder.
//
// The backend stores the Directions API polyline on the journey document as an
// encoded string (Journey.polyline / alternativeRoutes[].polyline). Drawing it
// on a map needs the coordinate pairs back, and the algorithm is small enough
// that pulling in a dependency for it is not worth it.
//
// Reference: developers.google.com/maps/documentation/utilities/polylinealgorithm

export type LatLng = { lat: number; lng: number }

export function decodePolyline(encoded: string): LatLng[] {
  if (!encoded) return []

  const points: LatLng[] = []
  let index = 0
  let lat = 0
  let lng = 0

  while (index < encoded.length) {
    let result = 0
    let shift = 0
    let byte: number

    // Latitude delta
    do {
      byte = encoded.charCodeAt(index++) - 63
      result |= (byte & 0x1f) << shift
      shift += 5
    } while (byte >= 0x20)

    lat += result & 1 ? ~(result >> 1) : result >> 1

    result = 0
    shift = 0

    // Longitude delta
    do {
      byte = encoded.charCodeAt(index++) - 63
      result |= (byte & 0x1f) << shift
      shift += 5
    } while (byte >= 0x20)

    lng += result & 1 ? ~(result >> 1) : result >> 1

    points.push({ lat: lat / 1e5, lng: lng / 1e5 })
  }

  return points
}

// Bounding box for a set of points, used to fit the map to a route.
export function boundsOf(points: LatLng[]) {
  if (!points.length) return null

  let north = points[0].lat
  let south = points[0].lat
  let east = points[0].lng
  let west = points[0].lng

  for (const p of points) {
    if (p.lat > north) north = p.lat
    if (p.lat < south) south = p.lat
    if (p.lng > east) east = p.lng
    if (p.lng < west) west = p.lng
  }

  return { north, south, east, west }
}
