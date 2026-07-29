// Marker clustering.
//
// A community map in a dense city puts twenty reports on the same junction.
// Drawn individually they stack into one unreadable blob that hides how many
// there are, and every one of them is a tap target the size of a full pin.
// Collapsing them into a single counted marker is what makes the map legible.
//
// Deliberately geographic rather than pixel-based: MapView renders through two
// different engines and does not expose a zoom level, so clustering on screen
// distance would need engine-specific plumbing in both. A fixed ground radius
// gives the same answer on either engine and can be reasoned about without a
// map — this module is pure.

export type Clusterable = {
  latitude: number
  longitude: number
}

export type Cluster<T> = {
  id: string
  // Centroid of the members, which is where the marker is drawn.
  lat: number
  lng: number
  items: T[]
}

// Roughly a city block. Tight enough that two genuinely different streets stay
// apart, wide enough to collapse the pile that forms on one junction.
export const DEFAULT_CLUSTER_RADIUS_METERS = 120

const METERS_PER_DEGREE_LAT = 111320

// Squared ground distance, in metres². Squared to keep the hot loop free of a
// square root, and equirectangular because it is only ever compared against a
// threshold measured in hundreds of metres.
function squaredMeters(
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number,
  lngScale: number,
): number {
  const dLat = (bLat - aLat) * METERS_PER_DEGREE_LAT
  const dLng = (bLng - aLng) * lngScale
  return dLat * dLat + dLng * dLng
}

/**
 * Groups points that fall within `radiusMeters` of each other.
 *
 * Greedy single pass: each point joins the first cluster whose running
 * centroid it is close enough to, otherwise it starts one. That is not the
 * globally optimal partition — no linear algorithm is — but it is stable,
 * order-independent enough for a map, and O(n·k) where k is the number of
 * clusters, which for a few hundred reports is a few thousand comparisons.
 *
 * `keyOf` makes the cluster id derive from the members rather than from an
 * index, so a cluster keeps its identity across re-renders and the map does
 * not tear its markers down every time the list is refiltered.
 */
export function clusterPoints<T>(
  items: T[],
  locate: (item: T) => Clusterable | null,
  keyOf: (item: T) => string,
  radiusMeters: number = DEFAULT_CLUSTER_RADIUS_METERS,
): Cluster<T>[] {
  const clusters: {
    lat: number
    lng: number
    items: T[]
    keys: string[]
  }[] = []

  const threshold = radiusMeters * radiusMeters

  for (const item of items) {
    const point = locate(item)
    if (
      !point ||
      !Number.isFinite(point.latitude) ||
      !Number.isFinite(point.longitude)
    ) {
      continue
    }

    // Longitude degrees shrink towards the poles. Computed per point rather
    // than once, so a map spanning a wide latitude range stays correct.
    const lngScale =
      METERS_PER_DEGREE_LAT * Math.cos((point.latitude * Math.PI) / 180)

    let joined = false

    for (const cluster of clusters) {
      const distance = squaredMeters(
        cluster.lat,
        cluster.lng,
        point.latitude,
        point.longitude,
        lngScale,
      )

      if (distance > threshold) continue

      // Running centroid, so a cluster's marker sits among its members rather
      // than on whichever one happened to arrive first.
      const n = cluster.items.length
      cluster.lat = (cluster.lat * n + point.latitude) / (n + 1)
      cluster.lng = (cluster.lng * n + point.longitude) / (n + 1)
      cluster.items.push(item)
      cluster.keys.push(keyOf(item))

      joined = true
      break
    }

    if (!joined) {
      clusters.push({
        lat: point.latitude,
        lng: point.longitude,
        items: [item],
        keys: [keyOf(item)],
      })
    }
  }

  return clusters.map((cluster) => ({
    // Sorted, so the id does not change when the same members arrive in a
    // different order from a refetch.
    id: [...cluster.keys].sort().join("|"),
    lat: cluster.lat,
    lng: cluster.lng,
    items: cluster.items,
  }))
}
