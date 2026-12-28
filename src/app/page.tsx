'use client';

import React, { useEffect, useState, useRef, useCallback } from 'react';
import Link from 'next/link';
import mqtt, { MqttClient } from 'mqtt';
import DynamicMap from '@/components/map/DynamicMap';
import ControlPanel from '@/components/dashboard/ControlPanel';
import PlaceSearchBar from '@/components/search/PlaceSearchBar';
import MobileNavBar from '@/components/navigation/MobileNavBar';
import SettingsModal from '@/components/modals/SettingsModal';
import ProjectsModal from '@/components/modals/ProjectsModal';
import AuthModal from '@/components/modals/AuthModal';
import {
  CapturedPoint,
  GpsLocation,
  MqttConnectionStatus,
  AppSettings,
  GeocodedPlace,
  PolygonDisplayMode,
  SurveyProject,
  UserProfile,
  PropertyRecord,
} from '@/types/survey';
import {
  DEFAULT_MQTT_CONFIG,
  DEFAULT_NTRIP_CONFIG,
  parseTelemetryPayload,
} from '@/lib/mqtt';
import {
  calculateDistanceMeters,
  calculateSurveyMetrics,
  autoUncrossPoints,
  simplifyBoundaryPoints,
  passesCaptureFilter,
  stepByMeters,
} from '@/lib/geo';
import { saveSurveyProject } from '@/lib/db';
import {
  Compass,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Gamepad2,
  ExternalLink,
  ChevronDown,
  Check,
  Save,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';

const DEFAULT_PROPERTY: PropertyRecord = {
  propertyName: '',
  ulpin: '',
  ulpinSource: 'auto_generated',
  state: '',
  district: '',
  tehsil: '',
  village: '',
  khasraNumber: '',
  khataNumber: '',
  landCategory: 'agricultural',
  ownerName: '',
  surveyorName: '',
  surveyorLicenseId: '',
  hardwareProfile: 'ESP32 + 7Semi LC29H GNSS RTK',
};

export default function DashboardPage() {
  // App Settings
  const [settings, setSettings] = useState<AppSettings>({
    locationSource: 'mqtt',
    autoCaptureEnabled: false,
    autoCaptureDistance: 3,
    maxAccuracyMeters: 15,
    mqttBrokerUrl: process.env.NEXT_PUBLIC_MQTT_BROKER || DEFAULT_MQTT_CONFIG.brokerUrl,
    mqttTopic: process.env.NEXT_PUBLIC_MQTT_TOPIC || DEFAULT_MQTT_CONFIG.topic,
    mapStyle: 'osm',
    polygonDisplayMode: 'captured',
    bighaPreset: 'standard_pucca',
    ntrip: DEFAULT_NTRIP_CONFIG,
  });

  // User Profile State
  const [user, setUser] = useState<UserProfile>({
    id: '',
    name: 'Guest Surveyor',
    email: '',
    role: 'lead_surveyor',
    organization: '',
    licenseId: '',
    authProvider: 'local_profile',
    isAuthenticated: false,
  });

  // Location & Telemetry State
  const [roverLocation, setRoverLocation] = useState<GpsLocation | null>(null);
  const [capturedPoints, setCapturedPoints] = useState<CapturedPoint[]>([]);
  const [autoFollow, setAutoFollow] = useState<boolean>(true);
  const [mqttStatus, setMqttStatus] = useState<MqttConnectionStatus>('connecting');
  const [searchedPlace, setSearchedPlace] = useState<GeocodedPlace | null>(null);
  const [centerOnUserTrigger, setCenterOnUserTrigger] = useState(0);
  const [isPanelOpen, setIsPanelOpen] = useState(false); // Closed by default on mobile so map is visible first!

  // Map interaction safety toggles (vertices draggable by default so field mistakes can be adjusted)
  const [isMapTapCaptureEnabled, setIsMapTapCaptureEnabled] = useState(false);
  const [isVertexEditUnlocked, setIsVertexEditUnlocked] = useState(true);

  // Polygon Geometry, DILRMP Property & Active Loaded Project State
  const [polygonDisplayMode, setPolygonDisplayMode] = useState<PolygonDisplayMode>('captured');
  const [property, setProperty] = useState<PropertyRecord>(DEFAULT_PROPERTY);
  const [isJoystickMinimized, setIsJoystickMinimized] = useState(false);
  const [activeProject, setActiveProject] = useState<SurveyProject | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'warn'; msg: string } | null>(null);

  // Modals State
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isProjectsOpen, setIsProjectsOpen] = useState(false);
  const [isAuthOpen, setIsAuthOpen] = useState(false);

  const clientRef = useRef<MqttClient | null>(null);
  const deviceWatchIdRef = useRef<number | null>(null);
  const emulatorInitializedRef = useRef(false);
  const lastHwCaptureAtRef = useRef<number>(0);
  const capturePointRef = useRef<(loc?: GpsLocation, opts?: { checkDistance?: boolean }) => void>(() => {});

  const showToast = useCallback((msg: string, type: 'success' | 'warn' = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3800);
  }, []);

  // Load persisted settings & user profile on mount
  useEffect(() => {
    try {
      const rawUser = localStorage.getItem('geoverify_user_profile_v1');
      if (rawUser) {
        const parsed = JSON.parse(rawUser) as UserProfile;
        if (parsed && parsed.isAuthenticated) {
          setUser(parsed);
          setProperty((prev) => ({
            ...prev,
            surveyorName: prev.surveyorName || parsed.name,
            surveyorLicenseId: prev.surveyorLicenseId || parsed.licenseId || '',
          }));
        }
      }

      const rawSettings = localStorage.getItem('geoverify_app_settings_v1');
      if (rawSettings) {
        const parsedSet = JSON.parse(rawSettings);
        setSettings((prev) => ({
          ...prev,
          ...parsedSet,
          ntrip: { ...DEFAULT_NTRIP_CONFIG, ...(parsedSet.ntrip || {}) },
        }));
      }
    } catch (err) {
      console.warn('Failed to load persisted state:', err);
    }
  }, []);

  const handleUpdateSettings = useCallback((next: AppSettings) => {
    setSettings(next);
    try {
      localStorage.setItem('geoverify_app_settings_v1', JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }, []);

  // Keep MQTT client active for 'mqtt' (subscribe) AND 'device'/'emulator' (publish telemetry)
  useEffect(() => {
    const clientId = `${DEFAULT_MQTT_CONFIG.clientIdPrefix}dash_${Math.random()
      .toString(16)
      .substring(2, 8)}`;
    setMqttStatus('connecting');

    const client = mqtt.connect(settings.mqttBrokerUrl, {
      clientId,
      clean: true,
      connectTimeout: 6000,
      reconnectPeriod: 3500,
    });

    clientRef.current = client;

    client.on('connect', () => {
      setMqttStatus('connected');
      if (settings.locationSource === 'mqtt') {
        client.subscribe(settings.mqttTopic, { qos: 0 });
      }
    });

    client.on('message', (receivedTopic, message) => {
      if (settings.locationSource === 'mqtt' && receivedTopic === settings.mqttTopic) {
        const payload = parseTelemetryPayload(message.toString());
        if (payload) {
          const nextLocation: GpsLocation = {
            lat: payload.lat,
            lng: payload.lng,
            accuracy: payload.accuracy,
            altitude: payload.altitude,
            heading: payload.heading,
            speed: payload.speed,
            timestamp: payload.timestamp,
            fixType: payload.fixType,
            satellites: payload.satellites,
            hdop: payload.hdop,
            ntripConnected: payload.ntripConnected,
            ntripAgeSec: payload.ntripAgeSec,
            batteryPct: payload.batteryPct,
            deviceId: payload.deviceId,
          };
          setRoverLocation(nextLocation);

          // Support ESP32 tactile push-button trigger ("capture": true)
          if (payload.capture) {
            const now = Date.now();
            if (now - lastHwCaptureAtRef.current >= 500) {
              lastHwCaptureAtRef.current = now;
              capturePointRef.current(nextLocation, { checkDistance: true });
            }
          }
        }
      }
    });

    client.on('reconnect', () => setMqttStatus('reconnecting'));
    client.on('error', () => setMqttStatus('error'));
    client.on('close', () => setMqttStatus('disconnected'));

    return () => {
      try {
        client.end(true);
      } catch {
        // ignore
      }
      clientRef.current = null;
    };
  }, [settings.locationSource, settings.mqttBrokerUrl, settings.mqttTopic]);

  // Direct Mobile Device GPS Tracking Mode
  useEffect(() => {
    if (settings.locationSource !== 'device') {
      if (deviceWatchIdRef.current !== null) {
        navigator.geolocation.clearWatch(deviceWatchIdRef.current);
        deviceWatchIdRef.current = null;
      }
      return;
    }

    if (!('geolocation' in navigator)) {
      showToast('Geolocation is not supported by this browser.', 'warn');
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const acc = pos.coords.accuracy;
        const locationData: GpsLocation = {
          lat: Number(pos.coords.latitude.toFixed(7)),
          lng: Number(pos.coords.longitude.toFixed(7)),
          accuracy: acc,
          altitude: pos.coords.altitude,
          heading: pos.coords.heading,
          speed: pos.coords.speed,
          timestamp: pos.timestamp || Date.now(),
          fixType: acc <= 2.5 ? 'DGPS' : 'SINGLE',
          deviceId: 'MOBILE-FIELD-GPS',
        };

        setRoverLocation(locationData);

        if (clientRef.current?.connected) {
          clientRef.current.publish(
            settings.mqttTopic,
            JSON.stringify({
              ...locationData,
              accuracy: Number((acc || 5).toFixed(2)),
            }),
            { qos: 0 }
          );
        }
      },
      (err) => {
        console.warn('Device GPS error:', err.message);
        showToast(`Device GPS error: ${err.message}`, 'warn');
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0,
      }
    );

    deviceWatchIdRef.current = watchId;

    return () => {
      if (deviceWatchIdRef.current !== null) {
        navigator.geolocation.clearWatch(deviceWatchIdRef.current);
        deviceWatchIdRef.current = null;
      }
    };
  }, [settings.locationSource, settings.mqttTopic, showToast]);

  // Initialize Emulator Mode once upon switching to 'emulator' (never resets on search!)
  useEffect(() => {
    if (settings.locationSource !== 'emulator') {
      emulatorInitializedRef.current = false;
      return;
    }

    if (emulatorInitializedRef.current) return;
    emulatorInitializedRef.current = true;

    if (roverLocation) return; // keep current location if already positioned

    const fallbackLat = searchedPlace ? searchedPlace.lat : 21.1458;
    const fallbackLng = searchedPlace ? searchedPlace.lng : 79.0882;

    if ('geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setRoverLocation({
            lat: Number(pos.coords.latitude.toFixed(7)),
            lng: Number(pos.coords.longitude.toFixed(7)),
            accuracy: 0.03,
            altitude: pos.coords.altitude || 310.0,
            heading: 0,
            speed: 0,
            timestamp: Date.now(),
            fixType: 'SIMULATED',
            satellites: 18,
            hdop: 0.7,
            ntripConnected: settings.ntrip.enabled,
            deviceId: 'DASHBOARD-EMULATOR',
          });
        },
        () => {
          setRoverLocation({
            lat: fallbackLat,
            lng: fallbackLng,
            accuracy: 0.03,
            altitude: 310.0,
            heading: 0,
            speed: 0,
            timestamp: Date.now(),
            fixType: 'SIMULATED',
            satellites: 18,
            hdop: 0.7,
            ntripConnected: settings.ntrip.enabled,
            deviceId: 'DASHBOARD-EMULATOR',
          });
        },
        { enableHighAccuracy: true, timeout: 4000 }
      );
    } else {
      setRoverLocation({
        lat: fallbackLat,
        lng: fallbackLng,
        accuracy: 0.03,
        altitude: 310.0,
        heading: 0,
        speed: 0,
        timestamp: Date.now(),
        fixType: 'SIMULATED',
        satellites: 18,
        hdop: 0.7,
        ntripConnected: settings.ntrip.enabled,
        deviceId: 'DASHBOARD-EMULATOR',
      });
    }
  }, [settings.locationSource, settings.ntrip.enabled, roverLocation, searchedPlace]);

  // True geodesic step movement for Virtual Emulator Mode (in meters!)
  const moveEmulatorMeters = useCallback(
    (northMeters: number, eastMeters: number, heading: number) => {
      setRoverLocation((prev) => {
        const baseLat = prev ? prev.lat : searchedPlace ? searchedPlace.lat : 21.1458;
        const baseLng = prev ? prev.lng : searchedPlace ? searchedPlace.lng : 79.0882;
        const stepped = stepByMeters(baseLat, baseLng, northMeters, eastMeters);

        const updatedLocation: GpsLocation = {
          lat: stepped.lat,
          lng: stepped.lng,
          accuracy: 0.03,
          altitude: prev?.altitude ?? 310.0,
          heading,
          speed: 1.4,
          timestamp: Date.now(),
          fixType: 'SIMULATED',
          satellites: 18,
          hdop: 0.7,
          ntripConnected: settings.ntrip.enabled,
          deviceId: 'DASHBOARD-EMULATOR',
        };

        if (clientRef.current?.connected) {
          clientRef.current.publish(settings.mqttTopic, JSON.stringify(updatedLocation), { qos: 0 });
        }

        return updatedLocation;
      });
    },
    [searchedPlace, settings.mqttTopic, settings.ntrip.enabled]
  );

  // Keyboard WASD / Arrow Navigation in Emulator Mode
  useEffect(() => {
    if (settings.locationSource !== 'emulator') return;

    const stepM = 3; // exact 3 meters per step
    const handleKeyDown = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      switch (e.key) {
        case 'ArrowUp':
        case 'w':
        case 'W':
          e.preventDefault();
          moveEmulatorMeters(stepM, 0, 0);
          break;
        case 'ArrowDown':
        case 's':
        case 'S':
          e.preventDefault();
          moveEmulatorMeters(-stepM, 0, 180);
          break;
        case 'ArrowLeft':
        case 'a':
        case 'A':
          e.preventDefault();
          moveEmulatorMeters(0, -stepM, 270);
          break;
        case 'ArrowRight':
        case 'd':
        case 'D':
          e.preventDefault();
          moveEmulatorMeters(0, stepM, 90);
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [settings.locationSource, moveEmulatorMeters]);

  // Capture boundary point
  const handleCapturePoint = useCallback(
    (locationOverride?: GpsLocation, options?: { checkDistance?: boolean }) => {
      const targetLoc = locationOverride || roverLocation;
      if (!targetLoc) return;

      const activePts = capturedPoints.filter((p) => !p.isExcluded);
      if (activePts.length > 0 && (!locationOverride || options?.checkDistance)) {
        const lastActive = activePts[activePts.length - 1];
        const dist = calculateDistanceMeters(lastActive, targetLoc);
        if (dist > 5000) {
          showToast(
            `Rover is ${(dist / 1000).toFixed(1)} km from loaded parcel. Use Tap Plot on map or Reset for a new local survey.`,
            'warn'
          );
          return;
        }
      }

      setCapturedPoints((prev) => {
        const newPoint: CapturedPoint = {
          id: `pt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          pointNumber: prev.length + 1,
          lat: Number(targetLoc.lat.toFixed(7)),
          lng: Number(targetLoc.lng.toFixed(7)),
          accuracy: targetLoc.accuracy,
          timestamp: targetLoc.timestamp || Date.now(),
          elevation: targetLoc.altitude,
          fixType: targetLoc.fixType,
          satellites: targetLoc.satellites,
          hdop: targetLoc.hdop,
          source: settings.locationSource,
        };
        return [...prev, newPoint];
      });
    },
    [roverLocation, capturedPoints, settings.locationSource, showToast]
  );

  useEffect(() => {
    capturePointRef.current = handleCapturePoint;
  }, [handleCapturePoint]);

  // Filtered Auto Point Capture (rejects GPS drift & unrealistic jumps)
  useEffect(() => {
    if (!settings.autoCaptureEnabled || !roverLocation) return;

    const activePoints = capturedPoints.filter((p) => !p.isExcluded);
    const lastActive = activePoints[activePoints.length - 1];

    const check = passesCaptureFilter(roverLocation, lastActive, {
      maxAccuracyMeters: settings.maxAccuracyMeters,
      minDistanceMeters: settings.autoCaptureDistance || 3,
      minIntervalMs: 800,
    });

    if (check.allowed) {
      handleCapturePoint(roverLocation);
    }
  }, [
    roverLocation,
    capturedPoints,
    settings.autoCaptureEnabled,
    settings.autoCaptureDistance,
    settings.maxAccuracyMeters,
    handleCapturePoint,
  ]);

  const handleResetSurvey = useCallback(() => {
    setCapturedPoints([]);
    setActiveProject(null);
  }, []);

  const handleDeletePoint = useCallback((id: string) => {
    setCapturedPoints((prev) => {
      const filtered = prev.filter((p) => p.id !== id);
      return filtered.map((p, idx) => ({ ...p, pointNumber: idx + 1 }));
    });
  }, []);

  const handleUndoLastPoint = useCallback(() => {
    setCapturedPoints((prev) => prev.slice(0, -1));
  }, []);

  const handleUpdatePointLocation = useCallback((id: string, lat: number, lng: number) => {
    setCapturedPoints((prev) =>
      prev.map((p) => (p.id === id ? { ...p, lat, lng } : p))
    );
  }, []);

  const handleToggleExcludePoint = useCallback((id: string) => {
    setCapturedPoints((prev) =>
      prev.map((p) => (p.id === id ? { ...p, isExcluded: !p.isExcluded } : p))
    );
  }, []);

  const handleAutoUncrossPoints = useCallback(() => {
    setCapturedPoints((prev) => autoUncrossPoints(prev));
    setPolygonDisplayMode('captured');
    showToast('Re-ordered vertices radially around centroid.');
  }, [showToast]);

  const handleSimplifyPoints = useCallback(() => {
    setCapturedPoints((prev) => {
      const simplified = simplifyBoundaryPoints(prev, 0.75);
      showToast(`Simplified track: ${prev.length} → ${simplified.length} vertices`);
      return simplified;
    });
  }, [showToast]);

  const handleSnapCloseLoop = useCallback(() => {
    setCapturedPoints((prev) => {
      const active = prev.filter((p) => !p.isExcluded);
      if (active.length < 3) return prev;
      const first = active[0];
      const last = active[active.length - 1];
      const gap = calculateDistanceMeters(first, last);
      if (gap < 0.2) {
        showToast('Boundary loop is already closed (< 0.2 m gap).');
        return prev;
      }
      if (gap <= 5) {
        const updated = prev.map((p) =>
          p.id === last.id ? { ...p, lat: first.lat, lng: first.lng } : p
        );
        showToast(`Snapped final corner to Point #1 (closed ${gap.toFixed(2)} m gap).`);
        return updated;
      }
      // If gap > 5m, add a closing point at Start #1 or confirm
      showToast(`Closing edge P${last.pointNumber} → P1 is ${gap.toFixed(1)} m (polygon closed via closing edge).`);
      return prev;
    });
  }, [showToast]);

  // Save survey project (New or Update Existing)
  const handleSaveCurrentAsProject = useCallback(
    async (title: string, clientName?: string) => {
      const metrics = calculateSurveyMetrics(
        capturedPoints,
        polygonDisplayMode,
        settings.bighaPreset
      );
      const projectId = activeProject
        ? activeProject.id
        : `proj_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      const updatedProp: PropertyRecord = {
        ...property,
        propertyName: title,
        ownerName: clientName || property.ownerName,
      };
      setProperty(updatedProp);

      const project: SurveyProject = {
        id: projectId,
        title,
        clientName: updatedProp.ownerName || undefined,
        locationName: [updatedProp.village, updatedProp.district, updatedProp.state]
          .filter(Boolean)
          .join(', '),
        property: updatedProp,
        bighaPreset: settings.bighaPreset,
        points: capturedPoints,
        metrics,
        createdAt: activeProject ? activeProject.createdAt : Date.now(),
        updatedAt: Date.now(),
      };
      const res = await saveSurveyProject(project);
      setActiveProject(project);
      showToast(
        res.syncedToCloud
          ? `Saved & synced "${title}" to cloud`
          : `Saved "${title}" to local registry`
      );
    },
    [capturedPoints, polygonDisplayMode, settings.bighaPreset, activeProject, property, showToast]
  );

  const handleQuickSaveActiveProject = useCallback(async () => {
    if (!activeProject) return;
    await handleSaveCurrentAsProject(
      property.propertyName || activeProject.title,
      property.ownerName || activeProject.clientName
    );
  }, [activeProject, property.propertyName, property.ownerName, handleSaveCurrentAsProject]);

  const handleLoadProject = useCallback(
    (project: SurveyProject) => {
      // Always pause auto-capture when loading a saved parcel so sitting elsewhere never adds an abnormal GPS point
      setSettings((prev) => {
        if (!prev.autoCaptureEnabled) return prev;
        const next = { ...prev, autoCaptureEnabled: false };
        try {
          localStorage.setItem('geoverify_app_settings_v1', JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });

      setCapturedPoints(project.points);
      setActiveProject(project);
      if (project.property) {
        setProperty({ ...DEFAULT_PROPERTY, ...project.property });
      } else {
        setProperty({
          ...DEFAULT_PROPERTY,
          propertyName: project.title,
          ownerName: project.clientName || '',
        });
      }
      if (project.points.length > 0) {
        setSearchedPlace({
          placeId: project.id,
          displayName: project.title,
          shortName: project.title,
          lat: project.points[0].lat,
          lng: project.points[0].lng,
        });
        setAutoFollow(false);
      }
      showToast(`Loaded "${project.title}" (auto-capture paused for safe editing)`);
    },
    [showToast]
  );

  const handleUploadMapFile = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = async (event) => {
        try {
          const text = event.target?.result as string;
          const parsed = JSON.parse(text);

          let loadedPoints: CapturedPoint[] = [];
          let loadedTitle = file.name.replace(/\.[^/.]+$/, '').replace(/_/g, ' ');
          let loadedProperty: PropertyRecord | undefined;

          if (parsed.points && Array.isArray(parsed.points)) {
            loadedPoints = parsed.points;
            if (parsed.title) loadedTitle = parsed.title;
            if (parsed.property) loadedProperty = parsed.property;
          } else if (parsed.type === 'FeatureCollection' && Array.isArray(parsed.features)) {
            let ptIdx = 1;
            parsed.features.forEach((feat: any) => {
              if (feat.geometry && feat.geometry.type === 'Point') {
                const [lng, lat, elev] = feat.geometry.coordinates;
                loadedPoints.push({
                  id: `pt_json_${Date.now()}_${ptIdx}`,
                  pointNumber: ptIdx++,
                  lat,
                  lng,
                  elevation: elev ?? 120,
                  timestamp: Date.now(),
                });
              } else if (feat.geometry && feat.geometry.type === 'Polygon') {
                if (feat.properties?.title) loadedTitle = feat.properties.title;
                const ring: number[][] = feat.geometry.coordinates[0] || [];
                const first = ring[0];
                const last = ring[ring.length - 1];
                const isClosed = ring.length > 1 && first[0] === last[0] && first[1] === last[1];
                (isClosed ? ring.slice(0, -1) : ring).forEach((coord: number[]) => {
                  const [lng, lat, elev] = coord;
                  loadedPoints.push({
                    id: `pt_json_${Date.now()}_${ptIdx}`,
                    pointNumber: ptIdx++,
                    lat,
                    lng,
                    elevation: elev ?? 120,
                    timestamp: Date.now(),
                  });
                });
              } else if (feat.geometry && feat.geometry.type === 'LineString') {
                const coords: number[][] = feat.geometry.coordinates || [];
                coords.forEach((coord: number[]) => {
                  const [lng, lat, elev] = coord;
                  loadedPoints.push({
                    id: `pt_json_${Date.now()}_${ptIdx}`,
                    pointNumber: ptIdx++,
                    lat,
                    lng,
                    elevation: elev ?? 120,
                    timestamp: Date.now(),
                  });
                });
              }
            });
          }

          if (loadedPoints.length > 0) {
            const metrics = calculateSurveyMetrics(
              loadedPoints,
              'captured',
              settings.bighaPreset
            );
            const project: SurveyProject = {
              id: `proj_upload_${Date.now()}`,
              title: loadedTitle,
              property: loadedProperty,
              bighaPreset: settings.bighaPreset,
              points: loadedPoints,
              metrics,
              createdAt: Date.now(),
              updatedAt: Date.now(),
            };
            await saveSurveyProject(project);
            handleLoadProject(project);
            showToast(`Loaded "${loadedTitle}" (${loadedPoints.length} vertices)`);
          } else {
            showToast('No valid boundary points found in file.', 'warn');
          }
        } catch (err) {
          console.error('File parsing error:', err);
          showToast('Invalid JSON or GeoJSON survey file.', 'warn');
        }
      };
      reader.readAsText(file);
    },
    [handleLoadProject, settings.bighaPreset, showToast]
  );

  // Capture point by clicking directly on the map (only when Tap Plot is enabled!)
  const handleMapClick = useCallback((lat: number, lng: number) => {
    setCapturedPoints((prev) => [
      ...prev,
      {
        id: `pt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        pointNumber: prev.length + 1,
        lat: Number(lat.toFixed(7)),
        lng: Number(lng.toFixed(7)),
        accuracy: 0.05,
        timestamp: Date.now(),
        elevation: 120.0,
        fixType: 'SIMULATED',
        source: 'manual_map',
      },
    ]);
  }, []);

  return (
    <main className="relative w-full h-[100dvh] overflow-hidden bg-slate-950 font-sans">
      {/* Non-overlapping Top-Left Responsive Floating Stack */}
      <div className="absolute top-3 left-3 right-3 md:right-[24.5rem] lg:right-[27rem] z-[450] flex flex-col gap-2 pointer-events-none">
        {/* Row 1: Brand + Surveyor + Verify + Place Search */}
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 pointer-events-auto shrink-0">
            <div className="bg-slate-900/95 backdrop-blur-md border border-slate-700/80 px-2.5 py-1.5 rounded-xl flex items-center space-x-2 shadow-lg">
              <div className="w-6 h-6 rounded-lg bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center">
                <Compass className="w-3.5 h-3.5 text-cyan-400" />
              </div>
              <div className="text-xs font-bold text-white tracking-wide">
                GeoVerify{' '}
                <span className="hidden sm:inline text-[10px] text-cyan-400 font-mono font-normal">
                  DILRMP
                </span>
              </div>
            </div>

            <button
              onClick={() => setIsAuthOpen(true)}
              className={`backdrop-blur-md border px-2.5 py-1.5 rounded-xl flex items-center space-x-1.5 font-bold text-xs shadow-lg transition ${
                user.isAuthenticated
                  ? 'bg-slate-900/95 hover:bg-slate-800 border-slate-700 text-white'
                  : 'bg-cyan-600 hover:bg-cyan-500 border-cyan-500/50 text-white'
              }`}
              title="Surveyor Profile & Authentication"
            >
              <span className="w-4 h-4 rounded-full bg-cyan-500/20 text-cyan-300 text-[10px] flex items-center justify-center font-mono">
                {user.isAuthenticated ? user.name.charAt(0).toUpperCase() : 'ID'}
              </span>
              <span className="hidden sm:inline text-[11px] max-w-[90px] truncate">
                {user.isAuthenticated ? user.name.split(' ')[0] : 'Surveyor ID'}
              </span>
            </button>

            <Link
              href="/verify"
              className="bg-slate-900/95 hover:bg-slate-800 backdrop-blur-md border border-slate-700/80 px-2.5 py-1.5 rounded-xl flex items-center gap-1 text-[11px] font-semibold text-emerald-300 shadow-lg transition"
              title="Open QR Certificate Verification Portal"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span className="hidden lg:inline">Verify QR</span>
            </Link>
          </div>

          <div className="pointer-events-auto flex-1 flex justify-end min-w-[110px]">
            <PlaceSearchBar
              onSelectPlace={(place) => {
                setSearchedPlace(place);
                setAutoFollow(false);
                if (settings.locationSource === 'emulator') {
                  setRoverLocation({
                    lat: Number(place.lat.toFixed(7)),
                    lng: Number(place.lng.toFixed(7)),
                    accuracy: 0.03,
                    altitude: 310.0,
                    heading: 0,
                    speed: 0,
                    timestamp: Date.now(),
                    fixType: 'SIMULATED',
                    satellites: 18,
                    hdop: 0.7,
                    ntripConnected: settings.ntrip.enabled,
                    deviceId: 'DASHBOARD-EMULATOR',
                  });
                }
              }}
            />
          </div>
        </header>

        {/* Row 2: Active Loaded Survey Banner (flows naturally below Header) */}
        {activeProject && (
          <div className="pointer-events-auto self-start bg-slate-900/95 backdrop-blur-md border border-cyan-500/50 px-3 py-1.5 rounded-xl flex flex-wrap items-center gap-2 text-white text-xs shadow-xl max-w-full">
            <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse shrink-0" />
            <span className="text-[10px] font-mono text-cyan-400 uppercase font-bold">
              Active:
            </span>
            <span className="font-bold text-white truncate max-w-[140px] sm:max-w-[200px]">
              {property.propertyName || activeProject.title}
            </span>
            <button
              onClick={handleQuickSaveActiveProject}
              className="px-2 py-0.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded-lg font-bold text-[10px] flex items-center gap-1 transition"
            >
              <Save className="w-3 h-3" />
              <span>Save</span>
            </button>
            <button
              onClick={() => setActiveProject(null)}
              className="text-slate-400 hover:text-white text-[10px] font-mono underline"
            >
              Close
            </button>
          </div>
        )}

        {/* Row 3: Toast Notification */}
        {toast && (
          <div
            className={`pointer-events-auto self-start text-xs px-3 py-2 rounded-xl shadow-2xl flex items-center gap-2 font-mono border ${
              toast.type === 'warn'
                ? 'bg-amber-950/95 border-amber-500/50 text-amber-200'
                : 'bg-emerald-950/95 border-emerald-500/50 text-emerald-200'
            }`}
          >
            {toast.type === 'warn' ? (
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            ) : (
              <Check className="w-4 h-4 text-emerald-400 shrink-0" />
            )}
            <span>{toast.msg}</span>
          </div>
        )}

        {/* Row 4: Floating Emulator Joystick (flows cleanly in top-left stack so it never overlaps map HUD or mobile sheet!) */}
        {settings.locationSource === 'emulator' && !isPanelOpen && (
          <div className="pointer-events-auto self-start select-none">
            {isJoystickMinimized ? (
              <button
                onClick={() => setIsJoystickMinimized(false)}
                className="bg-slate-900/95 hover:bg-slate-800 backdrop-blur-md border border-cyan-500/50 px-3 py-1.5 rounded-xl shadow-xl flex items-center space-x-2 text-cyan-300 font-bold text-xs transition"
              >
                <Gamepad2 className="w-4 h-4 text-cyan-400" />
                <span>Joystick (WASD)</span>
              </button>
            ) : (
              <div className="bg-slate-900/95 backdrop-blur-md border border-slate-700 p-2.5 rounded-2xl shadow-2xl flex flex-col items-center space-y-1.5">
                <div className="flex items-center justify-between w-full border-b border-slate-800 pb-1 gap-3">
                  <span className="text-[10px] font-bold text-cyan-400 font-mono flex items-center gap-1">
                    <Gamepad2 className="w-3.5 h-3.5" /> ROVER WALK (3m)
                  </span>
                  <div className="flex items-center space-x-1">
                    <Link
                      href="/emulator"
                      target="_blank"
                      className="text-[9px] text-slate-400 hover:text-white flex items-center gap-0.5 hover:underline"
                    >
                      <span>Studio</span>
                      <ExternalLink className="w-2.5 h-2.5" />
                    </Link>
                    <button
                      onClick={() => setIsJoystickMinimized(true)}
                      className="p-0.5 rounded text-slate-400 hover:text-white hover:bg-slate-800"
                      title="Minimize Joystick"
                    >
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-col items-center space-y-1">
                  <button
                    onClick={() => moveEmulatorMeters(3, 0, 0)}
                    className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-cyan-600 text-slate-200 hover:text-white flex items-center justify-center border border-slate-700 transition active:scale-95"
                    title="Move 3m North (W / Up)"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <div className="flex items-center space-x-2">
                    <button
                      onClick={() => moveEmulatorMeters(0, -3, 270)}
                      className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-cyan-600 text-slate-200 hover:text-white flex items-center justify-center border border-slate-700 transition active:scale-95"
                      title="Move 3m West (A / Left)"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <div className="w-3.5 h-3.5 rounded-full bg-cyan-500/30 border border-cyan-400/60" />
                    <button
                      onClick={() => moveEmulatorMeters(0, 3, 90)}
                      className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-cyan-600 text-slate-200 hover:text-white flex items-center justify-center border border-slate-700 transition active:scale-95"
                      title="Move 3m East (D / Right)"
                    >
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                  <button
                    onClick={() => moveEmulatorMeters(-3, 0, 180)}
                    className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-cyan-600 text-slate-200 hover:text-white flex items-center justify-center border border-slate-700 transition active:scale-95"
                    title="Move 3m South (S / Down)"
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Full-Screen GIS Map */}
      <div className="w-full h-full">
        <DynamicMap
          roverLocation={roverLocation}
          capturedPoints={capturedPoints}
          autoFollow={autoFollow}
          onToggleAutoFollow={() => setAutoFollow((prev) => !prev)}
          searchedPlace={searchedPlace}
          mapStyle={settings.mapStyle}
          onChangeMapStyle={(style) =>
            handleUpdateSettings({ ...settings, mapStyle: style })
          }
          polygonDisplayMode={polygonDisplayMode}
          bighaPreset={settings.bighaPreset}
          centerOnUserTrigger={centerOnUserTrigger}
          onMapClick={handleMapClick}
          isMapTapCaptureEnabled={isMapTapCaptureEnabled}
          onToggleMapTapCapture={() => setIsMapTapCaptureEnabled((prev) => !prev)}
          isVertexEditUnlocked={isVertexEditUnlocked}
          onToggleVertexEditUnlocked={() => setIsVertexEditUnlocked((prev) => !prev)}
          hideHudBadge={isPanelOpen}
        />
      </div>

      {/* Survey Workspace Control Panel */}
      <ControlPanel
        roverLocation={roverLocation}
        capturedPoints={capturedPoints}
        onCapturePoint={() => handleCapturePoint()}
        onResetSurvey={handleResetSurvey}
        onDeletePoint={handleDeletePoint}
        onUndoLastPoint={handleUndoLastPoint}
        onUpdatePointLocation={handleUpdatePointLocation}
        onToggleExcludePoint={handleToggleExcludePoint}
        onSimplifyPoints={handleSimplifyPoints}
        onSnapCloseLoop={handleSnapCloseLoop}
        mqttStatus={mqttStatus}
        locationSource={settings.locationSource}
        onOpenSettings={() => setIsSettingsOpen(true)}
        autoCaptureEnabled={settings.autoCaptureEnabled}
        polygonDisplayMode={polygonDisplayMode}
        onChangePolygonDisplayMode={setPolygonDisplayMode}
        onAutoUncrossPoints={handleAutoUncrossPoints}
        onOpenProjectsModal={() => setIsProjectsOpen(true)}
        onToggleAutoCapture={() =>
          handleUpdateSettings({
            ...settings,
            autoCaptureEnabled: !settings.autoCaptureEnabled,
          })
        }
        onUploadMapFile={handleUploadMapFile}
        property={property}
        onUpdateProperty={setProperty}
        bighaPreset={settings.bighaPreset}
        ntripConfig={settings.ntrip}
        activeProjectId={activeProject?.id}
        isPanelOpen={isPanelOpen}
        onCloseMobilePanel={() => setIsPanelOpen(false)}
        onPdfGenerated={(reportId, _url, filename) => {
          showToast(`Issued QR PDF ${reportId} (${filename})`);
        }}
      />

      {/* Mobile Bottom Navigation Bar */}
      <MobileNavBar
        onCenterLocation={() => setCenterOnUserTrigger((prev) => prev + 1)}
        onCapturePoint={() => handleCapturePoint()}
        isPanelOpen={isPanelOpen}
        onTogglePanel={() => setIsPanelOpen((prev) => !prev)}
        onOpenSettings={() => setIsSettingsOpen(true)}
        autoCaptureEnabled={settings.autoCaptureEnabled}
        onToggleAutoCapture={() =>
          handleUpdateSettings({
            ...settings,
            autoCaptureEnabled: !settings.autoCaptureEnabled,
          })
        }
        capturedCount={capturedPoints.length}
        isRoverActive={Boolean(roverLocation)}
      />

      {/* Database Projects Registry Modal */}
      <ProjectsModal
        isOpen={isProjectsOpen}
        onClose={() => setIsProjectsOpen(false)}
        onLoadProject={handleLoadProject}
        onSaveCurrentAsProject={handleSaveCurrentAsProject}
        hasActivePoints={capturedPoints.length > 0}
        activeProperty={property}
      />

      {/* GNSS, NTRIP & System Settings Modal */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        user={user}
        onOpenAuthModal={() => setIsAuthOpen(true)}
        onLogoutUser={() => {
          localStorage.removeItem('geoverify_user_profile_v1');
          setUser({
            id: '',
            name: 'Guest Surveyor',
            email: '',
            role: 'lead_surveyor',
            organization: '',
            licenseId: '',
            authProvider: 'local_profile',
            isAuthenticated: false,
          });
        }}
      />

      {/* Surveyor Identity & Auth Modal */}
      <AuthModal
        isOpen={isAuthOpen}
        onClose={() => setIsAuthOpen(false)}
        user={user}
        onUpdateUser={(updatedUser) => {
          setUser(updatedUser);
          setProperty((prev) => ({
            ...prev,
            surveyorName: updatedUser.name || prev.surveyorName,
            surveyorLicenseId: updatedUser.licenseId || prev.surveyorLicenseId,
          }));
        }}
      />
    </main>
  );
}
