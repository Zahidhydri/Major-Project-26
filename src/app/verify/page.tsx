'use client';

import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import jsQR from 'jsqr';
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
  QrCode,
  Camera,
  CameraOff,
  ImageUp,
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

  // QR Scanner states
  const [isScanningCamera, setIsScanningCamera] = useState(false);
  const [scannerError, setScannerError] = useState<string | null>(null);
  const [scannedTextNotice, setScannedTextNotice] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const stopCameraScanner = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsScanningCamera(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCameraScanner();
    };
  }, [stopCameraScanner]);

  const runVerification = useCallback(async (id: string, hash: string, token: string) => {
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
        // ignore
      }
    }

    setStatus('invalid');
    setErrorReason(
      'Unable to verify: scan a valid GeoVerify QR code or enter a valid Report ID and SHA-256 hash.'
    );
  }, []);

  const handleDecodedQrText = useCallback(
    (rawText: string) => {
      setScannerError(null);
      setScannedTextNotice('QR code detected! Verifying certificate...');

      let id = '';
      let hash = '';
      let token = '';

      try {
        const normalized = rawText.startsWith('http')
          ? rawText
          : rawText.startsWith('/')
          ? `https://geoverify.local${rawText}`
          : rawText.includes('id=') || rawText.includes('hash=')
          ? `https://geoverify.local/verify?${rawText.replace(/^\?/, '')}`
          : '';

        if (normalized) {
          const parsedUrl = new URL(normalized);
          id = parsedUrl.searchParams.get('id') || '';
          hash = parsedUrl.searchParams.get('hash') || '';
          token = parsedUrl.searchParams.get('d') || '';
        } else {
          const maybeJson = JSON.parse(rawText);
          id = maybeJson.id || '';
          hash = maybeJson.hash || '';
          token = maybeJson.d || '';
        }
      } catch {
        // Not a URL or JSON
      }

      if (!id && !hash && !token) {
        setScannedTextNotice(null);
        setScannerError('Scanned QR code is not a recognized GeoVerify certificate.');
        return;
      }

      stopCameraScanner();
      setReportIdInput(id);
      setHashInput(hash);
      setTokenInput(token);
      runVerification(id, hash, token);
    },
    [runVerification, stopCameraScanner]
  );

  const startCameraScanner = async () => {
    setScannerError(null);
    setScannedTextNotice(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setScannerError('Camera access is not supported in this browser/context. Use "Upload QR Image" instead.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setIsScanningCamera(true);

      setTimeout(() => {
        if (!videoRef.current) return;
        videoRef.current.srcObject = stream;
        videoRef.current.setAttribute('playsinline', 'true');
        videoRef.current.play().catch(() => {});

        const scanFrame = () => {
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (!video || !canvas || !streamRef.current) return;

          if (video.readyState === video.HAVE_ENOUGH_DATA && video.videoWidth > 0) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const code = jsQR(imgData.data, imgData.width, imgData.height, {
                inversionAttempts: 'attemptBoth',
              });
              if (code && code.data) {
                handleDecodedQrText(code.data);
                return;
              }
            }
          }
          rafRef.current = requestAnimationFrame(scanFrame);
        };

        rafRef.current = requestAnimationFrame(scanFrame);
      }, 100);
    } catch (err: any) {
      stopCameraScanner();
      setScannerError(
        `Unable to open camera (${err?.message || 'permission denied'}). You can upload a QR screenshot instead.`
      );
    }
  };

  const handleUploadQrImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setScannerError(null);
    setScannedTextNotice(null);

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxDim = 1600;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          setScannerError('Could not initialize canvas to read QR image.');
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imgData.data, imgData.width, imgData.height, {
          inversionAttempts: 'attemptBoth',
        });
        if (code && code.data) {
          handleDecodedQrText(code.data);
        } else {
          setScannerError(
            'No QR code found in the selected image. Try cropping closer to the QR code on the PDF.'
          );
        }
      };
      img.onerror = () => setScannerError('Failed to decode selected image file.');
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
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
  }, [searchParams, runVerification]);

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
              Scan Certificate QR Code or Verify SHA-256 Digest
            </p>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-6 space-y-5">
        {/* QR Code Scanner Section */}
        <section className="bg-slate-900/85 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shrink-0">
                <QrCode className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-white">QR Certificate Scanner</h2>
                <p className="text-[11px] text-slate-400">
                  Scan the QR code printed on a GeoVerify PDF report using your camera or upload a screenshot.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isScanningCamera ? (
                <button
                  type="button"
                  onClick={stopCameraScanner}
                  className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1.5 transition shadow"
                >
                  <CameraOff className="w-4 h-4" />
                  <span>Stop Camera</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startCameraScanner}
                  className="px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold flex items-center gap-1.5 transition shadow"
                >
                  <Camera className="w-4 h-4" />
                  <span>Scan QR with Camera</span>
                </button>
              )}

              <input
                ref={imageInputRef}
                type="file"
                accept="image/*"
                onChange={handleUploadQrImage}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold flex items-center gap-1.5 transition"
              >
                <ImageUp className="w-4 h-4 text-emerald-400" />
                <span>Upload QR Image</span>
              </button>
            </div>
          </div>

          {scannerError && (
            <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-200 text-xs font-mono">
              {scannerError}
            </div>
          )}

          {scannedTextNotice && (
            <div className="p-3 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-emerald-200 text-xs font-mono">
              {scannedTextNotice}
            </div>
          )}

          {isScanningCamera && (
            <div className="relative mx-auto max-w-md rounded-2xl overflow-hidden border-2 border-cyan-500/60 bg-black shadow-2xl">
              <video ref={videoRef} className="w-full h-64 sm:h-72 object-cover" muted />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-44 h-44 border-2 border-cyan-400 rounded-2xl shadow-[0_0_0_9999px_rgba(2,6,23,0.55)]" />
              </div>
              <div className="absolute bottom-2 inset-x-0 text-center text-[11px] font-mono text-cyan-200">
                Align PDF QR code inside the frame
              </div>
            </div>
          )}

          <canvas ref={canvasRef} className="hidden" />
        </section>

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
              Use &quot;Scan QR with Camera&quot;, upload a QR screenshot, or enter the Report ID and SHA-256 hash above to verify parcel boundaries and area integrity.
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
