import RNFS from 'react-native-fs';

/**
 * Gibt den vollständigen Pfad zur CSV-Datei zurück
 */
export const getCSVPath = (filename: string): string => {
  return `${RNFS.DocumentDirectoryPath}/${filename}`;
};

/**
 * Generiert einen neuen Dateinamen für eine Logging-Session
 * @param {string} label - Optionales Label für die Session
 */
export const generateCSVFilename = (label?: string): string => {
  const now = new Date();
  const pad = (n: number) => n.toString().padStart(2, '0');
  const date = `${now.getFullYear()}${pad(now.getMonth()+1)}${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const safeLabel = label ? `_${label.replace(/[^a-zA-Z0-9_-]/g, '')}` : '';
  return `imu_${date}_${time}${safeLabel}.csv`;
};
/**
 * Initialisiert die CSV-Datei mit Header
 */
export const initializeCSV = async (filename: string): Promise<void> => {
  try {
    const path = getCSVPath(filename);
    // Header: timestamp,band,millis,qw,qx,qy,qz,ax,ay,az,gx,gy,gz,sysCal,gyroCal,accelCal,magCal,label
    const header = 'timestamp,band,millis,qw,qx,qy,qz,ax,ay,az,gx,gy,gz,sysCal,gyroCal,accelCal,magCal,label\n';

    // Prüfe, ob Datei existiert
    const exists = await RNFS.exists(path);
    if (!exists) {
      await RNFS.writeFile(path, header, 'utf8');
      console.log(`✓ CSV-Datei erstellt: ${path}`);
    } else {
      console.log(`✓ CSV-Datei existiert bereits: ${path}`);
    }
  } catch (error) {
    console.error('Fehler beim Initialisieren der CSV:', error);
  }
};

/**
 * Hängt eine Zeile an die CSV-Datei an
 * @param {string} line - CSV-Zeile (komma-getrennte Werte)
 */
export const appendCSV = async (filename: string, line: string): Promise<void> => {
  try {
    const path = getCSVPath(filename);
    const timestamp = new Date().toISOString();
    const fullLine = `${timestamp},${line}\n`;

    await RNFS.appendFile(path, fullLine, 'utf8');
    console.log('CSV-Zeile gespeichert');
  } catch (error) {
    console.error('Fehler beim Schreiben in CSV:', error);
  }
};

/**
 * Liest die aktuelle CSV-Datei
 */
export const readCSV = async (filename: string): Promise<string | null> => {
  try {
    const path = getCSVPath(filename);
    const exists = await RNFS.exists(path);
    if (!exists) {
      return 'CSV-Datei existiert nicht';
    }
    const content = await RNFS.readFile(path, 'utf8');
    return content;
  } catch (error) {
    console.error('Fehler beim Lesen der CSV:', error);
    return null;
  }
};

/**
 * Löscht die CSV-Datei
 */
export const deleteCSV = async (filename: string): Promise<void> => {
  try {
    const path = getCSVPath(filename);
    const exists = await RNFS.exists(path);
    if (exists) {
      await RNFS.unlink(path);
      console.log('CSV-Datei gelöscht');
    }
  } catch (error) {
    console.error('Fehler beim Löschen der CSV:', error);
  }
};

/**
 * Exportiert CSV als Share-Dialog (iOS)
 */
export const shareCSV = async (filename: string): Promise<string | null> => {
  try {
    const path = getCSVPath(filename);
    const exists = await RNFS.exists(path);
    if (!exists) {
      console.log('CSV-Datei existiert nicht');
      return null;
    }

    // iOS: Share-Dialog mit Datei-URL
    // Android: Ähnlich via Share.share()
    return path;
  } catch (error) {
    console.error('Fehler beim Export:', error);
    return null;
  }
};
/**
 * Listet alle CSV-Dateien im Dokumentenverzeichnis auf
 */
export const listCSVFiles = async (): Promise<string[]> => {
  try {
    const files = await RNFS.readDir(RNFS.DocumentDirectoryPath);
    return files.filter(f => f.isFile() && f.name.endsWith('.csv')).map(f => f.name);
  } catch (error) {
    console.error('Fehler beim Auflisten der CSV-Dateien:', error);
    return [];
  }
};
