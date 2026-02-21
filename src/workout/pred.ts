export type DevicePrediction = {
  millis: number;
  label: string;
  confidence?: number;
};

// CSV: PRED,millis,label,confidence
export const parsePredFromBleCsv = (values: string[]): DevicePrediction | null => {
  if (!values || values.length < 3) return null;
  if ((values[0] || '').trim().toUpperCase() !== 'PRED') return null;

  const millis = Number(values[1]);
  const label = String(values[2] ?? '').trim();
  const conf = values.length >= 4 ? Number(values[3]) : undefined;

  if (!Number.isFinite(millis) || !label) return null;

  return {
    millis,
    label,
    confidence: Number.isFinite(conf) ? conf : undefined,
  };
};
