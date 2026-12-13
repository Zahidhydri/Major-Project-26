'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import mqtt, { MqttClient } from 'mqtt';
import { DEFAULT_MQTT_CONFIG } from '@/lib/mqtt';
import { formatDMS, stepByMeters } from '@/lib/geo';
import DynamicMap from '@/components/map/DynamicMap';
import { CapturedPoint, GnssFixType } from '@/types/survey';
import {
  Radio,
  Play,
  Square,
  Wifi,
  WifiOff,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Sliders,
  Footprints,
  LocateFixed,
  MapPin,
  Keyboard,
  RefreshCw,
  Satellite,
  Trash2,
  Plus,
  Map as MapIcon,
} from 'lucide-react';

type PatrolShape = 'square' | 'l_shape' | 'triangle';

export default function RoverEmulatorPage() {
  const [isSurveying, setIsSurveying] = useState(true);
  const [mqttStatus, setMqttStatus] = useState<'connected' | 'connecting' | 'disconnected' | 'error'>('connecting');
  const [currentPosition, setCurrentPosition] = useState<{
    lat: number;
    lng: number;
    accuracy?: number;
    altitude?: number | null;
    heading?: number | null;
    speed?: number | null;
    timestamp: number;
    fixType?: GnssFixType;
    satellites?: number;
    hdop?: number;
    ntripConnected?: boolean;
  } | null>(null);

  const [trackPoints, setTrackPoints] = useState<CapturedPoint[]>([]);
  const [packetsSent, setPacketsSent] = useState(0);
  const [lastTransmission, setLastTransmission] = useState<string>('Never');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [simulatedMode, setSimulatedMode] = useState(true);
  const [stepMeters, setStepMeters] = useState<number>(3);
  const [simFixType, setSimFixType] = useState<GnssFixType>('RTK_FIXED');
  const [autoWalk, setAutoWalk] = useState(false);
  const [patrolShape, setPatrolShape] = useState<PatrolShape>('square');
  const [inputLat, setInputLat] = useState<string>('21.1458000');
  const [inputLng, setInputLng] = useState<string>('79.0882000');
  const [locationSynced, setLocationSynced] = useState(false);
  const [activeDirection, setActiveDirection] = useState<'N' | 'S' | 'E' | 'W' | null>(null);
  const [mobileView, setMobileView] = useState<'controls' | 'map'>('controls');

  const clientRef = useRef<MqttClient | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const autoWalkIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const positionRef = useRef(currentPosition);
  const hasSyncedOnceRef = useRef(false);

  useEffect(() => {
    positionRef.current = currentPosition;
  }, [currentPosition]);

  const brokerUrl = process.env.NEXT_PUBLIC_MQTT_BROKER || DEFAULT_MQTT_CONFIG.brokerUrl;
  const topic = process.env.NEXT_PUBLIC_MQTT_TOPIC || DEFAULT_MQTT_CONFIG.topic;

  // Initialize MQTT Client
  useEffect(() => {
    const clientId = `${DEFAULT_MQTT_CONFIG.clientIdPrefix}emitter_${Math.random()
      .toString(16)
      .substring(2, 8)}`;
    setMqttStatus('connecting');

    const client = mqtt.connect(brokerUrl, {
      clientId,
      clean: true,
      connectTimeout: 8000,
      reconnectPeriod: 3000,
    });

    clientRef.current = client;
    client.on('connect', () => setMqttStatus('connected'));
    client.on('error', () => setMqttStatus('error'));
    client.on('close', () => setMqttStatus('disconnected'));

    return () => {
      try {
        client.end(true);
      } catch {
        // ignore
      }
    };
  }, [brokerUrl]);

  const getSimQuality = (fix: GnssFixType) => {
    if (fix === 'RTK_FIXED') return { acc: 0.02, sats: 20, hdop: 0.6, ntrip: true };
    if (fix === 'RTK_FLOAT') return { acc: 0.35, sats: 14, hdop: 1.1, ntrip: true };
    if (fix === 'DGPS') return { acc: 1.2, sats: 11, hdop: 1.5, ntrip: false };
    return { acc: 4.5, sats: 7, hdop: 2.8, ntrip: false };
  };

  // Publish telemetry payload cleanly outside React state updaters
  const publishLocation = useCallback(
    (
      lat: number,
      lng: number,
      accuracy?: number,
      altitude?: number | null,
      heading?: number | null,
      speed?: number | null,
      fixOverride?: GnssFixType
    ) => {
      const now = Date.now();
      const fix = fixOverride || simFixType;
      const qual = getSimQuality(fix);
      const payload = {
        lat: Number(lat.toFixed(7)),
        lng: Number(lng.toFixed(7)),
        accuracy: accuracy !== undefined ? Number(accuracy.toFixed(2)) : qual.acc,
        altitude: altitude !== undefined ? altitude : 310.5,
        heading: heading !== undefined ? heading : 0,
        speed: speed !== undefined ? speed : 1.2,
        timestamp: now,
        fixType: fix,
        satellites: qual.sats,
        hdop: qual.hdop,
        ntripConnected: qual.ntrip,
        ntripAgeSec: qual.ntrip ? 0.8 : null,
        deviceId: 'ESP32-LC29H-EMU',
      };

      setCurrentPosition(payload);
      setInputLat(payload.lat.toFixed(7));
      setInputLng(payload.lng.toFixed(7));
      setLastTransmission(new Date(now).toLocaleTimeString());

      if (clientRef.current?.connected) {
        clientRef.current.publish(topic, JSON.stringify(payload), { qos: 0 }, (err) => {
          if (!err) {
            setPacketsSent((p) => p + 1);
          }
        });
      }
    },
    [topic, simFixType]
  );

  // Sync to real device location on button click or initial mount ONLY
  const syncToUserLocation = useCallback(() => {
    if (!('geolocation' in navigator)) {
      setErrorMessage('Geolocation not supported; using default origin.');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(7));
        const lng = Number(pos.coords.longitude.toFixed(7));
        const acc = pos.coords.accuracy || 0.03;
        const alt = pos.coords.altitude || 310.0;
        setLocationSynced(true);
        setErrorMessage(null);
        publishLocation(lat, lng, acc, alt, 0, 0);
        setTimeout(() => setLocationSynced(false), 2000);
      },
      (err) => {
        setErrorMessage(`Location note: ${err.message}. Using Nagpur coordinates.`);
        if (!positionRef.current) {
          publishLocation(21.1458, 79.0882, 0.02, 310.0, 0, 0);
        }
      },
      { enableHighAccuracy: true, timeout: 5000 }
    );
  }, [publishLocation]);

  useEffect(() => {
    if (!hasSyncedOnceRef.current) {
      hasSyncedOnceRef.current = true;
      syncToUserLocation();
    }
  }, [syncToUserLocation]);

  // Real Hardware Geolocation Watch Mode
  useEffect(() => {
    if (isSurveying && !simulatedMode) {
      if (!('geolocation' in navigator)) {
        setErrorMessage('Geolocation is not supported by your browser.');
        return;
      }
      setErrorMessage(null);
      const id = navigator.geolocation.watchPosition(
        (position) => {
          const { latitude, longitude, accuracy, altitude, heading, speed } = position.coords;
          publishLocation(latitude, longitude, accuracy, altitude, heading, speed, 'SINGLE');
        },
        (error) => setErrorMessage(`GPS: ${error.message}`),
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
      );
      watchIdRef.current = id;
    } else if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }

    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, [isSurveying, simulatedMode, publishLocation]);

  // Geodesic meter step helper (never invokes side-effects inside state updater!)
  const moveSimulatedMeters = useCallback(
    (northM: number, eastM: number, heading: number, dir?: 'N' | 'S' | 'E' | 'W') => {
      if (!isSurveying) setIsSurveying(true);
      if (dir) {
        setActiveDirection(dir);
        setTimeout(() => setActiveDirection(null), 200);
      }

      const prev = positionRef.current;
      const baseLat = prev ? prev.lat : 21.1458;
      const baseLng = prev ? prev.lng : 79.0882;
      const stepped = stepByMeters(baseLat, baseLng, northM, eastM);
      const qual = getSimQuality(simFixType);

      publishLocation(stepped.lat, stepped.lng, qual.acc, 310.0, heading, 1.4, simFixType);
    },
    [isSurveying, publishLocation, simFixType]
  );

  // Desktop WASD / Arrows
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT') return;

      switch (e.key) {
        case 'ArrowUp':
        case 'w':
        case 'W':
          e.preventDefault();
          moveSimulatedMeters(stepMeters, 0, 0, 'N');
          break;
        case 'ArrowDown':
        case 's':
        case 'S':
          e.preventDefault();
          moveSimulatedMeters(-stepMeters, 0, 180, 'S');
          break;
        case 'ArrowLeft':
        case 'a':
        case 'A':
          e.preventDefault();
          moveSimulatedMeters(0, -stepMeters, 270, 'W');
          break;
        case 'ArrowRight':
        case 'd':
        case 'D':
          e.preventDefault();
          moveSimulatedMeters(0, stepMeters, 90, 'E');
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [moveSimulatedMeters, stepMeters]);

  // Auto Boundary Patrol Presets (Square, L-Shape Irregular, Triangle)
  useEffect(() => {
    if (autoWalk && isSurveying) {
      let stepIdx = 0;

      const squareSteps = [
        { n: stepMeters, e: 0, h: 0, d: 'N' as const },
        { n: stepMeters, e: 0, h: 0, d: 'N' as const },
        { n: stepMeters, e: 0, h: 0, d: 'N' as const },
        { n: 0, e: stepMeters, h: 90, d: 'E' as const },
        { n: 0, e: stepMeters, h: 90, d: 'E' as const },
        { n: 0, e: stepMeters, h: 90, d: 'E' as const },
        { n: -stepMeters, e: 0, h: 180, d: 'S' as const },
        { n: -stepMeters, e: 0, h: 180, d: 'S' as const },
        { n: -stepMeters, e: 0, h: 180, d: 'S' as const },
        { n: 0, e: -stepMeters, h: 270, d: 'W' as const },
        { n: 0, e: -stepMeters, h: 270, d: 'W' as const },
        { n: 0, e: -stepMeters, h: 270, d: 'W' as const },
      ];

      const lShapeSteps = [
        { n: stepMeters, e: 0, h: 0, d: 'N' as const },
        { n: stepMeters, e: 0, h: 0, d: 'N' as const },
        { n: stepMeters, e: 0, h: 0, d: 'N' as const },
        { n: 0, e: stepMeters, h: 90, d: 'E' as const },
        { n: 0, e: stepMeters, h: 90, d: 'E' as const },
        { n: -stepMeters, e: 0, h: 180, d: 'S' as const },
        { n: 0, e: stepMeters, h: 90, d: 'E' as const },
        { n: 0, e: stepMeters, h: 90, d: 'E' as const },
        { n: -stepMeters, e: 0, h: 180, d: 'S' as const },
        { n: -stepMeters, e: 0, h: 180, d: 'S' as const },
        { n: 0, e: -stepMeters * 4, h: 270, d: 'W' as const },
      ];

      const triangleSteps = [
        { n: stepMeters * 3, e: stepMeters * 1.5, h: 27, d: 'N' as const },
        { n: -stepMeters * 3, e: stepMeters * 1.5, h: 153, d: 'S' as const },
        { n: 0, e: -stepMeters * 3, h: 270, d: 'W' as const },
      ];

      const pattern =
        patrolShape === 'l_shape'
          ? lShapeSteps
          : patrolShape === 'triangle'
          ? triangleSteps
          : squareSteps;

      autoWalkIntervalRef.current = setInterval(() => {
        const s = pattern[stepIdx % pattern.length];
        moveSimulatedMeters(s.n, s.e, s.h, s.d);
        stepIdx++;
      }, 1200);
    } else if (autoWalkIntervalRef.current) {
      clearInterval(autoWalkIntervalRef.current);
      autoWalkIntervalRef.current = null;
    }

    return () => {
      if (autoWalkIntervalRef.current) clearInterval(autoWalkIntervalRef.current);
    };
  }, [autoWalk, isSurveying, patrolShape, stepMeters, moveSimulatedMeters]);

  const handleMarkPreviewVertex = () => {
    if (!currentPosition) return;
    setTrackPoints((prev) => [
      ...prev,
      {
        id: `emu_pt_${Date.now()}_${prev.length}`,
        pointNumber: prev.length + 1,
        lat: currentPosition.lat,
        lng: currentPosition.lng,
        accuracy: currentPosition.accuracy,
        timestamp: Date.now(),
        fixType: currentPosition.fixType,
      },
    ]);
  };

  const handleApplyCustomCoords = () => {
    const lat = parseFloat(inputLat);
    const lng = parseFloat(inputLng);
    if (!isNaN(lat) && !isNaN(lng)) {
      publishLocation(lat, lng, getSimQuality(simFixType).acc, 310.0, 0, 0);
    }
  };

  return (
    <div className="w-full h-[100dvh] bg-slate-950 text-slate-100 flex flex-col font-sans overflow-hidden">
      {/* Studio Header */}
      <header className="w-full h-14 bg-slate-900/95 backdrop-blur-md border-b border-slate-800 px-3 sm:px-5 flex items-center justify-between gap-2 shrink-0 z-50">
        <div className="flex items-center space-x-2.5 min-w-0">
          <Link
            href="/"
            className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 font-semibold text-xs border border-slate-700 transition shrink-0"
          >
            ← Dashboard
          </Link>
          <div className="flex items-center space-x-2 min-w-0">
            <div className="w-2.5 h-2.5 rounded-full bg-cyan-400 animate-pulse shrink-0" />
            <h1 className="text-xs font-bold text-white tracking-wider font-mono uppercase truncate">
              ESP32 + LC29H RTK Telemetry Studio
            </h1>
          </div>
        </div>

        <div className="flex items-center space-x-2 shrink-0">
          <button
            onClick={syncToUserLocation}
            className="hidden sm:flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-semibold text-xs transition"
          >
            <LocateFixed className="w-3.5 h-3.5" />
            <span>{locationSynced ? 'Synced!' : 'My Location'}</span>
          </button>

          {mqttStatus === 'connected' ? (
            <span className="flex items-center space-x-1 text-[10px] text-emerald-400 bg-emerald-500/10 px-2.5 py-1 rounded-xl border border-emerald-500/30 font-bold font-mono">
              <Wifi className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">MQTT LIVE</span>
            </span>
          ) : (
            <span className="flex items-center space-x-1 text-[10px] text-amber-400 bg-amber-500/10 px-2.5 py-1 rounded-xl border border-amber-500/30 font-bold font-mono">
              <WifiOff className="w-3.5 h-3.5" />
              <span className="capitalize hidden sm:inline">{mqttStatus}</span>
            </span>
          )}
        </div>
      </header>

      {/* Mobile/Tablet View Switcher */}
      <div className="grid grid-cols-2 lg:hidden bg-slate-950 border-b border-slate-800 p-1 gap-1 shrink-0">
        <button
          onClick={() => setMobileView('controls')}
          className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 ${
            mobileView === 'controls' ? 'bg-cyan-600 text-white' : 'text-slate-400'
          }`}
        >
          <Sliders className="w-3.5 h-3.5" />
          <span>Rover Controls</span>
        </button>
        <button
          onClick={() => setMobileView('map')}
          className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 ${
            mobileView === 'map' ? 'bg-cyan-600 text-white' : 'text-slate-400'
          }`}
        >
          <MapIcon className="w-3.5 h-3.5" />
          <span>Live Map ({trackPoints.length})</span>
        </button>
      </div>

      {/* Main Responsive 2-Column Layout */}
      <div className="flex-1 min-h-0 w-full grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
        {/* Left Column: Telemetry & D-Pad */}
        <div
          className={`lg:col-span-5 h-full overflow-y-auto p-3 sm:p-4 space-y-3.5 border-r border-slate-800/80 bg-slate-950/60 ${
            mobileView === 'controls' ? 'block' : 'hidden lg:block'
          }`}
        >
          {errorMessage && (
            <div className="p-2.5 rounded-xl bg-amber-950/50 border border-amber-700/60 text-amber-200 text-[11px] font-mono">
              {errorMessage}
            </div>
          )}

          {/* Start / Pause Stream */}
          <button
            onClick={() => {
              if (!isSurveying) {
                setIsSurveying(true);
                if (currentPosition) {
                  publishLocation(
                    currentPosition.lat,
                    currentPosition.lng,
                    currentPosition.accuracy,
                    currentPosition.altitude,
                    currentPosition.heading,
                    currentPosition.speed
                  );
                }
              } else {
                setIsSurveying(false);
                setAutoWalk(false);
              }
            }}
            className={`w-full py-3.5 px-5 rounded-2xl font-black text-xs sm:text-sm tracking-wider uppercase transition flex items-center justify-center space-x-2.5 shadow-xl ${
              isSurveying
                ? 'bg-rose-600 hover:bg-rose-500 text-white border border-rose-400'
                : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 border border-emerald-300'
            }`}
          >
            {isSurveying ? (
              <>
                <Square className="w-4 h-4 fill-current" />
                <span>PAUSE TELEMETRY STREAM</span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4 fill-current" />
                <span>START TELEMETRY STREAM</span>
              </>
            )}
          </button>

          {/* Telemetry HUD */}
          <div className="bg-slate-900/90 rounded-2xl border border-slate-800 p-3.5 space-y-2.5 font-mono shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <span className="text-[10px] font-bold text-cyan-400 flex items-center gap-1.5 uppercase">
                <Radio className="w-3.5 h-3.5" /> LC29H RTK Telemetry HUD
              </span>
              <div className="flex items-center gap-1.5">
                <select
                  value={simFixType}
                  onChange={(e) => setSimFixType(e.target.value as GnssFixType)}
                  className="bg-slate-950 border border-slate-700 text-emerald-300 rounded-lg px-2 py-0.5 text-[10px]"
                  title="Simulate RTK Fix Quality"
                >
                  <option value="RTK_FIXED">RTK FIXED (±0.02m)</option>
                  <option value="RTK_FLOAT">RTK FLOAT (±0.35m)</option>
                  <option value="DGPS">DGPS (±1.2m)</option>
                  <option value="SINGLE">SINGLE GPS (±4.5m)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="bg-slate-950 p-2 rounded-xl border border-slate-800">
                <div className="text-[9px] text-slate-400">LATITUDE</div>
                <div className="text-xs sm:text-sm font-bold text-white mt-0.5">
                  {currentPosition ? currentPosition.lat.toFixed(7) : '0.0000000'}°
                </div>
                <div className="text-[9px] text-slate-500 truncate">
                  {currentPosition ? formatDMS(currentPosition.lat, true) : '--'}
                </div>
              </div>

              <div className="bg-slate-950 p-2 rounded-xl border border-slate-800">
                <div className="text-[9px] text-slate-400">LONGITUDE</div>
                <div className="text-xs sm:text-sm font-bold text-white mt-0.5">
                  {currentPosition ? currentPosition.lng.toFixed(7) : '0.0000000'}°
                </div>
                <div className="text-[9px] text-slate-500 truncate">
                  {currentPosition ? formatDMS(currentPosition.lng, false) : '--'}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="bg-slate-950 p-2 rounded-xl border border-slate-800">
                <div className="text-[8px] text-slate-400 uppercase">Accuracy</div>
                <div className="text-xs font-bold text-emerald-400">
                  ±{(currentPosition?.accuracy ?? 0.02).toFixed(2)}m
                </div>
              </div>
              <div className="bg-slate-950 p-2 rounded-xl border border-slate-800">
                <div className="text-[8px] text-slate-400 uppercase">Sats / HDOP</div>
                <div className="text-xs font-bold text-cyan-300">
                  {currentPosition?.satellites ?? 20} / {currentPosition?.hdop ?? 0.6}
                </div>
              </div>
              <div className="bg-slate-950 p-2 rounded-xl border border-slate-800">
                <div className="text-[8px] text-slate-400 uppercase">NTRIP RTCM</div>
                <div className="text-xs font-bold text-amber-300 flex items-center justify-center gap-1">
                  <Satellite className="w-3 h-3" />
                  <span>{currentPosition?.ntripConnected ? 'ON' : 'OFF'}</span>
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-[10px] text-slate-400">
              <span>
                Packets: <strong className="text-white">{packetsSent}</strong>
              </span>
              <span>
                Last Sent: <strong className="text-cyan-400">{lastTransmission}</strong>
              </span>
              <button
                onClick={() => setSimulatedMode((v) => !v)}
                className="text-[10px] px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-300 hover:text-white"
              >
                {simulatedMode ? 'Mode: Virtual' : 'Mode: Device GPS'}
              </button>
            </div>
          </div>

          {/* Geodesic D-Pad & Patrol */}
          <div className="bg-slate-900/90 rounded-2xl border border-slate-800 p-3.5 space-y-3 shadow-xl">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-200 flex items-center gap-1.5">
                <Sliders className="w-4 h-4 text-cyan-400" />
                <span>Geodesic Walk Pad</span>
              </span>
              <div className="flex items-center space-x-1.5 text-[10px] font-mono">
                <span className="text-slate-400">Step:</span>
                <select
                  value={stepMeters}
                  onChange={(e) => setStepMeters(Number(e.target.value))}
                  className="bg-slate-950 border border-slate-700 text-cyan-300 rounded-lg px-2 py-1"
                >
                  <option value={1}>1 Meter</option>
                  <option value={3}>3 Meters</option>
                  <option value={5}>5 Meters</option>
                  <option value={15}>15 Meters</option>
                </select>
              </div>
            </div>

            <div className="flex flex-col items-center space-y-2 py-1">
              <button
                onClick={() => moveSimulatedMeters(stepMeters, 0, 0, 'N')}
                className={`w-11 h-11 rounded-2xl border flex items-center justify-center transition active:scale-90 ${
                  activeDirection === 'N'
                    ? 'bg-cyan-500 text-white border-cyan-300'
                    : 'bg-slate-800 hover:bg-cyan-600 text-white border-slate-700'
                }`}
              >
                <ArrowUp className="w-5 h-5" />
              </button>

              <div className="flex items-center space-x-4">
                <button
                  onClick={() => moveSimulatedMeters(0, -stepMeters, 270, 'W')}
                  className={`w-11 h-11 rounded-2xl border flex items-center justify-center transition active:scale-90 ${
                    activeDirection === 'W'
                      ? 'bg-cyan-500 text-white border-cyan-300'
                      : 'bg-slate-800 hover:bg-cyan-600 text-white border-slate-700'
                  }`}
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <button
                  onClick={handleMarkPreviewVertex}
                  className="w-12 h-12 rounded-full bg-emerald-600 hover:bg-emerald-500 border-2 border-emerald-300 flex flex-col items-center justify-center text-[8px] font-mono text-white font-bold shadow-lg"
                  title="Mark corner vertex on Studio preview map"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>MARK</span>
                </button>
                <button
                  onClick={() => moveSimulatedMeters(0, stepMeters, 90, 'E')}
                  className={`w-11 h-11 rounded-2xl border flex items-center justify-center transition active:scale-90 ${
                    activeDirection === 'E'
                      ? 'bg-cyan-500 text-white border-cyan-300'
                      : 'bg-slate-800 hover:bg-cyan-600 text-white border-slate-700'
                  }`}
                >
                  <ArrowRight className="w-5 h-5" />
                </button>
              </div>

              <button
                onClick={() => moveSimulatedMeters(-stepMeters, 0, 180, 'S')}
                className={`w-11 h-11 rounded-2xl border flex items-center justify-center transition active:scale-90 ${
                  activeDirection === 'S'
                    ? 'bg-cyan-500 text-white border-cyan-300'
                    : 'bg-slate-800 hover:bg-cyan-600 text-white border-slate-700'
                }`}
              >
                <ArrowDown className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 bg-slate-950/80 px-2.5 py-1.5 rounded-xl border border-slate-800">
              <span className="flex items-center gap-1">
                <Keyboard className="w-3.5 h-3.5 text-cyan-400" />
                <span>WASD / Arrow Keys</span>
              </span>
              {trackPoints.length > 0 && (
                <button
                  onClick={() => setTrackPoints([])}
                  className="text-rose-400 hover:text-rose-300 flex items-center gap-1"
                >
                  <Trash2 className="w-3 h-3" /> Clear Preview ({trackPoints.length})
                </button>
              )}
            </div>

            {/* Auto Patrol Presets */}
            <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <select
                value={patrolShape}
                onChange={(e) => setPatrolShape(e.target.value as PatrolShape)}
                className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 font-mono"
              >
                <option value="square">Square Plot Patrol</option>
                <option value="l_shape">L-Shape Irregular Patrol</option>
                <option value="triangle">Triangular Patrol</option>
              </select>

              <button
                onClick={() => setAutoWalk(!autoWalk)}
                disabled={!isSurveying}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition flex items-center gap-1.5 ${
                  autoWalk
                    ? 'bg-amber-500 text-slate-950 border-amber-400'
                    : 'bg-slate-800 text-slate-200 hover:text-white border-slate-700 disabled:opacity-40'
                }`}
              >
                <Footprints className="w-3.5 h-3.5" />
                <span>{autoWalk ? 'Stop Patrol' : 'Auto Patrol'}</span>
              </button>
            </div>
          </div>

          {/* Teleport Coordinates */}
          <div className="bg-slate-900/90 rounded-2xl border border-slate-800 p-3.5 space-y-2.5 shadow-xl">
            <div className="text-[10px] font-bold text-slate-300 uppercase tracking-wider flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-cyan-400" /> Rover Origin Coordinates
              </span>
              <button
                onClick={syncToUserLocation}
                className="text-cyan-400 hover:underline flex items-center gap-1 text-[10px]"
              >
                <RefreshCw className="w-3 h-3" /> My GPS
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={inputLat}
                onChange={(e) => setInputLat(e.target.value)}
                placeholder="21.1458000"
                className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-slate-100 font-mono"
              />
              <input
                type="text"
                value={inputLng}
                onChange={(e) => setInputLng(e.target.value)}
                placeholder="79.0882000"
                className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-slate-100 font-mono"
              />
            </div>

            <button
              onClick={handleApplyCustomCoords}
              className="w-full py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-xl transition border border-slate-700"
            >
              Teleport Rover & Broadcast
            </button>
          </div>
        </div>

        {/* Right Column: Live Map */}
        <div
          className={`lg:col-span-7 h-full relative bg-slate-950 flex flex-col border-l border-slate-800/80 ${
            mobileView === 'map' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div className="bg-slate-900/90 px-4 py-2 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <span className="font-mono text-[11px] font-bold text-slate-300 uppercase flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
              Live Telemetry & Walk Track Map
            </span>
            <span className="text-[10px] font-mono text-cyan-300 truncate max-w-[260px]">
              Topic: {topic}
            </span>
          </div>

          <div className="w-full flex-1 min-h-0 relative">
            <DynamicMap
              roverLocation={currentPosition}
              capturedPoints={trackPoints}
              autoFollow={true}
              onToggleAutoFollow={() => {}}
              mapStyle="street"
              compactControls={true}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
