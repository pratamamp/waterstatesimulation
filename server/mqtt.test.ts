import { test } from "node:test";
import assert from "node:assert/strict";
import { Simulation } from "./engine";
import {
  buildMqttConnectionOptions,
  MqttTransport,
  mqttConnectionErrorMessage,
  parseMqttTransportConfig,
} from "./mqtt";

test("default transport tetap mqtts untuk konfigurasi lama", () => {
  assert.deepEqual(parseMqttTransportConfig({}), {
    transport: "mqtts",
    path: "/mqtt",
  });
  const options = buildMqttConnectionOptions(
    { transport: "mqtts", host: "broker.example", port: 8883, path: null },
    {},
    undefined,
    "test-client",
  );
  assert.equal(options.protocol, "mqtts");
  assert.equal(options.host, "broker.example");
  assert.equal(options.port, 8883);
  assert.equal(options.path, undefined);
  assert.equal(options.rejectUnauthorized, true);
});

test("memilih ws dan wss beserta path broker", () => {
  for (const transport of ["ws", "wss"] as const) {
    const config = parseMqttTransportConfig({
      MQTT_TRANSPORT: transport,
      MQTT_WS_PATH: "/mqtt-listener",
    });
    const options = buildMqttConnectionOptions(
      {
        ...config,
        host: "broker.example",
        port: transport === "ws" ? 8083 : 8084,
      },
      { MQTT_USER: "sensor", MQTT_PASSWORD: "secret" },
      Buffer.from("test-ca"),
      "test-client",
    );
    assert.equal(options.protocol, transport);
    assert.equal(options.path, "/mqtt-listener");
    assert.equal(options.username, "sensor");
    assert.equal(options.password, "secret");
    assert.equal(options.rejectUnauthorized, true);
    assert.deepEqual(options.ca, Buffer.from("test-ca"));
  }
});

test("transport dan path WebSocket invalid ditolak", () => {
  assert.throws(
    () => parseMqttTransportConfig({ MQTT_TRANSPORT: "mqtt" }),
    /MQTT_TRANSPORT/,
  );
  assert.throws(
    () =>
      parseMqttTransportConfig({
        MQTT_TRANSPORT: "wss",
        MQTT_WS_PATH: "mqtt",
      }),
    /MQTT_WS_PATH/,
  );
  assert.throws(
    () =>
      parseMqttTransportConfig({
        MQTT_TRANSPORT: "ws",
        MQTT_WS_PATH: "/mqtt\n/evil",
      }),
    /MQTT_WS_PATH/,
  );
  assert.throws(
    () =>
      parseMqttTransportConfig({
        MQTT_TRANSPORT: "wss",
        MQTT_WS_PATH: "/mqtt?token=secret",
      }),
    /MQTT_WS_PATH/,
  );
});

test("host WebSocket invalid tidak diterima sebagai hostname", () => {
  const previousEnabled = process.env.MQTT_ENABLED;
  const previousTransport = process.env.MQTT_TRANSPORT;
  const previousHost = process.env.MQTT_HOST;
  process.env.MQTT_ENABLED = "true";
  process.env.MQTT_TRANSPORT = "wss";
  process.env.MQTT_HOST = "broker.example:443/mqtt";
  try {
    const status = new MqttTransport(new Simulation()).status();
    assert.equal(status.state, "error");
    assert.match(status.lastError || "", /MQTT_HOST/);
  } finally {
    if (previousEnabled === undefined) delete process.env.MQTT_ENABLED;
    else process.env.MQTT_ENABLED = previousEnabled;
    if (previousTransport === undefined) delete process.env.MQTT_TRANSPORT;
    else process.env.MQTT_TRANSPORT = previousTransport;
    if (previousHost === undefined) delete process.env.MQTT_HOST;
    else process.env.MQTT_HOST = previousHost;
  }
});

test("sensor dikirim ke satu topic tanpa retain, hanya saat berubah", () => {
  const previousEnabled = process.env.MQTT_ENABLED;
  const previousTopic = process.env.MQTT_TOPIC_ROOT;
  const previousTransport = process.env.MQTT_TRANSPORT;
  process.env.MQTT_ENABLED = "false";
  process.env.MQTT_TOPIC_ROOT = "/wateresriid";
  delete process.env.MQTT_TRANSPORT;
  try {
    const transport = new MqttTransport(new Simulation(() => 0.5));
    assert.equal(transport.status().transport, "mqtts");
    const messages: {
      topic: string;
      payload: string;
      options: { qos: number; retain: boolean };
    }[] = [];
    const client = {
      connected: true,
      publish(
        topic: string,
        payload: string,
        options: { qos: number; retain: boolean },
        callback: (error?: Error) => void,
      ) {
        messages.push({ topic, payload, options });
        callback();
      },
    };
    (transport as unknown as { client: typeof client }).client = client;
    transport.publishChanged();
    transport.publishChanged();
    assert.equal(messages.length, 10);
    assert.deepEqual(
      messages.map((message) => JSON.parse(message.payload).id),
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    );
    for (const message of messages) {
      assert.equal(message.topic, "/wateresriid");
      assert.deepEqual(message.options, { qos: 0, retain: false });
    }
  } finally {
    if (previousEnabled === undefined) delete process.env.MQTT_ENABLED;
    else process.env.MQTT_ENABLED = previousEnabled;
    if (previousTopic === undefined) delete process.env.MQTT_TOPIC_ROOT;
    else process.env.MQTT_TOPIC_ROOT = previousTopic;
    if (previousTransport === undefined) delete process.env.MQTT_TRANSPORT;
    else process.env.MQTT_TRANSPORT = previousTransport;
  }
});

test("konfigurasi MQTT invalid menandai status error tanpa membuka secret", () => {
  const previousEnabled = process.env.MQTT_ENABLED;
  const previousTransport = process.env.MQTT_TRANSPORT;
  const previousPassword = process.env.MQTT_PASSWORD;
  process.env.MQTT_ENABLED = "true";
  process.env.MQTT_TRANSPORT = "mqtt";
  process.env.MQTT_PASSWORD = "must-not-leak";
  try {
    const status = new MqttTransport(new Simulation()).status();
    assert.equal(status.state, "error");
    assert.match(status.lastError || "", /MQTT_TRANSPORT/);
    assert.doesNotMatch(JSON.stringify(status), /must-not-leak/);
  } finally {
    if (previousEnabled === undefined) delete process.env.MQTT_ENABLED;
    else process.env.MQTT_ENABLED = previousEnabled;
    if (previousTransport === undefined) delete process.env.MQTT_TRANSPORT;
    else process.env.MQTT_TRANSPORT = previousTransport;
    if (previousPassword === undefined) delete process.env.MQTT_PASSWORD;
    else process.env.MQTT_PASSWORD = previousPassword;
  }
});

test("self-signed TLS error memberi instruksi CA aman", () => {
  const message = mqttConnectionErrorMessage("DEPTH_ZERO_SELF_SIGNED_CERT");
  assert.match(message, /MQTT_CA_FILE/);
  assert.match(message, /verifikasi TLS tetap aktif/);
  assert.doesNotMatch(message, /rejectUnauthorized=false/);
});
