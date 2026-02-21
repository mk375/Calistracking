import type { ImuSample } from './types';

// BLE CSV payload (from firmware):
// millis,qw,qx,qy,qz,ax,ay,az,gx,gy,gz,sysCal,gyroCal,accelCal,magCal
export const parseImuFromBleCsv = (values: string[]): ImuSample | null => {
  // Backward-compat: some send prefix like "IMU" first.
  let v = values;
  if (v.length === 16 && isNaN(Number(v[0])) && !isNaN(Number(v[1]))) {
    v = v.slice(1);
  }
  if (v.length < 11) return null;

  const millis = Number(v[0]);
  const qw = Number(v[1]);
  const qx = Number(v[2]);
  const qy = Number(v[3]);
  const qz = Number(v[4]);

  const ax = Number(v[5]);
  const ay = Number(v[6]);
  const az = Number(v[7]);

  const gx = Number(v[8]);
  const gy = Number(v[9]);
  const gz = Number(v[10]);

  if (![millis, qw, qx, qy, qz, ax, ay, az, gx, gy, gz].every(n => Number.isFinite(n))) return null;

  const sysCal = v.length >= 12 ? Number(v[11]) : undefined;
  const gyroCal = v.length >= 13 ? Number(v[12]) : undefined;
  const accelCal = v.length >= 14 ? Number(v[13]) : undefined;
  const magCal = v.length >= 15 ? Number(v[14]) : undefined;

  const cal = {
    sys: Number.isFinite(sysCal) ? sysCal : undefined,
    gyro: Number.isFinite(gyroCal) ? gyroCal : undefined,
    accel: Number.isFinite(accelCal) ? accelCal : undefined,
    mag: Number.isFinite(magCal) ? magCal : undefined,
  };

  return {
    millis,
    q: [qw, qx, qy, qz],
    a: [ax, ay, az],
    g: [gx, gy, gz],
    cal,
  };
};

// Model FEATURES order in train_dual_imu.py:
// ax,ay,az,gx,gy,gz,qw,qx,qy,qz
export const toModelFeatures = (sample: ImuSample): number[] => {
  const [ax, ay, az] = sample.a;
  const [gx, gy, gz] = sample.g;
  const [qw, qx, qy, qz] = sample.q;
  return [ax, ay, az, gx, gy, gz, qw, qx, qy, qz];
};
