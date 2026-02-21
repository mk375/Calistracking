# Build Guide (iOS / iPadOS)

Ziel dieses Dokuments:

- Debug-Builds lokal starten (Simulator / Gerät)
- Release-Builds als **Archive/IPA** erstellen (z.B. für TestFlight oder Ad-hoc)

Voraussetzungen: siehe [INSTALL_GUIDE.md](./INSTALL_GUIDE.md).

## 1) Debug: Simulator

```bash
npm install
bundle install
cd ios && bundle exec pod install && cd ..

# Terminal 1
npm start

# Terminal 2
npm run ios
```

## 2) Debug: echtes Gerät (iPhone oder iPad)

1. Gerät via USB anschließen
2. Xcode öffnen:

```bash
xed -b ios
```

3. Signing konfigurieren (Team auswählen)
4. Run-Target oben auf dein Gerät stellen → **Run (Cmd+R)**

Hinweis: Beim ersten Mal musst du auf dem Gerät ggf. „Entwickler-App vertrauen“ aktivieren.

## 3) Release: Archive erzeugen

In Xcode:

1. `ios/ESP32_IMU_App.xcworkspace` öffnen
2. Scheme `ESP32_IMU_App` wählen
3. Ziel: **Any iOS Device (arm64)**
4. Menü: **Product → Archive**

Danach im Organizer:

- **Distribute App** → je nach Ziel:
  - **TestFlight/App Store** (Apple Developer Program erforderlich)
  - **Ad Hoc** (UDIDs + Profile)
  - **Development** (intern; meist nur für eigenes Gerät sinnvoll)
  - **Enterprise** (nur mit Enterprise Account)

## 4) IPA auf ein iPad laden

Die konkreten Schritte (TestFlight vs. direkt installieren) stehen in [IPAD_GUIDE.md](./IPAD_GUIDE.md).

## 5) CSV-Dateien: wo und wie exportieren

- Die App schreibt pro Session eine Datei `imu_*.csv` in das iOS Documents-Verzeichnis.
- Export in der App: in der Datei-Liste „Teilen“ → z.B. AirDrop oder „In Dateien sichern“.

CSV-Header (aktuell):

```text
timestamp,band,millis,qw,qx,qy,qz,ax,ay,az,gx,gy,gz,sysCal,gyroCal,accelCal,magCal,label
```

## 6) Firmware-Annahmen (kurz)

- Gerätenamen: `ESP32_ARM` und `ESP32_FOOT`
- Notify: bevorzugt UUIDs mit `6666` und notifiable
- Payload: Base64 → CSV-Tokenliste; toleriert optionales Prefix-Feld

## Troubleshooting

- Pods: immer `bundle exec pod install` verwenden (Versionen sind gepinnt).
- Metro Cache: `npm start -- --reset-cache`.
- BLE auf iOS: Permissions werden über Info.plist beschrieben; die Prompts kommen beim ersten Scan.
