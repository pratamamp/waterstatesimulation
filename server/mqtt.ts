import mqtt, { type IClientOptions, type MqttClient } from "mqtt";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { sensorRecords, type Simulation } from "./engine";

type RecordValue = ReturnType<typeof sensorRecords>[number];
export type MqttHealth = {
  enabled: boolean;
  connected: boolean;
  state: string;
  transport: MqttTransportProtocol | "invalid";
  host: string;
  port: number;
  path: string | null;
  topicRoot: string;
  sent: number;
  failed: number;
  lastError: string | null;
  lastPublishedAt: string | null;
};

export type MqttTransportProtocol = "mqtts" | "ws" | "wss";

export function parseMqttTransportConfig(env: NodeJS.ProcessEnv) {
  const transport = (env.MQTT_TRANSPORT || "mqtts").trim().toLowerCase();
  if (transport !== "mqtts" && transport !== "ws" && transport !== "wss")
    throw new Error("MQTT_TRANSPORT harus salah satu dari mqtts, ws, atau wss.");

  const path = env.MQTT_WS_PATH || "/mqtt";
  if (
    transport !== "mqtts" &&
    (!path.startsWith("/") || /[\u0000-\u0020\u007f?#\\]/.test(path))
  ) {
    throw new Error("MQTT_WS_PATH harus berupa path absolut tanpa spasi, query, fragment, atau karakter kontrol.");
  }

  return { transport: transport as MqttTransportProtocol, path };
}

export function buildMqttConnectionOptions(
  config: {
    transport: MqttTransportProtocol;
    host: string;
    port: number;
    path: string | null;
  },
  env: NodeJS.ProcessEnv,
  ca?: Buffer,
  clientId = `water-state-${randomUUID().slice(0, 12)}`,
): IClientOptions {
  return {
    protocol: config.transport,
    host: config.host,
    port: config.port,
    ...(config.path ? { path: config.path } : {}),
    username: env.MQTT_USER || undefined,
    password: env.MQTT_PASSWORD || undefined,
    ca,
    rejectUnauthorized: true,
    clientId,
    reconnectPeriod: 5000,
    reconnectOnConnackError: true,
    connectTimeout: 10000,
    queueQoSZero: false,
  };
}

export function mqttConnectionErrorMessage(code: string): string {
  const messages: Record<string, string> = {
    ENOTFOUND:
      "Domain broker tidak ditemukan (ENOTFOUND). Periksa DNS dan nama domain.",
    EAI_AGAIN: "DNS tidak merespons (EAI_AGAIN). Periksa koneksi dan DNS.",
    ETIMEDOUT:
      "Koneksi broker timeout (ETIMEDOUT). Periksa port dan firewall.",
    ECONNREFUSED:
      "Koneksi broker ditolak (ECONNREFUSED). Periksa listener dan port.",
    CERT_HAS_EXPIRED:
      "Sertifikat TLS broker kedaluwarsa (CERT_HAS_EXPIRED).",
    DEPTH_ZERO_SELF_SIGNED_CERT:
      "Sertifikat broker self-signed belum dipercaya. Tambahkan CA broker ke MQTT_CA_FILE; verifikasi TLS tetap aktif.",
    UNABLE_TO_VERIFY_LEAF_SIGNATURE:
      "Sertifikat TLS broker tidak tepercaya (UNABLE_TO_VERIFY_LEAF_SIGNATURE).",
    SELF_SIGNED_CERT_IN_CHAIN:
      "Sertifikat TLS memerlukan CA tepercaya (SELF_SIGNED_CERT_IN_CHAIN).",
  };
  return (
    messages[code] ||
    (code && /^[A-Z0-9_]+$/.test(code)
      ? `Koneksi MQTT gagal (${code}). Periksa broker dan transport.`
      : "Koneksi MQTT gagal atau timeout. Periksa broker, transport, path, dan kredensial.")
  );
}

export class MqttTransport {
  private client: MqttClient | null = null;
  private last = new Map<number, number>();
  private inFlight = new Map<number, number>();
  private generation = 0;
  private health: MqttHealth;
  constructor(private sim: Simulation) {
    const enabled = process.env.MQTT_ENABLED === "true";
    const host = process.env.MQTT_HOST || "";
    const port = Number(process.env.MQTT_PORT || 8883);
    const topicRoot = process.env.MQTT_TOPIC_ROOT || "/wateresriid";
    let transport: MqttTransportProtocol = "mqtts";
    let path: string | null = null;
    let configError: string | null = null;
    try {
      const config = parseMqttTransportConfig(process.env);
      transport = config.transport;
      path = transport === "mqtts" ? null : config.path;
    } catch (error) {
      configError = (error as Error).message;
    }
    this.health = {
      enabled,
      connected: false,
      state: configError ? "error" : enabled ? "connecting" : "disabled",
      transport: configError ? "invalid" : transport,
      host,
      port,
      path,
      topicRoot,
      sent: 0,
      failed: 0,
      lastError: null,
      lastPublishedAt: null,
    };
    if (configError) {
      this.health.lastError = configError;
      return;
    }
    if (!enabled) return;
    if (
      /[\s/?#@%]/.test(host) ||
      !(isIP(host) || /^[A-Za-z0-9.-]+$/.test(host))
    ) {
      this.health.state = "error";
      this.health.lastError =
        "MQTT_HOST harus berupa hostname atau IP saja, tanpa skema, kredensial, port, atau path.";
      return;
    }
    if (
      !host ||
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535 ||
      !topicRoot ||
      /[+#\0]/.test(topicRoot)
    ) {
      this.health.state = "error";
      this.health.lastError = "Konfigurasi MQTT tidak valid.";
      return;
    }
    if (transport !== "mqtts" && (isIP(host) === 6 || !/^[A-Za-z0-9.-]+$/.test(host))) {
      this.health.state = "error";
      this.health.lastError =
        "MQTT_HOST untuk WebSocket harus berupa hostname tanpa skema, port, path, atau karakter khusus.";
      return;
    }
    let ca: Buffer | undefined;
    try {
      if (transport !== "ws" && process.env.MQTT_CA_FILE)
        ca = readFileSync(process.env.MQTT_CA_FILE);
    } catch {
      this.health.state = "error";
      this.health.lastError = "File CA MQTT tidak dapat dibaca.";
      return;
    }
    this.client = mqtt.connect(
      buildMqttConnectionOptions({ transport, host, port, path }, process.env, ca),
    );
    this.client.on("connect", () => {
      this.generation++;
      this.last.clear();
      this.inFlight.clear();
      this.health.connected = true;
      this.health.state = "connected";
      this.health.lastError = null;
      this.publishChanged();
    });
    this.client.on("reconnect", () => {
      this.health.state = "connecting";
    });
    this.client.on("close", () => {
      this.generation++;
      this.inFlight.clear();
      this.health.connected = false;
      if (this.health.state !== "error") this.health.state = "offline";
    });
    this.client.on("error", (error) => {
      this.health.connected = false;
      this.health.state = "error";
      // Report safe diagnostic code only; broker errors may contain sensitive details.
      const code = String((error as NodeJS.ErrnoException).code || "");
      this.health.lastError = mqttConnectionErrorMessage(code);
    });
  }
  status(): MqttHealth {
    return { ...this.health };
  }
  publishChanged() {
    if (!this.client?.connected) return;
    for (const record of sensorRecords(this.sim)) this.publish(record);
  }
  private publish(record: RecordValue) {
    if (
      !this.client?.connected ||
      this.inFlight.has(record.id) ||
      this.last.get(record.id) === record.value
    )
      return;
    const generation = this.generation;
    this.inFlight.set(record.id, record.value);
    this.client.publish(
      this.health.topicRoot,
      JSON.stringify(record),
      { qos: 0, retain: false },
      (error) => {
        if (generation !== this.generation) return;
        this.inFlight.delete(record.id);
        if (error) {
          this.last.delete(record.id);
          this.health.failed++;
          this.health.lastError = "Publish MQTT gagal.";
        } else {
          this.last.set(record.id, record.value);
          this.health.sent++;
          this.health.lastPublishedAt = new Date().toISOString();
        }
      },
    );
  }
  close() {
    this.client?.end(true);
  }
}
