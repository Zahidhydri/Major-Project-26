'use client';

import React, { useEffect, useState, useRef } from 'react';
import {
  X,
  FolderOpen,
  Plus,
  Trash2,
  Calendar,
  MapPin,
  Search,
  Cloud,
  CloudOff,
  Check,
  Upload,
  AlertCircle,
  FileSpreadsheet,
  FileJson,
  ShieldCheck,
} from 'lucide-react';
import { SurveyProject, CapturedPoint, PropertyRecord } from '@/types/survey';
import {
  getAllSurveyProjects,
  deleteSurveyProject,
  exportProjectGeoJSON,
  exportProjectCSV,
  saveSurveyProject,
} from '@/lib/db';
import { isFirebaseConfigured } from '@/lib/firebase';
import { calculateSurveyMetrics } from '@/lib/geo';

interface ProjectsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLoadProject: (project: SurveyProject) => void;
  onSaveCurrentAsProject: (title: string, clientName?: string) => Promise<void> | void;
  hasActivePoints: boolean;
  activeProperty?: PropertyRecord;
}

export default function ProjectsModal({
  isOpen,
  onClose,
  onLoadProject,
  onSaveCurrentAsProject,
  hasActivePoints,
  activeProperty,
}: ProjectsModalProps) {
  const [projects, setProjects] = useState<SurveyProject[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newClient, setNewClient] = useState('');
  const [saveSuccessNotice, setSaveSuccessNotice] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [fileErrorNotice, setFileErrorNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      loadProjects();
      if (activeProperty?.propertyName) {
        setNewTitle(activeProperty.propertyName);
      }
      if (activeProperty?.ownerName) {
        setNewClient(activeProperty.ownerName);
      }
    }
  }, [isOpen, activeProperty]);

  const loadProjects = async () => {
    const list = await getAllSurveyProjects();
    setProjects(list);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFileErrorNotice(null);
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
              const isClosed =
                ring.length > 1 && first[0] === last[0] && first[1] === last[1];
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
          const metrics = calculateSurveyMetrics(loadedPoints, 'captured');
          const project: SurveyProject = {
            id: `proj_upload_${Date.now()}`,
            title: loadedTitle,
            property: loadedProperty,
            points: loadedPoints,
            metrics,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          };
          await saveSurveyProject(project);
          onLoadProject(project);
          onClose();
        } else {
          setFileErrorNotice('No valid boundary points found in uploaded file.');
        }
      } catch (err) {
        console.error('File parsing error:', err);
        setFileErrorNotice('Failed to parse file. Please select a valid GeoVerify JSON or GeoJSON file.');
      }
    };
    reader.readAsText(file);
  };

  const confirmAndDelete = async () => {
    if (deleteConfirmId) {
      await deleteSurveyProject(deleteConfirmId);
      setDeleteConfirmId(null);
      loadProjects();
    }
  };

  const handleSaveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    await onSaveCurrentAsProject(newTitle, newClient);
    setIsCreating(false);
    setNewTitle('');
    setNewClient('');
    setSaveSuccessNotice(true);
    setTimeout(() => setSaveSuccessNotice(false), 3000);
    loadProjects();
  };

  const q = searchQuery.toLowerCase();
  const filteredProjects = projects.filter(
    (p) =>
      p.title.toLowerCase().includes(q) ||
      (p.clientName && p.clientName.toLowerCase().includes(q)) ||
      (p.property?.ulpin && p.property.ulpin.toLowerCase().includes(q)) ||
      (p.property?.khasraNumber && p.property.khasraNumber.toLowerCase().includes(q)) ||
      (p.property?.village && p.property.village.toLowerCase().includes(q))
  );

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[700] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 font-sans">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 bg-slate-950/80 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center space-x-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shrink-0">
              <FolderOpen className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-white tracking-wide">
                  Survey Projects Registry
                </h2>
                {isFirebaseConfigured ? (
                  <span className="text-[9px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 flex items-center gap-1">
                    <Cloud className="w-2.5 h-2.5" /> Firestore Cloud
                  </span>
                ) : (
                  <span className="text-[9px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700 flex items-center gap-1">
                    <CloudOff className="w-2.5 h-2.5" /> Local DB
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400 font-mono">
                {projects.length} Saved Parcel Surveys
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileUpload}
              accept=".json,.geojson"
              className="hidden"
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 rounded-xl text-xs font-semibold flex items-center space-x-1.5 transition"
              title="Upload JSON or GeoJSON survey file"
            >
              <Upload className="w-3.5 h-3.5 text-cyan-400" />
              <span className="hidden sm:inline">Import</span>
            </button>

            {hasActivePoints && (
              <button
                onClick={() => setIsCreating(true)}
                className="px-3 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl text-xs font-semibold flex items-center space-x-1 shadow transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Save Active</span>
              </button>
            )}
            <button
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1 text-xs">
          {saveSuccessNotice && (
            <div className="p-3 bg-emerald-950/80 border border-emerald-500/40 rounded-xl text-emerald-300 font-medium flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-400" />
              <span>Survey parcel saved to registry successfully!</span>
            </div>
          )}

          {fileErrorNotice && (
            <div className="p-3 bg-rose-950/80 border border-rose-500/40 rounded-xl text-rose-300 font-medium flex items-center justify-between">
              <span className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{fileErrorNotice}</span>
              </span>
              <button onClick={() => setFileErrorNotice(null)} className="p-1 hover:bg-rose-900/50 rounded">
                <X className="w-3.5 h-3.5 text-rose-300" />
              </button>
            </div>
          )}

          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search by parcel name, ULPIN, Khasra no., village, or owner..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-slate-200 text-xs focus:outline-none focus:border-cyan-500 font-mono"
            />
          </div>

          {isCreating && (
            <form onSubmit={handleSaveSubmit} className="p-4 bg-slate-950/80 rounded-xl border border-cyan-500/40 space-y-3">
              <div className="font-bold text-cyan-300 text-xs flex items-center gap-1.5">
                <Plus className="w-4 h-4" /> Save Current Survey Parcel
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] text-slate-400 font-mono block mb-1">
                    Parcel / Property Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Mouza Hingna Khasra 142/1"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    className="w-full px-3 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-slate-100 text-xs focus:border-cyan-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 font-mono block mb-1">
                    Owner / Claimant Name
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Rajesh Deshmukh"
                    value={newClient}
                    onChange={(e) => setNewClient(e.target.value)}
                    className="w-full px-3 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-slate-100 text-xs focus:border-cyan-500 focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex justify-end space-x-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsCreating(false)}
                  className="px-3 py-1.5 text-slate-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded-lg font-semibold shadow"
                >
                  Save Parcel
                </button>
              </div>
            </form>
          )}

          {filteredProjects.length === 0 ? (
            <div className="text-center py-10 text-slate-500 space-y-2">
              <FolderOpen className="w-8 h-8 mx-auto opacity-40" />
              <p>No matching survey parcels found.</p>
              <p className="text-[10px]">Capture boundary points and click &quot;Save Active&quot; above.</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredProjects.map((proj) => (
                <div
                  key={proj.id}
                  className="p-3.5 bg-slate-950/60 rounded-xl border border-slate-800 hover:border-slate-700 transition flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-white text-xs truncate">{proj.title}</span>
                      {proj.property?.ulpin && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-cyan-950 text-cyan-300 border border-cyan-800 font-mono">
                          ULPIN: {proj.property.ulpin}
                        </span>
                      )}
                      {proj.verification?.sha256Hash && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-800 font-mono flex items-center gap-0.5">
                          <ShieldCheck className="w-2.5 h-2.5" /> PDF Sealed
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-400 font-mono">
                      <span className="flex items-center gap-1 text-cyan-400 font-bold">
                        <MapPin className="w-3 h-3" /> {proj.points.length} pts
                      </span>
                      {proj.metrics && (
                        <span>
                          {proj.metrics.areaSqMeters.toFixed(1)} m² ({proj.metrics.areaHectares.toFixed(3)} Ha)
                        </span>
                      )}
                      {proj.property?.khasraNumber && (
                        <span>Khasra: {proj.property.khasraNumber}</span>
                      )}
                      <span className="flex items-center gap-1 text-slate-500">
                        <Calendar className="w-3 h-3" /> {new Date(proj.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center space-x-1.5 shrink-0">
                    <button
                      onClick={() => {
                        onLoadProject(proj);
                        onClose();
                      }}
                      className="px-3 py-1.5 bg-cyan-950/80 hover:bg-cyan-900/90 text-cyan-300 rounded-lg text-xs font-semibold border border-cyan-800/60 transition"
                    >
                      Load
                    </button>
                    <button
                      onClick={() => exportProjectGeoJSON(proj)}
                      className="p-1.5 text-slate-300 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg transition"
                      title="Export GeoJSON"
                    >
                      <FileJson className="w-3.5 h-3.5 text-sky-400" />
                    </button>
                    <button
                      onClick={() => exportProjectCSV(proj)}
                      className="p-1.5 text-slate-300 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg transition"
                      title="Export CSV"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                    </button>
                    <button
                      onClick={() => setDeleteConfirmId(proj.id)}
                      className="p-1.5 text-slate-400 hover:text-rose-400 bg-slate-900 border border-slate-800 hover:bg-rose-500/10 rounded-lg transition"
                      title="Delete Project"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {deleteConfirmId && (
        <div className="fixed inset-0 z-[800] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 max-w-sm w-full shadow-2xl space-y-4">
            <div className="flex items-center space-x-3 text-rose-400">
              <AlertCircle className="w-6 h-6 shrink-0" />
              <h3 className="text-sm font-bold text-white">Delete Survey Project?</h3>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              This will permanently remove this parcel survey record from the local registry.
            </p>
            <div className="flex justify-end space-x-2 pt-2">
              <button
                onClick={() => setDeleteConfirmId(null)}
                className="px-3.5 py-1.5 rounded-xl text-xs font-medium text-slate-300 hover:bg-slate-800 transition"
              >
                Cancel
              </button>
              <button
                onClick={confirmAndDelete}
                className="px-4 py-1.5 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white transition"
              >
                Yes, Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
