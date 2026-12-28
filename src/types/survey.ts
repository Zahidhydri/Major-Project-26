export type GnssFixType =
  | 'RTK_FIXED'
  | 'RTK_FLOAT'
  | 'DGPS'
  | 'SINGLE'
  | 'SIMULATED'
  | 'UNKNOWN';

export interface GpsLocation {
  lat: number;
  lng: number;
  accuracy?: number; // horizontal accuracy in meters
  altitude?: number | null; // orthometric / ellipsoidal height in meters
  heading?: number | null; // degrees from true north
  speed?: number | null; // m/s
  timestamp: number; // epoch ms
  fixType?: GnssFixType;
  satellites?: number | null;
  hdop?: number | null;
  ntripConnected?: boolean;
  ntripAgeSec?: number | null;
  batteryPct?: number | null;
  deviceId?: string;
}

export interface CapturedPoint {
  id: string;
  pointNumber: number;
  lat: number;
  lng: number;
  accuracy?: number;
  timestamp: number;
  elevation?: number | null;
  address?: string;
  fixType?: GnssFixType;
  satellites?: number | null;
  hdop?: number | null;
  source?: LocationSource | 'manual_map';
  isOutlier?: boolean;
  isExcluded?: boolean;
}

export interface SegmentDetail {
  fromPointNumber: number;
  toPointNumber: number;
  lengthMeters: number;
  lengthFeet: number;
  bearingDegrees: number;
}

export type BighaPreset =
  | 'standard_pucca'
  | 'wb_assam'
  | 'gujarat'
  | 'himachal';

export interface SurveyMetrics {
  areaSqMeters: number;
  areaHectares: number;
  areaAres: number;
  areaAcres: number;
  areaSqFeet: number;
  areaGuntha: number;
  areaBigha: number;
  perimeterMeters: number;
  perimeterKm: number;
  perimeterFeet: number;
  pointCount: number;
  centroid?: { lat: number; lng: number };
  utmZone?: string;
  hasKinks: boolean;
  kinkCount: number;
  kinkCoordinates: [number, number][]; // [lat, lng]
  closureDistanceMeters: number;
  closureBearingDegrees: number;
  segments: SegmentDetail[];
  outlierPointIds: string[];
  isLoopClosed: boolean;
}

export type MqttConnectionStatus =
  | 'connecting'
  | 'connected'
  | 'disconnected'
  | 'error'
  | 'reconnecting';

export type LocationSource = 'mqtt' | 'device' | 'emulator';

export type PolygonDisplayMode =
  | 'captured'
  | 'auto_uncross'
  | 'convex_hull'
  | 'smooth_spline';

export interface TelemetryPayload {
  lat: number;
  lng: number;
  accuracy?: number;
  altitude?: number | null;
  heading?: number | null;
  speed?: number | null;
  timestamp: number;
  deviceId?: string;
  fixType?: GnssFixType;
  satellites?: number | null;
  hdop?: number | null;
  ntripConnected?: boolean;
  ntripAgeSec?: number | null;
  batteryPct?: number | null;
  capture?: boolean;
}

export interface GeocodedPlace {
  placeId: string;
  displayName: string;
  shortName: string;
  lat: number;
  lng: number;
  category?: string;
  addressDetails?: {
    city?: string;
    state?: string;
    country?: string;
    road?: string;
    postcode?: string;
  };
}

export interface NtripConfig {
  enabled: boolean;
  casterHost: string;
  casterPort: number;
  mountpoint: string;
  username: string;
  password: string;
  useTls: boolean;
  ggaIntervalSec: number;
  commandTopic: string;
}

export type LandCategory =
  | 'agricultural'
  | 'residential'
  | 'commercial'
  | 'industrial'
  | 'government'
  | 'forest'
  | 'mixed';

export interface PropertyRecord {
  propertyName: string;
  ulpin: string; // 14-character Bhu-Aadhaar ID
  ulpinSource: 'official' | 'auto_generated';
  state: string;
  district: string;
  tehsil: string;
  village: string;
  khasraNumber: string; // Survey / Khasra / Gat No.
  khataNumber: string; // Khata / Patta No.
  landCategory: LandCategory;
  ownerName: string;
  surveyorName: string;
  surveyorLicenseId: string;
  hardwareProfile: string;
  remarks?: string;
}

export interface VerificationMetadata {
  reportId: string;
  sha256Hash: string;
  generatedAt: number;
  canonicalVersion: string;
}

export interface AppSettings {
  locationSource: LocationSource;
  autoCaptureEnabled: boolean;
  autoCaptureDistance: number; // meters threshold
  maxAccuracyMeters: number; // GPS accuracy gate (meters)
  mqttBrokerUrl: string;
  mqttTopic: string;
  mapStyle: 'osm' | 'street' | 'topo' | 'satellite';
  polygonDisplayMode: PolygonDisplayMode;
  bighaPreset: BighaPreset;
  ntrip: NtripConfig;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  photoURL?: string;
  role: 'lead_surveyor' | 'field_technician' | 'gis_analyst' | 'revenue_officer';
  organization?: string;
  licenseId?: string;
  authProvider: 'firebase_google' | 'local_profile';
  isAuthenticated: boolean;
}

export interface SurveyProject {
  id: string;
  title: string;
  clientName?: string;
  locationName?: string;
  property?: PropertyRecord;
  bighaPreset?: BighaPreset;
  points: CapturedPoint[];
  metrics: SurveyMetrics | null;
  verification?: VerificationMetadata;
  createdAt: number;
  updatedAt: number;
  syncedToCloud?: boolean;
}
