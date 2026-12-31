import mqtt from 'mqtt';
import { GnssFixType, NtripConfig, TelemetryPayload } from '@/types/survey';

export const DEFAULT_MQTT_CONFIG = {
  // HiveMQ Public WebSocket endpoints:
  // Port 8884 is WSS (SSL/TLS encrypted, works on HTTPS and HTTP)
  // Port 8000 is WS (unencrypted)
  brokerUrl: 'wss://broker.hivemq.com:8884/mqtt',
  fallbackUrl: 'ws://broker.hivemq.com:8000/mqtt',
  topic: 'geoverify/demo/group1/location',
  commandTopic: 'geoverify/demo/group1/ntrip-config',
  clientIdPrefix: 'geoverify_survey_',
};

export const DEFAULT_NTRIP_CONFIG: NtripConfig = {
  enabled: true,
  casterHost: 'rtk2go.com',
  casterPort: 2101,
  mountpoint: 'NEAREST_RTCM3',
  username: '',
  password: '',
  useTls: false,
  ggaIntervalSec: 5,
  commandTopic: DEFAULT_MQTT_CONFIG.commandTopic,
};

export const POPULAR_NTRIP_CASTERS = [
  {
    name: 'SOI CORS / India CORS Network',
    host: 'cors.surveyofindia.gov.in',
    port: 2101,
    mountpoint: 'VRS_RTCM32',
    note: 'Survey of India CORS (requires registered credentials)',
  },
  {
    name: 'RTK2go Community Caster',
    host: 'rtk2go.com',
    port: 2101,
    mountpoint: 'NEAREST_RTCM3',
    note: 'Public test caster (enter email as username)',
  },
  {
    name: 'CentipedeRTK Open Network',
    host: 'caster.centipede.fr',
    port: 2101,
    mountpoint: 'NEAR',
    note: 'Open-source collaborative RTK network',
  },
];

export interface MqttMessageCallback {
  (topic: string, message: Buffer): void;
}

function normalizeFixType(raw: unknown, accuracy?: number): GnssFixType {
  if (raw === true) return 'SINGLE';
  if (typeof raw === 'string') {
    const upper = raw.toUpperCase().replace(/[\s-]+/g, '_');
    if (upper === 'RTK_FIXED' || upper === 'FIXED' || upper === '4') return 'RTK_FIXED';
    if (upper === 'RTK_FLOAT' || upper === 'FLOAT' || upper === '5') return 'RTK_FLOAT';
    if (upper === 'DGPS' || upper === '2') return 'DGPS';
    if (upper === 'SINGLE' || upper === 'GPS' || upper === '1') return 'SINGLE';
    if (upper === 'SIMULATED' || upper === 'EMU') return 'SIMULATED';
  }
  if (typeof accuracy === 'number') {
    if (accuracy <= 0.08) return 'RTK_FIXED';
    if (accuracy <= 0.5) return 'RTK_FLOAT';
    if (accuracy <= 2.5) return 'DGPS';
    return 'SINGLE';
  }
  return 'UNKNOWN';
}

export function parseTelemetryPayload(raw: string): TelemetryPayload | null {
  try {
    const data = JSON.parse(raw);
    const rawLat = data.lat ?? data.latitude;
    const rawLng = data.lng ?? data.lon ?? data.longitude;
    const lat = typeof rawLat === 'string' ? Number(rawLat) : rawLat;
    const lng = typeof rawLng === 'string' ? Number(rawLng) : rawLng;

    if (data.fix === false) {
      return null;
    }

    if (
      typeof lat === 'number' &&
      typeof lng === 'number' &&
      !isNaN(lat) &&
      !isNaN(lng) &&
      !(lat === 0 && lng === 0)
    ) {
      const accuracy = data.accuracy !== undefined ? Number(data.accuracy) : undefined;
      return {
        lat,
        lng,
        accuracy,
        altitude: data.altitude !== undefined && data.altitude !== null ? Number(data.altitude) : null,
        heading: data.heading !== undefined && data.heading !== null ? Number(data.heading) : null,
        speed: data.speed !== undefined && data.speed !== null ? Number(data.speed) : null,
        timestamp: typeof data.timestamp === 'number' ? data.timestamp : Date.now(),
        deviceId: typeof data.deviceId === 'string' ? data.deviceId : 'ESP32-LC29H-01',
        fixType: normalizeFixType(data.fixType ?? data.fix ?? data.quality, accuracy),
        satellites: data.satellites !== undefined && data.satellites !== null ? Number(data.satellites) : null,
        hdop: data.hdop !== undefined && data.hdop !== null ? Number(data.hdop) : null,
        ntripConnected: typeof data.ntripConnected === 'boolean' ? data.ntripConnected : undefined,
        ntripAgeSec: data.ntripAgeSec !== undefined && data.ntripAgeSec !== null ? Number(data.ntripAgeSec) : null,
        batteryPct: data.batteryPct !== undefined && data.batteryPct !== null ? Number(data.batteryPct) : null,
        capture: data.capture === true || data.trigger === true || data.event === 'CAPTURE',
      };
    }
    return null;
  } catch (err) {
    console.error('Failed to parse MQTT telemetry JSON:', err);
    return null;
  }
}

/**
 * Performs a real WebSocket handshake latency check against an MQTT broker URL.
 */
export function testMqttBrokerConnection(
  brokerUrl: string,
  timeoutMs = 6000
): Promise<{ ok: boolean; latencyMs?: number; error?: string }> {
  return new Promise((resolve) => {
    const start = performance.now();
    let settled = false;
    let client: ReturnType<typeof mqtt.connect> | null = null;

    const finish = (result: { ok: boolean; latencyMs?: number; error?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        client?.end(true);
      } catch {
        // ignore cleanup error
      }
      resolve(result);
    };

    const timer = setTimeout(() => {
      finish({ ok: false, error: `Connection timed out after ${timeoutMs / 1000}s` });
    }, timeoutMs);

    try {
      const clientId = `${DEFAULT_MQTT_CONFIG.clientIdPrefix}ping_${Math.random().toString(16).slice(2, 8)}`;
      client = mqtt.connect(brokerUrl, {
        clientId,
        clean: true,
        connectTimeout: timeoutMs,
        reconnectPeriod: 0,
      });

      client.on('connect', () => {
        const latencyMs = Math.round(performance.now() - start);
        finish({ ok: true, latencyMs });
      });

      client.on('error', (err) => {
        finish({ ok: false, error: err?.message || 'Broker connection error' });
      });
    } catch (err: any) {
      finish({ ok: false, error: err?.message || 'Invalid WebSocket broker URL' });
    }
  });
}

/**
 * Publishes NTRIP Caster settings to the ESP32 + LC29H handheld over MQTT
 * so field devices can update mountpoint/credentials remotely.
 */
export function publishNtripConfigToRover(
  brokerUrl: string,
  ntrip: NtripConfig,
  timeoutMs = 6000
): Promise<{ ok: boolean; error?: string }> {
  return new Promise((resolve) => {
    let settled = false;
    let client: ReturnType<typeof mqtt.connect> | null = null;

    const finish = (res: { ok: boolean; error?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        client?.end(true);
      } catch {
        // ignore
      }
      resolve(res);
    };

    const timer = setTimeout(() => {
      finish({ ok: false, error: 'MQTT publish timed out' });
    }, timeoutMs);

    try {
      client = mqtt.connect(brokerUrl, {
        clientId: `${DEFAULT_MQTT_CONFIG.clientIdPrefix}ntrip_${Math.random().toString(16).slice(2, 8)}`,
        clean: true,
        connectTimeout: timeoutMs,
        reconnectPeriod: 0,
      });

      client.on('connect', () => {
        const payload = JSON.stringify({
          type: 'NTRIP_CONFIG',
          enabled: ntrip.enabled,
          host: ntrip.casterHost,
          port: ntrip.casterPort,
          mountpoint: ntrip.mountpoint,
          username: ntrip.username,
          password: ntrip.password,
          useTls: ntrip.useTls,
          ggaIntervalSec: ntrip.ggaIntervalSec,
          timestamp: Date.now(),
        });

        client?.publish(ntrip.commandTopic, payload, { qos: 1, retain: false }, (err) => {
          if (err) {
            finish({ ok: false, error: err.message });
          } else {
            finish({ ok: true });
          }
        });
      });

      client.on('error', (err) => {
        finish({ ok: false, error: err?.message || 'MQTT error' });
      });
    } catch (err: any) {
      finish({ ok: false, error: err?.message || 'Failed to connect' });
    }
  });
}
