import * as turf from '@turf/turf';
import {
  BighaPreset,
  CapturedPoint,
  GpsLocation,
  PolygonDisplayMode,
  SurveyMetrics,
  SegmentDetail,
} from '@/types/survey';

// Exact SI & Indian Cadastral Conversion Constants
export const SQM_PER_HECTARE = 10000;
export const SQM_PER_ARE = 100;
export const SQM_PER_ACRE = 4046.8564224; // Exact international acre (43,560 sq ft)
export const SQM_PER_SQFOOT = 0.09290304; // Exact (0.3048^2)
export const SQM_PER_GUNTHA = SQM_PER_ACRE / 40; // 101.17141056 m² (1/40 Acre)

export const BIGHA_PRESETS: Record<
  BighaPreset,
  { label: string; sqMeters: number; region: string }
> = {
  standard_pucca: {
    label: 'Pucca Bigha (2,529.29 m²)',
    sqMeters: 2529.285264, // 5/8 Acre (UP / Rajasthan / Bihar / Vidarbha)
    region: 'UP / Rajasthan / Bihar / Standard',
  },
  wb_assam: {
    label: 'Bigha (1,337.80 m²)',
    sqMeters: 1337.803776, // 20 Katha = 14,400 sq ft
    region: 'West Bengal / Assam / Tripura',
  },
  gujarat: {
    label: 'Bigha (1,618.74 m²)',
    sqMeters: 1618.742569, // 2/5 Acre = 16 Guntha
    region: 'Gujarat (Standard)',
  },
  himachal: {
    label: 'Bigha (809.37 m²)',
    sqMeters: 809.371284, // 1/5 Acre
    region: 'Himachal / Uttarakhand',
  },
};

/**
 * Computes UTM Zone string (e.g., "44N") from longitude and latitude
 */
export function getUtmZone(lat: number, lng: number): string {
  const zoneNumber = Math.floor((lng + 180) / 6) + 1;
  const hemisphere = lat >= 0 ? 'N' : 'S';
  return `${zoneNumber}${hemisphere}`;
}

/**
 * Formats area in standard Indian RoR / 7-12 format: "X Ha Y Are Z.ZZ m²"
 */
export function formatHectareAreSqm(areaSqMeters: number): string {
  const hectares = Math.floor(areaSqMeters / SQM_PER_HECTARE);
  const remAfterHa = areaSqMeters - hectares * SQM_PER_HECTARE;
  const ares = Math.floor(remAfterHa / SQM_PER_ARE);
  const sqm = remAfterHa - ares * SQM_PER_ARE;
  return `${hectares} Ha ${ares} Are ${sqm.toFixed(1)} m²`;
}

/**
 * Generates a deterministic 14-character Geo-ULPIN (Bhu-Aadhaar) preview
 * directly derived from parcel centroid latitude & longitude per DILRMP concept.
 * Format: 2-digit grid prefix + 6-digit lat encoding + 6-digit lng encoding = 14 digits.
 */
export function generateGeoUlpin(lat: number, lng: number): string {
  const normLat = Math.max(0, Math.min(180, lat + 90));
  const normLng = Math.max(0, Math.min(360, lng + 180));
  const latCode = Math.floor(normLat * 10000)
    .toString()
    .padStart(7, '0')
    .slice(0, 6);
  const lngCode = Math.floor(normLng * 10000)
    .toString()
    .padStart(7, '0')
    .slice(0, 6);
  // 2-digit prefix "27" (India / Maharashtra centroid marker) or checksum prefix
  const body = `27${latCode}${lngCode}`;
  return body.slice(0, 14);
}

export function validateUlpin(ulpin: string): boolean {
  return /^[A-Za-z0-9]{14}$/.test(ulpin.trim());
}

/**
 * Steps a WGS84 coordinate by exact meters North and East using WGS84 ellipsoid
 * meridional (M) and prime-vertical (N) radii of curvature so emulator walking
 * is dimensionally accurate at any latitude.
 */
export function stepByMeters(
  lat: number,
  lng: number,
  northMeters: number,
  eastMeters: number
): { lat: number; lng: number } {
  const a = 6378137.0; // WGS84 semi-major axis (meters)
  const e2 = 0.006694379990141316; // WGS84 first eccentricity squared
  const latRad = (lat * Math.PI) / 180;
  const sinLat = Math.sin(latRad);
  const denom = 1 - e2 * sinLat * sinLat;

  const M = (a * (1 - e2)) / Math.pow(denom, 1.5);
  const N = a / Math.sqrt(denom);

  const dLatRad = northMeters / M;
  const dLngRad = eastMeters / (N * Math.max(0.1, Math.cos(latRad)));

  const newLat = Math.max(-89.999, Math.min(89.999, lat + (dLatRad * 180) / Math.PI));
  let newLng = lng + (dLngRad * 180) / Math.PI;
  if (newLng > 180) newLng -= 360;
  if (newLng < -180) newLng += 360;

  return {
    lat: Number(newLat.toFixed(7)),
    lng: Number(newLng.toFixed(7)),
  };
}

/**
 * Detects potential outlier points (accidental taps or GPS position spikes)
 * based on IQR (Interquartile Range) of distance from the median centroid.
 */
export function detectOutlierPoints(points: CapturedPoint[]): string[] {
  const activePoints = points.filter((p) => !p.isExcluded);
  if (activePoints.length < 4) return [];

  try {
    const lats = [...activePoints].map((p) => p.lat).sort((a, b) => a - b);
    const lngs = [...activePoints].map((p) => p.lng).sort((a, b) => a - b);
    const medianLat = lats[Math.floor(lats.length / 2)];
    const medianLng = lngs[Math.floor(lngs.length / 2)];
    const center = turf.point([medianLng, medianLat]);

    const distances = activePoints.map((p) => {
      const dist = turf.distance(center, turf.point([p.lng, p.lat]), { units: 'meters' });
      return { id: p.id, dist };
    });

    const sortedDists = [...distances].map((d) => d.dist).sort((a, b) => a - b);
    const q1 = sortedDists[Math.floor(sortedDists.length * 0.25)];
    const q3 = sortedDists[Math.floor(sortedDists.length * 0.75)];
    const iqr = q3 - q1;
    const upperBound = q3 + 2.5 * Math.max(iqr, 3);

    const outliers: string[] = [];
    distances.forEach((item) => {
      if (item.dist > upperBound && item.dist > 15) {
        outliers.push(item.id);
      }
    });

    return outliers;
  } catch (err) {
    console.warn('Outlier detection warning:', err);
    return [];
  }
}

/**
 * Re-orders irregular points radially around their geometric centroid
 * to fix self-intersecting criss-crossing lines (best for roughly convex/star plots).
 */
export function autoUncrossPoints(points: CapturedPoint[]): CapturedPoint[] {
  if (points.length < 3) return [...points];

  try {
    const activePoints = points.filter((p) => !p.isExcluded);
    const excludedPoints = points.filter((p) => p.isExcluded);
    if (activePoints.length < 3) return [...points];

    const sumLat = activePoints.reduce((acc, p) => acc + p.lat, 0) / activePoints.length;
    const sumLng = activePoints.reduce((acc, p) => acc + p.lng, 0) / activePoints.length;

    const sorted = [...activePoints].sort((a, b) => {
      const angleA = Math.atan2(a.lat - sumLat, a.lng - sumLng);
      const angleB = Math.atan2(b.lat - sumLat, b.lng - sumLng);
      return angleA - angleB;
    });

    return [...sorted, ...excludedPoints].map((p, idx) => ({
      ...p,
      pointNumber: idx + 1,
    }));
  } catch {
    return points;
  }
}

/**
 * Simplifies dense auto-captured boundary walks using Douglas-Peucker
 * while preserving the start and end vertices.
 */
export function simplifyBoundaryPoints(
  points: CapturedPoint[],
  toleranceMeters = 0.75
): CapturedPoint[] {
  const active = points.filter((p) => !p.isExcluded);
  if (active.length <= 4) return points;

  try {
    const avgLat = active.reduce((s, p) => s + p.lat, 0) / active.length;
    const toleranceDeg = toleranceMeters / (111319.49 * Math.max(0.2, Math.cos((avgLat * Math.PI) / 180)));

    const line = turf.lineString(active.map((p) => [p.lng, p.lat]));
    const simplified = turf.simplify(line, { tolerance: toleranceDeg, highQuality: true });
    const simplifiedCoords = simplified.geometry.coordinates;

    const kept: CapturedPoint[] = [];
    const usedIds = new Set<string>();

    simplifiedCoords.forEach((coord) => {
      let bestPoint: CapturedPoint | null = null;
      let bestDist = Infinity;
      for (const p of active) {
        if (usedIds.has(p.id)) continue;
        const d = Math.hypot(p.lng - coord[0], p.lat - coord[1]);
        if (d < bestDist) {
          bestDist = d;
          bestPoint = p;
        }
      }
      if (bestPoint) {
        usedIds.add(bestPoint.id);
        kept.push(bestPoint);
      }
    });

    if (kept.length < 3) return points;
    return kept.map((p, idx) => ({ ...p, pointNumber: idx + 1 }));
  } catch {
    return points;
  }
}

/**
 * Filters GPS fixes before auto-capture to reject multipath drift and unreal jumps.
 */
export function passesCaptureFilter(
  candidate: GpsLocation,
  lastActivePoint: CapturedPoint | undefined,
  options: {
    maxAccuracyMeters: number;
    minDistanceMeters: number;
    minIntervalMs?: number;
    maxSpeedMps?: number;
  }
): { allowed: boolean; reason?: string; distanceMeters?: number } {
  const {
    maxAccuracyMeters,
    minDistanceMeters,
    minIntervalMs = 800,
    maxSpeedMps = 20, // 72 km/h unrealistic for walking survey
  } = options;

  if (
    typeof candidate.accuracy === 'number' &&
    candidate.accuracy > maxAccuracyMeters
  ) {
    return {
      allowed: false,
      reason: `Accuracy ±${candidate.accuracy.toFixed(1)}m exceeds ±${maxAccuracyMeters}m limit`,
    };
  }

  if (!lastActivePoint) {
    return { allowed: true, distanceMeters: 0 };
  }

  const now = candidate.timestamp || Date.now();
  const dtMs = Math.max(1, now - (lastActivePoint.timestamp || 0));
  if (dtMs < minIntervalMs) {
    return { allowed: false, reason: 'Rate limit' };
  }

  const dist = calculateDistanceMeters(
    { lat: lastActivePoint.lat, lng: lastActivePoint.lng },
    { lat: candidate.lat, lng: candidate.lng }
  );

  if (dist < minDistanceMeters) {
    return { allowed: false, reason: 'Below step threshold', distanceMeters: dist };
  }

  // Never auto-append a point > 2 km away from the active parcel (e.g. viewing a DB survey from elsewhere)
  if (dist > 2000) {
    return {
      allowed: false,
      reason: `Rover is ${(dist / 1000).toFixed(1)} km from active parcel`,
      distanceMeters: dist,
    };
  }

  // Reject single-frame GPS teleportation spikes when moving > maxSpeedMps over > 15m
  const impliedSpeed = dist / (dtMs / 1000);
  if (dist > 15 && impliedSpeed > maxSpeedMps && candidate.fixType !== 'SIMULATED') {
    return {
      allowed: false,
      reason: `Rejected GPS spike (${dist.toFixed(1)}m jump at ${impliedSpeed.toFixed(1)} m/s)`,
      distanceMeters: dist,
    };
  }

  return { allowed: true, distanceMeters: dist };
}

/**
 * Generates smooth B-Spline curve coordinates for irregular natural land boundaries
 */
export function getSmoothPolygonCoords(points: CapturedPoint[]): [number, number][] {
  const activePoints = points.filter((p) => !p.isExcluded);
  if (activePoints.length < 3) return activePoints.map((p) => [p.lat, p.lng]);

  try {
    const coords: [number, number][] = activePoints.map((p) => [p.lng, p.lat]);
    coords.push([coords[0][0], coords[0][1]]);

    const lineString = turf.lineString(coords);
    const curved = turf.bezierSpline(lineString, { resolution: 10000, sharpness: 0.85 });

    return curved.geometry.coordinates.map((c) => [c[1], c[0]] as [number, number]);
  } catch {
    return activePoints.map((p) => [p.lat, p.lng]);
  }
}

/**
 * Returns the exact effective ring coordinates ([lat, lng]) and vertex list
 * corresponding to the chosen PolygonDisplayMode, ensuring map rendering and
 * area/segment calculations always match 1:1.
 */
export function getEffectivePolygonGeometry(
  rawPoints: CapturedPoint[],
  displayMode: PolygonDisplayMode = 'captured'
): {
  vertices: CapturedPoint[];
  renderRingLatLng: [number, number][];
} {
  const activePoints = rawPoints.filter((p) => !p.isExcluded);
  if (activePoints.length < 3) {
    return {
      vertices: activePoints,
      renderRingLatLng: activePoints.map((p) => [p.lat, p.lng]),
    };
  }

  if (displayMode === 'auto_uncross') {
    const uncrossed = autoUncrossPoints(activePoints).filter((p) => !p.isExcluded);
    return {
      vertices: uncrossed,
      renderRingLatLng: uncrossed.map((p) => [p.lat, p.lng]),
    };
  }

  if (displayMode === 'convex_hull') {
    try {
      const fc = turf.featureCollection(activePoints.map((p) => turf.point([p.lng, p.lat])));
      const hull = turf.convex(fc);
      if (hull && hull.geometry.type === 'Polygon') {
        const ring = hull.geometry.coordinates[0].slice(0, -1); // exclude closing duplicate
        const hullVertices: CapturedPoint[] = ring.map((c, idx) => {
          const matched = activePoints.find(
            (p) => Math.abs(p.lng - c[0]) < 1e-8 && Math.abs(p.lat - c[1]) < 1e-8
          );
          return matched
            ? { ...matched, pointNumber: idx + 1 }
            : {
                id: `hull_${idx}`,
                pointNumber: idx + 1,
                lat: c[1],
                lng: c[0],
                timestamp: Date.now(),
              };
        });
        return {
          vertices: hullVertices,
          renderRingLatLng: hullVertices.map((p) => [p.lat, p.lng]),
        };
      }
    } catch {
      // fall through
    }
  }

  if (displayMode === 'smooth_spline') {
    const smooth = getSmoothPolygonCoords(activePoints);
    return {
      vertices: activePoints,
      renderRingLatLng: smooth,
    };
  }

  return {
    vertices: activePoints,
    renderRingLatLng: activePoints.map((p) => [p.lat, p.lng]),
  };
}

/**
 * Calculates Area, Perimeter, Segments, Kinks, and Closure Metrics
 * cleanly aligned with the rendered polygon geometry.
 */
export function calculateSurveyMetrics(
  rawPoints: CapturedPoint[],
  displayMode: PolygonDisplayMode = 'captured',
  bighaPreset: BighaPreset = 'standard_pucca'
): SurveyMetrics | null {
  const activePoints = rawPoints.filter((p) => !p.isExcluded);
  if (activePoints.length < 3) {
    return null;
  }

  const { vertices, renderRingLatLng } = getEffectivePolygonGeometry(rawPoints, displayMode);
  if (vertices.length < 3 || renderRingLatLng.length < 3) {
    return null;
  }

  try {
    // Build closed GeoJSON ring [lng, lat]
    const coords: [number, number][] = renderRingLatLng.map(([lat, lng]) => [lng, lat]);
    const first = coords[0];
    const last = coords[coords.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      coords.push([first[0], first[1]]);
    }

    const poly = turf.polygon([coords]);

    // Self-Intersection Kink Detection & Safe Area Calculation
    let hasKinks = false;
    let kinkCount = 0;
    let kinkCoordinates: [number, number][] = [];
    let areaSqMeters = 0;

    try {
      const kinkFeatures = turf.kinks(poly);
      kinkCount = kinkFeatures.features.length;
      hasKinks = kinkCount > 0;
      kinkCoordinates = kinkFeatures.features.map((f) => [
        f.geometry.coordinates[1],
        f.geometry.coordinates[0],
      ]);
    } catch {
      hasKinks = false;
    }

    if (hasKinks) {
      try {
        const unkinked = turf.unkinkPolygon(poly);
        areaSqMeters = unkinked.features.reduce((sum, feat) => sum + turf.area(feat), 0);
      } catch {
        areaSqMeters = turf.area(poly);
      }
    } else {
      areaSqMeters = turf.area(poly);
    }

    // Exact Land Metric Conversions
    const areaHectares = areaSqMeters / SQM_PER_HECTARE;
    const areaAres = areaSqMeters / SQM_PER_ARE;
    const areaAcres = areaSqMeters / SQM_PER_ACRE;
    const areaSqFeet = areaSqMeters / SQM_PER_SQFOOT;
    const areaGuntha = areaSqMeters / SQM_PER_GUNTHA;
    const bighaFactor = BIGHA_PRESETS[bighaPreset]?.sqMeters || BIGHA_PRESETS.standard_pucca.sqMeters;
    const areaBigha = areaSqMeters / bighaFactor;

    // Perimeter calculation
    const line = turf.polygonToLine(poly);
    const perimeterKm = turf.length(line, { units: 'kilometers' });
    const perimeterMeters = perimeterKm * 1000;
    const perimeterFeet = perimeterMeters / 0.3048;

    // Centroid calculation
    const center = turf.centroid(poly);
    const [centroidLng, centroidLat] = center.geometry.coordinates;
    const utmZone = getUtmZone(centroidLat, centroidLng);

    // Segment distances & bearings (computed on actual effective vertices)
    const segments: SegmentDetail[] = [];
    for (let i = 0; i < vertices.length; i++) {
      const pCurrent = vertices[i];
      const pNext = vertices[(i + 1) % vertices.length];
      const ptA = turf.point([pCurrent.lng, pCurrent.lat]);
      const ptB = turf.point([pNext.lng, pNext.lat]);

      const distM = turf.distance(ptA, ptB, { units: 'meters' });
      const bearing = (turf.bearing(ptA, ptB) + 360) % 360;

      segments.push({
        fromPointNumber: pCurrent.pointNumber,
        toPointNumber: pNext.pointNumber,
        lengthMeters: distM,
        lengthFeet: distM / 0.3048,
        bearingDegrees: bearing,
      });
    }

    // Closure Metrics (Distance from last vertex back to first vertex)
    const firstPoint = vertices[0];
    const lastPoint = vertices[vertices.length - 1];
    const ptStart = turf.point([firstPoint.lng, firstPoint.lat]);
    const ptEnd = turf.point([lastPoint.lng, lastPoint.lat]);
    const closureDistanceMeters = turf.distance(ptEnd, ptStart, { units: 'meters' });
    const closureBearingDegrees = (turf.bearing(ptEnd, ptStart) + 360) % 360;

    const outlierPointIds = detectOutlierPoints(rawPoints);

    return {
      areaSqMeters,
      areaHectares,
      areaAres,
      areaAcres,
      areaSqFeet,
      areaGuntha,
      areaBigha,
      perimeterMeters,
      perimeterKm,
      perimeterFeet,
      pointCount: vertices.length,
      centroid: { lat: centroidLat, lng: centroidLng },
      utmZone,
      hasKinks,
      kinkCount,
      kinkCoordinates,
      closureDistanceMeters,
      closureBearingDegrees,
      segments,
      outlierPointIds,
      isLoopClosed: closureDistanceMeters < 1.0,
    };
  } catch (error) {
    console.error('Error calculating turf metrics:', error);
    return null;
  }
}

/**
 * Calculate distance between two points in meters using Turf
 */
export function calculateDistanceMeters(
  p1: { lat: number; lng: number },
  p2: { lat: number; lng: number }
): number {
  try {
    const from = turf.point([p1.lng, p1.lat]);
    const to = turf.point([p2.lng, p2.lat]);
    return turf.distance(from, to, { units: 'meters' });
  } catch {
    return 0;
  }
}

/**
 * Formats a decimal degree to DMS (Degrees Minutes Seconds)
 */
export function formatDMS(deg: number, isLat: boolean): string {
  const absolute = Math.abs(deg);
  const degrees = Math.floor(absolute);
  const minutesNotTruncated = (absolute - degrees) * 60;
  const minutes = Math.floor(minutesNotTruncated);
  const seconds = ((minutesNotTruncated - minutes) * 60).toFixed(2);

  const direction = isLat ? (deg >= 0 ? 'N' : 'S') : deg >= 0 ? 'E' : 'W';

  return `${degrees}° ${minutes}' ${seconds}" ${direction}`;
}

/**
 * Export survey as standard GeoJSON feature collection
 */
export function exportToGeoJSON(
  points: CapturedPoint[],
  metrics: SurveyMetrics | null,
  displayMode: PolygonDisplayMode = 'captured'
) {
  if (points.length === 0) return null;

  const features: any[] = [];
  const activePoints = points.filter((p) => !p.isExcluded);

  activePoints.forEach((p) => {
    features.push(
      turf.point([p.lng, p.lat], {
        pointNumber: p.pointNumber,
        timestamp: new Date(p.timestamp).toISOString(),
        accuracy: p.accuracy,
        elevation: p.elevation,
        fixType: p.fixType || 'UNKNOWN',
        satellites: p.satellites ?? null,
        isOutlier: p.isOutlier || false,
      })
    );
  });

  if (activePoints.length >= 3 && metrics) {
    const { renderRingLatLng } = getEffectivePolygonGeometry(points, displayMode);
    const coords: [number, number][] = renderRingLatLng.map(([lat, lng]) => [lng, lat]);
    coords.push([coords[0][0], coords[0][1]]);
    const poly = turf.polygon([coords], {
      name: 'Survey Boundary Parcel',
      displayMode,
      areaSqMeters: metrics.areaSqMeters,
      areaAcres: metrics.areaAcres,
      areaHectares: metrics.areaHectares,
      areaGuntha: metrics.areaGuntha,
      areaBigha: metrics.areaBigha,
      perimeterMeters: metrics.perimeterMeters,
      closureDistanceMeters: metrics.closureDistanceMeters,
      hasKinks: metrics.hasKinks,
      utmZone: metrics.utmZone,
      createdAt: new Date().toISOString(),
    });
    features.push(poly);
  }

  return turf.featureCollection(features);
}
