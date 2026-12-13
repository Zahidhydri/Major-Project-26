'use client';

import React, { useState } from 'react';
import {
  X,
  Radio,
  Smartphone,
  Gamepad2,
  Check,
  Sliders,
  Zap,
  ExternalLink,
  ShieldCheck,
  LogOut,
  Layers,
  Activity,
  User,
  Globe,
  RefreshCw,
  Satellite,
  Send,
  AlertCircle,
} from 'lucide-react';
import { AppSettings, BighaPreset, UserProfile } from '@/types/survey';
import { BIGHA_PRESETS } from '@/lib/geo';
import {
  POPULAR_NTRIP_CASTERS,
  publishNtripConfigToRover,
  testMqttBrokerConnection,
} from '@/lib/mqtt';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: AppSettings;
  onUpdateSettings: (newSettings: AppSettings) => void;
  user: UserProfile;
  onOpenAuthModal: () => void;
  onLogoutUser: () => void;
}

export default function SettingsModal({
  isOpen,
  onClose,
  settings,
  onUpdateSettings,
  user,
  onOpenAuthModal,
  onLogoutUser,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<'devices' | 'ntrip' | 'preferences' | 'account'>('devices');
  const [formData, setFormData] = useState<AppSettings>(settings);
  const [savedSuccess, setSavedSuccess] = useState(false);

  const [isPingTesting, setIsPingTesting] = useState(false);
  const [pingResult, setPingResult] = useState<{ ok: boolean; msg: string } | null>(null);

  const [isPushingNtrip, setIsPushingNtrip] = useState(false);
  const [ntripPushResult, setNtripPushResult] = useState<{ ok: boolean; msg: string } | null>(null);

  React.useEffect(() => {
    setFormData(settings);
  }, [settings]);

  if (!isOpen) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateSettings(formData);
    setSavedSuccess(true);
    setTimeout(() => {
      setSavedSuccess(false);
      onClose();
    }, 500);
  };

  const handleTestPing = async () => {
    setIsPingTesting(true);
    setPingResult(null);
    const res = await testMqttBrokerConnection(formData.mqttBrokerUrl);
    setIsPingTesting(false);
    if (res.ok) {
      setPingResult({
        ok: true,
        msg: `Connected to MQTT WebSocket broker (Handshake RTT: ${res.latencyMs} ms)`,
      });
    } else {
      setPingResult({
        ok: false,
        msg: `Connection failed: ${res.error}`,
      });
    }
  };

  const handlePushNtripConfig = async () => {
    setIsPushingNtrip(true);
    setNtripPushResult(null);
    const res = await publishNtripConfigToRover(formData.mqttBrokerUrl, formData.ntrip);
    setIsPushingNtrip(false);
    if (res.ok) {
      onUpdateSettings(formData);
      setNtripPushResult({
        ok: true,
        msg: `NTRIP config published to ${formData.ntrip.commandTopic}`,
      });
    } else {
      setNtripPushResult({
        ok: false,
        msg: `Failed to push config: ${res.error}`,
      });
    }
  };

  return (
    <div className="fixed inset-0 z-[700] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 font-sans">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center space-x-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shrink-0">
              <Sliders className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-white tracking-wide truncate">
                GNSS, NTRIP & System Settings
              </h2>
              <p className="text-[10px] text-slate-400 font-mono truncate">
                ESP32 + LC29H RTK • NTRIP Caster • Capture Gates • Units
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Responsive Tab Selector */}
        <div className="grid grid-cols-2 sm:grid-cols-4 border-b border-slate-800 bg-slate-950/50 p-1.5 gap-1.5 text-[11px] font-semibold">
          <button
            type="button"
            onClick={() => setActiveTab('devices')}
            className={`py-2 px-2.5 rounded-lg flex items-center justify-center gap-1.5 transition ${
              activeTab === 'devices'
                ? 'bg-slate-800 text-cyan-300 border border-slate-700 shadow-sm'
                : 'text-slate-400 hover:text-white hover:bg-slate-900'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            <span>Telemetry</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('ntrip')}
            className={`py-2 px-2.5 rounded-lg flex items-center justify-center gap-1.5 transition ${
              activeTab === 'ntrip'
                ? 'bg-slate-800 text-cyan-300 border border-slate-700 shadow-sm'
                : 'text-slate-400 hover:text-white hover:bg-slate-900'
            }`}
          >
            <Satellite className="w-3.5 h-3.5" />
            <span>NTRIP Caster</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('preferences')}
            className={`py-2 px-2.5 rounded-lg flex items-center justify-center gap-1.5 transition ${
              activeTab === 'preferences'
                ? 'bg-slate-800 text-cyan-300 border border-slate-700 shadow-sm'
                : 'text-slate-400 hover:text-white hover:bg-slate-900'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Capture & Units</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('account')}
            className={`py-2 px-2.5 rounded-lg flex items-center justify-center gap-1.5 transition ${
              activeTab === 'account'
                ? 'bg-slate-800 text-cyan-300 border border-slate-700 shadow-sm'
                : 'text-slate-400 hover:text-white hover:bg-slate-900'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Surveyor ID</span>
            {user.isAuthenticated && (
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
            )}
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSave} className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1 text-xs text-slate-300">
          {/* TAB 1: TELEMETRY SOURCE & MQTT */}
          {activeTab === 'devices' && (
            <div className="space-y-4">
              <label className="text-xs font-bold text-slate-200 block uppercase tracking-wider font-mono">
                Active Positioning Source
              </label>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setFormData({ ...formData, locationSource: 'mqtt' })}
                  className={`w-full p-3 rounded-xl border text-left flex items-start justify-between transition ${
                    formData.locationSource === 'mqtt'
                      ? 'bg-cyan-950/40 border-cyan-500/60 text-white shadow-md'
                      : 'bg-slate-950/50 border-slate-800 text-slate-400 hover:bg-slate-800/50'
                  }`}
                >
                  <div className="flex items-start space-x-3">
                    <Radio className="w-4 h-4 text-cyan-400 mt-0.5 shrink-0" />
                    <div>
                      <div className="font-semibold text-slate-100 flex flex-wrap items-center gap-1.5">
                        <span>ESP32 + 7Semi LC29H RTK Hardware (MQTT)</span>
                        <span className="text-[9px] bg-cyan-500/20 text-cyan-300 px-1.5 py-0.5 rounded font-mono">
                          Sub-5cm RTK
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        Subscribes to live dual-band L1/L5 RTK coordinates over MQTT WebSockets
                      </div>
                    </div>
                  </div>
                  {formData.locationSource === 'mqtt' && <Check className="w-4 h-4 text-cyan-400 shrink-0" />}
                </button>

                <button
                  type="button"
                  onClick={() => setFormData({ ...formData, locationSource: 'device' })}
                  className={`w-full p-3 rounded-xl border text-left flex items-start justify-between transition ${
                    formData.locationSource === 'device'
                      ? 'bg-emerald-950/40 border-emerald-500/60 text-white shadow-md'
                      : 'bg-slate-950/50 border-slate-800 text-slate-400 hover:bg-slate-800/50'
                  }`}
                >
                  <div className="flex items-start space-x-3">
                    <Smartphone className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                    <div>
                      <div className="font-semibold text-slate-100 flex flex-wrap items-center gap-1.5">
                        <span>Mobile / Device GPS Receiver</span>
                        <span className="text-[9px] bg-emerald-500/20 text-emerald-300 px-1.5 py-0.5 rounded font-mono">
                          Field Phone
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        Uses device GPS (`watchPosition`) and optionally mirrors to MQTT topic
                      </div>
                    </div>
                  </div>
                  {formData.locationSource === 'device' && <Check className="w-4 h-4 text-emerald-400 shrink-0" />}
                </button>

                <button
                  type="button"
                  onClick={() => setFormData({ ...formData, locationSource: 'emulator' })}
                  className={`w-full p-3 rounded-xl border text-left flex items-start justify-between transition ${
                    formData.locationSource === 'emulator'
                      ? 'bg-purple-950/40 border-purple-500/60 text-white shadow-md'
                      : 'bg-slate-950/50 border-slate-800 text-slate-400 hover:bg-slate-800/50'
                  }`}
                >
                  <div className="flex items-start space-x-3">
                    <Gamepad2 className="w-4 h-4 text-purple-400 mt-0.5 shrink-0" />
                    <div>
                      <div className="font-semibold text-slate-100 flex flex-wrap items-center gap-1.5">
                        <span>Virtual Rover Walk Emulator</span>
                        <span className="text-[9px] bg-purple-500/20 text-purple-300 px-1.5 py-0.5 rounded font-mono">
                          D-Pad / WASD
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        Accurate geodesic step simulation for testing & indoor demonstrations
                      </div>
                    </div>
                  </div>
                  {formData.locationSource === 'emulator' && <Check className="w-4 h-4 text-purple-400 shrink-0" />}
                </button>
              </div>

              {/* MQTT Broker Configuration */}
              <div className="p-3.5 bg-slate-950/70 rounded-xl border border-slate-800 space-y-3 font-mono">
                <div className="text-[11px] font-bold text-slate-200 flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-cyan-400" /> MQTT WebSocket Broker
                  </span>
                  <button
                    type="button"
                    onClick={handleTestPing}
                    disabled={isPingTesting}
                    className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-cyan-300 rounded-lg text-[10px] flex items-center gap-1 transition border border-slate-700"
                  >
                    <RefreshCw className={`w-3 h-3 ${isPingTesting ? 'animate-spin' : ''}`} />
                    <span>{isPingTesting ? 'Testing...' : 'Test Connection'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <div>
                    <label className="text-[10px] text-slate-400 block mb-1">Broker WebSocket URL</label>
                    <input
                      type="text"
                      value={formData.mqttBrokerUrl}
                      onChange={(e) => setFormData({ ...formData, mqttBrokerUrl: e.target.value })}
                      className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-slate-200 text-xs focus:outline-none focus:border-cyan-500 font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-400 block mb-1">Telemetry Topic</label>
                    <input
                      type="text"
                      value={formData.mqttTopic}
                      onChange={(e) => setFormData({ ...formData, mqttTopic: e.target.value })}
                      className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-slate-200 text-xs focus:outline-none focus:border-cyan-500 font-mono"
                    />
                  </div>
                </div>

                {pingResult && (
                  <div
                    className={`p-2 rounded-lg text-[10px] flex items-center gap-1.5 font-mono border ${
                      pingResult.ok
                        ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                        : 'bg-rose-950/60 border-rose-500/40 text-rose-300'
                    }`}
                  >
                    {pingResult.ok ? (
                      <Activity className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                    )}
                    <span>{pingResult.msg}</span>
                  </div>
                )}
              </div>

              <a
                href="/emulator"
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-2.5 px-3 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-cyan-400 hover:text-cyan-300 flex items-center justify-between text-xs font-semibold transition"
              >
                <div className="flex items-center space-x-2">
                  <Gamepad2 className="w-4 h-4 text-cyan-400" />
                  <span>Open Standalone RTK Rover Simulator Studio (/emulator)</span>
                </div>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          )}

          {/* TAB 2: NTRIP CASTER (RTCM 3.x) */}
          {activeTab === 'ntrip' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between p-3 bg-slate-950/70 rounded-xl border border-slate-800">
                <div>
                  <div className="font-bold text-slate-100 flex items-center gap-1.5">
                    <Satellite className="w-4 h-4 text-cyan-400" />
                    <span>Enable NTRIP RTCM 3.x Differential Corrections</span>
                  </div>
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    Configures caster credentials for ESP32 + 7Semi LC29H handheld over MQTT
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setFormData({
                      ...formData,
                      ntrip: { ...formData.ntrip, enabled: !formData.ntrip.enabled },
                    })
                  }
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors shrink-0 ${
                    formData.ntrip.enabled ? 'bg-cyan-600' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      formData.ntrip.enabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {/* Quick Caster Presets */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-mono text-slate-400 uppercase">
                  Quick NTRIP Caster Presets
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {POPULAR_NTRIP_CASTERS.map((preset) => (
                    <button
                      key={preset.host}
                      type="button"
                      onClick={() =>
                        setFormData({
                          ...formData,
                          ntrip: {
                            ...formData.ntrip,
                            casterHost: preset.host,
                            casterPort: preset.port,
                            mountpoint: preset.mountpoint,
                          },
                        })
                      }
                      className={`p-2 rounded-xl border text-left transition ${
                        formData.ntrip.casterHost === preset.host
                          ? 'bg-cyan-950/40 border-cyan-500/60 text-cyan-200'
                          : 'bg-slate-950/60 border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <div className="font-bold text-[11px] truncate">{preset.name}</div>
                      <div className="text-[9px] text-slate-400 font-mono truncate">{preset.host}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Caster Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 font-mono">
                <div className="sm:col-span-2">
                  <label className="text-[10px] text-slate-400 block mb-1">NTRIP Caster Host</label>
                  <input
                    type="text"
                    value={formData.ntrip.casterHost}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        ntrip: { ...formData.ntrip, casterHost: e.target.value },
                      })
                    }
                    placeholder="cors.surveyofindia.gov.in"
                    className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 text-xs focus:outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 block mb-1">Port</label>
                  <input
                    type="number"
                    value={formData.ntrip.casterPort}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        ntrip: { ...formData.ntrip, casterPort: Number(e.target.value) || 2101 },
                      })
                    }
                    className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 text-xs focus:outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 block mb-1">Mountpoint</label>
                  <input
                    type="text"
                    value={formData.ntrip.mountpoint}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        ntrip: { ...formData.ntrip, mountpoint: e.target.value },
                      })
                    }
                    placeholder="VRS_RTCM32"
                    className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 text-xs focus:outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 block mb-1">Username / Email</label>
                  <input
                    type="text"
                    value={formData.ntrip.username}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        ntrip: { ...formData.ntrip, username: e.target.value },
                      })
                    }
                    placeholder="surveyor@domain.in"
                    className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 text-xs focus:outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 block mb-1">Password</label>
                  <input
                    type="password"
                    value={formData.ntrip.password}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        ntrip: { ...formData.ntrip, password: e.target.value },
                      })
                    }
                    placeholder="••••••"
                    className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 text-xs focus:outline-none focus:border-cyan-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 font-mono">
                <div>
                  <label className="text-[10px] text-slate-400 block mb-1">
                    MQTT Command Topic (ESP32 Config Sync)
                  </label>
                  <input
                    type="text"
                    value={formData.ntrip.commandTopic}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        ntrip: { ...formData.ntrip, commandTopic: e.target.value },
                      })
                    }
                    className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 text-xs focus:outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 block mb-1">GGA Uplink Interval</label>
                  <select
                    value={formData.ntrip.ggaIntervalSec}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        ntrip: { ...formData.ntrip, ggaIntervalSec: Number(e.target.value) },
                      })
                    }
                    className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 text-xs focus:outline-none"
                  >
                    <option value={1}>Every 1 Second</option>
                    <option value={5}>Every 5 Seconds (Recommended)</option>
                    <option value={10}>Every 10 Seconds</option>
                    <option value={30}>Every 30 Seconds</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 bg-slate-950/70 rounded-xl border border-slate-800">
                <span className="text-[10px] text-slate-400">
                  Sync these NTRIP caster settings directly to your connected ESP32 rover over MQTT:
                </span>
                <button
                  type="button"
                  onClick={handlePushNtripConfig}
                  disabled={isPushingNtrip}
                  className="px-3 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded-lg font-bold text-xs flex items-center justify-center gap-1.5 transition shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isPushingNtrip ? 'Pushing...' : 'Push to ESP32'}</span>
                </button>
              </div>

              {ntripPushResult && (
                <div
                  className={`p-2.5 rounded-lg text-[10px] font-mono border flex items-center gap-1.5 ${
                    ntripPushResult.ok
                      ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                      : 'bg-rose-950/60 border-rose-500/40 text-rose-300'
                  }`}
                >
                  {ntripPushResult.ok ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  )}
                  <span>{ntripPushResult.msg}</span>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: CAPTURE GATES & REGIONAL UNITS */}
          {activeTab === 'preferences' && (
            <div className="space-y-4">
              {/* Auto Capture & Accuracy Gate */}
              <div className="p-3.5 bg-slate-950/70 rounded-xl border border-slate-800 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                      <Zap className="w-4 h-4 text-amber-400" /> Auto Boundary Point Capture
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5">
                      Automatically captures vertices while walking past the step threshold
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setFormData({ ...formData, autoCaptureEnabled: !formData.autoCaptureEnabled })
                    }
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors shrink-0 ${
                      formData.autoCaptureEnabled ? 'bg-cyan-600' : 'bg-slate-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                        formData.autoCaptureEnabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-800 font-mono">
                  <div>
                    <label className="text-[10px] text-slate-400 block mb-1">
                      Walk Step Threshold
                    </label>
                    <select
                      value={formData.autoCaptureDistance}
                      onChange={(e) =>
                        setFormData({ ...formData, autoCaptureDistance: Number(e.target.value) })
                      }
                      className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-slate-100 text-xs focus:outline-none"
                    >
                      <option value={1}>Every 1 Meter (High Detail)</option>
                      <option value={2}>Every 2 Meters</option>
                      <option value={3}>Every 3 Meters (Default)</option>
                      <option value={5}>Every 5 Meters</option>
                      <option value={10}>Every 10 Meters</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-[10px] text-slate-400 block mb-1">
                      GPS Accuracy Gate (Reject Drift)
                    </label>
                    <select
                      value={formData.maxAccuracyMeters}
                      onChange={(e) =>
                        setFormData({ ...formData, maxAccuracyMeters: Number(e.target.value) })
                      }
                      className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-slate-100 text-xs focus:outline-none"
                    >
                      <option value={0.1}>Strict RTK Fixed (≤ 0.10 m)</option>
                      <option value={0.5}>RTK Float / High Precision (≤ 0.50 m)</option>
                      <option value={2.5}>DGPS Field Grade (≤ 2.5 m)</option>
                      <option value={10}>Standard Smartphone GPS (≤ 10 m)</option>
                      <option value={25}>Relaxed Demo Mode (≤ 25 m)</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Regional Bigha Standard */}
              <div className="p-3.5 bg-slate-950/70 rounded-xl border border-slate-800 space-y-2">
                <label className="text-xs font-semibold text-slate-200 block">
                  Regional Bigha Standard (Cadastral Conversion)
                </label>
                <select
                  value={formData.bighaPreset}
                  onChange={(e) =>
                    setFormData({ ...formData, bighaPreset: e.target.value as BighaPreset })
                  }
                  className="w-full px-2.5 py-2 bg-slate-900 border border-slate-700 rounded-lg text-slate-100 text-xs font-mono focus:outline-none"
                >
                  {(Object.keys(BIGHA_PRESETS) as BighaPreset[]).map((key) => (
                    <option key={key} value={key}>
                      {BIGHA_PRESETS[key].label} — {BIGHA_PRESETS[key].region}
                    </option>
                  ))}
                </select>
              </div>

              {/* Map Tile Style */}
              <div className="p-3.5 bg-slate-950/70 rounded-xl border border-slate-800 space-y-2">
                <label className="text-xs font-semibold text-slate-200 block">Default Basemap Style</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono">
                  {(['osm', 'street', 'topo', 'satellite'] as const).map((style) => (
                    <button
                      key={style}
                      type="button"
                      onClick={() => setFormData({ ...formData, mapStyle: style })}
                      className={`py-1.5 px-2.5 rounded-lg border text-xs font-semibold capitalize transition ${
                        formData.mapStyle === style
                          ? 'bg-cyan-950 border-cyan-500 text-cyan-300'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      {style}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: SURVEYOR ACCOUNT */}
          {activeTab === 'account' && (
            <div className="space-y-4">
              {user.isAuthenticated ? (
                <div className="p-4 bg-slate-950/80 rounded-xl border border-slate-800 space-y-3">
                  <div className="flex items-center space-x-3">
                    <div className="w-10 h-10 rounded-full bg-cyan-600/20 border border-cyan-500/50 flex items-center justify-center text-cyan-300 font-bold text-base shrink-0">
                      {user.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-white text-sm truncate flex items-center gap-2">
                        <span>{user.name}</span>
                        <span className="text-[9px] bg-emerald-500/20 text-emerald-300 px-1.5 py-0.5 rounded font-mono">
                          {user.authProvider === 'firebase_google' ? 'Google Auth' : 'Local Profile'}
                        </span>
                      </div>
                      <div className="text-slate-400 font-mono text-xs truncate">
                        {user.email || 'Offline Surveyor Profile'}
                      </div>
                      <div className="text-[10px] text-cyan-400 font-mono capitalize mt-0.5">
                        {user.role.replace('_', ' ')}
                        {user.organization ? ` • ${user.organization}` : ''}
                        {user.licenseId ? ` • License: ${user.licenseId}` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 flex justify-between items-center border-t border-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenAuthModal();
                      }}
                      className="text-xs text-cyan-400 hover:underline font-semibold"
                    >
                      Edit Surveyor Profile
                    </button>
                    <button
                      type="button"
                      onClick={onLogoutUser}
                      className="px-3.5 py-1.5 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 rounded-lg font-semibold transition flex items-center gap-1.5"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-5 bg-slate-950/80 rounded-xl border border-slate-800 text-center space-y-3">
                  <div className="w-12 h-12 rounded-full bg-cyan-600/10 border border-cyan-500/30 flex items-center justify-center mx-auto text-cyan-400">
                    <User className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="font-bold text-white text-sm">Configure Surveyor Identity</h3>
                    <p className="text-[11px] text-slate-400 mt-1">
                      Set your surveyor name, department, and license ID for official PDF certificates and cloud sync.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAuthModal();
                    }}
                    className="w-full py-2.5 px-4 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl font-bold transition shadow-lg"
                  >
                    Open Surveyor Profile / Sign In
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Footer Save */}
          <div className="pt-3 flex items-center justify-end space-x-2 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 text-xs text-slate-400 hover:text-white font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 text-xs font-bold bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl transition shadow-md"
            >
              {savedSuccess ? 'Settings Saved!' : 'Apply Settings'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
