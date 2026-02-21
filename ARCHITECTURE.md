# 🏗️ Architektur & Technische Übersicht

Überblick der App-Struktur und wie die Komponenten zusammenarbeiten.

---

## 📐 System-Architektur

```
┌─────────────────────────────────────────────┐
│   React Native UI (App.tsx)                 │
│  (Buttons, Live-View, Status-Display)       │
└────────────┬────────────────────────────────┘
             │ useState & useEffect
             │
┌────────────▼─────────────────────────────────┐
│  src/connect.ts (BLE Device Management)      │
│  - scanAndConnect()                          │
│  - connectToDevice()                         │
│  - disconnectAll()                           │
└────────────┬──────────────────┬──────────────┘
             │                  │
   ┌─────────▼──────┐  ┌────────▼──────────┐
   │ src/ble.ts     │  │ src/csv.ts       │
   │ (BLE Manager)  │  │ (File System)     │
   │ - decodeData() │  │ - appendCSV()     │
   │ - initBLE()    │  │ - readCSV()       │
   └─────────┬──────┘  └────────┬──────────┘
             │                  │
┌────────────▼──────────────────▼──────────────┐
│   iOS Native Layer (react-native-ble-plx)    │
│   (BLE Manager & RNFS)                        │
└────────────┬──────────────────┬──────────────┘
             │                  │
   ┌─────────▼──────┐  ┌────────▼──────────┐
   │  ESP32_ARM     │  │   imu_*.csv      │
   │  (BLE Device)  │  │  (Storage)        │
   └────────────────┘  └───────────────────┘
   
   ┌─────────────────┐
   │  ESP32_FOOT     │
   │  (BLE Device)   │
   └─────────────────┘
```

---

## 📦 Module & Responsibilities

### `App.tsx` — Main UI Component

**Zweck:** React Native Komponente mit UI und State Management

**State:**
- `label` — Session-Identifikator (string)
- `logging` — Logging aktiv? (boolean)
- `liveData` — letzte 20 Datenzeilen (string[])
- `armConnected`, `footConnected` — Verbindungs-Status (boolean)

**Funktionen:**
- `handleScanAndConnect()` → Ruft `scanAndConnect()` auf
- `handleIncomingData()` → Callback für BLE-Daten
- `handleToggleLogging()` → Startet/stoppt CSV-Logging
- `handleShowCSV()` → Zeigt CSV-Inhalt

---

### `src/ble.ts` — BLE-Verwaltung

**Exports:**
```typescript
export const manager: BleManager
export const decodeData(base64String: string): string[]
export const initBLE(): Promise<void>
export const stopScan(): void
```

**Logik:**
1. `manager` — Globale BleManager-Instanz von `react-native-ble-plx`
2. `decodeData()` — Dekodiert Base64-Daten zu CSV-Array
   - Input: Base64-encodierter String
   - Output: ["IMU", "1951", "0.27", "-0.18", ...]
3. `stopScan()` — Beendet laufenden BLE-Scan

**Flow:**
```
Arduino (Base64) 
  ↓
  BLE Notify
  ↓
  react-native-ble-plx (raw Base64)
  ↓
  decodeData() 
  ↓
  String Array ["IMU", ...]
```

---

### `src/connect.ts` — Device Connection Management

**Exports:**
```typescript
export const scanAndConnect(onData: Callback): Promise<void>
export const disconnectDevice(label: 'ARM' | 'FOOT'): Promise<void>
export const disconnectAll(): Promise<void>
export const getDeviceStatus(): { armConnected, footConnected }
```

**State (Module-Level):**
```typescript
let armDevice: Device | null
let footDevice: Device | null
let onDataReceived: Callback | null
```

**Scan-Logik:**
1. **Startet Scan** → `manager.startDeviceScan()`
2. **Findet Geräte** → Sucht nach `ESP32_ARM` und `ESP32_FOOT`
3. **Stoppt Scan** → Wenn ein Gerät gefunden wird
4. **Verbindet** → `connectToDevice(device, label)`
5. **Abonniert Notify** → `char.monitor(callback)`
6. **Neustart Scan** → Nach Connection für zweites Gerät

**Monitor-Logik (in `connectToDevice`):**
```typescript
notifyChar.monitor((error, char) => {
  if (char?.value) {
    const dataArray = decodeData(char.value)  // ← Nutzt ble.ts
    onDataReceived(dataArray, label)          // ← Callback zu App.tsx
  }
})
```

---

### `src/csv.ts` — File System & Data Persistence

**Exports:**
```typescript
export const getCSVPath(filename: string): string
export const generateCSVFilename(label?: string): string
export const initializeCSV(filename: string): Promise<void>
export const appendCSV(filename: string, line: string): Promise<void>
export const readCSV(filename: string): Promise<string | null>
export const deleteCSV(filename: string): Promise<void>
export const shareCSV(filename: string): Promise<string | null>
export const listCSVFiles(): Promise<string[]>
```

**Datei-Struktur:**
```
/Documents/imu_YYYYMMDD_HHMMSS_<label>.csv

timestamp,band,millis,qw,qx,qy,qz,ax,ay,az,gx,gy,gz,sysCal,gyroCal,accelCal,magCal,label
2026-02-21T12:34:56.789Z,ARM,1951,0.27,-0.18,0.95,0.01,-0.5,0.1,9.8,0.02,-0.01,0.03,3,3,3,2,test_01
2026-02-21T12:34:56.829Z,FOOT,1952,0.26,-0.19,0.94,0.02,-0.51,0.09,9.79,0.01,-0.02,0.04,3,3,3,2,test_01
```

**Funktionen:**
1. `generateCSVFilename(label?)` — Erzeugt einen eindeutigen Session-Dateinamen
2. `initializeCSV(filename)` — Erstellt CSV mit Header
3. `appendCSV(filename, line)` — Hängt eine Zeile an (Timestamp wird automatisch vorne ergänzt)
4. `readCSV(filename)` — Liest Datei
5. `deleteCSV(filename)` — Löscht Datei
6. `shareCSV(filename)` — Gibt lokalen Dateipfad zurück (für iOS Share-Sheet)
7. `listCSVFiles()` — Listet vorhandene `*.csv` im Documents-Verzeichnis

---

## 🔄 Data Flow (Echtzeit-Beispiel)

```
1. User drückt "Verbinden"
   ↓
2. App.handleScanAndConnect() 
   ↓
3. connect.scanAndConnect(handleIncomingData)
   ↓
4. Manager scannt → findet ESP32_ARM
   ↓
5. connectToDevice(device, 'ARM')
   ↓
6. device.discoverAllServicesAndCharacteristics()
   ↓
7. Findet Characteristic mit UUID '6666'
   ↓
8. char.monitor(callback) startet
   ↓
9. [Warten...]

=== ESP32 sendet Daten ===

10. BLE Notify empfangen
    ↓
11. Callback in connectToDevice:
    - dataArray = decodeData(char.value)
    - onDataReceived(dataArray, 'ARM')
    ↓
12. handleIncomingData() in App.tsx:
   - csvLine = [band, ...values, label].join(',')
   - if (logging) appendCSV(filename, csvLine)
    - setLiveData([csvLine, ...prev])
    ↓
13. CSV-Datei aktualisiert + UI refresh
```

---

## 🔌 BLE Protocol

**Erwartet von ESP32:**

| Property | Wert |
|----------|------|
| Device Name | `ESP32_ARM` oder `ESP32_FOOT` |
| BLE Mode | Peripheral (Advertisment + Server) |
| Service UUID | (beliebig, wird gescannt) |
| Notify Characteristic UUID | Muss `6666` enthalten |
| Notify Data Format | Base64-encodierter CSV-String |
| Update-Rate | ~25 Hz empfohlen |

**Beispiel Arduino-Code:**
```cpp
String data = "IMU,1951,0.27,-0.18,0.95,0.01,-0.5,0.1,9.8,0.02,-0.01,0.03";
String encoded = base64Encode(data);
notifyCharacteristic->setValue(encoded);
notifyCharacteristic->notify();
```

---

## 📊 Type Definitions (TypeScript)

```typescript
// Aus react-native-ble-plx
interface Device {
  name?: string
  connect(): Promise<void>
  discoverAllServicesAndCharacteristics(): Promise<void>
  services(): Promise<Service[]>
  cancelConnection(): Promise<void>
}

interface Characteristic {
  uuid: string
  monitor(callback: (error: Error | null, char: Characteristic) => void): void
}

// App-spezifisch
type DataCallback = (dataArray: string[], sensorLabel: string) => void
type DeviceLabel = 'ARM' | 'FOOT'
```

---

## ⚡ Performance & Constraints

| Aspekt | Wert | Begründung |
|--------|------|-----------|
| Update-Rate | ~25 Hz | BLE-Bandbreite + CSV-Schreib-Overhead |
| Data Size/Frame | ~150 bytes (Base64) | CSV mit 13 Floats |
| Latency (BLE → CSV) | <50 ms | iOS Event Loop |
| CSV Zeilengröße | ~120 bytes (roh) | timestamp + 13 Floats |
| Speicher pro Min | ~50 KB (2 Sensoren) | 25 Hz × 60s × 2 × ~170 bytes |
| Max Logging-Dauer | ~200 Min auf 16 GB | Bevor Speicher voll |

---

## 🔧 Konfigurierbare Werte

Falls Änderungen nötig:

### `src/connect.ts`:
```typescript
// Device-Namen anpassen
if (device.name === 'ESP32_ARM' && !armDevice)  // ← Ändern hier
if (device.name === 'ESP32_FOOT' && !footDevice)
```

### `src/connect.ts`:
```typescript
// Characteristic UUID Pattern anpassen
notifyChar = characteristics.find(c => c.uuid.includes('6666'))  // ← '6666' ändern
```

### `App.tsx`:
```typescript
// Live-Data Limit anpassen
const [liveData, setLiveData] = useState<string[]>([])
setLiveData(prev => [csvLine, ...prev].slice(0, 20))  // ← 20 zu z.B. 50
```

### `src/csv.ts`:
```typescript
// CSV-Header (aktuell)
const header = 'timestamp,band,millis,qw,qx,qy,qz,ax,ay,az,gx,gy,gz,sysCal,gyroCal,accelCal,magCal,label\n'
```

---

## 🧪 Testing

Lokale Unit-Tests für `decodeData()`:

```typescript
import { decodeData } from './src/ble'

describe('decodeData', () => {
  it('decodes Base64 CSV to array', () => {
    const encoded = Buffer.from('IMU,1951,0.27,-0.18', 'utf8').toString('base64')
    const result = decodeData(encoded)
    expect(result).toEqual(['IMU', '1951', '0.27', '-0.18'])
  })
})
```

---

## 🎯 Next Improvements

1. **Error Recovery**
   - Reconnect bei BLE-Fehler
   - Retry-Logik für CSV-Schreibfehler

2. **Data Validation**
   - Check auf CSV-Format
   - Auf extreme Werte prüfen

3. **Background Logging**
   - App im Hintergrund weiterlaufen
   - Wake-Lock für lange Sessions

4. **Data Export**
   - CSV via Email/iCloud
   - JSON-Alternative

---

**Das wars! Diese Datei hilft dir die Architektur zu verstehen. 🏗️**
