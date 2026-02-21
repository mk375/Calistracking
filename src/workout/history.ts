import RNFS from 'react-native-fs';
import type { WorkoutSummary } from './types';

const HISTORY_FILE = `${RNFS.DocumentDirectoryPath}/calistracking_workouts.json`;
const TMP_FILE = `${RNFS.DocumentDirectoryPath}/calistracking_workouts.tmp.json`;

type HistoryFile = {
  version: 1;
  workouts: WorkoutSummary[];
};

const emptyHistory = (): HistoryFile => ({ version: 1, workouts: [] });

export const loadWorkoutHistory = async (): Promise<WorkoutSummary[]> => {
  try {
    const exists = await RNFS.exists(HISTORY_FILE);
    if (!exists) return [];

    const raw = await RNFS.readFile(HISTORY_FILE, 'utf8');
    const parsed = JSON.parse(raw) as HistoryFile;
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.workouts)) return [];
    return parsed.workouts;
  } catch (e) {
    console.warn('loadWorkoutHistory failed:', e);
    return [];
  }
};

export const saveWorkoutHistory = async (workouts: WorkoutSummary[]): Promise<void> => {
  const payload: HistoryFile = { version: 1, workouts };
  const raw = JSON.stringify(payload, null, 2);
  await RNFS.writeFile(TMP_FILE, raw, 'utf8');
  await RNFS.moveFile(TMP_FILE, HISTORY_FILE);
};

export const appendWorkoutToHistory = async (workout: WorkoutSummary): Promise<WorkoutSummary[]> => {
  const existing = await loadWorkoutHistory();
  const next = [workout, ...existing];
  await saveWorkoutHistory(next);
  return next;
};

export const clearWorkoutHistory = async (): Promise<void> => {
  try {
    const exists = await RNFS.exists(HISTORY_FILE);
    if (exists) await RNFS.unlink(HISTORY_FILE);
  } catch (e) {
    console.warn('clearWorkoutHistory failed:', e);
  }
};
