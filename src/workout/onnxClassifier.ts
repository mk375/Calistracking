import type { Classifier, Prediction } from './classifier';
import { argmax, softmax, standardizeWindow } from './preprocess';
import { loadModelAssetsFromDocuments } from './modelAssets';

let ort: any;
try {
  // Optional dependency: only required if you want on-device inference.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  ort = require('onnxruntime-react-native');
} catch {
  ort = null;
}

const flatten = (window: number[][]): number[] => {
  const out: number[] = [];
  for (const row of window) out.push(...row);
  return out;
};

export class OnnxDualImuClassifier implements Classifier {
  private session: any | null = null;
  private classes: string[] = [];
  private armMean: number[] = [];
  private armScale: number[] = [];
  private footMean: number[] = [];
  private footScale: number[] = [];

  async init(): Promise<void> {
    if (!ort) {
      throw new Error('onnxruntime-react-native is not installed. Add it to dependencies to enable model inference.');
    }

    const assets = await loadModelAssetsFromDocuments();
    this.classes = assets.classes;
    this.armMean = assets.arm.mean;
    this.armScale = assets.arm.scale;
    this.footMean = assets.foot.mean;
    this.footScale = assets.foot.scale;

    this.session = await ort.InferenceSession.create(assets.onnxPath);
  }

  async predict(armWindow: number[][], footWindow: number[][]): Promise<Prediction> {
    if (!this.session) throw new Error('Classifier not initialized');

    const armScaled = standardizeWindow(armWindow, this.armMean, this.armScale);
    const footScaled = standardizeWindow(footWindow, this.footMean, this.footScale);

    const T = armScaled.length;
    const F = armScaled[0]?.length ?? 0;
    if (T === 0 || F === 0) return { label: 'unknown' };

    // ONNX expects float32 tensors. Shape: [1, T, F]
    const armData = new Float32Array(flatten(armScaled));
    const footData = new Float32Array(flatten(footScaled));

    const feeds: Record<string, any> = {
      arm: new ort.Tensor('float32', armData, [1, T, F]),
      foot: new ort.Tensor('float32', footData, [1, T, F]),
    };

    const results = await this.session.run(feeds);

    // We exported with output name 'logits'
    const output = results.logits ?? Object.values(results)[0];
    const logits = Array.from(output.data as Float32Array);

    const probs = softmax(logits);
    const best = argmax(probs);

    return {
      label: this.classes[best.index] ?? `class_${best.index}`,
      confidence: best.value,
    };
  }
}
