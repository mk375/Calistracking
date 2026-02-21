# ESP32 IMU Logger (React Native)

## Calistracking (End-App)

Dieser Ordner (`Calistracking/`) ist die **End-App**: Workout starten → Übungen automatisch erkennen → Reps zählen → Workout-Historie lokal speichern.

Die Datensammel-App bleibt unverändert im Ordner [ESP32_IMU_App/](../ESP32_IMU_App/).

### BLE-Gerät (XIAO ESP32S3)

- **Advertised Name:** `TRACKSTAR_XIAO`
- **Service UUID:** `11111111-2222-3333-4444-555555555555`
- **Notify Characteristic (Predictions):** `66666666-7777-8888-9999-aaaaaaaaaaaa`
- **CMD Characteristic (Write START/STOP):** `77777777-7777-8888-9999-aaaaaaaaaaaa`

### Prediction-Payload (Notify)

Firmware sendet Base64-encodete CSV:

`PRED,millis,label,confidence`

Reps zählen via Transition:

`<exercise>_down` → `<exercise>_up` zählt 1 Rep.

### Firmware

- [firmware/trackstar_xiao_esp32s3/Trackstar_XIAO_BNO055_BLE.ino](firmware/trackstar_xiao_esp32s3/Trackstar_XIAO_BNO055_BLE.ino)

Hinweis: Für End-to-End Tests nutzt die Firmware automatisch `TRACKSTAR_DEMO_MODEL` (sendet abwechselnd `pushup_down`/`pushup_up`), **solange kein** `trackstar_tiny_model.h` vorhanden ist.

### On-Device KI (Tiny-Model) aktivieren

Für echtes On-Device Inference (ESP32) wird ein kleines, MCU-taugliches Modell als C-Header exportiert.

1) Modell trainieren + Header generieren (aus einer App-CSV `imu.csv`):

```bash
python firmware/trackstar_xiao_esp32s3/model/train_tiny_single_imu.py --csv imu.csv --band ARM
```

Das erzeugt standardmäßig:

`firmware/trackstar_xiao_esp32s3/trackstar_tiny_model.h`

2) Optional: Demo explizit steuern

- Mit vorhandenem Header ist Demo standardmäßig **aus** (echtes Modell).
- Ohne Header ist Demo standardmäßig **an**.

Du kannst es jederzeit in [firmware/trackstar_xiao_esp32s3/Trackstar_XIAO_BNO055_BLE.ino](firmware/trackstar_xiao_esp32s3/Trackstar_XIAO_BNO055_BLE.ino) überschreiben:

- `#define TRACKSTAR_DEMO_MODEL 0` (erzwinge echtes Modell/Fallback)
- `#define TRACKSTAR_DEMO_MODEL 1` (erzwinge Demo)

iOS/iPadOS-App zum **Echtzeit-Logging von IMU-Daten** von zwei BLE-Devices (typisch: 2× ESP32 + IMU) inkl. CSV-Speicherung und Export.

## Dokumentation (Start hier)

- [QUICKSTART.md](QUICKSTART.md) – kürzester Weg bis „App läuft“
- [INSTALL_GUIDE.md](INSTALL_GUIDE.md) – sauberes Setup (Node/Xcode/Ruby/CocoaPods)
- [BUILD_GUIDE.md](BUILD_GUIDE.md) – Builds, Archive/IPA, Release-Notes
- [IPAD_GUIDE.md](IPAD_GUIDE.md) – App auf ein iPad laden + typische Stolpersteine
- [ARCHITECTURE.md](ARCHITECTURE.md) – Code-Überblick und Datenfluss

## Features

- Dual BLE: verbindet zu `ESP32_ARM` und `ESP32_FOOT`
- Live-Ansicht: zeigt die letzten ~20 Zeilen
- CSV-Logging: pro Session eine eigene Datei im Documents-Verzeichnis
- Export: CSV kann über iOS Share-Sheet geteilt werden (AirDrop, Dateien, iCloud Drive, Mail, …)

## Voraussetzungen (kurz)

- macOS + Xcode (voll installiert, nicht nur Command Line Tools)
- Node.js >= 20
- Ruby/Bundler für CocoaPods (im Repo via `Gemfile.lock` gepinnt)

## Quickstart (minimal)

```bash
npm install

# iOS Pods (empfohlen: über Bundler, damit Versions-Pinning greift)
bundle install
cd ios && bundle exec pod install && cd ..

# Terminal 1
npm start

# Terminal 2 (Simulator)
npm run ios
```

Für iPad-Gerät: siehe [IPAD_GUIDE.md](IPAD_GUIDE.md).

## CSV-Format (aktuell)

Die App erzeugt pro Logging-Session einen Dateinamen wie:

`imu_YYYYMMDD_HHMMSS_<label>.csv`

Header (siehe [src/csv.ts](src/csv.ts)):

```text
timestamp,band,millis,qw,qx,qy,qz,ax,ay,az,gx,gy,gz,sysCal,gyroCal,accelCal,magCal,label
```

Beispielzeile:

```text
2026-02-21T12:34:56.789Z,ARM,1951,0.27,-0.18,0.95,0.01,-0.5,0.1,9.8,0.02,-0.01,0.03,3,3,3,2,walking_01
```

## BLE-Erwartungen an die Firmware

- Gerätenamen: `ESP32_ARM` und `ESP32_FOOT`
- Notify-Characteristic: wird heuristisch gewählt, bevorzugt UUIDs mit `6666` und `isNotifiable`
- Payload: Base64-String, der nach dem Decoding als CSV-Token-Liste interpretiert wird
- Erwartete Werte (ohne Prefix):

```text
millis,qw,qx,qy,qz,ax,ay,az,gx,gy,gz,sysCal,gyroCal,accelCal,magCal
```

Hinweis: Manche Firmware sendet vorne ein Prefix (z.B. `IMU,...`). Das wird toleriert.

## App-Bedienung (kurz)

1. Label eingeben (max. 20 Zeichen; nur `[A-Za-z0-9_-]`)
2. „Verbinden“ → wartet auf ARM + FOOT
3. „Starte Logging“ → schreibt CSV-Datei
4. CSV in der Liste antippen: anzeigen / teilen / löschen
