'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import DynamicMap from '@/components/map/DynamicMap';
import {
  ShieldCheck,
  ShieldAlert,
  ArrowLeft,
  Search,
  CheckCircle2,
  MapPin,
  FileCheck2,
  Loader2,
} from 'lucide-react';
import {
  CanonicalVerificationPayload,
  verifyCanonicalToken,
} from '@/lib/verification';
import { CapturedPoint } from '@/types/survey';
import { formatHectareAreSqm } from '@/lib/geo';

function VerifyContent() {
  const searchParams = useSearchParams();
  const [reportIdInput, setReportIdInput] = useState('');
  const [hashInput, setHashInput] = useState('');
  const [tokenInput, setTokenInput] = useState('');

  const [status, setStatus] = useState<'idle' | 'checking' | 'valid' | 'invalid'>('idle');
  const [payload, setPayload] = useState<CanonicalVerificationPayload | null>(null);
  const [computedHash, setComputedHash] = useState('');
  const [errorReason, setErrorReason] = useState('');

  const runVerification = async (id: string, hash: string, token: string) => {
    setStatus('checking');
    setErrorReason('');

    if (token && hash) {
      const res = await verifyCanonicalToken(token, hash);
      setComputedHash(res.computedHash);
      if (res.valid && res.payload) {
        setPayload(res.payload);
        setStatus('valid');
        return;
      }
      setPayload(res.payload);
      setErrorReason(res.reason || 'Hash verification failed');
      setStatus('invalid');
      return;
    }

    // Fallback: Check local verification registry by Report ID
    if (id && typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem('geoverify_verification_registry_v1');
        if (raw) {
          const registry = JSON.parse(raw);
          const entry = registry[id.trim()];
          if (entry) {
            const match =
              !hash ||
              entry.verification.sha256Hash.toLowerCase() === hash.trim().toLowerCase();
            setComputedHash(entry.verification.sha256Hash);
            if (match) {
              setPayload({
                v: entry.verification.canonicalVersion,
                id: entry.verification.reportId,
                title: entry.project.title,
                ulpin: entry.project.property?.ulpin || '',
                khasra: entry.project.property?.khasraNumber || '',
                village: entry.project.property?.village || '',
                district: entry.project.property?.district || '',
                state: entry.project.property?.state || '',
                owner: entry.project.property?.ownerName || '',
                areaSqM: entry.project.metrics?.areaSqMeters || 0,
                perimeterM: entry.project.metrics?.perimeterMeters || 0,
                pts: (entry.project.points || [])
                  .filter((p: CapturedPoint) => !p.isExcluded)
                  .map((p: CapturedPoint) => [p.lat, p.lng]),
                ts: entry.verification.generatedAt,
              });
              setStatus('valid');
              return;
            }
            setErrorReason('Provided SHA-256 hash does not match the stored registry certificate.');
            setStatus('invalid');
            return;
          }
        }
      } catch {
        // ignore parse error
      }
    }

    setStatus('invalid');
    setErrorReason(
      'Unable to verify: scan the QR code from a GeoVerify PDF report or provide both Report ID and SHA-256 hash.'
    );
  };

  useEffect(() => {
    const id = searchParams.get('id') || '';
    const hash = searchParams.get('hash') || '';
    const d = searchParams.get('d') || '';
    if (id || hash || d) {
      setReportIdInput(id);
      setHashInput(hash);
      setTokenInput(d);
      runVerification(id, hash, d);
    }
  }, [searchParams]);

  const mapPoints: CapturedPoint[] = (payload?.pts || []).map(([lat, lng], idx) => ({
    id: `v_${idx}`,
    pointNumber: idx + 1,
    lat,
    lng,
    timestamp: payload?.ts || Date.now(),
  }));

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans">
      <header className="w-full bg-slate-900/90 border-b border-slate-800 px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 font-semibold text-xs border border-slate-700 flex items-center gap-1.5 transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Dashboard</span>
          </Link>
          <div>
            <h1 className="text-sm font-bold text-white tracking-wide flex items-center gap-2">
              <FileCheck2 className="w-4 h-4 text-emerald-400" />
              <span>GeoVerify Cryptographic Verification Portal</span>
            </h1>
            <p className="text-[10px] text-slate-400 font-mono">
              DILRMP / ULPIN Survey Certificate SHA-256 Authenticity Check
            </p>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-6 space-y-6">
        {/* Manual Lookup Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runVerification(reportIdInput, hashInput, tokenInput);
          }}
          className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 sm:p-5 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
        >
          <div className="md:col-span-4">
            <label className="text-[10px] font-mono text-slate-400 block mb-1">
              REPORT ID
            </label>
            <input
              type="text"
              value={reportIdInput}
              onChange={(e) => setReportIdInput(e.target.value)}
              placeholder="GV-20261213-XXXXX"
              className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
            />
          </div>
          <div className="md:col-span-6">
            <label className="text-[10px] font-mono text-slate-400 block mb-1">
              SHA-256 INTEGRITY HASH
            </label>
            <input
              type="text"
              value={hashInput}
              onChange={(e) => setHashInput(e.target.value)}
              placeholder="64-character SHA-256 digest from PDF certificate"
              className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
            />
          </div>
          <div className="md:col-span-2">
            <button
              type="submit"
              className="w-full py-2 px-4 bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 transition"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Verify</span>
            </button>
          </div>
        </form>

        {/* Verification Result Banner */}
        {status === 'valid' && payload && (
          <div className="bg-emerald-950/50 border border-emerald-500/50 rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-400 shrink-0">
                  <ShieldCheck className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-emerald-300 flex items-center gap-2">
                    <span>AUTHENTIC SURVEY CERTIFICATE VERIFIED</span>
                    <CheckCircle2 className="w-4 h-4" />
                  </h2>
                  <p className="text-xs text-emerald-200/80 font-mono">
                    Report ID: {payload.id} • Issued {new Date(payload.ts).toLocaleString()}
                  </p>
                </div>
              </div>
              <span className="text-[10px] font-mono px-2.5 py-1 rounded-lg bg-emerald-900/70 text-emerald-200 border border-emerald-600/40 self-start sm:self-center">
                {payload.v}
              </span>
            </div>

            <div className="p-2.5 bg-slate-950/80 rounded-xl border border-emerald-800/60 font-mono text-[11px] text-emerald-300 break-all">
              SHA-256 Digest Verified: {computedHash}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5 bg-slate-900/90 border border-slate-800 rounded-xl p-4 space-y-3 text-xs">
                <h3 className="font-bold text-cyan-400 font-mono uppercase text-[11px]">
                  Verified DILRMP Parcel Details
                </h3>
                <div className="space-y-2 font-mono">
                  <div className="flex justify-between gap-2 border-b border-slate-800 pb-1">
                    <span className="text-slate-400">Property:</span>
                    <span className="text-white font-semibold text-right">{payload.title}</span>
                  </div>
                  <div className="flex justify-between gap-2 border-b border-slate-800 pb-1">
                    <span className="text-slate-400">ULPIN:</span>
                    <span className="text-cyan-300 font-bold text-right">{payload.ulpin || '—'}</span>
                  </div>
                  <div className="flex justify-between gap-2 border-b border-slate-800 pb-1">
                    <span className="text-slate-400">Khasra / Survey:</span>
                    <span className="text-white text-right">{payload.khasra || '—'}</span>
                  </div>
                  <div className="flex justify-between gap-2 border-b border-slate-800 pb-1">
                    <span className="text-slate-400">Location:</span>
                    <span className="text-white text-right">
                      {[payload.village, payload.district, payload.state].filter(Boolean).join(', ') || '—'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 border-b border-slate-800 pb-1">
                    <span className="text-slate-400">Owner:</span>
                    <span className="text-white text-right">{payload.owner || '—'}</span>
                  </div>
                  <div className="flex justify-between gap-2 border-b border-slate-800 pb-1">
                    <span className="text-slate-400">Area (Sq.m):</span>
                    <span className="text-emerald-300 font-bold text-right">
                      {payload.areaSqM.toLocaleString()} m²
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 border-b border-slate-800 pb-1">
                    <span className="text-slate-400">RoR Area:</span>
                    <span className="text-white text-right">
                      {formatHectareAreSqm(payload.areaSqM)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-400">Perimeter / Vertices:</span>
                    <span className="text-white text-right">
                      {payload.perimeterM.toFixed(2)} m ({payload.pts.length} pts)
                    </span>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-7 h-[340px] sm:h-[400px] rounded-xl overflow-hidden border border-slate-800">
                <DynamicMap
                  roverLocation={null}
                  capturedPoints={mapPoints}
                  autoFollow={false}
                  onToggleAutoFollow={() => {}}
                  searchedPlace={
                    mapPoints[0]
                      ? {
                          placeId: 'verified',
                          displayName: payload.title,
                          shortName: payload.title,
                          lat: mapPoints[0].lat,
                          lng: mapPoints[0].lng,
                        }
                      : null
                  }
                  mapStyle="satellite"
                  compactControls={true}
                  hideHudBadge={true}
                />
              </div>
            </div>
          </div>
        )}

        {status === 'invalid' && (
          <div className="bg-rose-950/50 border border-rose-500/50 rounded-2xl p-5 flex items-start gap-3">
            <ShieldAlert className="w-6 h-6 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-bold text-rose-300">VERIFICATION FAILED</h2>
              <p className="text-xs text-rose-200/80 mt-1">{errorReason}</p>
            </div>
          </div>
        )}

        {status === 'idle' && (
          <div className="bg-slate-900/50 border border-dashed border-slate-800 rounded-2xl p-8 text-center space-y-2">
            <MapPin className="w-8 h-8 text-cyan-400 mx-auto opacity-80" />
            <h2 className="text-sm font-bold text-white">Ready to Verify Any GeoVerify PDF Certificate</h2>
            <p className="text-xs text-slate-400 max-w-lg mx-auto">
              Scan the QR code printed on a GeoVerify Cadastral Survey PDF, or enter the Report ID and SHA-256 hash above to verify parcel boundaries and area integrity.
            </p>
          </div>
        )}
      </main>
    </div>
  );
}

export default function VerifyPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-950 flex items-center justify-center text-slate-400 text-xs font-mono gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
          <span>Loading Verification Portal...</span>
        </div>
      }
    >
      <VerifyContent />
    </Suspense>
  );
}

