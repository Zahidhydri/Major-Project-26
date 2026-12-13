import { PolygonDisplayMode, SurveyProject } from '@/types/survey';
import { db, isFirebaseConfigured } from './firebase';
import { collection, doc, setDoc, getDocs, deleteDoc } from 'firebase/firestore';
import { getEffectivePolygonGeometry } from './geo';

const STORAGE_KEY_PROJECTS = 'geoverify_saved_projects_v1';

/**
 * Save a new or existing land survey project to Database (LocalStorage + Firebase Firestore Cloud Sync)
 */
export async function saveSurveyProject(
  project: SurveyProject
): Promise<{ ok: boolean; syncedToCloud: boolean }> {
  let syncedToCloud = false;
  try {
    const existing = await getAllSurveyProjects();
    const index = existing.findIndex((p) => p.id === project.id);
    const updatedProject: SurveyProject = {
      ...project,
      createdAt: project.createdAt || Date.now(),
      updatedAt: Date.now(),
      syncedToCloud: false,
    };

    if (index >= 0) {
      existing[index] = updatedProject;
    } else {
      existing.unshift(updatedProject);
    }

    localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(existing));

    if (isFirebaseConfigured && db) {
      try {
        const docRef = doc(db, 'projects', project.id);
        await setDoc(docRef, { ...updatedProject, syncedToCloud: true }, { merge: true });
        syncedToCloud = true;
        updatedProject.syncedToCloud = true;
        const idx = existing.findIndex((p) => p.id === project.id);
        if (idx >= 0) existing[idx] = updatedProject;
        localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(existing));
      } catch (fbErr) {
        console.warn('Firebase sync notice (saved locally):', fbErr);
      }
    }

    return { ok: true, syncedToCloud };
  } catch (err) {
    console.error('Failed to save project to database:', err);
    return { ok: false, syncedToCloud: false };
  }
}

/**
 * Retrieve all saved survey projects from Database (Local + Firebase sync, keeping newest by updatedAt)
 */
export async function getAllSurveyProjects(): Promise<SurveyProject[]> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PROJECTS);
    let localProjects: SurveyProject[] = raw ? JSON.parse(raw) : [];

    if (isFirebaseConfigured && db) {
      try {
        const querySnapshot = await getDocs(collection(db, 'projects'));
        const fbProjects: SurveyProject[] = [];
        querySnapshot.forEach((docSnap) => {
          fbProjects.push(docSnap.data() as SurveyProject);
        });

        if (fbProjects.length > 0) {
          const map = new Map<string, SurveyProject>();
          localProjects.forEach((p) => map.set(p.id, p));
          fbProjects.forEach((fb) => {
            const local = map.get(fb.id);
            if (!local || (fb.updatedAt || 0) >= (local.updatedAt || 0)) {
              map.set(fb.id, fb);
            }
          });
          localProjects = Array.from(map.values()).sort((a, b) => b.updatedAt - a.updatedAt);
          localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(localProjects));
        }
      } catch (fbErr) {
        console.warn('Firebase read notice (using local storage):', fbErr);
      }
    }

    return Array.isArray(localProjects) ? localProjects : [];
  } catch (err) {
    console.error('Failed to retrieve survey projects:', err);
    return [];
  }
}

/**
 * Delete a survey project by ID
 */
export async function deleteSurveyProject(id: string): Promise<boolean> {
  try {
    const existing = await getAllSurveyProjects();
    const filtered = existing.filter((p) => p.id !== id);
    localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(filtered));

    if (isFirebaseConfigured && db) {
      try {
        await deleteDoc(doc(db, 'projects', id));
      } catch (fbErr) {
        console.warn('Firebase delete notice:', fbErr);
      }
    }

    return true;
  } catch (err) {
    console.error('Failed to delete project:', err);
    return false;
  }
}

function downloadBlob(content: string, mimeType: string, filename: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Export project as JSON file
 */
export function exportProjectFile(project: SurveyProject) {
  const safeName = (project.title || 'geoverify').toLowerCase().replace(/[^a-z0-9]/g, '_');
  downloadBlob(JSON.stringify(project, null, 2), 'application/json;charset=utf-8', `${safeName}_survey.json`);
}

/**
 * Export project as standard GeoJSON feature collection (compatible with QGIS, ArcGIS, Google Earth)
 * Respects excluded points and includes DILRMP/ULPIN metadata.
 */
export function exportProjectGeoJSON(
  project: SurveyProject,
  displayMode: PolygonDisplayMode = 'captured'
) {
  const activePoints = project.points.filter((p) => !p.isExcluded);
  const { renderRingLatLng } = getEffectivePolygonGeometry(project.points, displayMode);
  const coordinates = renderRingLatLng.map(([lat, lng], idx) => [
    lng,
    lat,
    activePoints[idx]?.elevation || 0,
  ]);
  if (coordinates.length >= 3) {
    coordinates.push([...coordinates[0]]);
  }

  const geoJsonData = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: {
          type: coordinates.length >= 3 ? 'Polygon' : 'LineString',
          coordinates: coordinates.length >= 3 ? [coordinates] : coordinates,
        },
        properties: {
          id: project.id,
          title: project.title,
          propertyName: project.property?.propertyName || project.title,
          ulpin: project.property?.ulpin || '',
          khasraNumber: project.property?.khasraNumber || '',
          khataNumber: project.property?.khataNumber || '',
          village: project.property?.village || '',
          tehsil: project.property?.tehsil || '',
          district: project.property?.district || '',
          state: project.property?.state || '',
          ownerName: project.property?.ownerName || project.clientName || '',
          surveyorName: project.property?.surveyorName || '',
          areaSqMeters: project.metrics?.areaSqMeters || 0,
          areaAcres: project.metrics?.areaAcres || 0,
          areaHectares: project.metrics?.areaHectares || 0,
          areaGuntha: project.metrics?.areaGuntha || 0,
          areaBigha: project.metrics?.areaBigha || 0,
          perimeterMeters: project.metrics?.perimeterMeters || 0,
          utmZone: project.metrics?.utmZone || '',
          pointCount: activePoints.length,
          sha256Hash: project.verification?.sha256Hash || '',
          createdAt: new Date(project.createdAt).toISOString(),
          updatedAt: new Date(project.updatedAt).toISOString(),
        },
      },
      ...activePoints.map((p) => ({
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [p.lng, p.lat, p.elevation || 0],
        },
        properties: {
          pointNumber: p.pointNumber,
          accuracyMeters: p.accuracy ?? 0,
          fixType: p.fixType || 'UNKNOWN',
          satellites: p.satellites ?? null,
          timestamp: new Date(p.timestamp).toISOString(),
          isOutlier: Boolean(p.isOutlier),
        },
      })),
    ],
  };

  const safeName = (project.title || 'geoverify').toLowerCase().replace(/[^a-z0-9]/g, '_');
  downloadBlob(
    JSON.stringify(geoJsonData, null, 2),
    'application/geo+json;charset=utf-8',
    `${safeName}_survey.geojson`
  );
}

/**
 * Export survey boundary points as CSV spreadsheet
 */
export function exportProjectCSV(project: SurveyProject) {
  const headers = [
    'PointNumber',
    'Latitude',
    'Longitude',
    'Elevation_m',
    'Accuracy_m',
    'FixType',
    'Satellites',
    'Timestamp',
    'IsExcluded',
  ];
  const rows = project.points.map((p) => [
    p.pointNumber,
    p.lat.toFixed(7),
    p.lng.toFixed(7),
    p.elevation !== undefined && p.elevation !== null ? p.elevation.toFixed(2) : '',
    p.accuracy !== undefined ? p.accuracy.toFixed(2) : '',
    p.fixType || 'UNKNOWN',
    p.satellites ?? '',
    new Date(p.timestamp).toISOString(),
    p.isExcluded ? 'TRUE' : 'FALSE',
  ]);

  const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const safeName = (project.title || 'geoverify').toLowerCase().replace(/[^a-z0-9]/g, '_');
  downloadBlob(csvContent, 'text/csv;charset=utf-8', `${safeName}_points.csv`);
}
