'use client';

import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  Polygon,
  Polyline,
  Circle,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import L from 'leaflet';
import {
  BighaPreset,
  CapturedPoint,
  GeocodedPlace,
  GpsLocation,
  PolygonDisplayMode,
} from '@/types/survey';
import {
  Layers,
  LocateFixed,
  Lock,
  Unlock,
  MousePointerClick,
  Crosshair,
  AlertTriangle,
} from 'lucide-react';
import {
  calculateDistanceMeters,
  calculateSurveyMetrics,
  formatHectareAreSqm,
  getEffectivePolygonGeometry,
} from '@/lib/geo';

interface SurveyMapProps {
  roverLocation: GpsLocation | null;
  capturedPoints: CapturedPoint[];
  autoFollow: boolean;
  onToggleAutoFollow: () => void;
  onSelectPoint?: (point: CapturedPoint) => void;
  onUpdatePointLocation?: (id: string, lat: number, lng: number) => void;
  searchedPlace?: GeocodedPlace | null;
  mapStyle?: 'osm' | 'street' | 'topo' | 'satellite';
  onChangeMapStyle?: (style: 'osm' | 'street' | 'topo' | 'satellite') => void;
  polygonDisplayMode?: PolygonDisplayMode;
  bighaPreset?: BighaPreset;
  centerOnUserTrigger?: number;
  onMapClick?: (lat: number, lng: number) => void;
  isMapTapCaptureEnabled?: boolean;
  onToggleMapTapCapture?: () => void;
  isVertexEditUnlocked?: boolean;
  onToggleVertexEditUnlocked?: () => void;
  compactControls?: boolean;
  hideHudBadge?: boolean;
}

function MapController({
  roverLocation,
  autoFollow,
  searchedPlace,
  centerOnUserTrigger,
  onUserLocationFound,
  onMapClick,
  isMapTapCaptureEnabled,
}: {
  roverLocation: GpsLocation | null;
  autoFollow: boolean;
  searchedPlace?: GeocodedPlace | null;
  centerOnUserTrigger?: number;
  onUserLocationFound: (lat: number, lng: number, acc?: number) => void;
  onMapClick?: (lat: number, lng: number) => void;
  isMapTapCaptureEnabled?: boolean;
}) {
  const map = useMap();
  const hasCenteredInitial = useRef(false);
  const lastTriggerRef = useRef(0);
  const roverRef = useRef(roverLocation);

  useMapEvents({
    click(e) {
      if (isMapTapCaptureEnabled && onMapClick) {
        onMapClick(e.latlng.lat, e.latlng.lng);
      }
    },
  });

  useEffect(() => {
    roverRef.current = roverLocation;
  }, [roverLocation]);

  // Auto-center on initial load
  useEffect(() => {
    if (!hasCenteredInitial.current) {
      if (roverLocation) {
        map.setView([roverLocation.lat, roverLocation.lng], 18, { animate: true });
        hasCenteredInitial.current = true;
      } else if ('geolocation' in navigator) {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            onUserLocationFound(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
            if (!hasCenteredInitial.current && !roverRef.current) {
              map.setView([pos.coords.latitude, pos.coords.longitude], 17, { animate: true });
              hasCenteredInitial.current = true;
            }
          },
          () => {
            // Keep default center if geolocation denied
          },
          { timeout: 5000 }
        );
      }
    }
  }, [map, roverLocation, onUserLocationFound]);

  // Follow active rover position if autoFollow is enabled
  useEffect(() => {
    if (roverLocation && autoFollow) {
      map.panTo([roverLocation.lat, roverLocation.lng], { animate: true, duration: 0.4 });
    }
  }, [roverLocation, autoFollow, map]);

  // Fly to searched place or loaded project
  useEffect(() => {
    if (searchedPlace) {
      map.flyTo([searchedPlace.lat, searchedPlace.lng], 18, { animate: true, duration: 1.0 });
    }
  }, [searchedPlace, map]);

  // Discrete manual centering
  useEffect(() => {
    if (centerOnUserTrigger && centerOnUserTrigger > lastTriggerRef.current) {
      lastTriggerRef.current = centerOnUserTrigger;
      const activeRover = roverRef.current;
      if (activeRover) {
        map.flyTo([activeRover.lat, activeRover.lng], 18, { animate: true, duration: 0.9 });
      } else if ('geolocation' in navigator) {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            onUserLocationFound(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
            map.flyTo([pos.coords.latitude, pos.coords.longitude], 18, { animate: true, duration: 0.9 });
          },
          (err) => console.warn('Center geolocation error:', err.message),
          { enableHighAccuracy: true, timeout: 5000 }
        );
      }
    }
  }, [centerOnUserTrigger, map, onUserLocationFound]);

  return null;
}

const TILE_LAYERS = {
  osm: {
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    maxNativeZoom: 19,
  },
  street: {
    url: 'https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors, HOT',
    maxNativeZoom: 19,
  },
  topo: {
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenTopoMap &copy; OpenStreetMap',
    maxNativeZoom: 17,
  },
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
    maxNativeZoom: 18,
  },
};

export default function SurveyMap({
  roverLocation,
  capturedPoints,
  autoFollow,
  onToggleAutoFollow,
  onSelectPoint,
  onUpdatePointLocation,
  searchedPlace,
  mapStyle = 'osm',
  onChangeMapStyle,
  polygonDisplayMode = 'captured',
  bighaPreset = 'standard_pucca',
  centerOnUserTrigger = 0,
  onMapClick,
  isMapTapCaptureEnabled = false,
  onToggleMapTapCapture,
  isVertexEditUnlocked = true,
  onToggleVertexEditUnlocked,
  compactControls = false,
  hideHudBadge = false,
}: SurveyMapProps) {
  const [mapType, setMapType] = useState<'osm' | 'street' | 'topo' | 'satellite'>(mapStyle);
  const [showAccuracyCircle, setShowAccuracyCircle] = useState(true);
  const [localCenterTrigger, setLocalCenterTrigger] = useState(0);
  const [userLocation, setUserLocation] = useState<{
    lat: number;
    lng: number;
    accuracy?: number;
  } | null>(null);

  useEffect(() => {
    setMapType(mapStyle);
  }, [mapStyle]);

  const handleUserLocationFound = useCallback((lat: number, lng: number, accuracy?: number) => {
    setUserLocation({ lat, lng, accuracy });
  }, []);

  const cycleMapStyle = () => {
    const order: Array<'osm' | 'street' | 'topo' | 'satellite'> = [
      'osm',
      'street',
      'topo',
      'satellite',
    ];
    const next = order[(order.indexOf(mapType) + 1) % order.length];
    setMapType(next);
    onChangeMapStyle?.(next);
  };

  const effectiveTrigger = centerOnUserTrigger + localCenterTrigger;

  const metrics = useMemo(
    () => calculateSurveyMetrics(capturedPoints, polygonDisplayMode, bighaPreset),
    [capturedPoints, polygonDisplayMode, bighaPreset]
  );

  const effectiveGeometry = useMemo(
    () => getEffectivePolygonGeometry(capturedPoints, polygonDisplayMode),
    [capturedPoints, polygonDisplayMode]
  );

  const defaultCenter: [number, number] = roverLocation
    ? [roverLocation.lat, roverLocation.lng]
    : userLocation
    ? [userLocation.lat, userLocation.lng]
    : searchedPlace
    ? [searchedPlace.lat, searchedPlace.lng]
    : [21.1458, 79.0882];

  const userIcon = useMemo(
    () =>
      L.divIcon({
        className: 'custom-user-marker',
        html: `
        <div style="position: relative; width: 26px; height: 26px; display: flex; align-items: center; justify-content: center;">
          <div style="position: absolute; width: 26px; height: 26px; background: rgba(16, 185, 129, 0.25); border-radius: 50%;"></div>
          <div style="width: 14px; height: 14px; background: #10b981; border: 2px solid #ffffff; border-radius: 50%; box-shadow: 0 2px 5px rgba(0,0,0,0.3); z-index: 10;"></div>
        </div>
      `,
        iconSize: [26, 26],
        iconAnchor: [13, 13],
        popupAnchor: [0, -13],
      }),
    []
  );

  const roverIcon = useMemo(
    () =>
      L.divIcon({
        className: 'custom-rover-marker',
        html: `
        <div style="position: relative; width: 32px; height: 32px; display: flex; align-items: center; justify-content: center;">
          <div style="position: absolute; width: 32px; height: 32px; background: rgba(6, 182, 212, 0.25); border: 1.5px solid rgba(56, 189, 248, 0.7); border-radius: 50%;"></div>
          <div style="width: 14px; height: 14px; background: #0284c7; border: 2.5px solid #ffffff; border-radius: 50%; box-shadow: 0 2px 8px rgba(2, 132, 199, 0.8); z-index: 10;"></div>
        </div>
      `,
        iconSize: [32, 32],
        iconAnchor: [16, 16],
        popupAnchor: [0, -16],
      }),
    []
  );

  const searchPlaceIcon = useMemo(
    () =>
      L.divIcon({
        className: 'custom-search-marker',
        html: `
        <div style="width: 28px; height: 28px; background: #7c3aed; border: 2px solid #ffffff; border-radius: 50%; display: flex; align-items: center; justify-content: center; color: white; font-size: 13px; box-shadow: 0 2px 8px rgba(124, 58, 237, 0.5);">
          ★
        </div>
      `,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
        popupAnchor: [0, -14],
      }),
    []
  );

  const kinkIcon = useMemo(
    () =>
      L.divIcon({
        className: 'custom-kink-marker',
        html: `
        <div style="width: 22px; height: 22px; background: #dc2626; border: 2px solid #fef2f2; border-radius: 50%; display: flex; align-items: center; justify-content: center; color: white; font-weight: 900; font-size: 11px; box-shadow: 0 0 12px rgba(220,38,38,0.8);">
          ✕
        </div>
      `,
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      }),
    []
  );

  const createCustomPointIcon = (
    point: CapturedPoint,
    totalCount: number,
    isOutlier: boolean
  ) => {
    const isStart = point.pointNumber === 1;
    const isEnd = point.pointNumber === totalCount && totalCount > 1;

    let bgStyle = 'background: #0f172a; border: 2px solid #0ea5e9; color: #38bdf8;';
    let badgeHtml = '';

    if (point.isExcluded) {
      bgStyle =
        'background: #1e293b; border: 2px dashed #64748b; color: #94a3b8; opacity: 0.65;';
    } else if (isStart) {
      bgStyle =
        'background: #065f46; border: 2.5px solid #10b981; color: #ffffff; box-shadow: 0 0 10px rgba(16,185,129,0.6);';
      badgeHtml = `<div style="position: absolute; bottom: -15px; left: 50%; transform: translateX(-50%); background: #10b981; color: #022c22; font-size: 8px; font-weight: 900; padding: 0px 4px; border-radius: 4px; font-family: monospace; white-space: nowrap;">START</div>`;
    } else if (isEnd) {
      bgStyle =
        'background: #0e7490; border: 2.5px solid #06b6d4; color: #ffffff; box-shadow: 0 0 10px rgba(6,182,212,0.6);';
      badgeHtml = `<div style="position: absolute; bottom: -15px; left: 50%; transform: translateX(-50%); background: #06b6d4; color: #083344; font-size: 8px; font-weight: 900; padding: 0px 4px; border-radius: 4px; font-family: monospace; white-space: nowrap;">END</div>`;
    } else if (isOutlier) {
      bgStyle =
        'background: #78350f; border: 2.5px solid #f59e0b; color: #fef3c7; box-shadow: 0 0 10px rgba(245,158,11,0.5);';
      badgeHtml = `<div style="position: absolute; top: -13px; left: 50%; transform: translateX(-50%); background: #f59e0b; color: #451a03; font-size: 8px; font-weight: 900; padding: 0px 3px; border-radius: 3px; font-family: monospace;">!</div>`;
    }

    return L.divIcon({
      className: 'custom-point-marker',
      html: `
        <div style="position: relative; display: flex; align-items: center; justify-content: center;">
          <div style="width: 24px; height: 24px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 10px; font-family: monospace; cursor: ${
            isVertexEditUnlocked ? 'grab' : 'pointer'
          }; ${bgStyle}">
            ${point.pointNumber}
          </div>
          ${badgeHtml}
        </div>
      `,
      iconSize: [24, 24],
      iconAnchor: [12, 12],
      popupAnchor: [0, -12],
    });
  };

  const validPoints = useMemo(
    () =>
      capturedPoints.filter(
        (p): p is CapturedPoint =>
          Boolean(p) &&
          typeof p.lat === 'number' &&
          typeof p.lng === 'number' &&
          !isNaN(p.lat) &&
          !isNaN(p.lng)
      ),
    [capturedPoints]
  );

  const activeValidPoints = useMemo(
    () => validPoints.filter((p) => !p.isExcluded),
    [validPoints]
  );

  const activePointsCount = activeValidPoints.length;
  const outlierIds = metrics?.outlierPointIds || [];
  const renderRing = effectiveGeometry.renderRingLatLng;

  return (
    <div
      className={`relative w-full h-full bg-slate-950 font-sans ${
        isMapTapCaptureEnabled ? 'cursor-crosshair' : ''
      }`}
    >
      <MapContainer
        center={defaultCenter}
        zoom={17}
        maxZoom={20}
        scrollWheelZoom={true}
        className="w-full h-full z-0"
        zoomControl={false}
      >
        <TileLayer
          key={mapType}
          attribution={TILE_LAYERS[mapType].attribution}
          url={TILE_LAYERS[mapType].url}
          maxZoom={20}
          maxNativeZoom={TILE_LAYERS[mapType].maxNativeZoom}
        />

        {mapType === 'satellite' && (
          <TileLayer
            url="https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"
            maxZoom={20}
            maxNativeZoom={18}
          />
        )}

        <MapController
          roverLocation={roverLocation}
          autoFollow={autoFollow}
          searchedPlace={searchedPlace}
          centerOnUserTrigger={effectiveTrigger}
          onUserLocationFound={handleUserLocationFound}
          onMapClick={onMapClick}
          isMapTapCaptureEnabled={isMapTapCaptureEnabled}
        />

        {/* User Device Location Marker */}
        {userLocation && !roverLocation && (
          <Marker
            position={[userLocation.lat, userLocation.lng]}
            icon={userIcon}
            zIndexOffset={1100}
          >
            <Popup>
              <div className="p-1.5 text-xs font-mono text-slate-900">
                <div className="font-bold text-emerald-700">Device Location</div>
                <div>Lat: {userLocation.lat.toFixed(6)}°</div>
                <div>Lng: {userLocation.lng.toFixed(6)}°</div>
              </div>
            </Popup>
          </Marker>
        )}

        {/* Rover Accuracy Circle */}
        {roverLocation &&
          showAccuracyCircle &&
          typeof roverLocation.accuracy === 'number' && (
            <Circle
              center={[roverLocation.lat, roverLocation.lng]}
              radius={Math.max(0.2, roverLocation.accuracy)}
              pathOptions={{
                color: roverLocation.accuracy <= 0.1 ? '#10b981' : '#2563eb',
                fillColor: roverLocation.accuracy <= 0.1 ? '#10b981' : '#3b82f6',
                fillOpacity: 0.12,
                weight: 1.2,
                dashArray: '3, 4',
              }}
            />
          )}

        {/* Active Rover Position Marker */}
        {roverLocation && (
          <Marker
            position={[roverLocation.lat, roverLocation.lng]}
            icon={roverIcon}
            zIndexOffset={1000}
          >
            <Popup>
              <div className="p-1.5 text-xs font-mono text-slate-900 min-w-[180px]">
                <div className="font-bold text-sky-700 border-b pb-1 mb-1 border-slate-200">
                  {roverLocation.deviceId || 'GNSS Rover'}
                </div>
                <div>Lat: {roverLocation.lat.toFixed(7)}°</div>
                <div>Lng: {roverLocation.lng.toFixed(7)}°</div>
                {typeof roverLocation.accuracy === 'number' && (
                  <div className="text-emerald-700 font-semibold">
                    Accuracy: ±{roverLocation.accuracy.toFixed(2)}m (
                    {roverLocation.fixType || 'GNSS'})
                  </div>
                )}
              </div>
            </Popup>
          </Marker>
        )}

        {/* Searched Place Marker */}
        {searchedPlace && (
          <Marker
            position={[searchedPlace.lat, searchedPlace.lng]}
            icon={searchPlaceIcon}
            zIndexOffset={900}
          >
            <Popup>
              <div className="p-1.5 text-xs font-mono text-slate-900">
                <div className="font-bold text-purple-700">{searchedPlace.shortName}</div>
                <div className="text-[10px] text-slate-600">{searchedPlace.displayName}</div>
              </div>
            </Popup>
          </Marker>
        )}

        {/* Live guide line from last ACTIVE point to rover position (only when within 2 km) */}
        {roverLocation &&
          activePointsCount > 0 &&
          calculateDistanceMeters(
            activeValidPoints[activePointsCount - 1],
            roverLocation
          ) <= 2000 && (
            <Polyline
              positions={[
                [
                  activeValidPoints[activePointsCount - 1].lat,
                  activeValidPoints[activePointsCount - 1].lng,
                ],
                [roverLocation.lat, roverLocation.lng],
              ]}
              pathOptions={{
                color: '#38bdf8',
                weight: 2,
                dashArray: '4, 5',
                opacity: 0.85,
              }}
            />
          )}

        {/* Closing Boundary Loop Line */}
        {activePointsCount >= 3 && effectiveGeometry.vertices.length >= 3 && (
          <Polyline
            positions={[
              [
                effectiveGeometry.vertices[effectiveGeometry.vertices.length - 1].lat,
                effectiveGeometry.vertices[effectiveGeometry.vertices.length - 1].lng,
              ],
              [effectiveGeometry.vertices[0].lat, effectiveGeometry.vertices[0].lng],
            ]}
            pathOptions={{
              color: metrics?.isLoopClosed ? '#10b981' : '#f59e0b',
              weight: 2.2,
              dashArray: metrics?.isLoopClosed ? undefined : '6, 6',
              opacity: 0.95,
            }}
          >
            <Popup>
              <div className="p-2 text-xs font-mono text-slate-900 space-y-1">
                <div className="font-bold text-amber-700 border-b pb-1 border-slate-200">
                  Loop Closing Edge (P{effectiveGeometry.vertices.length} → P1)
                </div>
                {metrics && (
                  <div>
                    Closing Gap:{' '}
                    <strong>{metrics.closureDistanceMeters.toFixed(2)} m</strong> (
                    {metrics.closureBearingDegrees.toFixed(1)}°)
                  </div>
                )}
              </div>
            </Popup>
          </Polyline>
        )}

        {/* Enclosed Land Area Polygon (matches active Shape Mode!) */}
        {activePointsCount >= 3 && renderRing.length >= 3 && (
          <Polygon
            positions={renderRing}
            pathOptions={{
              color: metrics?.hasKinks ? '#f59e0b' : '#0284c7',
              weight: 2.5,
              fillColor: metrics?.hasKinks ? '#fbbf24' : '#38bdf8',
              fillOpacity: 0.24,
            }}
          >
            <Popup>
              <div className="p-2 text-xs font-mono text-slate-900 space-y-1">
                <div className="font-bold text-sky-800 border-b pb-1 border-slate-200 flex items-center justify-between gap-2">
                  <span>Survey Boundary Parcel</span>
                  <span className="text-[10px] bg-sky-100 text-sky-800 px-1.5 rounded">
                    {polygonDisplayMode}
                  </span>
                </div>
                {metrics && (
                  <>
                    <div className="font-bold text-slate-900 text-sm">
                      {metrics.areaSqMeters.toLocaleString(undefined, {
                        maximumFractionDigits: 1,
                      })}{' '}
                      m²
                    </div>
                    <div className="text-slate-700 font-semibold">
                      {formatHectareAreSqm(metrics.areaSqMeters)}
                    </div>
                    <div className="text-slate-700">
                      {metrics.areaAcres.toFixed(4)} Acres | {metrics.areaGuntha.toFixed(2)} Guntha
                    </div>
                    <div className="text-slate-600 border-t pt-1 mt-1">
                      Perimeter: {metrics.perimeterMeters.toFixed(2)} m (
                      {metrics.perimeterFeet.toFixed(1)} ft)
                    </div>
                  </>
                )}
              </div>
            </Popup>
          </Polygon>
        )}

        {/* Polyline for 2 points */}
        {activePointsCount === 2 && (
          <Polyline
            positions={activeValidPoints.map((p) => [p.lat, p.lng])}
            pathOptions={{ color: '#0284c7', weight: 2.5 }}
          />
        )}

        {/* Highlight self-intersection points */}
        {metrics?.kinkCoordinates?.map((coord, i) => (
          <Marker
            key={`kink_${i}`}
            position={coord}
            icon={kinkIcon}
            zIndexOffset={1200}
          >
            <Popup>
              <div className="p-1.5 text-xs font-mono text-rose-800 font-bold">
                Self-Intersection Crossing #{i + 1}
              </div>
            </Popup>
          </Marker>
        ))}

        {/* Boundary Vertex Markers */}
        {validPoints.map((point) => {
          const isOutlier = outlierIds.includes(point.id);
          return (
            <Marker
              key={`${point.id}_${isVertexEditUnlocked ? 'drag' : 'lock'}`}
              position={[point.lat, point.lng]}
              icon={createCustomPointIcon(point, validPoints.length, isOutlier)}
              draggable={isVertexEditUnlocked}
              autoPan={true}
              zIndexOffset={950}
              eventHandlers={{
                click: () => onSelectPoint?.(point),
                dragend: (e) => {
                  const pos = e.target.getLatLng();
                  onUpdatePointLocation?.(
                    point.id,
                    Number(pos.lat.toFixed(7)),
                    Number(pos.lng.toFixed(7))
                  );
                },
              }}
            >
              <Popup>
                <div className="p-1.5 text-xs font-mono text-slate-900 min-w-[175px]">
                  <div className="font-bold text-sky-700 border-b border-slate-200 pb-1 mb-1 flex items-center justify-between gap-2">
                    <span>
                      Point #{point.pointNumber}
                      {point.pointNumber === 1
                        ? ' (START)'
                        : point.pointNumber === validPoints.length
                        ? ' (END)'
                        : ''}
                    </span>
                    <span className="text-[9px] bg-slate-100 px-1.5 py-0.5 rounded text-slate-600">
                      {isVertexEditUnlocked ? 'Draggable' : 'Locked'}
                    </span>
                  </div>
                  <div>Lat: {point.lat.toFixed(7)}°</div>
                  <div>Lng: {point.lng.toFixed(7)}°</div>
                  {typeof point.accuracy === 'number' && (
                    <div className="text-emerald-700">
                      Acc: ±{point.accuracy.toFixed(2)}m ({point.fixType || 'GNSS'})
                    </div>
                  )}
                  {isOutlier && (
                    <div className="text-amber-700 text-[10px] font-bold mt-1">
                      Potential GPS Outlier Spike
                    </div>
                  )}
                </div>
              </Popup>
            </Marker>
          );
        })}
      </MapContainer>

      {/* Non-overlapping Bottom-Left Map Toolbar & Parcel HUD Stack */}
      {!compactControls && (
        <div className="pointer-events-none fixed left-3 bottom-[4.4rem] md:absolute md:bottom-4 md:left-4 md:right-[27rem] z-[420] flex flex-col items-start gap-2">
          {/* Parcel Area Summary HUD Pill (Desktop/Tablet, and compact on mobile) */}
          {!hideHudBadge && metrics && activePointsCount >= 3 && (
            <div className="pointer-events-auto bg-slate-900/95 backdrop-blur-md border border-cyan-500/40 rounded-xl px-3 py-2 flex items-center gap-2.5 text-white shadow-xl max-w-[calc(100vw-1.5rem)] md:max-w-xl">
              <div className="flex flex-col min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-bold text-cyan-400 font-mono uppercase tracking-wider">
                    Parcel Area ({polygonDisplayMode.replace('_', ' ')})
                  </span>
                  {metrics.hasKinks && (
                    <span className="text-[9px] bg-amber-500/20 text-amber-300 px-1.5 py-0.2 rounded border border-amber-500/40 font-mono font-bold flex items-center gap-0.5">
                      <AlertTriangle className="w-2.5 h-2.5" />
                      {metrics.kinkCount} Kink
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 font-mono">
                  <span className="text-xs sm:text-sm font-extrabold text-white">
                    {metrics.areaSqMeters.toLocaleString(undefined, { maximumFractionDigits: 1 })} m²
                  </span>
                  <span className="text-[10px] sm:text-[11px] text-amber-300 font-semibold">
                    {formatHectareAreSqm(metrics.areaSqMeters)} • {metrics.areaAcres.toFixed(3)} Ac •{' '}
                    {metrics.areaGuntha.toFixed(1)} Guntha
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Map Action Toolbar */}
          <div className="pointer-events-auto bg-slate-900/95 backdrop-blur-md border border-slate-700/80 rounded-xl p-1 flex flex-wrap items-center gap-1 shadow-xl max-w-[calc(100vw-1.5rem)]">
            <button
              onClick={() => setLocalCenterTrigger((prev) => prev + 1)}
              title="Center Map on Active Position"
              className="hidden md:flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg text-white bg-cyan-600 hover:bg-cyan-500 transition"
            >
              <LocateFixed className="w-3.5 h-3.5" />
              <span>Center</span>
            </button>

            <button
              onClick={cycleMapStyle}
              title="Switch Basemap Layer"
              className="flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded-lg text-slate-200 hover:text-white bg-slate-800 hover:bg-slate-700 transition"
            >
              <Layers className="w-3.5 h-3.5 text-sky-400" />
              <span className="capitalize">{mapType}</span>
            </button>

            <button
              onClick={onToggleAutoFollow}
              title={autoFollow ? 'Auto-follow active rover' : 'Free camera'}
              className={`flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded-lg transition ${
                autoFollow
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                  : 'bg-slate-800 text-slate-300 hover:text-white'
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span>{autoFollow ? 'Follow' : 'Free'}</span>
            </button>

            {onToggleMapTapCapture && (
              <button
                onClick={onToggleMapTapCapture}
                title="Toggle tapping map to manually place boundary points"
                className={`flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded-lg transition ${
                  isMapTapCaptureEnabled
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'bg-slate-800 text-slate-300 hover:text-white'
                }`}
              >
                <MousePointerClick className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">
                  {isMapTapCaptureEnabled ? 'Tap Plot: ON' : 'Tap Plot'}
                </span>
              </button>
            )}

            {onToggleVertexEditUnlocked && (
              <button
                onClick={onToggleVertexEditUnlocked}
                title="Lock or unlock dragging boundary vertices"
                className={`flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded-lg transition ${
                  isVertexEditUnlocked
                    ? 'bg-amber-600 text-white'
                    : 'bg-slate-800 text-slate-300 hover:text-white'
                }`}
              >
                {isVertexEditUnlocked ? (
                  <Unlock className="w-3.5 h-3.5" />
                ) : (
                  <Lock className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">
                  {isVertexEditUnlocked ? 'Drag Unlocked' : 'Pins Locked'}
                </span>
              </button>
            )}

            <button
              onClick={() => setShowAccuracyCircle((prev) => !prev)}
              title="Toggle GNSS Accuracy Ring"
              className={`px-2 py-1.5 text-[11px] font-mono rounded-lg transition ${
                showAccuracyCircle
                  ? 'bg-slate-800 text-cyan-300 border border-cyan-500/30'
                  : 'bg-slate-800/60 text-slate-500'
              }`}
            >
              ±Ring
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
