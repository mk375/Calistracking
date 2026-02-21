export type Prediction = {
  label: string;
  confidence?: number;
};

export interface Classifier {
  init(): Promise<void>;
  predict(armWindow: number[][], footWindow: number[][]): Promise<Prediction>;
}
