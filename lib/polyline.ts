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
