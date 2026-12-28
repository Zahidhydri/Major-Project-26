# GeoVerify — Complete Project & Hardware Integration Documentation

**Project:** GeoVerify — IoT Land Survey and Property Verification Platform  
**Institution:** Anjuman College of Engineering & Technology (ACET), Nagpur — Dept. of CSE (2026–2027)  
**Repository:** `https://github.com/Zahidhydri/Major-Project-26`  
**Stack (Implemented):** Next.js 14 (App Router), React 18, TypeScript, Tailwind CSS, Leaflet / React-Leaflet, Turf.js, MQTT.js, jsPDF, QRCode, jsQR, Firebase (Auth + Firestore) + LocalStorage

---

## 1. Synopsis Alignment & Readiness Audit

This section compares every major component described in the B.Tech Synopsis against what is implemented in this repository and what runs on the external ESP32 hardware / base station.

| Synopsis Requirement | Status in Codebase | Implementation Details & Notes |
|---|---|---|
| **WebGIS Dashboard (`/`)** | **Implemented** | Full-screen responsive Leaflet map (`OSM`, `Street/HOT`, `Topo`, `Esri Satellite`), live rover tracking, accuracy ring (`±Ring`), draggable boundary pins, tap-to-plot toggle, and zero-overlap mobile/tablet/PC layout. |
| **Geodesic Area & Perimeter Engine** | **Implemented** | `src/lib/geo.ts` (`@turf/turf`) computes WGS84 area (`m²`, `Ha`, `Are`, `Acres`, `Sq.Ft`, `Guntha`, configurable `Bigha`), Indian RoR (`Ha - Are - m²`), UTM Zone, perimeter, side bearings/lengths, loop closure gap, and self-intersection kink detection. |
| **DILRMP & ULPIN (Bhu-Aadhaar)** | **Implemented (App Schema + Geo-ULPIN)** | `ControlPanel.tsx` (DILRMP tab) captures 14-char ULPIN (with `generateGeoUlpin()` centroid-derived preview & `validateUlpin()`), State, District, Tehsil, Village/Mouza, Khasra/Survey No., Khata No., Land Category, Owner, Surveyor Name & License ID. *(Note: Live State Bhulekh / NIC government API integration is not included as those require restricted government credentials.)* |
| **NTRIP Caster Configuration** | **Implemented (Config UI + MQTT Push)** | `SettingsModal.tsx` (**NTRIP Caster** tab) & `src/lib/mqtt.ts` (`publishNtripConfigToRover()`) configure Caster Host, Port (`2101`), Mountpoint, Credentials, GGA interval, and push config to ESP32 over MQTT (`geoverify/demo/zahid/ntrip-config`). |
| **NTRIP RTCM3 Client & Base Station** | **Hardware / External Side** | **Not inside the browser app** (browsers cannot open raw TCP sockets on port 2101). The **ESP32 firmware** connects to the NTRIP Caster (e.g., Survey of India CORS, RTK2go, or your own LC29H Base Station casting RTCM3) over Wi-Fi hotspot and feeds RTCM 3.x corrections into the **7Semi LC29H** UART. |
| **Real-Time MQTT Telemetry + Tactile Trigger** | **Implemented** | `src/app/page.tsx` + `src/lib/mqtt.ts` subscribes to `geoverify/demo/zahid/location` over WSS, parses LC29H RTK fields (`fixType`, `satellites`, `hdop`, `ntripConnected`, `ntripAgeSec`), and supports `"capture": true` from the ESP32 physical push-button. |
| **Rover Emulator Studio (`/emulator`)** | **Implemented** | Built-in field simulator with true WGS84 geodesic stepping (`1m`/`3m`/`5m`/`15m`), WASD/Arrow keys, Square/L-Shape/Triangle auto-patrol presets, simulated `RTK_FIXED`/`RTK_FLOAT`/`DGPS`/`SINGLE`, and live preview track. |
| **Cryptographic QR-Coded PDF Reports** | **Implemented** | `src/lib/pdfReport.ts` (`jsPDF` + `qrcode`) + `src/lib/verification.ts` generates A4 certificates with DILRMP metadata, scaled vector parcel sketch, area/traverse tables, full **SHA-256** digest, and QR code. |
| **QR Verification Portal (`/verify`)** | **Implemented** | `src/app/verify/page.tsx` (`jsQR`) verifies certificates via **Live Camera QR Scan**, **QR Image Upload**, or **Report ID + SHA-256 Hash**, and renders the verified boundary on a satellite map. |
| **Cloud / Local Database** | **Implemented (Firebase + LocalStorage)** | `src/lib/db.ts` + `src/lib/firebase.ts` saves projects offline-first in `localStorage` and syncs to Firebase Firestore (`projects` collection) when `.env.local` is configured. *(Note: The synopsis mentions Node/Express + PostgreSQL/PostGIS; this implementation uses Next.js + Turf.js + Firebase Firestore so the entire platform runs serverlessly without a separate Express/PostGIS server.)* |

---

## 2. How NTRIP, Base Station & ESP32 Hardware Work Together

Because you are now building the physical **ESP32 + 7Semi LC29H GNSS RTK** handheld device, here is the exact data flow between the Base Station / NTRIP Caster, your ESP32 rover, and this WebGIS dashboard:

```text
+-----------------------------------+
|  Base Station / CORS Network      |
|  (e.g., SOI CORS / RTK2go Caster  |
|   or 2nd LC29H in Base Mode)      |
+-----------------+-----------------+
                  | RTCM 3.x Corrections (TCP Port 2101)
                  v
+-----------------------------------+       Push NTRIP Config (JSON)
|  ESP32 Handheld Rover             | <---- MQTT Topic: geoverify/demo/zahid/ntrip-config
|  - Wi-Fi (4G/5G Mobile Hotspot)   |
|  - NTRIP Client -> LC29H UART     |
|  - 7Semi LC29H (L1/L5 RTK GNSS)   |
|  - SSD1306 0.96" OLED (I2C)       |
|  - Tactile Capture Button (GPIO)  |
+-----------------+-----------------+
                  | Live GNSS + Capture JSON (1 Hz / On Button Press)
                  | MQTT Broker: broker.hivemq.com (ESP32 TCP 1883 / TLS 8883)
                  v
+-----------------------------------+
|  HiveMQ MQTT Broker               |
|  Topic: geoverify/demo/zahid/location
+-----------------+-----------------+
                  | MQTT over Secure WebSocket (wss://broker.hivemq.com:8884/mqtt)
                  v
+-----------------------------------+
|  GeoVerify WebGIS Dashboard (/)   |
|  - Plots live rover & accuracy    |
|  - Captures corners on button/UI  |
|  - Computes WGS84 Area & ULPIN    |
|  - Generates SHA-256 QR PDF       |
+-----------------------------------+
```

### Important Note About Base Stations
- **Option A — Public / Government Network RTK (No second hardware needed):** Configure the ESP32 NTRIP client to connect to **Survey of India CORS** (`cors.surveyofindia.gov.in:2101`), **RTK2go** (`rtk2go.com:2101`), or **CentipedeRTK** (`caster.centipede.fr:2101`) using a mountpoint within ~20–30 km of Nagpur (or your survey site).
- **Option B — Your Own Local Base Station:** If no nearby CORS mountpoint exists, set up a second **LC29H** (or u-blox ZED-F9P) module at a fixed surveyed rooftop tripod in **RTCM3 Base/Survey-In mode** and stream its RTCM 3.x output to `rtk2go.com` (or a local caster on your laptop/Raspberry Pi). Then point the handheld ESP32 to that mountpoint via the dashboard's **Settings → NTRIP Caster** tab.

---

## 3. Hardware-to-Software Interface Contract (ESP32 Firmware Spec)

### 3.1. MQTT Broker & Topics
- **Broker Host:** `broker.hivemq.com`
  - **ESP32 (`PubSubClient` / `WiFiClient`):** Port `1883` (TCP) or `8883` (TLS)
  - **Browser Dashboard (`mqtt.js`):** `wss://broker.hivemq.com:8884/mqtt` (WebSockets over TLS — shares the exact same broker & topics)
- **Telemetry Topic (ESP32 → Dashboard):** `geoverify/demo/zahid/location`
- **NTRIP Config Topic (Dashboard → ESP32):** `geoverify/demo/zahid/ntrip-config`

### 3.2. Telemetry JSON Payload (ESP32 → Dashboard)
Publish JSON to `geoverify/demo/zahid/location` at `1 Hz` (and immediately with `"capture": true` when the hardware push-button is pressed):

```json
{
  "lat": 21.1458123,
  "lng": 79.0882456,
  "accuracy": 0.02,
  "altitude": 310.5,
  "heading": 90.0,
  "speed": 0.8,
  "fixType": "RTK_FIXED",
  "satellites": 21,
  "hdop": 0.6,
  "ntripConnected": true,
  "ntripAgeSec": 1.0,
  "batteryPct": 88,
  "deviceId": "ESP32-LC29H-01",
  "timestamp": 1798442000000,
  "capture": false
}
```

#### Field Rules (`parseTelemetryPayload` in `src/lib/mqtt.ts`)
- `lat`, `lng` (**required**, `number`): Decimal degrees (WGS84, 7 decimal places recommended for cm-level precision).
- `fixType` (`string`): Accepts `"RTK_FIXED"` (or `"4"`), `"RTK_FLOAT"` (or `"5"`), `"DGPS"` (or `"2"`), `"SINGLE"` (or `"1"`). If omitted, `accuracy` is used to infer fix type (`<= 0.08m` → `RTK_FIXED`, `<= 0.5m` → `RTK_FLOAT`, `<= 2.5m` → `DGPS`).
- `accuracy` (`number`, meters): Estimated horizontal accuracy (e.g., `0.02` for RTK Fixed, `0.35` for Float, `2.5` for Single).
- `satellites` (`number`), `hdop` (`number`), `altitude` (`number`, meters), `speed` (`number`, m/s), `heading` (`number`, degrees).
- `ntripConnected` (`boolean`) & `ntripAgeSec` (`number`): Shows live NTRIP RTCM link status in the dashboard HUD.
- `capture` (`boolean`, optional): Set `true` **only on the single packet emitted when the physical tactile push-button is pressed**! The dashboard debounces button triggers (`500 ms`) and plots the corner point immediately. *(Also accepts `"trigger": true` or `"event": "CAPTURE"`.)*

### 3.3. NTRIP Config JSON Payload (Dashboard → ESP32)
When the user clicks **Push to ESP32** in **Settings → NTRIP Caster**, the dashboard publishes to `geoverify/demo/zahid/ntrip-config`:

```json
{
  "type": "NTRIP_CONFIG",
  "enabled": true,
  "host": "rtk2go.com",
  "port": 2101,
  "mountpoint": "NEAREST_RTCM3",
  "username": "surveyor@example.com",
  "password": "",
  "useTls": false,
  "ggaIntervalSec": 5,
  "timestamp": 1798442000000
}
```
Your ESP32 firmware should subscribe to `geoverify/demo/zahid/ntrip-config`, store these fields in `Preferences` (NVS flash), and reconnect its NTRIP HTTP/TCP client (`GET /<mountpoint> HTTP/1.0` with `Ntrip-Version: Ntrip/2.0` + Base64 `Authorization: Basic ...`, sending `$GNGGA` every `ggaIntervalSec` seconds).

### 3.4. Suggested ESP32 + 7Semi LC29H Hardware Wiring
- **7Semi LC29H GNSS RTK ↔ ESP32 UART2:**
  - `LC29H TX` → `ESP32 GPIO16 (RX2)`
  - `LC29H RX` → `ESP32 GPIO17 (TX2)` *(Check 3.3V logic level!)*
  - `VCC` → `3.3V / 5V` (per module regulator), `GND` → `GND`
  - Default LC29H baud rate is typically `115200 bps` (verify on your 7Semi board datasheet).
- **0.96" SSD1306 OLED (I2C) ↔ ESP32:**
  - `SDA` → `GPIO21`, `SCL` → `GPIO22`, `VCC` → `3.3V`, `GND` → `GND`
- **Tactile Push-Button ↔ ESP32:**
  - One side → `GPIO4` (configured `INPUT_PULLUP` with software debounce ~250 ms), other side → `GND`.

---

## 4. Codebase Architecture & Module Reference

| File | Responsibility |
|---|---|
| `src/app/page.tsx` | Main WebGIS Dashboard: MQTT subscriber/publisher, device GPS watch, geodesic emulator controller, hardware button capture, auto-capture filter, DILRMP state, non-overlapping responsive layout. |
| `src/app/emulator/page.tsx` | Standalone RTK Rover Emulator Studio: simulates ESP32+LC29H over MQTT, Square/L-Shape/Triangle patrol presets, fix-quality selector, live preview track. |
| `src/app/verify/page.tsx` | Cryptographic Verification Portal: `jsQR` live camera scanner, QR image upload decoder, manual Report ID / SHA-256 lookup, verified parcel map preview. |
| `src/types/survey.ts` | TypeScript interfaces (`GpsLocation`, `CapturedPoint`, `SurveyMetrics`, `NtripConfig`, `PropertyRecord`, `VerificationMetadata`, `AppSettings`, `SurveyProject`). |
| `src/lib/geo.ts` | WGS84 geodesic `stepByMeters`, `calculateSurveyMetrics` (exact SI conversions, RoR `Ha-Are-m²`, UTM zone, kink detection), `getEffectivePolygonGeometry`, `passesCaptureFilter`, `simplifyBoundaryPoints`, `generateGeoUlpin`. |
| `src/lib/mqtt.ts` | MQTT defaults, `parseTelemetryPayload`, real WebSocket `testMqttBrokerConnection`, `publishNtripConfigToRover`, `POPULAR_NTRIP_CASTERS`. |
| `src/lib/pdfReport.ts` | `generateSurveyPdfReport`: creates A4 DILRMP PDF with vector parcel sketch, area/traverse tables, SHA-256 digest, and embedded QR code. |
| `src/lib/verification.ts` | Deterministic canonical payload builder, Web Crypto SHA-256 digest (`computeSha256Hex`), QR token creation & `verifyCanonicalToken`. |
| `src/lib/db.ts` | Offline-first LocalStorage + Firebase Firestore cloud sync, GeoJSON/CSV/JSON exporters. |
| `src/lib/firebase.ts` | Firebase App, Firestore, and Google Auth initialization from `.env.local`. |
| `src/lib/geocoding.ts` | OpenStreetMap Nominatim forward search & `reverseGeocodeDetails` for auto-filling Village/Tehsil/District/State. |
| `src/components/map/SurveyMap.tsx` | Leaflet map rendering effective polygon modes, kink markers, accuracy ring (`±Ring`), draggable/lockable vertex pins, and non-overlapping map toolbar. |
| `src/components/dashboard/ControlPanel.tsx` | Responsive workspace drawer/sidebar with pinned header & footer (`PDF`, `GeoJSON`, `CSV`, `Load`, `Save DB`), GNSS HUD, and 4 tabs (`Metrics`, `DILRMP`, `Pts`, `Sides`). |
| `src/components/modals/SettingsModal.tsx` | 4-tab settings hub (`Telemetry`, `NTRIP Caster`, `Capture & Units`, `Surveyor ID`). |
| `src/components/modals/ProjectsModal.tsx` | Saved parcel registry with search (name/ULPIN/Khasra/village), GeoJSON/CSV export, and file import. |
| `src/components/modals/AuthModal.tsx` | Surveyor credential profile (Name, Role, License ID, Organization) + optional Firebase Google Auth. |
| `src/components/navigation/MobileNavBar.tsx` | Bottom quick-action bar for mobile screens (`Center`, `Workspace/Hide`, `Plot`, `Auto`, `Settings`). |

---

## 5. Key Algorithms & Safety Guards Implemented

1. **Exact Unit Conversions (`src/lib/geo.ts`):**
   - `1 Hectare = 10,000 m²`, `1 Are = 100 m²`
   - `1 Acre = 4,046.8564224 m²`
   - `1 Sq. Foot = 0.09290304 m²`
   - `1 Guntha = 101.17141056 m²` (`1/40 Acre`)
   - Regional `Bigha` presets: Standard Pucca (`2,529.29 m²`), WB/Assam (`1,337.80 m²`), Gujarat (`1,618.74 m²`), Himachal (`809.37 m²`).
2. **Walk & Anti-Drift Filtering (`passesCaptureFilter`):**
   - Rejects fixes worse than `maxAccuracyMeters` (`0.10m` RTK Fixed up to `25m` demo).
   - Enforces `800 ms` minimum capture interval and `autoCaptureDistance` step threshold.
   - Rejects impossible walking jumps (`> 20 m/s` over `> 15 m`) and blocks auto-capture `> 2 km` away from an active parcel.
3. **Loaded DB Parcel Protection:**
   - Loading any saved survey automatically pauses `Auto` capture and hides the guide line if the rover is `> 2 km` away, preventing sitting-location GPS coordinates from corrupting old surveys.
   - Manual/hardware button capture warns and blocks if the rover is `> 5 km` from the loaded parcel.
4. **Vertex Correction:**
   - All plotted vertices are draggable on the map (`autoPan` enabled) and also editable numerically in the `Pts` tab; **Clean** (Douglas-Peucker simplification) and **Close** (snap gap ≤ 5m) help tidy irregular walks.

---

## 6. Local Setup & Hardware Bench-Test Checklist

### Environment (`.env.local`)
Already configured in `.env.local` (gitignored) with `NEXT_PUBLIC_FIREBASE_*` and:
- `NEXT_PUBLIC_MQTT_BROKER=wss://broker.hivemq.com:8884/mqtt`
- `NEXT_PUBLIC_MQTT_TOPIC=geoverify/demo/zahid/location`

### Run Commands (Windows PowerShell)
```powershell
npm.cmd run dev      # Development server at http://localhost:3000
npm.cmd run build    # Production build verification
npm.cmd run start    # Serve production build
```

### Hardware Bench-Test Sequence
1. **Verify Software Pipeline First (No Hardware Needed):**
   - Open `http://localhost:3000/` (set **Settings → Telemetry** to `ESP32 + 7Semi LC29H (MQTT)`).
   - Open `http://localhost:3000/emulator` in another tab, run `Square Plot` or `L-Shape` patrol, and verify live movement + polygon area on `/`.
2. **Verify Tactile Button Payload Before Soldering:**
   - Publish a test JSON with `"capture": true` to `geoverify/demo/zahid/location` via any MQTT client (e.g. MQTTX / `mosquitto_pub`) and confirm a corner point is automatically plotted on `/`.
3. **Verify NTRIP Config Push:**
   - Subscribe an MQTT test client to `geoverify/demo/zahid/ntrip-config`, click **Push to ESP32** in **Settings → NTRIP Caster**, and confirm the JSON payload arrives.
4. **Verify Real ESP32 + LC29H Outdoors:**
   - Confirm `fixType` transitions `SINGLE` → `RTK_FLOAT` → `RTK_FIXED` (`±0.02m` green `±Ring`), walk a known plot pressing the tactile button at each corner, fill **DILRMP** details, generate the **QR PDF Certificate**, and scan it on `/verify`.
