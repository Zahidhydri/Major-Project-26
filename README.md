# GeoVerify — IoT Land Survey & Property Verification Platform 🛰️📐

A real-time IoT Land Surveying & Cadastral Verification WebGIS platform built with **Next.js 14 (App Router)**, **Leaflet**, **Turf.js**, **MQTT over WebSockets**, **jsPDF / QRCode / jsQR**, and **Firebase Firestore**. Aligned with **DILRMP** and **ULPIN (Bhu-Aadhaar)** workflows.

---

## 🌟 System Architecture

```text
+-----------------------------------+       NTRIP RTCM 3.x (TCP 2101)
|  CORS Network / Base Station      | ----------------------------------+
+-----------------------------------+                                   |
                                                                        v
+-----------------------------------+       Push NTRIP Config (JSON)    |
|  ESP32 + 7Semi LC29H RTK Rover    | <--- MQTT: geoverify/demo/group1/ntrip-config
|  (OLED + Tactile Capture Button)  |
+-----------------+-----------------+
                  | Telemetry + "capture": true (JSON)
                  v
+-----------------------------------------------------------------------+
|         MQTT Broker (wss://broker.hivemq.com:8884/mqtt)               |
|         Topic: geoverify/demo/group1/location                         |
+---------------------------------+-------------------------------------+
                                  |
         +------------------------+------------------------+
         v                                                 v
+--------------------------+                     +-----------------------+
|  WebGIS Dashboard (/)    |                     | Rover Emulator Studio |
|  - Live RTK & ±Ring      |                     |   (/emulator)         |
|  - Geodesic Area & ULPIN |                     +-----------------------+
|  - SHA-256 QR PDF Export | ---> Verify via QR (/verify)
+--------------------------+
```

---

## 🚀 Key Features

### 1. WebGIS Survey Dashboard (`/`)
- **Multi-Source GNSS Input**: Supports **ESP32 + 7Semi LC29H RTK (MQTT)**, **Mobile Device GPS**, and **Built-in Geodesic Emulator (WASD / Arrow keys / D-Pad)**.
- **DILRMP & ULPIN (Bhu-Aadhaar) Metadata**: Property Name, 14-digit ULPIN (with centroid-based Geo-ULPIN preview generator), Khasra/Survey No., Khata No., Village/Mouza, Tehsil, District, State, Owner, Land Category, and Surveyor License ID.
- **NTRIP Caster Hub**: Configure NTRIP host, port (`2101`), mountpoint, credentials, and GGA interval, and push configuration remotely to the ESP32 over MQTT (`geoverify/demo/group1/ntrip-config`).
- **Accurate Geodesic Math (`@turf/turf`)**: Computes WGS84 area (`m²`, `Ha - Are - m²` RoR format, `Hectares`, `Acres`, `Sq. Ft.`, `Guntha`, regional `Bigha` presets), perimeter, UTM zone, side lengths & bearings, and kink detection.
- **Walk & Boundary Safeguards**: Anti-drift accuracy gate, speed-spike rejection, Douglas-Peucker **Clean**, **Close** loop snap, draggable corner pins, and distant-parcel protection when loading saved DB surveys.
- **Exports & Cloud Sync**: Export **GeoJSON**, **CSV**, and **JSON**, plus offline-first `localStorage` + **Firebase Firestore** sync.

### 2. Cryptographic QR PDF Certificates & Verification Portal (`/verify`)
- **PDF Certificate (`jsPDF` + `qrcode`)**: Generates A4 cadastral survey reports with DILRMP details, scaled vector parcel sketch, area/traverse tables, full **SHA-256** digest, and scannable QR code.
- **Verification Portal (`/verify`)**: Supports **Live Camera QR Scan** (`jsQR`), **QR Image Upload**, and manual **Report ID + SHA-256 Hash** verification with satellite boundary preview.

### 3. GNSS RTK Rover Emulator Studio (`/emulator`)
- True WGS84 geodesic walking (`1m` / `3m` / `5m` / `15m`), Square / L-Shape / Triangle auto-patrol presets, simulated `RTK_FIXED` / `RTK_FLOAT` / `DGPS` / `SINGLE` fix modes, and live preview track.

---

## 🛠️ Getting Started

### Environment Configuration
Copy `.env.example` to `.env.local` and fill in your Firebase and MQTT values:
```bash
cp .env.example .env.local
```

### Run Locally
```bash
# Install dependencies
npm install

# Start development server
npm run dev
```

Open:
- **Dashboard:** [http://localhost:3000](http://localhost:3000)
- **Rover Emulator Studio:** [http://localhost:3000/emulator](http://localhost:3000/emulator)
- **QR Verification Portal:** [http://localhost:3000/verify](http://localhost:3000/verify)

### Production Build
```bash
npm run build
npm run start
```

---

## 📡 ESP32 + LC29H MQTT JSON Contract

- **Broker (ESP32 TCP / TLS):** `broker.hivemq.com:1883` (or `8883`)
- **Broker (Web Dashboard WSS):** `wss://broker.hivemq.com:8884/mqtt`
- **Telemetry Topic (Publish):** `geoverify/demo/group1/location`
- **NTRIP Config Topic (Subscribe):** `geoverify/demo/group1/ntrip-config`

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
  "deviceId": "ESP32-LC29H-01",
  "timestamp": 1798442000000,
  "capture": false
}
```
> Set `"capture": true` on the single packet emitted when the physical ESP32 tactile button is pressed to plot a boundary corner automatically on the dashboard.
