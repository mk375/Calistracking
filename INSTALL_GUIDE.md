# Install Guide (macOS → iOS / iPadOS)

Diese App ist ein **klassisches React-Native-Projekt** (kein Expo). Für iOS/iPadOS brauchst du Xcode + CocoaPods.

## 0) Voraussetzungen

- macOS
- Xcode (voll installiert, einmal gestartet)
- Node.js >= 20
- Ruby + Bundler (für CocoaPods; Versionen sind im Repo gepinnt)

Optional, aber hilfreich:

- Watchman (stabilere File-Watches)

## 1) Node Dependencies

Im Projektroot:

```bash
npm install
```

## 2) CocoaPods (empfohlen: über Bundler)

Warum: Im Repo existieren `Gemfile` + `Gemfile.lock` – damit werden CocoaPods-Versionen reproduzierbar.

```bash
bundle install
cd ios && bundle exec pod install && cd ..
```

Wenn `bundle` fehlt:

```bash
gem install bundler
```

## 3) Simulator starten

Terminal 1:

```bash
npm start
```

Terminal 2:

```bash
npm run ios
```

## 4) Auf ein echtes Gerät (iPhone oder iPad)

Für iPad-Schritte siehe zusätzlich [IPAD_GUIDE.md](./IPAD_GUIDE.md).

Kurzfassung:

1. Gerät per USB anschließen
2. Xcode öffnen:

```bash
xed -b ios
```

3. Target `ESP32_IMU_App` → **Signing & Capabilities**
   - Team auswählen (Apple ID / Developer Account)
   - Bundle Identifier eindeutig machen (falls Konflikte)
4. Oben als Run-Target dein iPad auswählen → **Run (Cmd+R)**

## 5) Verify-Checks

```bash
node -v
npm -v
xcode-select -p
```

Und:

```bash
npm run lint
npm test
```

## Troubleshooting (typisch)

- Pods/Build bricht: `cd ios && bundle exec pod install && cd ..`
- `xcrun`/SDK fehlt: Xcode öffnen → Components installieren, dann erneut versuchen.
- Metro Port belegt: `lsof -i :8081` → Prozess beenden.

Wenn du die App „als IPA auf ein iPad laden“ willst (ohne Xcode-Run): siehe [BUILD_GUIDE.md](./BUILD_GUIDE.md) und [IPAD_GUIDE.md](./IPAD_GUIDE.md).
