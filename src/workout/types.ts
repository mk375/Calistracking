export type Band = 'ARM' | 'FOOT' | 'XIAO';

export type ImuSample = {
  millis: number;
  // quaternion (w,x,y,z)
  q: [number, number, number, number];
  // linear acceleration (m/s^2)
  a: [number, number, number];
  // gyroscope (rad/s)
  g: [number, number, number];
  // calibration (optional)
  cal?: {
    sys?: number;
    gyro?: number;
    accel?: number;
    mag?: number;
  };
};

export type WorkoutEvent = {
  ts: number; // epoch ms
  exercise: string;
  reps: number;
  confidence?: number;
};

export type WorkoutSummary = {
  id: string;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  totalReps: number;
  repsByExercise: Record<string, number>;
};
