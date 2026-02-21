# Pre-Deployment Checklist (iOS / iPadOS)

Checkliste, bevor du auf einem echten iPhone/iPad testest oder eine IPA verteilst.

---

## 🖥️ Mac Setup

- [ ] **Xcode installiert?**
  - App Store → Xcode installieren (~15 GB)
  - Nach Installation: Einmal öffnen und alle Prompts bestätigen
  - Command Line Tools sind aktuell?
    ```bash
    xcode-select -p  # sollte /Applications/Xcode.app/... sein
    ```

- [ ] **Ruby/Bundler (für CocoaPods) ok?**
  - Im Repo sind CocoaPods-Versionen via `Gemfile.lock` gepinnt.
  ```bash
  bundle -v
  bundle install
  ```

- [ ] **npm install ausgeführt?**
  ```bash
  npm install
  ```

---

## 📱 iOS Setup

- [ ] **Pod Dependencies installiert?**
  ```bash
  cd ios && bundle exec pod install && cd ..
  ```

- [ ] **Info.plist Berechtigungen gesetzt?**
  Prüfe: `ios/ESP32_IMU_App/Info.plist`
  - [ ] `NSBluetoothAlwaysUsageDescription`
  - [ ] `NSBluetoothAlwaysAndWhenInUseUsageDescription`
  - [ ] `NSBluetoothPeripheralUsageDescription`
  - [ ] `NSLocationWhenInUseUsageDescription`

- [ ] **iOS Version kompatibel?**
  - Simulator/Device iOS-Version wird von eurem Xcode unterstützt
  - React Native ist in `package.json` festgelegt

---

## 🔌 ESP32 Setup

- [ ] **ESP32 #1 konfiguriert?**
  - [ ] BLE Device Name: `ESP32_ARM`
  - [ ] BLE Service aktiv
  - [ ] Notify-Characteristic ist notifiable (UUID mit `6666` ist hilfreich, aber nicht zwingend)
  - [ ] Payload ist Base64-encoded CSV (Tokenliste)

- [ ] **ESP32 #2 konfiguriert?**
  - [ ] BLE Device Name: `ESP32_FOOT`
  - [ ] Gleiche Konfiguration wie #1
  - [ ] Update-Rate: ~25 Hz

- [ ] **Beide ESP32 powered?**
  - [ ] USB angeschlossen / Battery voll?
  - [ ] BLE Advertisemsent aktiv?
  - [ ] Tests mit nRF Connect Mobile App möglich?

---

## 💻 React Native App

- [ ] **Syntax-Check bestanden?**
  ```bash
  npx eslint src/ App.tsx
  npx tsc --noEmit
  ```

- [ ] **Dependencies korrekt?**
  ```bash
  npm list react-native-ble-plx react-native-fs buffer
  ```
  Alle sollten vorhanden sein.

- [ ] **App lädt im Simulator?**
  ```bash
  npm start  # Terminal 1
  npm run ios  # Terminal 2
  ```
  App sollte sich öffnen ohne Errors.

- [ ] **Buttons funktionieren?**
  - [ ] "Verbinden" Button drückbar
  - [ ] "Starte Logging" Button drückbar (wenn ESP32 da)
  - [ ] "CSV anzeigen" Button drückbar
  - [ ] "Trennen" Button drückbar

---

## 📊 CSV Logging

- [ ] **CSV wird erstellt?**
  - [ ] Logging startet erst, wenn ARM + FOOT verbunden sind
  - [ ] Beim Start wird eine neue Datei `imu_*.csv` erzeugt
  - [ ] Header enthält: `timestamp,band,millis,qw,...,magCal,label`
  
- [ ] **Daten werden geschrieben?**
  - [ ] Nach "Starte Logging" → mindestens eine Zeile hinzugefügt
  - [ ] Format korrekt: CSV mit Kommas
  - [ ] Timestamp vorhanden: ISO-Format (2026-01-03T...)

- [ ] **Daten aus beiden Sensoren?**
  - [ ] ARM-Daten vorhanden?
  - [ ] FOOT-Daten vorhanden?
  - [ ] Timestamps sinnvoll (millisekunden-Unterschied)?

---

## 🧪 Test-Szenarien

### Szenario 1: Ohne ESP32 (Simulator-Test)
- [ ] App startet ohne Crashes
- [ ] "Verbinden" sucht nach Geräten (Status: "⭕ Offline")
- [ ] "Starte Logging" wird disabled (wenn kein Gerät)
- [ ] Keine Error-Messages in Console

### Szenario 2: Mit 1× ESP32
- [ ] App findet ein Gerät
- [ ] Status zeigt ✅ für das verbundene Gerät
- [ ] Andere Status bleibt ⭕
- [ ] Logging ist (absichtlich) blockiert, bis beide verbunden sind

### Szenario 3: Mit 2× ESP32
- [ ] App findet beide Geräte
- [ ] Beide Status zeigen ✅
- [ ] Daten von beiden Sensoren in CSV
- [ ] Logging ~25 Hz stabil

### Szenario 4: Logging mit Label
- [ ] Label-Eingabe funktioniert
- [ ] Logging startet mit Label
- [ ] CSV entält Label in letzter Spalte
- [ ] Später abrufbar zur Datensatz-Identifikation

### Szenario 5: Reconnect nach Disconnect
- [ ] Trenne beide Geräte ("Trennen" Button)
- [ ] Verbinde erneut ("Verbinden" Button)
- [ ] Geräte werden gefunden
- [ ] Logging funktioniert erneut

---

## 🐛 Debug-Tipps falls Fehler

| Fehler | Lösung |
|--------|--------|
| "Pods"/CocoaPods Fehler | `cd ios && bundle exec pod install && cd ..` |
| "xcrun error" | `xcode-select --install` oder Xcode neu installieren |
| App startet nicht | `npm start --reset-cache` |
| Simulator öffnet nicht | `open -a Simulator` |
| BLE Scan funktioniert nicht | `npx react-native log-ios` → suche nach "error" |
| CSV wird nicht geschrieben | Prüfe: `npx react-native log-ios` → RNFS Errors? |
| Daten garbled | Prüfe: ESP32 sendet Base64 korrekt? |

---

## ✅ Final Checks (vor echtem Testen)

- [ ] Alle relevanten Dokumentationsdateien gelesen?
  1. QUICKSTART.md
  2. INSTALL_GUIDE.md
  3. BUILD_GUIDE.md
  4. IPAD_GUIDE.md
  5. ARCHITECTURE.md
  6. README.md
  7. Diese Datei

- [ ] npm install erfolgreich?
- [ ] `bundle exec pod install` erfolgreich?
- [ ] App im Simulator baubar?
- [ ] Keine TypeScript/ESLint Errors?
- [ ] iOS Berechtigungen in Info.plist gesetzt?
- [ ] ESP32 Device-Namen korrekt?
- [ ] CSV-Header konfiguriert?

---

## 🚀 Ready to Deploy!

Falls alle Punkte ✅:

1. Starte die App: `npm start` + `npm run ios`
2. Gebe Label ein (z.B. "first_test")
3. Drücke "Verbinden" → Warte auf Geräte
4. Drücke "Starte Logging"
5. Führe eine Bewegung durch (5-10 Sekunden)
6. Wähle eine CSV-Datei aus der Liste → "Anzeigen" oder "Teilen"

**Glückwunsch! Die App funktioniert! 🎉**

---

## 📈 Nächste Schritte nach erfolgreichem Test

1. **Mit echtem iPhone testen** (falls Simulator reicht nicht)
2. **CSV exportieren** & analysieren
3. **Performance messen** (Latenz, Speicher)
4. **Fehlerbehandlung verbessern** (Reconnect, etc.)
5. **Zusätz-Features** (JSON, Graphiken, Export)

---

**Viel Erfolg beim Testen! 🎯**

Wenn du an diesem Punkt bist, hast du eine funktionsfähige iOS IMU-Logging-App!
