import type { Band, ImuSample, WorkoutSummary } from './types';
import { RingBuffer } from './ringBuffer';
import { toModelFeatures } from './imu';
import type { Classifier, Prediction } from './classifier';
import { RepCounter } from './repCounter';

const nowMs = () => Date.now();

const makeId = (): string => `${Date.now()}_${Math.random().toString(16).slice(2)}`;

export type SessionConfig = {
  windowSize: number; // e.g. 200
  stride: number; // e.g. 20
  minConfidence: number; // e.g. 0.55
};

export type LiveState = {
  running: boolean;
  startedAt?: number;
  currentExercise: string;
  confidence?: number;
  totalReps: number;
  repsByExercise: Record<string, number>;
  modelReady: boolean;
  modelError?: string;
};

export class WorkoutSession {
  private cfg: SessionConfig;
  private classifier: Classifier | null;

  private running = false;
  private startedAt: number | null = null;

  private arm = new RingBuffer<number[]>(500);
  private foot = new RingBuffer<number[]>(500);

  private samplesSinceLastInfer = 0;
  private repCounter = new RepCounter();

  private currentExercise = '—';
  private confidence: number | undefined;

  private modelReady = false;
  private modelError: string | undefined;

  constructor(cfg: SessionConfig, classifier: Classifier | null) {
    this.cfg = cfg;
    this.classifier = classifier;
  }

  async initModel(): Promise<void> {
    if (!this.classifier) {
      this.modelReady = false;
      this.modelError = 'Kein Modell konfiguriert';
      return;
    }

    try {
      await this.classifier.init();
      this.modelReady = true;
      this.modelError = undefined;
    } catch (e: any) {
      this.modelReady = false;
      this.modelError = e?.message ?? String(e);
    }
  }

  start() {
    this.running = true;
    this.startedAt = nowMs();
    this.arm.clear();
    this.foot.clear();
    this.samplesSinceLastInfer = 0;
    this.repCounter.reset();
    this.currentExercise = '—';
    this.confidence = undefined;
  }

  stop(): WorkoutSummary | null {
    if (!this.running || !this.startedAt) return null;
    this.running = false;

    const endedAt = nowMs();
    const repsByExercise = this.repCounter.getRepsByExercise();
    const totalReps = this.repCounter.totalReps();

    return {
      id: makeId(),
      startedAt: this.startedAt,
      endedAt,
      durationMs: endedAt - this.startedAt,
      totalReps,
      repsByExercise,
    };
  }

  getLiveState(): LiveState {
    return {
      running: this.running,
      startedAt: this.startedAt ?? undefined,
      currentExercise: this.currentExercise,
      confidence: this.confidence,
      totalReps: this.repCounter.totalReps(),
      repsByExercise: this.repCounter.getRepsByExercise(),
      modelReady: this.modelReady,
      modelError: this.modelError,
    };
  }

  pushSample(band: Band, sample: ImuSample): void {
    if (!this.running) return;
    const features = toModelFeatures(sample);

    if (band === 'ARM' || band === 'XIAO') this.arm.push(features);
    if (band === 'FOOT') this.foot.push(features);

    this.samplesSinceLastInfer++;
  }

  async maybeInfer(): Promise<Prediction | null> {
    if (!this.running) return null;
    if (!this.modelReady || !this.classifier) return null;

    if (this.samplesSinceLastInfer < this.cfg.stride) return null;
    this.samplesSinceLastInfer = 0;

    const armWindow = this.arm.last(this.cfg.windowSize);
    const footWindow = this.foot.last(this.cfg.windowSize);

    // Require both streams for the trained dual-IMU model.
    if (armWindow.length < this.cfg.windowSize || footWindow.length < this.cfg.windowSize) return null;

    const pred = await this.classifier.predict(armWindow, footWindow);
    const conf = pred.confidence;

    if (conf !== undefined) {
      this.confidence = conf;
      if (conf < this.cfg.minConfidence) {
        this.currentExercise = 'unknown';
        return pred;
      }
    }

    this.currentExercise = pred.label;
    this.repCounter.update(pred.label);
    return pred;
  }
}
