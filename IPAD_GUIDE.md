# iPad Guide (Installieren, Starten, CSV exportieren)

Dieses Projekt ist eine **React-Native iOS/iPadOS App** (kein Expo). Ein iPad bekommt die App typischerweise auf einem dieser Wege:

- **A) Direkt aus Xcode auf das iPad installieren** (schnell, ideal zum Entwickeln/Testen)
- **B) TestFlight** (bequem für mehrere Geräte, setzt iOS Developer Program voraus)
- **C) Ad-hoc / Enterprise** (Sonderfälle: UDIDs/Profiles bzw. Enterprise-Account)

Wenn du erst einmal nur „läuft auf iPad“ willst: nimm Option A.

---

## Option A: Direkt aus Xcode auf iPad installieren (Empfohlen für Entwicklung)

### 1) Voraussetzungen

- Xcode ist installiert und einmal geöffnet worden
- Dependencies sind installiert (siehe [INSTALL_GUIDE.md](./INSTALL_GUIDE.md))

### 2) iPad verbinden

1. iPad per USB-C/Lightning an den Mac anschließen
2. iPad entsperren
3. Falls gefragt: „Diesem Computer vertrauen?“ → **Vertrauen**

### 3) Projekt in Xcode öffnen

Im Projektroot:

```bash
xed -b ios
```

Xcode öffnet die Workspace/Pods korrekt.

### 4) Signing einstellen

In Xcode:

1. Links das Projekt `ESP32_IMU_App` auswählen
2. Target `ESP32_IMU_App` → **Signing & Capabilities**
3. **Team** auswählen (Apple ID / Developer Account)
4. Falls Xcode meckert: Bundle Identifier eindeutig machen (z.B. `com.deinname.ESP32IMUApp`)

### 5) Auf iPad starten

1. Oben in der Geräteauswahl: dein iPad auswählen
2. **Run** (Play) oder `Cmd+R`

### 6) „Untrusted Developer“ / Entwickler-App vertrauen (falls nötig)

Wenn iPad die App nicht starten will:

- iPad: **Einstellungen → Allgemein → VPN & Geräteverwaltung**
- Dein Developer-Profil auswählen → **Vertrauen**

Hinweis: Mit einer kostenlosen Apple ID sind App-Installationen oft zeitlich begrenzt (typisch: ~7 Tage). Für dauerhaftes Testen/Verteilen ist Option B sinnvoll.

---

## Option B: TestFlight (für bequemes Installieren auf iPad)

Voraussetzungen:

- Apple Developer Program (kostenpflichtig)
- App hat Bundle ID + Signing korrekt

High-Level Ablauf:

1. In Xcode: **Product → Archive**
2. Organizer öffnet sich → **Distribute App**
3. Ziel: **TestFlight / App Store Connect**
4. Upload abschließen
5. In App Store Connect / TestFlight: Build freigeben
6. Auf dem iPad: TestFlight installieren → Einladung annehmen → App installieren

Das ist der Standard-Weg, wenn mehrere iPads ohne Kabel versorgt werden sollen.

---

## Option C: Ad-hoc / Enterprise (Sonderfall)

- **Ad-hoc**: Du brauchst die UDIDs der iPads und ein passendes Ad-hoc Provisioning Profile. Danach kann eine IPA exportiert und über geeignete Tools verteilt/installiert werden.
- **Enterprise**: Nur mit Enterprise-Account.

Wenn du sagst, welche Option ihr nutzt (TestFlight vs. Ad-hoc), kann ich die Schritte im Detail auf euren Fall zuschneiden.

---

## Nach der Installation: BLE & Permissions

Beim ersten Start (oder beim ersten Scan) fragt iOS nach Berechtigungen.

- Bluetooth erlauben
- Standortzugriff „Während der Nutzung“ erlauben (für BLE-Scanning)

Wenn Scans nichts finden:

- iPad: **Einstellungen → Datenschutz & Sicherheit → Standortdienste** prüfen
- iPad: **Einstellungen → Bluetooth** prüfen
- ESP32 sind an, werben BLE und heißen exakt `ESP32_ARM` / `ESP32_FOOT`

---

## CSV auf dem iPad speichern / auf den Mac bekommen

Die App speichert pro Logging-Session eine Datei `imu_*.csv` und bietet Export über das **iOS Share-Sheet**.

Empfohlene Wege:

1. In der App: Datei auswählen → **Teilen**
2. Dann z.B.:
   - **AirDrop** → an den Mac
   - **In Dateien sichern** → iCloud Drive / „Auf meinem iPad“
   - **Mail** / **Messages** (für kleine Tests)

---

## Typische Stolpersteine

- **Nur ein Band verbunden:** Logging ist absichtlich blockiert, bis ARM + FOOT verbunden sind.
- **Keine Notify-Characteristic gefunden:** Firmware prüft/ändert UUIDs; UUID mit `6666` hilft, ist aber nicht zwingend.
- **„Pods kaputt“ nach Xcode Update:** `cd ios && bundle exec pod install && cd ..` erneut ausführen.

---

## Checkliste: iPad-Test in 2 Minuten

1. App auf iPad gestartet
2. Label gesetzt
3. „Verbinden“ → beide Geräte ✅
4. „Starte Logging“ → `saved lines` steigt
5. Datei in Liste sichtbar → „Teilen“ → AirDrop an Mac
