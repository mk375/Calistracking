import { Device, Subscription } from 'react-native-ble-plx';
import { manager, decodeData } from './ble';
import { Buffer } from 'buffer';

let armDevice: Device | null = null;
let footDevice: Device | null = null;
let connectingArm = false;
let connectingFoot = false;
let onDataReceived: ((data: string[], label: string) => void) | null = null;

let armConnected = false;
let footConnected = false;

let armMonitorSub: Subscription | null = null;
let footMonitorSub: Subscription | null = null;
let armDisconnectSub: Subscription | null = null;
let footDisconnectSub: Subscription | null = null;

let scanInProgress = false;

const ARM_NAME = 'ESP32_ARM';
const FOOT_NAME = 'ESP32_FOOT';
const XIAO_NAME = 'TRACKSTAR_XIAO';

const TRACKSTAR_SERVICE_HINT = '11111111-2222-3333-4444-555555555555';
const TRACKSTAR_NOTIFY_HINT = '66666666-7777-8888-9999-aaaaaaaaaaaa';
const TRACKSTAR_CMD_HINT = '77777777-7777-8888-9999-aaaaaaaaaaaa';

const normalizeName = (value: string | null | undefined): string =>
  (value || '').trim().toUpperCase();

const hasAllConnections = (): boolean => !!armDevice && !!footDevice;

const getMissingBand = (): 'ARM' | 'FOOT' | null => {
  if (!armDevice) return 'ARM';
  if (!footDevice) return 'FOOT';
  return null;
};

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(() => resolve(), ms));

const ensurePoweredOn = async (timeoutMs = 8000): Promise<boolean> => {
  const initialState = await manager.state();
  if (initialState === 'PoweredOn') return true;

  return await new Promise<boolean>((resolve) => {
    let finished = false;

    const finish = (value: boolean) => {
      if (finished) return;
      finished = true;
      sub.remove();
      clearTimeout(timeoutId);
      resolve(value);
    };

    const timeoutId = setTimeout(() => {
      console.warn(`⏱️ BLE nicht PoweredOn nach ${timeoutMs}ms (state=${initialState})`);
      finish(false);
    }, timeoutMs);

    const sub = manager.onStateChange((state) => {
      if (state === 'PoweredOn') finish(true);
    }, true);
  });
};

const cleanupBand = async (band: 'ARM' | 'FOOT'): Promise<void> => {
  try {
    if (band === 'ARM') {
      armMonitorSub?.remove();
      armMonitorSub = null;
      armDisconnectSub?.remove();
      armDisconnectSub = null;

      if (armDevice) {
        try {
          await armDevice.cancelConnection();
        } catch {
          // ignore
        }
      }
      armDevice = null;
      armConnected = false;
      connectingArm = false;
    } else {
      footMonitorSub?.remove();
      footMonitorSub = null;
      footDisconnectSub?.remove();
      footDisconnectSub = null;

      if (footDevice) {
        try {
          await footDevice.cancelConnection();
        } catch {
          // ignore
        }
      }
      footDevice = null;
      footConnected = false;
      connectingFoot = false;
    }
  } catch (error) {
    console.error(`cleanupBand(${band}) Fehler:`, error);
  }
};

type NotifySelection = { serviceUUID: string; characteristicUUID: string };

type WriteSelection = { serviceUUID: string; characteristicUUID: string };

const findNotifyCharacteristic = async (device: Device): Promise<NotifySelection | null> => {
  const services = await device.services();
  if (!services || services.length === 0) return null;

  const standardServicePrefixes = new Set([
    '00001800', // Generic Access
    '00001801', // Generic Attribute
    '0000180a', // Device Information
    '0000180f', // Battery
  ]);

  const isStandardService = (uuid: string) => {
    const lower = uuid.toLowerCase();
    return Array.from(standardServicePrefixes).some(prefix => lower.startsWith(prefix));
  };

  const isLikelyCustom128Bit = (uuid: string) => {
    const lower = uuid.toLowerCase();
    return lower.includes('-') && !lower.startsWith('0000');
  };

  let best: { selection: NotifySelection; score: number } | null = null;

  for (const service of services) {
    const characteristics = await service.characteristics();
    for (const characteristic of characteristics) {
      const serviceUuidLower = service.uuid.toLowerCase();
      const charUuidLower = characteristic.uuid.toLowerCase();

      let score = 0;

      if (serviceUuidLower.includes('6666')) score += 900;
      if (charUuidLower.includes('6666')) score += 1000;

      if (characteristic.isNotifiable) score += 200;
      if (characteristic.isIndicatable) score += 120;

      if (isLikelyCustom128Bit(characteristic.uuid)) score += 80;
      if (isStandardService(service.uuid)) score -= 150;

      if (score <= 0) continue;

      if (!best || score > best.score) {
        best = {
          selection: { serviceUUID: service.uuid, characteristicUUID: characteristic.uuid },
          score,
        };
      }
    }
  }

  return best?.selection ?? null;
};

const findWriteCharacteristic = async (device: Device): Promise<WriteSelection | null> => {
  const services = await device.services();
  if (!services || services.length === 0) return null;

  // Prefer explicit Trackstar UUIDs if present.
  for (const s of services) {
    if (s.uuid.toLowerCase() === TRACKSTAR_SERVICE_HINT.toLowerCase()) {
      const chars = await s.characteristics();
      const cmd = chars.find(c => c.uuid.toLowerCase() === TRACKSTAR_CMD_HINT.toLowerCase());
      if (cmd && (cmd.isWritableWithResponse || cmd.isWritableWithoutResponse)) {
        return { serviceUUID: s.uuid, characteristicUUID: cmd.uuid };
      }
    }
  }

  // Fallback heuristic: choose any writable custom 128-bit char.
  for (const s of services) {
    const chars = await s.characteristics();
    for (const c of chars) {
      const isLikelyCustom128Bit = c.uuid.toLowerCase().includes('-') && !c.uuid.toLowerCase().startsWith('0000');
      if (!isLikelyCustom128Bit) continue;
      if (c.isWritableWithResponse || c.isWritableWithoutResponse) {
        return { serviceUUID: s.uuid, characteristicUUID: c.uuid };
      }
    }
  }

  return null;
};

/**
 * Verbindet sich mit einem IMU-Gerät und abonniert Notify-Characteristic
 */
const connectToDevice = async (device: Device, sensorLabel: 'ARM' | 'FOOT'): Promise<boolean> => {
  try {
    const displayName = device.name || device.localName || device.id;
    console.log(`🔗 Verbinde mit ${displayName} (${sensorLabel})...`);

    const poweredOn = await ensurePoweredOn();
    if (!poweredOn) {
      console.error('❌ BLE ist nicht PoweredOn');
      return false;
    }

    // Immer über manager verbinden – ist auf iOS deutlich stabiler als device.connect() auf einem Scan-Objekt
    const connectedDevice = await manager.connectToDevice(device.id, {
      autoConnect: false,
      timeout: 15000,
    });

    console.log(`✓ Verbunden: ${connectedDevice.name || connectedDevice.localName || connectedDevice.id}`);

    const readyDevice = await connectedDevice.discoverAllServicesAndCharacteristics();
    await delay(150);

    const selection = await findNotifyCharacteristic(readyDevice);
    if (!selection) {
      console.error('❌ Keine passende Notify-Characteristic gefunden (weder 6666 noch notifiable)');
      return false;
    }

    console.log(`📡 Abonniere (${sensorLabel}) ${selection.serviceUUID} / ${selection.characteristicUUID}`);

    // Cleanup alte Subscriptions derselben Seite
    if (sensorLabel === 'ARM') {
      armMonitorSub?.remove();
      armMonitorSub = null;
      armDisconnectSub?.remove();
      armDisconnectSub = null;
    } else {
      footMonitorSub?.remove();
      footMonitorSub = null;
      footDisconnectSub?.remove();
      footDisconnectSub = null;
    }

    const disconnectSub = readyDevice.onDisconnected((error, disconnected) => {
      console.warn(`⚠️ ${sensorLabel} disconnected:`, error || disconnected?.id);
      if (sensorLabel === 'ARM') {
        armConnected = false;
        armDevice = null;
        armMonitorSub?.remove();
        armMonitorSub = null;
        armDisconnectSub?.remove();
        armDisconnectSub = null;
      } else {
        footConnected = false;
        footDevice = null;
        footMonitorSub?.remove();
        footMonitorSub = null;
        footDisconnectSub?.remove();
        footDisconnectSub = null;
      }
    });

    const monitorSub = readyDevice.monitorCharacteristicForService(
      selection.serviceUUID,
      selection.characteristicUUID,
      (error, characteristic) => {
        if (error) {
          console.error(`${sensorLabel} Monitor-Fehler:`, error);
          return;
        }

        if (characteristic?.value) {
          const dataArray = decodeData(characteristic.value);
          if (dataArray.length > 0 && onDataReceived) {
            onDataReceived(dataArray, sensorLabel);
          }
        }
      }
    );

    if (sensorLabel === 'ARM') {
      armDevice = readyDevice;
      armConnected = true;
      armDisconnectSub = disconnectSub;
      armMonitorSub = monitorSub;
    } else {
      footDevice = readyDevice;
      footConnected = true;
      footDisconnectSub = disconnectSub;
      footMonitorSub = monitorSub;
    }

    console.log(`✅ ${sensorLabel} verbunden und Notify aktiv`);
    return true;
  } catch (error) {
    console.error(`❌ Verbindungsfehler (${sensorLabel}) ${device.name || device.localName || device.id}:`, error);
    try {
      await manager.cancelDeviceConnection(device.id);
    } catch {
      // ignore
    }
    return false;
  } finally {
    if (sensorLabel === 'ARM') {
      connectingArm = false;
    } else {
      connectingFoot = false;
    }
  }
};

const scanForDeviceByName = async (targetName: string, timeoutMs = 15000): Promise<Device | null> => {
  manager.stopDeviceScan();
  await delay(150);

  return await new Promise<Device | null>((resolve) => {
    let finished = false;

    const finish = (device: Device | null) => {
      if (finished) return;
      finished = true;
      manager.stopDeviceScan();
      resolve(device);
    };

    const timeoutId = setTimeout(() => {
      console.warn(`⏱️ Timeout beim Suchen von ${targetName}`);
      finish(null);
    }, timeoutMs);

    console.log(`🔎 Suche gezielt nach ${targetName}...`);
    manager.startDeviceScan(null, { allowDuplicates: true }, (error, device) => {
      if (finished) return;

      if (error) {
        console.error('❌ Scan-Fehler:', error);
        clearTimeout(timeoutId);
        finish(null);
        return;
      }

      if (!device) return;

      const advertisedName = normalizeName(device.name || device.localName);
      if (advertisedName !== normalizeName(targetName)) return;

      clearTimeout(timeoutId);
      finish(device);
    });
  });
};

const connectSingleBand = async (targetBand: 'ARM' | 'FOOT'): Promise<void> => {
  const targetName = targetBand === 'ARM' ? ARM_NAME : FOOT_NAME;

  const foundDevice = await scanForDeviceByName(targetName);

  if (!foundDevice) return;

  // Kleine Pause, damit iOS BLE Stack "ruhig" ist
  await delay(200);

  if (targetBand === 'ARM') connectingArm = true;
  if (targetBand === 'FOOT') connectingFoot = true;

  // Safety: Wenn wir in einem inkonsistenten Zustand sind, erst aufräumen
  if (targetBand === 'ARM' && armDevice && !armConnected) {
    await cleanupBand('ARM');
  }
  if (targetBand === 'FOOT' && footDevice && !footConnected) {
    await cleanupBand('FOOT');
  }

  const connected = await connectToDevice(foundDevice, targetBand);
  if (!connected && targetBand === 'FOOT') {
    console.warn('↻ Retry FOOT Verbindung...');
    await delay(500);
    await cleanupBand('FOOT');
    const retryConnected = await connectToDevice(foundDevice, targetBand);
    if (!retryConnected) {
      console.warn('⚠️ FOOT konnte nicht verbunden werden');
    }
  }
};

/**
 * Startet BLE-Scan und verbindet sich mit ESP32_ARM und ESP32_FOOT
 */
export const scanAndConnect = async (onData: (data: string[], label: string) => void): Promise<void> => {
  onDataReceived = onData;

  if (scanInProgress) {
    console.warn('⚠️ scanAndConnect läuft bereits');
    return;
  }
  scanInProgress = true;

  console.log('🔍 Starte BLE-Connect (ARM + FOOT)...');

  try {
    const poweredOn = await ensurePoweredOn();
    if (!poweredOn) {
      console.error('❌ BLE ist nicht PoweredOn – Abbruch');
      return;
    }

    // Wichtig: iOS kann in einem "stale" Connected-State hängen, wenn vorher ein Connect fehlgeschlagen ist.
    // Daher immer sauber aufräumen, bevor wir neu verbinden.
    await cleanupBand('ARM');
    await cleanupBand('FOOT');
    await delay(250);

    const firstMissing = getMissingBand();
    if (firstMissing) {
      await connectSingleBand(firstMissing);
    }

    const secondMissing = getMissingBand();
    if (secondMissing) {
      await delay(250);
      await connectSingleBand(secondMissing);
    }

    if (hasAllConnections()) {
      console.log('🎉 Beide Bänder verbunden');
    } else {
      console.warn('⚠️ Nicht alle Bänder konnten verbunden werden');
    }
  } catch (error) {
    console.error('❌ Fehler beim Starten des Scans:', error);
  } finally {
    scanInProgress = false;
  }
};

// -----------------------------
// Trackstar XIAO single-device workflow (End-App)
// -----------------------------

let xiaoDevice: Device | null = null;
let xiaoConnected = false;
let xiaoMonitorSub: Subscription | null = null;
let xiaoDisconnectSub: Subscription | null = null;
let xiaoCmdSelection: WriteSelection | null = null;

const cleanupXiao = async (): Promise<void> => {
  try {
    xiaoMonitorSub?.remove();
    xiaoMonitorSub = null;
    xiaoDisconnectSub?.remove();
    xiaoDisconnectSub = null;
    xiaoCmdSelection = null;

    if (xiaoDevice) {
      try {
        await xiaoDevice.cancelConnection();
      } catch {
        // ignore
      }
    }
    xiaoDevice = null;
    xiaoConnected = false;
  } catch (e) {
    console.warn('cleanupXiao failed:', e);
  }
};

const scanForTrackstarXiao = async (timeoutMs = 15000): Promise<Device | null> => {
  manager.stopDeviceScan();
  await delay(150);

  return await new Promise<Device | null>((resolve) => {
    let finished = false;
    const finish = (device: Device | null) => {
      if (finished) return;
      finished = true;
      manager.stopDeviceScan();
      resolve(device);
    };

    const timeoutId = setTimeout(() => finish(null), timeoutMs);

    manager.startDeviceScan(null, { allowDuplicates: true }, (error, device) => {
      if (finished) return;
      if (error) {
        clearTimeout(timeoutId);
        finish(null);
        return;
      }
      if (!device) return;

      const advertisedName = normalizeName(device.name || device.localName);
      if (advertisedName === normalizeName(XIAO_NAME) || advertisedName.includes('TRACKSTAR')) {
        clearTimeout(timeoutId);
        finish(device);
      }
    });
  });
};

export const scanAndConnectTrackstar = async (onData: (data: string[], label: string) => void): Promise<void> => {
  onDataReceived = onData;

  if (scanInProgress) return;
  scanInProgress = true;

  try {
    const poweredOn = await ensurePoweredOn();
    if (!poweredOn) return;

    await cleanupXiao();
    await delay(250);

    const found = await scanForTrackstarXiao();
    if (!found) {
      console.warn('⚠️ TRACKSTAR_XIAO nicht gefunden');
      return;
    }

    const connectedDevice = await manager.connectToDevice(found.id, { autoConnect: false, timeout: 15000 });
    const ready = await connectedDevice.discoverAllServicesAndCharacteristics();
    await delay(150);

    const notifySel = await findNotifyCharacteristic(ready);
    if (!notifySel) {
      console.error('❌ Keine Notify-Characteristic gefunden');
      return;
    }

    // Prefer explicit notify UUID if available.
    // If our heuristic picked a different one, it still works.
    const cmdSel = await findWriteCharacteristic(ready);
    xiaoCmdSelection = cmdSel;

    xiaoDisconnectSub = ready.onDisconnected((error, disconnected) => {
      console.warn('⚠️ XIAO disconnected:', error || disconnected?.id);
      xiaoConnected = false;
      xiaoDevice = null;
      xiaoMonitorSub?.remove();
      xiaoMonitorSub = null;
      xiaoDisconnectSub?.remove();
      xiaoDisconnectSub = null;
      xiaoCmdSelection = null;
    });

    xiaoMonitorSub = ready.monitorCharacteristicForService(
      notifySel.serviceUUID,
      notifySel.characteristicUUID,
      (error, characteristic) => {
        if (error) {
          console.error('XIAO Monitor-Fehler:', error);
          return;
        }

        if (characteristic?.value) {
          const dataArray = decodeData(characteristic.value);
          if (dataArray.length > 0 && onDataReceived) {
            onDataReceived(dataArray, 'XIAO');
          }
        }
      }
    );

    xiaoDevice = ready;
    xiaoConnected = true;
    console.log('✅ TRACKSTAR_XIAO verbunden');
  } finally {
    scanInProgress = false;
  }
};

export const sendTrackstarCommand = async (command: 'START' | 'STOP'): Promise<void> => {
  if (!xiaoDevice || !xiaoConnected || !xiaoCmdSelection) return;
  try {
    const svc = xiaoCmdSelection.serviceUUID;
    const chr = xiaoCmdSelection.characteristicUUID;
    // react-native-ble-plx expects base64 for write.
    const base64 = Buffer.from(command, 'utf8').toString('base64');
    // Prefer writeWithoutResponse, then fallback.
    try {
      await xiaoDevice.writeCharacteristicWithoutResponseForService(svc, chr, base64);
    } catch {
      await xiaoDevice.writeCharacteristicWithResponseForService(svc, chr, base64);
    }
  } catch (e) {
    console.warn('sendTrackstarCommand failed:', e);
  }
};

/**
 * Trennt die Verbindung
 */
export const disconnectDevice = async (): Promise<void> => {
  try {
    await cleanupBand('ARM');
    await cleanupBand('FOOT');
    console.log('✗ Verbindungen getrennt');
  } catch (error) {
    console.error('Fehler beim Trennen:', error);
  }
};

/**
 * Trennt und stoppt Scan
 */
export const disconnectAll = async (): Promise<void> => {
  await disconnectDevice();
  await cleanupXiao();
  manager.stopDeviceScan();
  connectingArm = false;
  connectingFoot = false;
};

export const getDeviceStatus = () => ({
  armConnected,
  footConnected,
  xiaoConnected,
  bothConnected: armConnected && footConnected,
});

