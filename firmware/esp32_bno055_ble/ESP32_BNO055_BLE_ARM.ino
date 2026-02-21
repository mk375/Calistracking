// ESP32 BNO055 BLE Band Firmware
//
// Zweck:
// - Liest BNO055 (Quaternion, Linear Accel, Gyro, Calibration)
// - Sendet Samples per BLE Notify als (Base64-encodierte) CSV-Payload
//
// Hinweis:
// - DEVICE_NAME auf "ESP32_ARM" bzw. "ESP32_FOOT" setzen.
// - Diese Datei liegt bewusst unter firmware/, damit sie den React-Native App-Build nicht beeinflusst.
//

#include <Wire.h>
#include <Adafruit_Sensor.h>
#include <Adafruit_BNO055.h>

#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>

#include "mbedtls/base64.h"

Adafruit_BNO055 bno = Adafruit_BNO055(55);

// ARM-Band
#define DEVICE_NAME   "ESP32_ARM"

// Optionales Kalibrier-Gate: solange sys/gyro unter der Schwelle sind,
// werden keine Samples gesendet (BLE Verbindung bleibt trotzdem bestehen).
#define CAL_GATE_ENABLED 1
#define MIN_SYS_CAL  2
#define MIN_GYRO_CAL 2

#define SERVICE_UUID  "11111111-2222-3333-4444-555555555555"
#define CHAR_UUID     "66666666-7777-8888-9999-aaaaaaaaaaaa"

static BLECharacteristic *pCharacteristic = nullptr;
static volatile bool deviceConnected = false;

// Start konservativ für 2 Devices: 50 Hz = 20ms
// Wenn stabil: auf 10ms (100Hz) hochdrehen.
static const uint32_t sampleIntervalMs = 20;

static uint32_t lastSampleTime = 0;
static uint32_t lastCalTime = 0;
static uint8_t sysCal = 0, gyroCal = 0, accelCal = 0, magCal = 0;
static uint32_t lastCalGatePrint = 0;

// Statische Buffer (keine Heap-Fragmente)
static char csv[170];
static unsigned char b64[240];

class MyServerCallbacks : public BLEServerCallbacks {
  void onConnect(BLEServer* pServer) override {
    deviceConnected = true;
  }

  void onDisconnect(BLEServer* pServer) override {
    deviceConnected = false;
    delay(50);
    BLEDevice::startAdvertising();
  }
};

static size_t encodeBase64(const char *in, size_t inLen, unsigned char *out, size_t outCap) {
  size_t outLen = 0;
  int rc = mbedtls_base64_encode(out, outCap, &outLen,
                                reinterpret_cast<const unsigned char*>(in),
                                inLen);
  if (rc != 0) return 0;
  if (outLen < outCap) out[outLen] = '\0';
  return outLen;
}

void setup() {
  Serial.begin(115200);
  delay(200);

  Wire.begin();
  Wire.setClock(400000);

  if (!bno.begin()) {
    Serial.println("BNO055 nicht gefunden!");
    while (1) delay(10);
  }
  delay(500);
  bno.setExtCrystalUse(true);
  // optional: bno.setMode(Adafruit_BNO055::OPERATION_MODE_NDOF);

  // iOS: MTU-Max ist typischerweise 185
  BLEDevice::setMTU(185);
  BLEDevice::init(DEVICE_NAME);

  BLEServer *pServer = BLEDevice::createServer();
  pServer->setCallbacks(new MyServerCallbacks());

  BLEService *pService = pServer->createService(SERVICE_UUID);

  pCharacteristic = pService->createCharacteristic(
    CHAR_UUID,
    BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY
  );

  BLE2902 *cccd = new BLE2902();
  cccd->setNotifications(true);
  pCharacteristic->addDescriptor(cccd);

  pService->start();

  BLEAdvertising *pAdvertising = BLEDevice::getAdvertising();
  pAdvertising->addServiceUUID(SERVICE_UUID);
  pAdvertising->setScanResponse(true);

  // iOS-Kompatibilität (Connection Parameters Hint)
  pAdvertising->setMinPreferred(0x06);
  pAdvertising->setMinPreferred(0x12);

  BLEDevice::startAdvertising();

  Serial.println("Band bereit, advertising...");
}

void loop() {
  if (!deviceConnected) {
    delay(20);
    return;
  }

  const uint32_t now = millis();
  if (now - lastSampleTime < sampleIntervalMs) {
    delay(1);
    return;
  }
  lastSampleTime = now;

  imu::Quaternion q = bno.getQuat();

  sensors_event_t linA;
  bno.getEvent(&linA, Adafruit_BNO055::VECTOR_LINEARACCEL);

  sensors_event_t gyro;
  bno.getEvent(&gyro, Adafruit_BNO055::VECTOR_GYROSCOPE);

  if (now - lastCalTime >= 500) {
    lastCalTime = now;
    bno.getCalibration(&sysCal, &gyroCal, &accelCal, &magCal);
  }

#if CAL_GATE_ENABLED
  if (sysCal < MIN_SYS_CAL || gyroCal < MIN_GYRO_CAL) {
    if (now - lastCalGatePrint >= 1000) {
      lastCalGatePrint = now;
      Serial.print("waiting calibration sys/gyro=");
      Serial.print(sysCal);
      Serial.print("/");
      Serial.print(gyroCal);
      Serial.print(" (acc/mag=");
      Serial.print(accelCal);
      Serial.print("/");
      Serial.print(magCal);
      Serial.println(")");
    }
    delay(5);
    return;
  }
#endif

  // Kürzeres CSV (%.3f) -> Base64 passt zuverlässig in iOS MTU
  // Format: millis,qw,qx,qy,qz,ax,ay,az,gx,gy,gz,sysCal,gyroCal,accelCal,magCal
  const int n = snprintf(csv, sizeof(csv),
    "%lu,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%u,%u,%u,%u",
    (unsigned long)now,
    (double)q.w(), (double)q.x(), (double)q.y(), (double)q.z(),
    (double)linA.acceleration.x, (double)linA.acceleration.y, (double)linA.acceleration.z,
    (double)gyro.gyro.x, (double)gyro.gyro.y, (double)gyro.gyro.z,
    sysCal, gyroCal, accelCal, magCal
  );

  if (n <= 0 || (size_t)n >= sizeof(csv)) {
    // zu lang oder Fehler -> skip
    return;
  }

  const size_t b64Len = encodeBase64(csv, (size_t)n, b64, sizeof(b64));
  if (b64Len == 0) return;

  pCharacteristic->setValue(b64, b64Len);
  pCharacteristic->notify();

  // Debug: selten loggen, damit Serial nicht bremst
  static uint32_t lastPrint = 0;
  if (now - lastPrint > 1000) {
    lastPrint = now;
    Serial.print("sent b64Len=");
    Serial.print(b64Len);
    Serial.print(" csvLen=");
    Serial.println(n);
  }

  delay(1);
}
