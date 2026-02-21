// Trackstar / Calistracking - XIAO ESP32S3 Firmware (BNO055 + BLE)
//
// MVP goals:
// - BLE peripheral (phone connects)
// - Optional CMD characteristic: START/STOP workout
// - Notify characteristic: send PRED messages (exercise label + confidence)
// - Keep the existing UUID scheme used by the data-collector app, so tooling stays consistent.
//
// Notes:
// - On-device ML is enabled by generating `trackstar_tiny_model.h` via the Python exporter
//   (see firmware/trackstar_xiao_esp32s3/model/train_tiny_single_imu.py).
// - To allow end-to-end testing without any exported model, the sketch falls back to
//   TRACKSTAR_DEMO_MODEL.

#include <Wire.h>
#include <Adafruit_Sensor.h>
#include <Adafruit_BNO055.h>

#include <math.h>

#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>

#include "mbedtls/base64.h"

// -----------------------------
// Device / BLE settings
// -----------------------------
#define DEVICE_NAME "TRACKSTAR_XIAO"

// Keep the same service UUID used by existing firmware
#define SERVICE_UUID "11111111-2222-3333-4444-555555555555"

// Notify (data) characteristic
#define CHAR_NOTIFY_UUID "66666666-7777-8888-9999-aaaaaaaaaaaa"

// Command characteristic (write)
#define CHAR_CMD_UUID "77777777-7777-8888-9999-aaaaaaaaaaaa"

// -----------------------------
// Sampling
// -----------------------------
static const uint32_t sampleIntervalMs = 20; // 50Hz

// -----------------------------
// Optional: Tiny on-device model
// -----------------------------
// Generate the header via:
//   Calistracking/firmware/trackstar_xiao_esp32s3/model/train_tiny_single_imu.py
// It will write: Calistracking/firmware/trackstar_xiao_esp32s3/trackstar_tiny_model.h
#if defined(__has_include)
  #if __has_include("trackstar_tiny_model.h")
    #include "trackstar_tiny_model.h"
    #define TRACKSTAR_HAS_TINY_MODEL 1
  #else
    #define TRACKSTAR_HAS_TINY_MODEL 0
  #endif
#else
  #define TRACKSTAR_HAS_TINY_MODEL 0
#endif

// -----------------------------
// Demo model switch
// -----------------------------
// If set to 1, the firmware emits fake labels that alternate pushup_down/pushup_up
// so the app can show reps/historie end-to-end.
// Default behavior:
// - If a tiny model header exists: demo OFF (use real model)
// - Otherwise: demo ON
#ifndef TRACKSTAR_DEMO_MODEL
  #if TRACKSTAR_HAS_TINY_MODEL
    #define TRACKSTAR_DEMO_MODEL 0
  #else
    #define TRACKSTAR_DEMO_MODEL 1
  #endif
#endif

// Window size used for feature extraction. Should match what you trained with.
#ifndef TRACKSTAR_MODEL_WINDOW_SIZE
#if TRACKSTAR_HAS_TINY_MODEL && defined(TRACKSTAR_TINY_WINDOW_SIZE)
#define TRACKSTAR_MODEL_WINDOW_SIZE TRACKSTAR_TINY_WINDOW_SIZE
#else
#define TRACKSTAR_MODEL_WINDOW_SIZE 100
#endif
#endif

Adafruit_BNO055 bno = Adafruit_BNO055(55);

static BLECharacteristic* notifyChar = nullptr;
static BLECharacteristic* cmdChar = nullptr;
static volatile bool deviceConnected = false;
static volatile bool workoutRunning = false;

static uint32_t lastSampleTime = 0;
static uint32_t lastPredTime = 0;
static uint32_t predIntervalMs = 200; // 5 Hz predictions

static char csv[220];
static unsigned char b64[320];

static uint8_t sysCal = 0, gyroCal = 0, accelCal = 0, magCal = 0;
static uint32_t lastCalTime = 0;

// -----------------------------
// Sample ring buffer (10 channels)
// Order matches app + training: ax,ay,az,gx,gy,gz,qw,qx,qy,qz
// -----------------------------
static float sampleBuf[TRACKSTAR_MODEL_WINDOW_SIZE][10];
static uint16_t sampleWriteIdx = 0;
static uint16_t sampleCount = 0;

static inline void pushSample10(const float* x10) {
  for (int i = 0; i < 10; i++) {
    sampleBuf[sampleWriteIdx][i] = x10[i];
  }
  sampleWriteIdx = (sampleWriteIdx + 1) % TRACKSTAR_MODEL_WINDOW_SIZE;
  if (sampleCount < TRACKSTAR_MODEL_WINDOW_SIZE) sampleCount++;
}

static inline uint16_t bufIndexOldest() {
  if (sampleCount < TRACKSTAR_MODEL_WINDOW_SIZE) return 0;
  return sampleWriteIdx; // when full, writeIdx points to oldest
}

static size_t encodeBase64(const char* in, size_t inLen, unsigned char* out, size_t outCap) {
  size_t outLen = 0;
  int rc = mbedtls_base64_encode(out, outCap, &outLen,
                                reinterpret_cast<const unsigned char*>(in),
                                inLen);
  if (rc != 0) return 0;
  if (outLen < outCap) out[outLen] = '\0';
  return outLen;
}

class MyServerCallbacks : public BLEServerCallbacks {
  void onConnect(BLEServer* pServer) override {
    deviceConnected = true;
  }

  void onDisconnect(BLEServer* pServer) override {
    deviceConnected = false;
    workoutRunning = false;
    delay(50);
    BLEDevice::startAdvertising();
  }
};

static void sendNotifyCsvBase64(const char* csvLine) {
  const size_t len = strlen(csvLine);
  if (len == 0) return;
  const size_t outLen = encodeBase64(csvLine, len, b64, sizeof(b64));
  if (outLen == 0) return;

  notifyChar->setValue(b64, outLen);
  notifyChar->notify();
}

// Hook point: replace with real on-device inference.
// Return label + confidence (0..1).
static void predictExercise(char* outLabel, size_t outLabelCap, float* outConf) {
  // 1) Demo model (always available)
#if TRACKSTAR_DEMO_MODEL
  static bool down = true;
  down = !down;
  snprintf(outLabel, outLabelCap, "%s", down ? "pushup_down" : "pushup_up");
  *outConf = 0.90f;
  return;
#endif

  // 2) Tiny on-device model (if header present)
#if TRACKSTAR_HAS_TINY_MODEL
  if (sampleCount < TRACKSTAR_MODEL_WINDOW_SIZE) {
    snprintf(outLabel, outLabelCap, "%s", "warming_up");
    *outConf = 0.0f;
    return;
  }

  // Compute 20 features: mean + std for each of 10 channels.
  float mean10[10];
  float var10[10];
  for (int j = 0; j < 10; j++) {
    mean10[j] = 0.0f;
    var10[j] = 0.0f;
  }

  const uint16_t start = bufIndexOldest();
  for (uint16_t i = 0; i < TRACKSTAR_MODEL_WINDOW_SIZE; i++) {
    const uint16_t idx = (start + i) % TRACKSTAR_MODEL_WINDOW_SIZE;
    for (int j = 0; j < 10; j++) {
      mean10[j] += sampleBuf[idx][j];
    }
  }
  const float invN = 1.0f / (float)TRACKSTAR_MODEL_WINDOW_SIZE;
  for (int j = 0; j < 10; j++) {
    mean10[j] *= invN;
  }
  for (uint16_t i = 0; i < TRACKSTAR_MODEL_WINDOW_SIZE; i++) {
    const uint16_t idx = (start + i) % TRACKSTAR_MODEL_WINDOW_SIZE;
    for (int j = 0; j < 10; j++) {
      const float d = sampleBuf[idx][j] - mean10[j];
      var10[j] += d * d;
    }
  }
  for (int j = 0; j < 10; j++) {
    var10[j] *= invN;
  }

  float feats20[20];
  for (int j = 0; j < 10; j++) feats20[j] = mean10[j];
  for (int j = 0; j < 10; j++) {
    float s = sqrtf(var10[j]);
    if (!isfinite(s) || s < 1e-6f) s = 1e-6f;
    feats20[10 + j] = s;
  }

  // Standardize with training scaler
  float z[TRACKSTAR_TINY_NUM_FEATURES];
  for (int i = 0; i < TRACKSTAR_TINY_NUM_FEATURES; i++) {
    const float denom = (TRACKSTAR_TINY_FEAT_SCALE[i] != 0.0f) ? TRACKSTAR_TINY_FEAT_SCALE[i] : 1.0f;
    z[i] = (feats20[i] - TRACKSTAR_TINY_FEAT_MEAN[i]) / denom;
  }

  // logits = Wz + b
  float logits[TRACKSTAR_TINY_NUM_CLASSES];
  for (int c = 0; c < TRACKSTAR_TINY_NUM_CLASSES; c++) {
    float s = TRACKSTAR_TINY_B[c];
    const int base = c * TRACKSTAR_TINY_NUM_FEATURES;
    for (int i = 0; i < TRACKSTAR_TINY_NUM_FEATURES; i++) {
      s += TRACKSTAR_TINY_W[base + i] * z[i];
    }
    logits[c] = s;
  }

  // softmax for confidence
  float maxLogit = logits[0];
  for (int c = 1; c < TRACKSTAR_TINY_NUM_CLASSES; c++) if (logits[c] > maxLogit) maxLogit = logits[c];
  float sum = 0.0f;
  for (int c = 0; c < TRACKSTAR_TINY_NUM_CLASSES; c++) {
    logits[c] = expf(logits[c] - maxLogit);
    sum += logits[c];
  }
  if (!(sum > 0.0f) || !isfinite(sum)) {
    snprintf(outLabel, outLabelCap, "%s", "unknown");
    *outConf = 0.0f;
    return;
  }

  int best = 0;
  float bestP = logits[0] / sum;
  for (int c = 1; c < TRACKSTAR_TINY_NUM_CLASSES; c++) {
    const float p = logits[c] / sum;
    if (p > bestP) {
      bestP = p;
      best = c;
    }
  }

  const char* name = TRACKSTAR_TINY_CLASS_NAMES[best];
  snprintf(outLabel, outLabelCap, "%s", name ? name : "unknown");
  *outConf = bestP;
  return;
#endif

  // 3) Fallback
  snprintf(outLabel, outLabelCap, "%s", "unknown");
  *outConf = 0.0f;
}

class CmdCallbacks : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic* characteristic) override {
    std::string value = characteristic->getValue();
    if (value.empty()) return;

    // accept simple ASCII commands
    // START / STOP
    if (value == "START" || value == "start") {
      workoutRunning = true;
      return;
    }
    if (value == "STOP" || value == "stop") {
      workoutRunning = false;
      return;
    }
  }
};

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

  BLEDevice::setMTU(185);
  BLEDevice::init(DEVICE_NAME);

  BLEServer* server = BLEDevice::createServer();
  server->setCallbacks(new MyServerCallbacks());

  BLEService* service = server->createService(SERVICE_UUID);

  notifyChar = service->createCharacteristic(
    CHAR_NOTIFY_UUID,
    BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY
  );
  BLE2902* cccd = new BLE2902();
  cccd->setNotifications(true);
  notifyChar->addDescriptor(cccd);

  cmdChar = service->createCharacteristic(
    CHAR_CMD_UUID,
    BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR
  );
  cmdChar->setCallbacks(new CmdCallbacks());

  service->start();

  BLEAdvertising* adv = BLEDevice::getAdvertising();
  adv->addServiceUUID(SERVICE_UUID);
  adv->setScanResponse(true);
  adv->setMinPreferred(0x06);
  adv->setMinPreferred(0x12);

  BLEDevice::startAdvertising();

  Serial.println("Trackstar XIAO bereit, advertising...");
}

void loop() {
  if (!deviceConnected) {
    delay(20);
    return;
  }

  const uint32_t now = millis();

  // Always sample IMU (kept for future on-device inference).
  if (now - lastSampleTime >= sampleIntervalMs) {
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

    // You can also notify raw IMU here if needed.
    // For the end-app MVP we focus on PRED messages.

    // Push into ring buffer for on-device inference.
    // Units:
    // - linear accel: m/s^2
    // - gyro: rad/s
    float x10[10];
    x10[0] = (float)linA.acceleration.x;
    x10[1] = (float)linA.acceleration.y;
    x10[2] = (float)linA.acceleration.z;
    x10[3] = (float)gyro.gyro.x;
    x10[4] = (float)gyro.gyro.y;
    x10[5] = (float)gyro.gyro.z;
    x10[6] = (float)q.w();
    x10[7] = (float)q.x();
    x10[8] = (float)q.y();
    x10[9] = (float)q.z();
    pushSample10(x10);
  }

  if (!workoutRunning) {
    delay(5);
    return;
  }

  // Emit predictions at a lower rate.
  if (now - lastPredTime >= predIntervalMs) {
    lastPredTime = now;

    char label[64];
    float conf = 0.0f;
    predictExercise(label, sizeof(label), &conf);

    // PRED format (CSV): PRED,millis,label,confidence
    const int n = snprintf(csv, sizeof(csv), "PRED,%lu,%s,%.3f", (unsigned long)now, label, (double)conf);
    if (n <= 0 || (size_t)n >= sizeof(csv)) return;

    sendNotifyCsvBase64(csv);
  }

  delay(1);
}
