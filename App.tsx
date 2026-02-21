import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  PermissionsAndroid,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { disconnectAll, getDeviceStatus, scanAndConnectTrackstar, sendTrackstarCommand } from './src/connect';
import { manager } from './src/ble';

import { appendWorkoutToHistory, clearWorkoutHistory, loadWorkoutHistory } from './src/workout/history';
import { parsePredFromBleCsv } from './src/workout/pred';
import { RepCounter } from './src/workout/repCounter';
import type { WorkoutSummary } from './src/workout/types';

type Tab = 'workout' | 'history';

type LiveState = {
  running: boolean;
  startedAt?: number;
  currentExercise: string;
  confidence?: number;
  totalReps: number;
  repsByExercise: Record<string, number>;
};

function App() {
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="dark-content" backgroundColor="#f5f5f5" />
      <AppContent />
    </SafeAreaProvider>
  );
}

function AppContent() {
  const insets = useSafeAreaInsets();

  const [tab, setTab] = useState<Tab>('workout');
  const [scanning, setScanning] = useState(false);

  const [xiaoConnected, setXiaoConnected] = useState(false);

  const [history, setHistory] = useState<WorkoutSummary[]>([]);
  const [live, setLive] = useState<LiveState>({
    running: false,
    startedAt: undefined,
    currentExercise: '—',
    confidence: undefined,
    totalReps: 0,
    repsByExercise: {},
  });

  const liveRef = useRef(live);
  useEffect(() => {
    liveRef.current = live;
  }, [live]);

  const repCounterRef = useRef(new RepCounter());

  const requestBluetoothPermissions = async () => {
    try {
      if (Platform.OS === 'ios') return;

      if (Platform.OS === 'android') {
        const androidVersion = Platform.Version as number;
        if (androidVersion >= 31) {
          const result = await PermissionsAndroid.requestMultiple([
            PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
            PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
            PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
          ]);

          if (
            result['android.permission.BLUETOOTH_SCAN'] !== 'granted' ||
            result['android.permission.BLUETOOTH_CONNECT'] !== 'granted'
          ) {
            Alert.alert('Fehler', 'Bluetooth-Permissions nicht gewährt!');
          }
        }
      }
    } catch (error) {
      console.error('Permission Error:', error);
    }
  };

  useEffect(() => {
    requestBluetoothPermissions();
    manager.state().then(state => console.log('BLE State:', state));
    loadWorkoutHistory().then(setHistory);
  }, []);

  useEffect(() => {
    const statusInterval = setInterval(() => {
      const status = getDeviceStatus() as any;
      setXiaoConnected(!!status.xiaoConnected);
    }, 500);

    return () => clearInterval(statusInterval);
  }, []);

  const handleConnect = async () => {
    setScanning(true);
    try {
      await scanAndConnectTrackstar((dataArray) => {
        const pred = parsePredFromBleCsv(dataArray);
        if (!pred) return;

        if (!liveRef.current.running) return;

        const repState = repCounterRef.current.update(pred.label);
        setLive(prev => ({
          ...prev,
          currentExercise: pred.label,
          confidence: pred.confidence,
          totalReps: repState.totalReps,
          repsByExercise: repState.repsByExercise,
        }));
      });
    } catch (error) {
      Alert.alert('Fehler', `Connect-Fehler: ${error}`);
    } finally {
      setScanning(false);
    }
  };

  const handleDisconnect = async () => {
    await disconnectAll();
  };

  const handleStartStopWorkout = async () => {
    if (!live.running) {
      const status = getDeviceStatus() as any;
      if (!status.xiaoConnected) {
        Alert.alert('Fehler', 'TRACKSTAR_XIAO muss verbunden sein.');
        return;
      }

      repCounterRef.current.reset();
      setLive({
        running: true,
        startedAt: Date.now(),
        currentExercise: '—',
        confidence: undefined,
        totalReps: 0,
        repsByExercise: {},
      });

      await sendTrackstarCommand('START');
      return;
    }

    await sendTrackstarCommand('STOP');

    const endedAt = Date.now();
    const startedAt = live.startedAt ?? endedAt;
    const repsByExercise = repCounterRef.current.getRepsByExercise();
    const totalReps = repCounterRef.current.totalReps();

    const summary: WorkoutSummary = {
      id: `${startedAt}_${Math.random().toString(16).slice(2)}`,
      startedAt,
      endedAt,
      durationMs: Math.max(0, endedAt - startedAt),
      totalReps,
      repsByExercise,
    };

    setLive(prev => ({ ...prev, running: false }));

    const nextHistory = await appendWorkoutToHistory(summary);
    setHistory(nextHistory);
    setTab('history');
  };

  const handleClearHistory = async () => {
    Alert.alert('Historie löschen?', 'Alle gespeicherten Workouts werden gelöscht.', [
      { text: 'Abbrechen', style: 'cancel' },
      {
        text: 'Löschen',
        style: 'destructive',
        onPress: async () => {
          await clearWorkoutHistory();
          setHistory([]);
        },
      },
    ]);
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}> 
      <Text style={styles.title}>Calistracking</Text>

      <View style={styles.tabs}>
        <TabButton label="Workout" active={tab === 'workout'} onPress={() => setTab('workout')} style={styles.tabLeft} />
        <TabButton label="Historie" active={tab === 'history'} onPress={() => setTab('history')} style={styles.tabRight} />
      </View>

      {tab === 'workout' ? (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Verbindung</Text>
          <Text style={styles.rowText}>XIAO: {xiaoConnected ? '✅' : '❌'}</Text>

          <View style={styles.rowButtons}>
            <PrimaryButton title={scanning ? 'Verbinde…' : 'Verbinden'} onPress={handleConnect} disabled={scanning} />
            <SecondaryButton title="Trennen" onPress={handleDisconnect} />
          </View>

          <View style={styles.divider} />

          <Text style={styles.sectionTitle}>Workout</Text>
          <Text style={styles.metricLabel}>Aktuelle Übung</Text>
          <Text style={styles.metricValue}>{live.currentExercise}</Text>

          <View style={styles.metricRow}>
            <View style={styles.metricCol}>
              <Text style={styles.metricLabel}>Reps</Text>
              <Text style={styles.metricValue}>{live.totalReps}</Text>
            </View>
          </View>

          {typeof live.confidence === 'number' ? (
            <Text style={styles.rowText}>Confidence: {live.confidence.toFixed(2)}</Text>
          ) : null}

          <View style={styles.rowButtons}>
            <PrimaryButton
              title={live.running ? 'Workout beenden' : 'Workout starten'}
              onPress={handleStartStopWorkout}
              disabled={scanning}
            />
          </View>

          <View style={styles.divider} />

          <Text style={styles.sectionTitle}>Reps pro Übung</Text>
          <ScrollView style={styles.smallScroll}>
            {Object.keys(live.repsByExercise).length === 0 ? (
              <Text style={styles.rowText}>—</Text>
            ) : (
              Object.entries(live.repsByExercise)
                .sort((a, b) => b[1] - a[1])
                .map(([k, v]) => (
                  <Text key={k} style={styles.rowText}>
                    {k}: {v}
                  </Text>
                ))
            )}
          </ScrollView>
        </View>
      ) : (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Workout Historie</Text>

          <View style={styles.rowButtons}>
            <SecondaryButton title="Historie löschen" onPress={handleClearHistory} />
          </View>

          <ScrollView style={styles.historyScroll}>
            {history.length === 0 ? (
              <Text style={styles.rowText}>Noch keine Workouts gespeichert.</Text>
            ) : (
              history.map(w => (
                <View key={w.id} style={styles.historyItem}>
                  <Text style={styles.historyTitle}>
                    {new Date(w.startedAt).toLocaleString()} · {Math.round(w.durationMs / 1000)}s
                  </Text>
                  <Text style={styles.rowText}>Total Reps: {w.totalReps}</Text>
                  <Text style={styles.rowText}>
                    {Object.entries(w.repsByExercise)
                      .sort((a, b) => b[1] - a[1])
                      .slice(0, 3)
                      .map(([k, v]) => `${k}=${v}`)
                      .join(' · ') || '—'}
                  </Text>
                </View>
              ))
            )}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

function TabButton({
  label,
  active,
  onPress,
  style,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  style?: any;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={[styles.tabButton, style, active ? styles.tabButtonActive : null]}
    >
      <Text style={[styles.tabText, active ? styles.tabTextActive : null]}>{label}</Text>
    </TouchableOpacity>
  );
}

function PrimaryButton({
  title,
  onPress,
  disabled,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={!!disabled}
      style={[styles.primaryButton, disabled ? styles.buttonDisabled : null]}
    >
      <Text style={styles.primaryButtonText}>{title}</Text>
    </TouchableOpacity>
  );
}

function SecondaryButton({
  title,
  onPress,
}: {
  title: string;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity onPress={onPress} style={styles.secondaryButton}>
      <Text style={styles.secondaryButtonText}>{title}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
    padding: 12,
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    marginBottom: 10,
    color: '#000',
  },
  tabs: {
    flexDirection: 'row',
    marginBottom: 10,
  },
  tabLeft: {
    marginRight: 8,
  },
  tabRight: {
    marginLeft: 8,
  },
  tabButton: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#ffffff',
    alignItems: 'center',
  },
  tabButtonActive: {
    backgroundColor: '#000000',
  },
  tabText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#000000',
  },
  tabTextActive: {
    color: '#ffffff',
  },
  card: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 14,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 6,
    color: '#000000',
  },
  rowText: {
    color: '#333333',
    marginBottom: 6,
  },
  divider: {
    height: 1,
    backgroundColor: '#dddddd',
    marginVertical: 12,
  },
  rowButtons: {
    flexDirection: 'row',
    marginTop: 6,
  },
  primaryButton: {
    flex: 1,
    backgroundColor: '#000000',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  primaryButtonText: {
    color: '#ffffff',
    fontWeight: '800',
  },
  secondaryButton: {
    marginLeft: 10,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: '#eeeeee',
    alignItems: 'center',
  },
  secondaryButtonText: {
    color: '#000000',
    fontWeight: '800',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  metricRow: {
    flexDirection: 'row',
    marginTop: 6,
    marginBottom: 6,
  },
  metricCol: {
    flex: 1,
  },
  metricLabel: {
    fontSize: 12,
    color: '#666666',
    fontWeight: '700',
  },
  metricValue: {
    fontSize: 30,
    fontWeight: '900',
    color: '#000000',
  },
  smallScroll: {
    maxHeight: 110,
  },
  historyScroll: {
    marginTop: 10,
  },
  historyItem: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#dddddd',
  },
  historyTitle: {
    fontWeight: '900',
    color: '#000000',
    marginBottom: 4,
  },
});

export default App;
