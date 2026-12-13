'use client';

import React, { useState } from 'react';
import {
  GpsLocation,
  CapturedPoint,
  SurveyMetrics,
  MqttConnectionStatus,
  LocationSource,
  PolygonDisplayMode,
  PropertyRecord,
  BighaPreset,
  NtripConfig,
  LandCategory,
} from '@/types/survey';
import {
  BIGHA_PRESETS,
  calculateSurveyMetrics,
  exportToGeoJSON,
  formatHectareAreSqm,
  generateGeoUlpin,
  validateUlpin,
} from '@/lib/geo';
import { reverseGeocodeDetails } from '@/lib/geocoding';
import { generateSurveyPdfReport } from '@/lib/pdfReport';
import { exportProjectCSV } from '@/lib/db';
import {
  Plus,
  RotateCcw,
  Download,
  ChevronDown,
  ChevronUp,
  Activity,
  Radio,
  Trash2,
  Undo2,
  AlertCircle,
  Settings,
  Smartphone,
  Gamepad2,
  Layers,
  Zap,
  Edit2,
  Database,
  Wand2,
  EyeOff,
  Eye,
  Ruler,
  AlertTriangle,
  Upload,
  FileText,
  Sparkles,
  CheckCircle2,
  MapPin,
  Minimize2,
  Loader2,
  Satellite,
  FileSpreadsheet,
  ExternalLink,
} from 'lucide-react';

interface ControlPanelProps {
  roverLocation: GpsLocation | null;
  capturedPoints: CapturedPoint[];
  onCapturePoint: () => void;
  onResetSurvey: () => void;
  onDeletePoint: (id: string) => void;
  onUndoLastPoint: () => void;
  onUpdatePointLocation: (id: string, lat: number, lng: number) => void;
  onToggleExcludePoint?: (id: string) => void;
  onSimplifyPoints?: () => void;
  onSnapCloseLoop?: () => void;
  mqttStatus: MqttConnectionStatus;
  locationSource: LocationSource;
  onOpenSettings: () => void;
  autoCaptureEnabled: boolean;
  polygonDisplayMode: PolygonDisplayMode;
  onChangePolygonDisplayMode: (mode: PolygonDisplayMode) => void;
  onAutoUncrossPoints: () => void;
  onOpenProjectsModal: () => void;
  onToggleAutoCapture: () => void;
  onUploadMapFile: (e: React.ChangeEvent<HTMLInputElement>) => void;
  property: PropertyRecord;
  onUpdateProperty: (next: PropertyRecord) => void;
  bighaPreset: BighaPreset;
  ntripConfig: NtripConfig;
  activeProjectId?: string;
  isPanelOpen: boolean;
  onCloseMobilePanel: () => void;
  onPdfGenerated?: (reportId: string, verifyUrl: string, filename: string) => void;
}

const FIX_BADGE_STYLES: Record<string, string> = {
  RTK_FIXED: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50',
  RTK_FLOAT: 'bg-amber-500/20 text-amber-300 border-amber-500/50',
  DGPS: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/50',
  SINGLE: 'bg-slate-800 text-slate-300 border-slate-700',
  SIMULATED: 'bg-purple-500/20 text-purple-300 border-purple-500/50',
  UNKNOWN: 'bg-slate-800 text-slate-400 border-slate-700',
};

export default function ControlPanel({
  roverLocation,
  capturedPoints,
  onCapturePoint,
  onResetSurvey,
  onDeletePoint,
  onUndoLastPoint,
  onUpdatePointLocation,
  onToggleExcludePoint,
  onSimplifyPoints,
  onSnapCloseLoop,
  mqttStatus,
  locationSource,
  onOpenSettings,
  autoCaptureEnabled,
  polygonDisplayMode,
  onChangePolygonDisplayMode,
  onAutoUncrossPoints,
  onOpenProjectsModal,
  onToggleAutoCapture,
  onUploadMapFile,
  property,
  onUpdateProperty,
  bighaPreset,
  ntripConfig,
  activeProjectId,
  isPanelOpen,
  onCloseMobilePanel,
  onPdfGenerated,
}: ControlPanelProps) {
  const [isDesktopCollapsed, setIsDesktopCollapsed] = useState(false);
  const [activeTab, setActiveTab] = useState<'metrics' | 'property' | 'points' | 'sides'>('metrics');
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [editingPointId, setEditingPointId] = useState<string | null>(null);
  const [editLat, setEditLat] = useState<string>('');
  const [editLng, setEditLng] = useState<string>('');
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [isLookupLocation, setIsLookupLocation] = useState(false);
  const [lastVerifyUrl, setLastVerifyUrl] = useState<string | null>(null);
  const panelFileInputRef = React.useRef<HTMLInputElement | null>(null);

  const metrics: SurveyMetrics | null = calculateSurveyMetrics(
    capturedPoints,
    polygonDisplayMode,
    bighaPreset
  );

  const handleExportGeoJSON = () => {
    const geojson = exportToGeoJSON(capturedPoints, metrics, polygonDisplayMode);
    if (!geojson) return;
    const blob = new Blob([JSON.stringify(geojson, null, 2)], {
      type: 'application/geo+json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug = (property.propertyName || 'survey_boundary').toLowerCase().replace(/[^a-z0-9]+/g, '_');
    a.download = `${slug}_${new Date().toISOString().slice(0, 10)}.geojson`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportCSV = () => {
    if (capturedPoints.length === 0) return;
    exportProjectCSV({
      id: activeProjectId || 'temp',
      title: property.propertyName || 'GeoVerify_Survey',
      points: capturedPoints,
      metrics,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
  };

  const handleGeneratePdf = async () => {
    if (!metrics || capturedPoints.filter((p) => !p.isExcluded).length < 3) return;
    setIsGeneratingPdf(true);
    try {
      const title = property.propertyName.trim() || 'Surveyed Land Parcel';
      const workingProp: PropertyRecord = {
        ...property,
        propertyName: title,
        ulpin:
          property.ulpin.trim() ||
          (metrics.centroid ? generateGeoUlpin(metrics.centroid.lat, metrics.centroid.lng) : ''),
      };
      if (!property.ulpin.trim() && workingProp.ulpin) {
        onUpdateProperty(workingProp);
      }

      const result = await generateSurveyPdfReport({
        projectId: activeProjectId,
        title,
        property: workingProp,
        points: capturedPoints,
        metrics,
        displayMode: polygonDisplayMode,
        bighaPreset,
        ntripConfig,
      });
      setLastVerifyUrl(result.verifyUrl);
      onPdfGenerated?.(result.verification.reportId, result.verifyUrl, result.filename);
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handleAutoGenerateUlpin = () => {
    const refLat = metrics?.centroid?.lat ?? roverLocation?.lat;
    const refLng = metrics?.centroid?.lng ?? roverLocation?.lng;
    if (refLat === undefined || refLng === undefined) return;
    onUpdateProperty({
      ...property,
      ulpin: generateGeoUlpin(refLat, refLng),
      ulpinSource: 'auto_generated',
    });
  };

  const handleAutoFillLocation = async () => {
    const refLat = metrics?.centroid?.lat ?? roverLocation?.lat;
    const refLng = metrics?.centroid?.lng ?? roverLocation?.lng;
    if (refLat === undefined || refLng === undefined) return;
    setIsLookupLocation(true);
    const details = await reverseGeocodeDetails(refLat, refLng);
    setIsLookupLocation(false);
    if (details) {
      onUpdateProperty({
        ...property,
        state: details.state || property.state,
        district: details.district || property.district,
        tehsil: details.tehsil || property.tehsil,
        village: details.village || property.village,
      });
    }
  };

  const startEditing = (p: CapturedPoint) => {
    setEditingPointId(p.id);
    setEditLat(p.lat.toString());
    setEditLng(p.lng.toString());
  };

  const saveEdit = (id: string) => {
    const parsedLat = parseFloat(editLat);
    const parsedLng = parseFloat(editLng);
    if (!isNaN(parsedLat) && !isNaN(parsedLng)) {
      onUpdatePointLocation(id, Number(parsedLat.toFixed(7)), Number(parsedLng.toFixed(7)));
    }
    setEditingPointId(null);
  };

  const sourceBadge = {
    mqtt: { label: 'RTK MQTT', icon: Radio },
    device: { label: 'Device GPS', icon: Smartphone },
    emulator: { label: 'Emulator', icon: Gamepad2 },
  }[locationSource];

  const SourceIcon = sourceBadge.icon;
  const fixType = roverLocation?.fixType || (locationSource === 'emulator' ? 'SIMULATED' : 'UNKNOWN');
  const isUlpinValid = property.ulpin ? validateUlpin(property.ulpin) : true;
  const bighaInfo = BIGHA_PRESETS[bighaPreset] || BIGHA_PRESETS.standard_pucca;

  return (
    <aside
      aria-label="Survey control workspace"
      className={`z-[460] bg-slate-900/95 backdrop-blur-md border border-slate-700/80 shadow-2xl transition-all duration-300 flex flex-col font-sans overflow-hidden
        md:rounded-2xl md:absolute md:top-3 md:right-3 md:w-[370px] lg:w-[410px] md:max-h-[calc(100dvh-1.5rem)]
        max-md:fixed max-md:bottom-14 max-md:left-0 max-md:right-0 max-md:rounded-t-2xl max-md:border-b-0 max-md:max-h-[78dvh]
        ${isPanelOpen ? 'max-md:translate-y-0 max-md:opacity-100' : 'max-md:translate-y-full max-md:pointer-events-none max-md:opacity-0'}
      `}
    >
      {/* Mobile Handle / Close Strip */}
      <div
        onClick={onCloseMobilePanel}
        className="w-full py-2 bg-slate-950 flex items-center justify-between px-4 cursor-pointer md:hidden border-b border-slate-800/80"
      >
        <div className="w-8" />
        <div className="w-12 h-1 rounded-full bg-slate-600" />
        <span className="text-[10px] font-mono text-slate-400">Hide</span>
      </div>

      {/* Top Header Bar */}
      <div className="px-3.5 py-2.5 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            onClick={onOpenSettings}
            className="text-[10px] px-2 py-1 rounded-lg font-mono font-semibold border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center gap-1 transition"
            title="Configure Telemetry & NTRIP"
          >
            <SourceIcon className="w-3 h-3 text-cyan-400" />
            <span>{sourceBadge.label}</span>
          </button>

          <button
            onClick={onOpenProjectsModal}
            className="text-[10px] px-2 py-1 rounded-lg font-mono font-bold bg-cyan-950/80 hover:bg-cyan-900/80 text-cyan-300 border border-cyan-700/60 flex items-center gap-1 transition"
            title="Open Survey Registry"
          >
            <Database className="w-3 h-3 text-cyan-400" />
            <span>Registry</span>
          </button>

          <button
            onClick={onToggleAutoCapture}
            className={`text-[10px] px-2 py-1 rounded-lg font-mono font-bold flex items-center gap-1 transition border ${
              autoCaptureEnabled
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                : 'bg-slate-900 text-slate-400 hover:text-white border-slate-800'
            }`}
            title="Toggle Auto Boundary Walk Capture"
          >
            <Zap className={`w-3 h-3 ${autoCaptureEnabled ? 'text-amber-400' : 'text-slate-500'}`} />
            <span>{autoCaptureEnabled ? 'Auto ON' : 'Auto OFF'}</span>
          </button>
        </div>

        <div className="flex items-center space-x-1 shrink-0">
          <button
            onClick={onOpenSettings}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
            title="GNSS & NTRIP Settings"
          >
            <Settings className="w-4 h-4" />
          </button>

          <button
            onClick={() => setIsDesktopCollapsed(!isDesktopCollapsed)}
            className="hidden md:flex p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
            title={isDesktopCollapsed ? 'Expand Panel' : 'Collapse Panel'}
          >
            {isDesktopCollapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {!isDesktopCollapsed && (
        <>
          <div className="flex-1 min-h-0 overflow-y-auto flex flex-col">
            {/* Live GNSS & NTRIP Telemetry HUD */}
          <div className="p-3 bg-slate-950/50 border-b border-slate-800 shrink-0 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5 font-mono">
                <Activity className="w-3.5 h-3.5 text-cyan-400" />
                <span>GNSS Telemetry</span>
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    mqttStatus === 'connected' ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                  title={`Broker status: ${mqttStatus}`}
                />
              </span>

              <div className="flex items-center gap-1.5 font-mono">
                <span
                  className={`text-[9px] px-1.5 py-0.5 rounded border font-bold ${
                    FIX_BADGE_STYLES[fixType] || FIX_BADGE_STYLES.UNKNOWN
                  }`}
                >
                  {fixType.replace('_', ' ')}
                </span>
                {ntripConfig.enabled && (
                  <span
                    className={`text-[9px] px-1.5 py-0.5 rounded border flex items-center gap-0.5 ${
                      roverLocation?.ntripConnected
                        ? 'bg-emerald-950/70 text-emerald-300 border-emerald-700/60'
                        : 'bg-slate-900 text-slate-400 border-slate-700'
                    }`}
                    title={`NTRIP Mountpoint: ${ntripConfig.mountpoint}`}
                  >
                    <Satellite className="w-2.5 h-2.5" />
                    <span>{ntripConfig.mountpoint.slice(0, 10)}</span>
                  </span>
                )}
              </div>
            </div>

            {roverLocation ? (
              <div className="grid grid-cols-4 gap-1.5 font-mono">
                <div className="col-span-2 bg-slate-900 px-2 py-1.5 rounded-lg border border-slate-800">
                  <div className="text-[8px] text-slate-500">LATITUDE</div>
                  <div className="text-white font-semibold text-[11px] truncate">
                    {roverLocation.lat.toFixed(7)}°
                  </div>
                </div>
                <div className="col-span-2 bg-slate-900 px-2 py-1.5 rounded-lg border border-slate-800">
                  <div className="text-[8px] text-slate-500">LONGITUDE</div>
                  <div className="text-white font-semibold text-[11px] truncate">
                    {roverLocation.lng.toFixed(7)}°
                  </div>
                </div>
                <div className="col-span-2 bg-slate-900 px-2 py-1 rounded-lg border border-slate-800 flex justify-between items-center">
                  <span className="text-[8px] text-slate-500">ACC</span>
                  <span className="text-emerald-400 font-bold text-[11px]">
                    {typeof roverLocation.accuracy === 'number'
                      ? `±${roverLocation.accuracy.toFixed(2)}m`
                      : 'N/A'}
                  </span>
                </div>
                <div className="col-span-2 bg-slate-900 px-2 py-1 rounded-lg border border-slate-800 flex justify-between items-center">
                  <span className="text-[8px] text-slate-500">SATS / HDOP</span>
                  <span className="text-slate-300 text-[10px]">
                    {roverLocation.satellites ?? '--'} /{' '}
                    {roverLocation.hdop !== undefined && roverLocation.hdop !== null
                      ? roverLocation.hdop.toFixed(1)
                      : '--'}
                  </span>
                </div>
              </div>
            ) : (
              <div className="p-2.5 rounded-xl bg-slate-900/50 border border-dashed border-slate-800 text-center text-[11px] text-slate-400">
                Awaiting GNSS / Rover Telemetry Signal...
              </div>
            )}
          </div>

          {/* Alerts for Kinks & Outliers */}
          {metrics?.hasKinks && (
            <div className="px-3 py-2 bg-amber-950/80 border-b border-amber-700/60 flex items-center justify-between gap-2 text-xs shrink-0">
              <div className="flex items-center gap-1.5 text-amber-300">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
                <span className="text-[11px] font-medium leading-tight">
                  {metrics.kinkCount} boundary self-intersection(s) detected
                </span>
              </div>
              <button
                onClick={onAutoUncrossPoints}
                className="px-2 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded text-[10px] uppercase shrink-0 transition flex items-center gap-1"
              >
                <Wand2 className="w-3 h-3" />
                <span>Uncross</span>
              </button>
            </div>
          )}

          {metrics && metrics.outlierPointIds.length > 0 && (
            <div className="px-3 py-1.5 bg-amber-950/40 border-b border-amber-800/40 flex items-center justify-between text-[11px] text-amber-300 shrink-0">
              <span className="flex items-center gap-1 font-mono">
                <AlertCircle className="w-3.5 h-3.5 text-amber-400" />
                <span>{metrics.outlierPointIds.length} potential GPS spike(s)</span>
              </span>
              <button
                onClick={() => setActiveTab('points')}
                className="text-[10px] text-amber-400 underline font-bold"
              >
                Review
              </button>
            </div>
          )}

          {/* Primary Capture & Geometry Cleanup Bar */}
          <div className="p-3 bg-slate-900/90 border-b border-slate-800 space-y-2 shrink-0">
            <button
              onClick={onCapturePoint}
              disabled={!roverLocation}
              className={`w-full py-2.5 px-4 rounded-xl font-bold text-xs uppercase transition flex items-center justify-center space-x-2 shadow ${
                roverLocation
                  ? 'bg-cyan-500 hover:bg-cyan-400 text-slate-950 active:scale-[0.98]'
                  : 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700/50'
              }`}
            >
              <Plus className="w-4 h-4 stroke-[3]" />
              <span>Capture Corner Point ({capturedPoints.length + 1})</span>
            </button>

            <div className="grid grid-cols-4 gap-1.5">
              <button
                onClick={onUndoLastPoint}
                disabled={capturedPoints.length === 0}
                className="py-1.5 px-1 rounded-lg text-[10px] font-medium text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 border border-slate-700 disabled:opacity-40 flex items-center justify-center gap-1 transition"
                title="Undo last captured point"
              >
                <Undo2 className="w-3 h-3" />
                <span>Undo</span>
              </button>

              <button
                onClick={onSimplifyPoints}
                disabled={!onSimplifyPoints || capturedPoints.length < 5}
                className="py-1.5 px-1 rounded-lg text-[10px] font-medium text-emerald-300 hover:text-white bg-emerald-950/40 hover:bg-emerald-900/50 border border-emerald-800/60 disabled:opacity-40 flex items-center justify-center gap-1 transition"
                title="Simplify dense walking track (Douglas-Peucker)"
              >
                <Minimize2 className="w-3 h-3" />
                <span>Clean</span>
              </button>

              <button
                onClick={onSnapCloseLoop}
                disabled={!onSnapCloseLoop || capturedPoints.length < 3}
                className="py-1.5 px-1 rounded-lg text-[10px] font-medium text-cyan-300 hover:text-white bg-cyan-950/40 hover:bg-cyan-900/50 border border-cyan-800/60 disabled:opacity-40 flex items-center justify-center gap-1 transition"
                title="Align last point cleanly toward start loop"
              >
                <CheckCircle2 className="w-3 h-3" />
                <span>Close</span>
              </button>

              <button
                onClick={() => setShowResetConfirm(true)}
                disabled={capturedPoints.length === 0}
                className="py-1.5 px-1 rounded-lg text-[10px] font-medium text-rose-400 hover:text-rose-300 bg-rose-950/30 hover:bg-rose-900/40 border border-rose-900/40 disabled:opacity-40 flex items-center justify-center gap-1 transition"
                title="Clear all survey points"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            </div>
          </div>

          {/* Shape Mode Switcher */}
          {capturedPoints.length >= 3 && (
            <div className="px-3 py-1.5 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-2 text-[10px] font-mono shrink-0">
              <span className="text-slate-400 font-semibold">Boundary Mode:</span>
              <div className="flex items-center gap-1 bg-slate-900 p-0.5 rounded-lg border border-slate-800">
                {(
                  [
                    { id: 'captured', label: 'Walk' },
                    { id: 'auto_uncross', label: 'Uncross' },
                    { id: 'convex_hull', label: 'Hull' },
                    { id: 'smooth_spline', label: 'Smooth' },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    onClick={() => onChangePolygonDisplayMode(mode.id)}
                    className={`px-2 py-0.5 rounded transition ${
                      polygonDisplayMode === mode.id
                        ? 'bg-cyan-600 text-white font-bold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Tab Navigation */}
          <div className="grid grid-cols-4 border-b border-slate-800 bg-slate-950 text-[11px] font-medium shrink-0">
            <button
              onClick={() => setActiveTab('metrics')}
              className={`py-2 text-center border-b-2 transition ${
                activeTab === 'metrics'
                  ? 'border-cyan-400 text-white bg-slate-900 font-bold'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Metrics
            </button>
            <button
              onClick={() => setActiveTab('property')}
              className={`py-2 text-center border-b-2 transition ${
                activeTab === 'property'
                  ? 'border-cyan-400 text-white bg-slate-900 font-bold'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              DILRMP
            </button>
            <button
              onClick={() => setActiveTab('points')}
              className={`py-2 text-center border-b-2 transition ${
                activeTab === 'points'
                  ? 'border-cyan-400 text-white bg-slate-900 font-bold'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Pts ({capturedPoints.length})
            </button>
            <button
              onClick={() => setActiveTab('sides')}
              className={`py-2 text-center border-b-2 transition ${
                activeTab === 'sides'
                  ? 'border-cyan-400 text-white bg-slate-900 font-bold'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Sides ({metrics?.segments.length || 0})
            </button>
          </div>

          {/* Tab Content Body */}
          <div className="p-3 space-y-3 flex-1">
            {/* TAB 1: METRICS */}
            {activeTab === 'metrics' && (
              <div className="space-y-2.5">
                {metrics ? (
                  <>
                    <div className="p-2.5 rounded-xl bg-cyan-950/30 border border-cyan-500/30 font-mono">
                      <div className="text-[9px] text-cyan-400 uppercase font-bold flex justify-between">
                        <span>Standard Indian RoR Area</span>
                        <span>UTM {metrics.utmZone}</span>
                      </div>
                      <div className="text-sm font-extrabold text-white mt-0.5">
                        {formatHectareAreSqm(metrics.areaSqMeters)}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 font-mono">
                      <div className="bg-slate-950/70 p-2 rounded-lg border border-slate-800">
                        <div className="text-[9px] text-slate-500">SQ METERS</div>
                        <div className="text-xs font-bold text-white">
                          {metrics.areaSqMeters.toLocaleString(undefined, {
                            maximumFractionDigits: 2,
                          })}{' '}
                          <span className="text-[10px] text-slate-400">m²</span>
                        </div>
                      </div>

                      <div className="bg-slate-950/70 p-2 rounded-lg border border-slate-800">
                        <div className="text-[9px] text-slate-500">SQ FEET</div>
                        <div className="text-xs font-bold text-slate-200">
                          {metrics.areaSqFeet.toLocaleString(undefined, {
                            maximumFractionDigits: 1,
                          })}{' '}
                          <span className="text-[10px] text-slate-400">ft²</span>
                        </div>
                      </div>

                      <div className="bg-slate-950/70 p-2 rounded-lg border border-slate-800">
                        <div className="text-[9px] text-slate-500">HECTARES</div>
                        <div className="text-xs font-bold text-emerald-400">
                          {metrics.areaHectares.toFixed(4)} ha
                        </div>
                      </div>

                      <div className="bg-slate-950/70 p-2 rounded-lg border border-slate-800">
                        <div className="text-[9px] text-slate-500">ACRES</div>
                        <div className="text-xs font-bold text-amber-300">
                          {metrics.areaAcres.toFixed(4)} ac
                        </div>
                      </div>

                      <div className="bg-slate-950/70 p-2 rounded-lg border border-slate-800">
                        <div className="text-[9px] text-slate-500">GUNTHA (101.17m²)</div>
                        <div className="text-xs font-bold text-cyan-300">
                          {metrics.areaGuntha.toFixed(2)} guntha
                        </div>
                      </div>

                      <div className="bg-slate-950/70 p-2 rounded-lg border border-slate-800">
                        <div className="text-[9px] text-slate-500 truncate" title={bighaInfo.label}>
                          BIGHA ({bighaInfo.sqMeters.toFixed(0)}m²)
                        </div>
                        <div className="text-xs font-bold text-slate-200">
                          {metrics.areaBigha.toFixed(3)} bigha
                        </div>
                      </div>
                    </div>

                    <div className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 font-mono text-xs flex items-center justify-between">
                      <div>
                        <div className="text-[9px] text-slate-500">PERIMETER</div>
                        <div className="font-bold text-slate-100">
                          {metrics.perimeterMeters.toFixed(2)} m{' '}
                          <span className="text-[10px] text-slate-400">
                            ({metrics.perimeterFeet.toFixed(1)} ft)
                          </span>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[9px] text-slate-500">LOOP GAP</div>
                        <div
                          className={`font-bold ${
                            metrics.isLoopClosed ? 'text-emerald-400' : 'text-amber-400'
                          }`}
                        >
                          {metrics.closureDistanceMeters.toFixed(2)} m
                        </div>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="py-6 px-4 text-center rounded-xl bg-slate-950/40 border border-dashed border-slate-800">
                    <Layers className="w-5 h-5 text-slate-600 mx-auto mb-1" />
                    <p className="text-xs font-medium text-slate-400">
                      {capturedPoints.length === 0
                        ? 'No Boundary Points Captured Yet'
                        : `Capture ${3 - capturedPoints.length} more corner point(s) to compute parcel area`}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: DILRMP & ULPIN PROPERTY METADATA */}
            {activeTab === 'property' && (
              <div className="space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-mono text-cyan-400 font-bold uppercase">
                    DILRMP / ULPIN Property Record
                  </span>
                  <button
                    type="button"
                    onClick={handleAutoFillLocation}
                    disabled={isLookupLocation || (!roverLocation && capturedPoints.length === 0)}
                    className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 text-[10px] font-mono flex items-center gap-1 border border-slate-700 disabled:opacity-40"
                  >
                    {isLookupLocation ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <MapPin className="w-3 h-3" />
                    )}
                    <span>Auto-Fill Area</span>
                  </button>
                </div>

                <div>
                  <label className="text-[10px] text-slate-400 font-mono block mb-1">
                    PROPERTY / PARCEL NAME *
                  </label>
                  <input
                    type="text"
                    value={property.propertyName}
                    onChange={(e) =>
                      onUpdateProperty({ ...property, propertyName: e.target.value })
                    }
                    placeholder="e.g. Mouza Hingna Survey Plot 142"
                    className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 text-xs focus:outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[10px] text-slate-400 font-mono">
                      14-DIGIT ULPIN (BHU-AADHAAR)
                    </label>
                    <button
                      type="button"
                      onClick={handleAutoGenerateUlpin}
                      disabled={!roverLocation && !metrics?.centroid}
                      className="text-[10px] text-cyan-400 hover:underline font-mono flex items-center gap-1 disabled:opacity-40"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>Generate Geo-ULPIN</span>
                    </button>
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      maxLength={14}
                      value={property.ulpin}
                      onChange={(e) =>
                        onUpdateProperty({
                          ...property,
                          ulpin: e.target.value.toUpperCase(),
                          ulpinSource: 'official',
                        })
                      }
                      placeholder="14-char ULPIN e.g. 27111457908821"
                      className={`flex-1 px-2.5 py-1.5 bg-slate-950 border rounded-lg text-slate-100 text-xs font-mono focus:outline-none ${
                        isUlpinValid
                          ? 'border-slate-700 focus:border-cyan-500'
                          : 'border-amber-500'
                      }`}
                    />
                  </div>
                  {!isUlpinValid && (
                    <span className="text-[9px] text-amber-400 font-mono">
                      ULPIN must be exactly 14 alphanumeric characters.
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] text-slate-400 font-mono block mb-1">
                      KHASRA / SURVEY NO.
                    </label>
                    <input
                      type="text"
                      value={property.khasraNumber}
                      onChange={(e) =>
                        onUpdateProperty({ ...property, khasraNumber: e.target.value })
                      }
                      placeholder="e.g. 142/1-B"
                      className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 text-xs focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-400 font-mono block mb-1">
                      KHATA / PATTA NO.
                    </label>
                    <input
                      type="text"
                      value={property.khataNumber}
                      onChange={(e) =>
                        onUpdateProperty({ ...property, khataNumber: e.target.value })
                      }
                      placeholder="e.g. KH-409"
                      className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 text-xs focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] text-slate-400 font-mono block mb-1">
                      VILLAGE / MOUZA
                    </label>
                    <input
                      type="text"
                      value={property.village}
                      onChange={(e) => onUpdateProperty({ ...property, village: e.target.value })}
                      placeholder="Hingna"
                      className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 text-xs focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-400 font-mono block mb-1">
                      TEHSIL / TALUKA
                    </label>
                    <input
                      type="text"
                      value={property.tehsil}
                      onChange={(e) => onUpdateProperty({ ...property, tehsil: e.target.value })}
                      placeholder="Nagpur Rural"
                      className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 text-xs focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] text-slate-400 font-mono block mb-1">
                      DISTRICT
                    </label>
                    <input
                      type="text"
                      value={property.district}
                      onChange={(e) => onUpdateProperty({ ...property, district: e.target.value })}
                      placeholder="Nagpur"
                      className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 text-xs focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-400 font-mono block mb-1">
                      STATE / UT
                    </label>
                    <input
                      type="text"
                      value={property.state}
                      onChange={(e) => onUpdateProperty({ ...property, state: e.target.value })}
                      placeholder="Maharashtra"
                      className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 text-xs focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] text-slate-400 font-mono block mb-1">
                      OWNER / CLAIMANT
                    </label>
                    <input
                      type="text"
                      value={property.ownerName}
                      onChange={(e) =>
                        onUpdateProperty({ ...property, ownerName: e.target.value })
                      }
                      placeholder="Landholder Name"
                      className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 text-xs focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-400 font-mono block mb-1">
                      LAND CATEGORY
                    </label>
                    <select
                      value={property.landCategory}
                      onChange={(e) =>
                        onUpdateProperty({
                          ...property,
                          landCategory: e.target.value as LandCategory,
                        })
                      }
                      className="w-full px-2 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 text-xs focus:outline-none focus:border-cyan-500"
                    >
                      <option value="agricultural">Agricultural</option>
                      <option value="residential">Residential / Abadi</option>
                      <option value="commercial">Commercial</option>
                      <option value="industrial">Industrial</option>
                      <option value="government">Government / Nazul</option>
                      <option value="forest">Forest / Revenue</option>
                      <option value="mixed">Mixed Use</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] text-slate-400 font-mono block mb-1">
                      SURVEYOR NAME
                    </label>
                    <input
                      type="text"
                      value={property.surveyorName}
                      onChange={(e) =>
                        onUpdateProperty({ ...property, surveyorName: e.target.value })
                      }
                      placeholder="Surveyor Name"
                      className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 text-xs focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-400 font-mono block mb-1">
                      LICENSE / REG ID
                    </label>
                    <input
                      type="text"
                      value={property.surveyorLicenseId}
                      onChange={(e) =>
                        onUpdateProperty({ ...property, surveyorLicenseId: e.target.value })
                      }
                      placeholder="MH-SURV-063"
                      className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 text-xs font-mono focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: VERTICES */}
            {activeTab === 'points' && (
              <div className="space-y-1.5">
                {capturedPoints.length > 0 && (
                  <div className="text-[10px] text-cyan-300/90 bg-cyan-950/40 border border-cyan-800/50 rounded-lg px-2.5 py-1.5 font-mono">
                    Tip: Drag any numbered pin directly on the map to adjust a misplaced corner, or click ✎ below.
                  </div>
                )}
                {capturedPoints.length > 0 ? (
                  capturedPoints.map((point) => {
                    const isOutlier = metrics?.outlierPointIds.includes(point.id);
                    return (
                      <div
                        key={point.id}
                        className={`p-2 rounded-lg bg-slate-950/70 border font-mono text-xs transition ${
                          point.isExcluded
                            ? 'border-slate-800 opacity-50'
                            : isOutlier
                            ? 'border-amber-600/70 bg-amber-950/20'
                            : 'border-slate-800 hover:border-slate-700'
                        }`}
                      >
                        {editingPointId === point.id ? (
                          <div className="space-y-2 p-1">
                            <div className="text-[10px] text-slate-400 font-bold">
                              Edit Point #{point.pointNumber}
                            </div>
                            <div className="grid grid-cols-2 gap-1.5">
                              <input
                                type="text"
                                value={editLat}
                                onChange={(e) => setEditLat(e.target.value)}
                                className="w-full px-2 py-1 bg-slate-900 border border-slate-700 rounded text-slate-100 text-xs"
                              />
                              <input
                                type="text"
                                value={editLng}
                                onChange={(e) => setEditLng(e.target.value)}
                                className="w-full px-2 py-1 bg-slate-900 border border-slate-700 rounded text-slate-100 text-xs"
                              />
                            </div>
                            <div className="flex justify-end space-x-1">
                              <button
                                onClick={() => setEditingPointId(null)}
                                className="px-2 py-1 text-[10px] bg-slate-800 text-slate-400 rounded"
                              >
                                Cancel
                              </button>
                              <button
                                onClick={() => saveEdit(point.id)}
                                className="px-2 py-1 text-[10px] bg-cyan-600 text-white rounded font-bold"
                              >
                                Save
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center space-x-2 min-w-0">
                              <span
                                className={`w-5 h-5 rounded-full flex items-center justify-center font-bold text-[10px] shrink-0 ${
                                  point.pointNumber === 1
                                    ? 'bg-emerald-600 text-white'
                                    : point.pointNumber === capturedPoints.length
                                    ? 'bg-cyan-600 text-white'
                                    : 'bg-slate-800 text-slate-200'
                                }`}
                              >
                                {point.pointNumber}
                              </span>
                              <div className="min-w-0">
                                <div className="text-slate-200 text-[11px] truncate">
                                  {point.lat.toFixed(6)}°, {point.lng.toFixed(6)}°
                                </div>
                                <div className="text-[9px] text-slate-400 flex items-center gap-1.5">
                                  {typeof point.accuracy === 'number' && (
                                    <span>±{point.accuracy.toFixed(2)}m</span>
                                  )}
                                  {point.fixType && <span>• {point.fixType}</span>}
                                  {isOutlier && (
                                    <span className="text-amber-400 font-bold">OUTLIER</span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center space-x-1 shrink-0">
                              {onToggleExcludePoint && (
                                <button
                                  onClick={() => onToggleExcludePoint(point.id)}
                                  className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800"
                                  title={point.isExcluded ? 'Include point' : 'Exclude point'}
                                >
                                  {point.isExcluded ? (
                                    <EyeOff className="w-3.5 h-3.5 text-rose-400" />
                                  ) : (
                                    <Eye className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              )}
                              <button
                                onClick={() => startEditing(point)}
                                className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800"
                                title="Edit Coordinates"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => onDeletePoint(point.id)}
                                className="p-1 rounded text-slate-500 hover:text-rose-400 hover:bg-rose-950/30"
                                title="Delete Point"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                ) : (
                  <div className="py-6 text-center text-xs text-slate-500">
                    No boundary points recorded.
                  </div>
                )}
              </div>
            )}

            {/* TAB 4: SIDES / TRAVERSE */}
            {activeTab === 'sides' && (
              <div className="space-y-1.5 font-mono text-xs">
                {metrics && metrics.segments.length > 0 ? (
                  metrics.segments.map((seg, idx) => (
                    <div
                      key={idx}
                      className="p-2 rounded-lg bg-slate-950/70 border border-slate-800 flex items-center justify-between"
                    >
                      <div className="flex items-center space-x-2">
                        <Ruler className="w-3.5 h-3.5 text-cyan-400" />
                        <span className="font-bold text-slate-200">
                          P{seg.fromPointNumber} → P{seg.toPointNumber}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="font-bold text-emerald-400">
                          {seg.lengthMeters.toFixed(2)} m
                        </span>
                        <span className="text-[10px] text-slate-400 ml-1.5">
                          ({seg.lengthFeet.toFixed(1)} ft • {seg.bearingDegrees.toFixed(1)}°)
                        </span>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="py-6 text-center text-xs text-slate-500">
                    Capture at least 3 points to inspect traverse lengths and bearings.
                  </div>
                )}
              </div>
            )}
          </div>
          </div>

          {/* Pinned Footer: Official PDF Report, Exports & Registry (Always Visible) */}
          <div className="p-3 bg-slate-950 border-t border-slate-800 space-y-2 shrink-0">
            <button
              onClick={handleGeneratePdf}
              disabled={!metrics || isGeneratingPdf}
              className="w-full py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white font-bold text-xs flex items-center justify-center gap-2 transition shadow-lg"
            >
              {isGeneratingPdf ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileText className="w-4 h-4" />
              )}
              <span>
                {isGeneratingPdf
                  ? 'Generating SHA-256 QR Certificate...'
                  : 'Generate Official QR PDF Certificate'}
              </span>
            </button>

            {lastVerifyUrl && (
              <a
                href={lastVerifyUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-1 px-2.5 rounded-lg bg-emerald-950/60 border border-emerald-500/40 text-emerald-300 text-[10px] font-mono flex items-center justify-between hover:bg-emerald-950 transition"
              >
                <span>QR Verification Portal Ready</span>
                <span className="flex items-center gap-1 font-bold underline">
                  Open /verify <ExternalLink className="w-3 h-3" />
                </span>
              </a>
            )}

            <div className="flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5">
                <button
                  onClick={handleExportGeoJSON}
                  disabled={capturedPoints.length === 0}
                  className="px-2 py-1.5 rounded-lg text-[11px] font-medium text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 border border-slate-700 disabled:opacity-40 flex items-center gap-1 transition"
                  title="Download GeoJSON"
                >
                  <Download className="w-3 h-3 text-sky-400" />
                  <span>GeoJSON</span>
                </button>

                <button
                  onClick={handleExportCSV}
                  disabled={capturedPoints.length === 0}
                  className="px-2 py-1.5 rounded-lg text-[11px] font-medium text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 border border-slate-700 disabled:opacity-40 flex items-center gap-1 transition"
                  title="Download CSV"
                >
                  <FileSpreadsheet className="w-3 h-3 text-emerald-400" />
                  <span>CSV</span>
                </button>

                <input
                  type="file"
                  ref={panelFileInputRef}
                  onChange={onUploadMapFile}
                  accept=".json,.geojson"
                  className="hidden"
                />
                <button
                  onClick={() => panelFileInputRef.current?.click()}
                  className="px-2 py-1.5 rounded-lg text-[11px] font-medium text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 border border-slate-700 flex items-center gap-1 transition"
                  title="Import GeoJSON or Survey JSON"
                >
                  <Upload className="w-3 h-3 text-cyan-400" />
                  <span>Load</span>
                </button>
              </div>

              <button
                onClick={onOpenProjectsModal}
                className="px-2.5 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white font-bold rounded-lg text-[11px] flex items-center gap-1 shadow transition"
              >
                <Database className="w-3 h-3" />
                <span>Save DB</span>
              </button>
            </div>
          </div>
        </>
      )}

      {/* Reset Confirmation Modal */}
      {showResetConfirm && (
        <div className="fixed inset-0 z-[750] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 max-w-sm w-full shadow-xl space-y-4">
            <div className="flex items-center space-x-3 text-rose-400">
              <AlertCircle className="w-6 h-6 flex-shrink-0" />
              <h2 className="text-sm font-bold text-white">Reset Survey Data?</h2>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              This will clear all{' '}
              <strong className="text-slate-100">{capturedPoints.length} boundary points</strong>{' '}
              from the active canvas.
            </p>
            <div className="flex justify-end space-x-2 pt-2">
              <button
                onClick={() => setShowResetConfirm(false)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:bg-slate-800 transition"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  onResetSurvey();
                  setShowResetConfirm(false);
                }}
                className="px-4 py-1.5 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white transition"
              >
                Yes, Reset
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
