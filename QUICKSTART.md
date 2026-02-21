# Quick Start (Simulator in ~5–10 Minuten)

Ziel: App im iOS-Simulator starten. Für ein echtes iPad/iPhone siehe [IPAD_GUIDE.md](./IPAD_GUIDE.md).

## 0) Voraussetzungen

- Xcode ist vollständig installiert und einmal gestartet worden
- Node.js >= 20

## 1) Dependencies installieren

Im Projektroot:

```bash
npm install
```

## 2) iOS Pods installieren (empfohlen: über Bundler)

```bash
bundle install
cd ios && bundle exec pod install && cd ..
```

## 3) App starten (2 Terminals)

Terminal 1:

```bash
npm start
```

Terminal 2:

```bash
npm run ios
```

## 4) In der App

1. Label setzen
2. „Verbinden“ → wartet auf `ESP32_ARM` + `ESP32_FOOT`
3. „Starte Logging“ → erstellt eine neue CSV-Datei
4. In der CSV-Liste: anzeigen / teilen / löschen

## Troubleshooting (kurz)

- `pod`/Pods-Probleme: nutze `bundle exec pod install` (nicht „random“ gem-install).
- Xcode-SDK fehlt: Xcode öffnen → Components installieren, dann `xcode-select -p` prüfen.
- Metro hängt: `npm start -- --reset-cache`.

Wenn es weiter klemmt: [INSTALL_GUIDE.md](./INSTALL_GUIDE.md).
