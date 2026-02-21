import RNFS from 'react-native-fs';

export type ModelAssets = {
  onnxPath: string;
  classes: string[];
  arm: { mean: number[]; scale: number[] };
  foot: { mean: number[]; scale: number[] };
};

// We keep model artifacts in the app Documents folder so onnxruntime can open them.
// The user generates artifacts via tools/export_onnx.py and then copies them into the app.
const ASSET_DIR = `${RNFS.DocumentDirectoryPath}/trackstar_model`;

export const getModelAssetPaths = () => ({
  dir: ASSET_DIR,
  onnx: `${ASSET_DIR}/dual_imu_model.onnx`,
  encoder: `${ASSET_DIR}/label_encoder.json`,
  scalers: `${ASSET_DIR}/scalers.json`,
});

export const loadModelAssetsFromDocuments = async (): Promise<ModelAssets> => {
  const p = getModelAssetPaths();

  const [onnxExists, encExists, scalExists] = await Promise.all([
    RNFS.exists(p.onnx),
    RNFS.exists(p.encoder),
    RNFS.exists(p.scalers),
  ]);

  if (!onnxExists || !encExists || !scalExists) {
    throw new Error(
      `Model artifacts missing. Expected in ${p.dir}: dual_imu_model.onnx, label_encoder.json, scalers.json`
    );
  }

  const encoderRaw = await RNFS.readFile(p.encoder, 'utf8');
  const scalerRaw = await RNFS.readFile(p.scalers, 'utf8');

  const encoder = JSON.parse(encoderRaw) as { classes: string[] };
  const scalers = JSON.parse(scalerRaw) as {
    arm: { mean: number[]; scale: number[] };
    foot: { mean: number[]; scale: number[] };
    features?: string[];
  };

  if (!encoder?.classes?.length) throw new Error('label_encoder.json invalid (missing classes)');
  if (!scalers?.arm?.mean?.length || !scalers?.arm?.scale?.length) throw new Error('scalers.json invalid (arm)');
  if (!scalers?.foot?.mean?.length || !scalers?.foot?.scale?.length) throw new Error('scalers.json invalid (foot)');

  return {
    onnxPath: p.onnx,
    classes: encoder.classes,
    arm: scalers.arm,
    foot: scalers.foot,
  };
};
