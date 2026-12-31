#include <WiFi.h>
#include <Wire.h>
#include <TinyGPSPlus.h>
#include <U8g2lib.h>
#include <PubSubClient.h>

// ------------ WIFI ------------

const char* WIFI_SSID = "PROJECT";
const char* WIFI_PASSWORD = "ansh2345";

// ------------ MQTT ------------

const char* MQTT_SERVER = "broker.hivemq.com";
const int MQTT_PORT = 1883;

const char* MQTT_TOPIC =
  "geoverify/demo/group1/location";

// ------------ GPS ------------

TinyGPSPlus gps;

#define GPS_RX 16
#define GPS_TX 17
#define GPS_BAUD 115200

// ------------ OLED ------------

// SSD1306 128x64 I2C OLED
U8G2_SSD1306_128X64_NONAME_F_HW_I2C
display(U8G2_R0, U8X8_PIN_NONE);

// ------------ NETWORK ------------

WiFiClient espClient;
PubSubClient mqttClient(espClient);

// ------------ TIMERS ------------

unsigned long lastPublish = 0;
unsigned long lastDisplay = 0;
unsigned long lastWiFiAttempt = 0;
unsigned long lastMQTTAttempt = 0;

// ------------ SETUP ------------

void setup() {

  Serial.begin(115200);

  // GPS UART2
  Serial2.begin(
    GPS_BAUD,
    SERIAL_8N1,
    GPS_RX,
    GPS_TX
  );

  // OLED I2C
  Wire.begin(21, 22);
  display.begin();

  display.clearBuffer();
  display.setFont(u8g2_font_6x12_tf);
  display.drawStr(0, 15, "GEOVERIFY");
  display.drawStr(0, 32, "Initializing...");
  display.sendBuffer();

  // MQTT
  mqttClient.setServer(
    MQTT_SERVER,
    MQTT_PORT
  );

  mqttClient.setBufferSize(512);

  // WiFi
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  Serial.println("GeoVerify starting...");
}

// ------------ WIFI CONNECTION ------------

void connectWiFi() {

  if (WiFi.status() == WL_CONNECTED) {
    return;
  }

  if (millis() - lastWiFiAttempt < 10000) {
    return;
  }

  lastWiFiAttempt = millis();

  Serial.println("Connecting WiFi...");

  WiFi.disconnect();
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
}

// ------------ MQTT CONNECTION ------------

void connectMQTT() {

  if (WiFi.status() != WL_CONNECTED) {
    return;
  }

  if (mqttClient.connected()) {
    return;
  }

  if (millis() - lastMQTTAttempt < 5000) {
    return;
  }

  lastMQTTAttempt = millis();

  String clientId = "GeoVerify-ESP32-";
  clientId += String((uint32_t)ESP.getEfuseMac(), HEX);

  Serial.println("Connecting to HiveMQ...");

  if (mqttClient.connect(clientId.c_str())) {
    Serial.println("MQTT connected!");
  } else {
    Serial.print("MQTT failed: ");
    Serial.println(mqttClient.state());
  }
}

// ------------ GPS READING ------------

void readGPS() {

  while (Serial2.available()) {
    gps.encode(Serial2.read());
  }
}

// ------------ OLED DISPLAY ------------

void updateOLED() {

  if (millis() - lastDisplay < 500) {
    return;
  }

  lastDisplay = millis();

  bool fix = gps.location.isValid() &&
             gps.location.age() < 3000;

  display.clearBuffer();

  display.setFont(u8g2_font_6x12_tf);

  display.drawStr(0, 10, "GEOVERIFY GPS");

  display.drawHLine(0, 13, 128);

  display.setCursor(0, 26);
  display.print("Fix: ");
  display.print(fix ? "VALID" : "NO FIX");

  display.setCursor(0, 38);
  display.print("Lat: ");

  if (gps.location.isValid()) {
    display.print(gps.location.lat(), 6);
  } else {
    display.print("Waiting...");
  }

  display.setCursor(0, 50);
  display.print("Lon: ");

  if (gps.location.isValid()) {
    display.print(gps.location.lng(), 6);
  } else {
    display.print("Waiting...");
  }

  display.setCursor(0, 62);
  display.print("Sats: ");

  if (gps.satellites.isValid()) {
    display.print(gps.satellites.value());
  } else {
    display.print("--");
  }

  display.sendBuffer();
}

// ------------ MQTT PUBLISH ------------

void publishGPS() {

  if (!mqttClient.connected()) {
    return;
  }

  if (millis() - lastPublish < 1000) {
    return;
  }

  lastPublish = millis();

  bool fix = gps.location.isValid() &&
             gps.location.age() < 3000;

  // Do not publish (0.0, 0.0) before GNSS acquires a valid satellite fix
  if (!fix) {
    Serial.println("Waiting for valid GPS fix before publishing...");
    return;
  }

  double latitude = gps.location.lat();
  double longitude = gps.location.lng();

  double altitude = gps.altitude.isValid()
                    ? gps.altitude.meters() : 0.0;

  int satellites = gps.satellites.isValid()
                   ? gps.satellites.value() : 0;

  double hdop = gps.hdop.isValid()
                ? gps.hdop.hdop() : 1.5;

  double accuracy = hdop * 2.5; // Estimated meters in standalone mode

  double speed = gps.speed.isValid()
                 ? gps.speed.mps() : 0.0;

  double heading = gps.course.isValid()
                   ? gps.course.deg() : 0.0;

  char payload[320];

  snprintf(
    payload,
    sizeof(payload),
    "{\"lat\":%.7f,"
    "\"lng\":%.7f,"
    "\"accuracy\":%.2f,"
    "\"altitude\":%.2f,"
    "\"speed\":%.2f,"
    "\"heading\":%.1f,"
    "\"satellites\":%d,"
    "\"hdop\":%.2f,"
    "\"fixType\":\"SINGLE\","
    "\"deviceId\":\"ESP32-LC29H-01\"}",
    latitude,
    longitude,
    accuracy,
    altitude,
    speed,
    heading,
    satellites,
    hdop
  );

  if (mqttClient.publish(MQTT_TOPIC, payload)) {

    Serial.println("GPS data published:");
    Serial.println(payload);

  } else {

    Serial.println("MQTT publish failed!");
  }
}

// ------------ MAIN LOOP ------------

void loop() {

  readGPS();

  connectWiFi();

  connectMQTT();

  mqttClient.loop();

  updateOLED();

  publishGPS();
}