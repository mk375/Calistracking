import { BleManager } from 'react-native-ble-plx';
import { Buffer } from 'buffer';

// Erstelle eine globale BLE-Manager-Instanz
export const manager = new BleManager();

/**
 * Dekodiert Base64-encodierte BLE-Daten zu einem CSV-Array
 * Input (Base64): "SU1VLDE5NTEsIDAuMjcsIC0wLjE4LCAuLi4="
 * Output: ["IMU", "1951", "0.27", "-0.18", ...]
 */
export const decodeData = (base64String: string): string[] => {
  try {
    const decodeOnce = (value: string) => Buffer.from(value, 'base64').toString('utf8');

    let decoded = decodeOnce(base64String);

    // Backward-compat: Manche Firmware encodet CSV zusätzlich als Base64.
    // In react-native-ble-plx ist `characteristic.value` aber bereits Base64.
    // Ergebnis wäre sonst Base64-in-Base64 und hat keine Kommas.
    const looksLikeCsv = decoded.includes(',');
    const looksLikeBase64 = /^[A-Za-z0-9+/=\r\n]+$/.test(decoded) && decoded.length >= 16;
    if (!looksLikeCsv && looksLikeBase64) {
      try {
        const second = decodeOnce(decoded);
        if (second.includes(',')) decoded = second;
      } catch {
        // ignore
      }
    }

    const preview = decoded.length > 160 ? `${decoded.slice(0, 160)}…` : decoded;
    console.log('BLE raw decoded:', preview);
    return decoded.split(',').map(s => s.trim());
  } catch (error) {
    console.error('Fehler beim Dekodieren von BLE-Daten:', error);
    return [];
  }
};

/**
 * Initialisiert den BLE-Manager (optional, für explizite Kontrolle)
 */
export const initBLE = async (): Promise<void> => {
  try {
    await manager.state();
    console.log('BLE-Manager initialisiert');
  } catch (error) {
    console.error('BLE-Fehler:', error);
  }
};

/**
 * Stoppt den BLE-Scan
 */
export const stopScan = (): void => {
  manager.stopDeviceScan();
};

