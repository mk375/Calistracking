export const standardizeWindow = (window: number[][], mean: number[], scale: number[]): number[][] => {
  // window: [T][F]
  const out: number[][] = new Array(window.length);
  for (let t = 0; t < window.length; t++) {
    const row = window[t];
    const next: number[] = new Array(row.length);
    for (let f = 0; f < row.length; f++) {
      const denom = scale[f] || 1;
      next[f] = (row[f] - mean[f]) / denom;
    }
    out[t] = next;
  }
  return out;
};

export const softmax = (logits: number[]): number[] => {
  const max = Math.max(...logits);
  const exps = logits.map(v => Math.exp(v - max));
  const sum = exps.reduce((a, b) => a + b, 0) || 1;
  return exps.map(v => v / sum);
};

export const argmax = (arr: number[]): { index: number; value: number } => {
  let bestIdx = 0;
  let bestVal = arr[0] ?? -Infinity;
  for (let i = 1; i < arr.length; i++) {
    if (arr[i] > bestVal) {
      bestVal = arr[i];
      bestIdx = i;
    }
  }
  return { index: bestIdx, value: bestVal };
};
