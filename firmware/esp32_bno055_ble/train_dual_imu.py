"""
Dual IMU Workout Recognition
ARM + FOOT BNO055 data
CNN + BiLSTM Architecture

Author: You :)
"""

from __future__ import annotations

import argparse
import json
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd
import torch
import torch.nn as nn
from torch.utils.data import Dataset, DataLoader
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import LabelEncoder, StandardScaler

# ==============================
@dataclass(frozen=True)
class Config:
    csv_path: str = "imu.csv"
    window_size: int = 200      # ~2s @100Hz
    stride: int = 100
    batch_size: int = 32
    epochs: int = 20
    lr: float = 1e-3
    seed: int = 42
    sync_tolerance_ms: int = 40  # max. Zeitdifferenz ARM<->FOOT pro Sample
    val_size: float = 0.2
    out_dir: str = "artifacts"

    # Optional: Filtere Samples nach Kalibrierung.
    # Empfehlung: sys>=2 und gyro>=2 ist meist ein guter Kompromiss.
    # sys==3 ist ideal, kann aber in manchen Umgebungen lange dauern.
    min_sys_cal: int | None = 2
    min_gyro_cal: int | None = 2
    min_accel_cal: int | None = None
    min_mag_cal: int | None = None

FEATURES = [
    "ax","ay","az",
    "gx","gy","gz",
    "qw","qx","qy","qz"
]

DEVICE = "cuda" if torch.cuda.is_available() else "cpu"


# ==============================
# DATA PROCESSING
# ==============================

REQUIRED_COLUMNS = {"timestamp", "band", "label", "millis", *FEATURES}

CAL_COLUMNS = ["sysCal", "gyroCal", "accelCal", "magCal"]


def _set_seeds(seed: int) -> None:
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


def load_data(path: str) -> tuple[pd.DataFrame, pd.DataFrame]:
    df = pd.read_csv(path)

    missing = REQUIRED_COLUMNS.difference(df.columns)
    if missing:
        raise ValueError(f"CSV fehlt Spalten: {sorted(missing)}")

    df = df.copy()
    df["band"] = df["band"].astype(str).str.upper().str.strip()
    df["label"] = df["label"].astype(str)

    # timestamp robust parsen
    df["timestamp_dt"] = pd.to_datetime(df["timestamp"], errors="coerce", utc=True)
    df = df.dropna(subset=["timestamp_dt"]).reset_index(drop=True)
    df = df.sort_values("timestamp_dt").reset_index(drop=True)

    # numerische Features erzwingen
    for col in ["millis", *FEATURES]:
        df[col] = pd.to_numeric(df[col], errors="coerce")

    # Kalibrierung (optional)
    for col in CAL_COLUMNS:
        if col in df.columns:
            df[col] = pd.to_numeric(df[col], errors="coerce")

    # NaNs raus (oder alternativ ffill/interp)
    df = df.dropna(subset=["millis", *FEATURES]).reset_index(drop=True)

    arm = df[df["band"] == "ARM"].reset_index(drop=True)
    foot = df[df["band"] == "FOOT"].reset_index(drop=True)

    if len(arm) == 0 or len(foot) == 0:
        raise ValueError("ARM oder FOOT Daten fehlen in der CSV")

    return arm, foot


def align_by_timestamp(
    arm: pd.DataFrame,
    foot: pd.DataFrame,
    tolerance_ms: int,
) -> pd.DataFrame:
    """Align ARM rows with nearest FOOT row by phone timestamp."""

    arm_sorted = arm.sort_values("timestamp_dt").reset_index(drop=True)
    foot_sorted = foot.sort_values("timestamp_dt").reset_index(drop=True)

    aligned = pd.merge_asof(
        arm_sorted,
        foot_sorted,
        on="timestamp_dt",
        direction="nearest",
        tolerance=pd.Timedelta(milliseconds=tolerance_ms),
        suffixes=("_arm", "_foot"),
    )

    # Rows ohne FOOT-Match verwerfen
    required_foot = [f"{c}_foot" for c in FEATURES]
    aligned = aligned.dropna(subset=required_foot).reset_index(drop=True)

    return aligned


def create_windows(data: np.ndarray, window: int, stride: int) -> np.ndarray:
    if len(data) < window:
        return np.zeros((0, window, data.shape[1]), dtype=np.float32)
    windows = []
    for i in range(0, len(data) - window + 1, stride):
        windows.append(data[i : i + window])
    return np.asarray(windows, dtype=np.float32)


def prepare_dataset(cfg: Config):
    arm, foot = load_data(cfg.csv_path)
    aligned = align_by_timestamp(arm, foot, tolerance_ms=cfg.sync_tolerance_ms)

    # Optional: Kalibrierungsfilter (wenn Spalten vorhanden)
    has_cal = all((f"{c}_arm" in aligned.columns and f"{c}_foot" in aligned.columns) for c in CAL_COLUMNS)
    if (cfg.min_sys_cal is not None or cfg.min_gyro_cal is not None or cfg.min_accel_cal is not None or cfg.min_mag_cal is not None):
        if not has_cal:
            print("WARN: Calibration-Spalten fehlen in CSV – Filter wird übersprungen")
        else:
            before = len(aligned)

            def _apply_min(col: str, min_val: int | None) -> pd.Series:
                if min_val is None:
                    return pd.Series([True] * len(aligned))
                return (aligned[f"{col}_arm"] >= min_val) & (aligned[f"{col}_foot"] >= min_val)

            mask = (
                _apply_min("sysCal", cfg.min_sys_cal)
                & _apply_min("gyroCal", cfg.min_gyro_cal)
                & _apply_min("accelCal", cfg.min_accel_cal)
                & _apply_min("magCal", cfg.min_mag_cal)
            )

            aligned = aligned[mask].reset_index(drop=True)
            after = len(aligned)
            dropped = before - after
            print(f"Calibration filter: kept {after}/{before} (dropped {dropped})")

    arm_data = aligned[[f"{c}_arm" for c in FEATURES]].to_numpy(dtype=np.float32)
    foot_data = aligned[[f"{c}_foot" for c in FEATURES]].to_numpy(dtype=np.float32)
    labels = aligned["label_arm"].astype(str).to_numpy()

    X_arm = create_windows(arm_data, cfg.window_size, cfg.stride)
    X_foot = create_windows(foot_data, cfg.window_size, cfg.stride)

    # window label = majority label
    y = []
    for i in range(0, len(labels) - cfg.window_size + 1, cfg.stride):
        window_labels = labels[i : i + cfg.window_size]
        values, counts = np.unique(window_labels, return_counts=True)
        y.append(values[int(np.argmax(counts))])
    y = np.asarray(y)

    if len(y) == 0:
        raise ValueError("Nicht genug Daten für ein einziges Fenster – WINDOW_SIZE reduzieren oder mehr Daten sammeln")

    encoder = LabelEncoder()
    y_encoded = encoder.fit_transform(y)

    # Train/Val Split (Index-basiert auf Fenstern)
    idx = np.arange(len(y_encoded))
    train_idx, val_idx = train_test_split(
        idx,
        test_size=cfg.val_size,
        random_state=cfg.seed,
        shuffle=True,
        stratify=y_encoded if len(np.unique(y_encoded)) > 1 else None,
    )

    X_arm_train, X_arm_val = X_arm[train_idx], X_arm[val_idx]
    X_foot_train, X_foot_val = X_foot[train_idx], X_foot[val_idx]
    y_train, y_val = y_encoded[train_idx], y_encoded[val_idx]

    # Normalisierung pro Stream (fit nur auf Train)
    arm_scaler = StandardScaler()
    foot_scaler = StandardScaler()

    arm_scaler.fit(X_arm_train.reshape(-1, X_arm_train.shape[-1]))
    foot_scaler.fit(X_foot_train.reshape(-1, X_foot_train.shape[-1]))

    def scale_windows(windows: np.ndarray, scaler: StandardScaler) -> np.ndarray:
        flat = windows.reshape(-1, windows.shape[-1])
        flat = scaler.transform(flat)
        return flat.reshape(windows.shape).astype(np.float32)

    X_arm_train = scale_windows(X_arm_train, arm_scaler)
    X_arm_val = scale_windows(X_arm_val, arm_scaler)
    X_foot_train = scale_windows(X_foot_train, foot_scaler)
    X_foot_val = scale_windows(X_foot_val, foot_scaler)

    return (X_arm_train, X_foot_train, y_train), (X_arm_val, X_foot_val, y_val), encoder, arm_scaler, foot_scaler


# ==============================
# DATASET CLASS
# ==============================

class IMUDataset(Dataset):

    def __init__(self, arm, foot, labels):
        self.arm = torch.tensor(arm, dtype=torch.float32)
        self.foot = torch.tensor(foot, dtype=torch.float32)
        self.labels = torch.tensor(labels, dtype=torch.long)

    def __len__(self):
        return len(self.labels)

    def __getitem__(self, idx):
        return self.arm[idx], self.foot[idx], self.labels[idx]


# ==============================
# MODEL
# ==============================

class IMUStream(nn.Module):

    def __init__(self):
        super().__init__()

        self.cnn = nn.Sequential(
            nn.Conv1d(10, 32, kernel_size=5, padding=2),
            nn.ReLU(),
            nn.MaxPool1d(2),

            nn.Conv1d(32, 64, kernel_size=5, padding=2),
            nn.ReLU(),
            nn.MaxPool1d(2)
        )

        self.lstm = nn.LSTM(
            input_size=64,
            hidden_size=64,
            batch_first=True,
            bidirectional=True
        )

    def forward(self, x):
        # [B,T,F] -> [B,F,T]
        x = x.permute(0,2,1)
        x = self.cnn(x)
        x = x.permute(0,2,1)

        x,_ = self.lstm(x)
        return x[:,-1,:]


class DualIMUNet(nn.Module):

    def __init__(self, num_classes):
        super().__init__()

        self.arm_stream = IMUStream()
        self.foot_stream = IMUStream()

        self.fc = nn.Sequential(
            nn.Linear(256,128),
            nn.ReLU(),
            nn.Dropout(0.3),
            nn.Linear(128,num_classes)
        )

    def forward(self, arm, foot):
        a = self.arm_stream(arm)
        f = self.foot_stream(foot)

        x = torch.cat([a,f], dim=1)
        return self.fc(x)


# ==============================
# TRAINING
# ==============================

def train():
    raise RuntimeError("train() benötigt jetzt ein Config-Objekt. Nutze train_model(cfg).")


def _eval_accuracy(model: nn.Module, loader: DataLoader) -> float:
    model.eval()
    correct = 0
    total = 0
    with torch.no_grad():
        for arm, foot, labels in loader:
            arm = arm.to(DEVICE)
            foot = foot.to(DEVICE)
            labels = labels.to(DEVICE)
            preds = model(arm, foot)
            _, predicted = torch.max(preds, 1)
            correct += (predicted == labels).sum().item()
            total += labels.size(0)
    return (correct / total) if total else 0.0


def train_model(cfg: Config):
    _set_seeds(cfg.seed)
    out_dir = Path(cfg.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    print("Loading + preparing dataset...")
    (X_arm_train, X_foot_train, y_train), (X_arm_val, X_foot_val, y_val), encoder, arm_scaler, foot_scaler = prepare_dataset(cfg)

    if len(np.unique(y_train)) < 2:
        print("WARN: Nur 1 Klasse im Training – Modell kann nicht sinnvoll lernen. Mehr Labels sammeln.")

    train_ds = IMUDataset(X_arm_train, X_foot_train, y_train)
    val_ds = IMUDataset(X_arm_val, X_foot_val, y_val)

    train_loader = DataLoader(train_ds, batch_size=cfg.batch_size, shuffle=True)
    val_loader = DataLoader(val_ds, batch_size=cfg.batch_size, shuffle=False)

    model = DualIMUNet(num_classes=len(encoder.classes_)).to(DEVICE)
    loss_fn = nn.CrossEntropyLoss()
    optimizer = torch.optim.Adam(model.parameters(), lr=cfg.lr)

    print("Training started...")
    for epoch in range(cfg.epochs):
        model.train()
        total_loss = 0.0

        for arm, foot, labels in train_loader:
            arm = arm.to(DEVICE)
            foot = foot.to(DEVICE)
            labels = labels.to(DEVICE)

            preds = model(arm, foot)
            loss = loss_fn(preds, labels)

            optimizer.zero_grad()
            loss.backward()
            optimizer.step()

            total_loss += float(loss.item())

        train_acc = _eval_accuracy(model, train_loader)
        val_acc = _eval_accuracy(model, val_loader)
        print(f"Epoch {epoch+1}/{cfg.epochs} | Loss {total_loss:.3f} | TrainAcc {train_acc:.3f} | ValAcc {val_acc:.3f}")

    # Save artifacts
    model_path = out_dir / "dual_imu_model.pt"
    torch.save(model.state_dict(), model_path)

    encoder_path = out_dir / "label_encoder.json"
    encoder_path.write_text(json.dumps({"classes": encoder.classes_.tolist()}, ensure_ascii=False, indent=2), encoding="utf-8")

    scaler_path = out_dir / "scalers.json"
    scaler_path.write_text(
        json.dumps(
            {
                "arm": {"mean": arm_scaler.mean_.tolist(), "scale": arm_scaler.scale_.tolist()},
                "foot": {"mean": foot_scaler.mean_.tolist(), "scale": foot_scaler.scale_.tolist()},
                "features": FEATURES,
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )

    print(f"Saved model to: {model_path}")
    print(f"Saved encoder to: {encoder_path}")
    print(f"Saved scalers to: {scaler_path}")

    return model, encoder


# ==============================
# REP COUNTER
# ==============================

class RepCounter:

    def __init__(self):
        self.prev_state = "idle"
        self.reps = 0

    def update(self, state):

        if self.prev_state == "pushup_down" and state == "pushup_up":
            self.reps += 1

        self.prev_state = state
        return self.reps


# ==============================
# MAIN
# ==============================

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Train Dual-IMU (ARM+FOOT) classifier from CSV")
    parser.add_argument("--csv", default=Config.csv_path, help="Path to CSV exported from the app")
    parser.add_argument("--out", default=Config.out_dir, help="Output directory for artifacts")
    parser.add_argument("--window", type=int, default=Config.window_size, help="Window size in samples")
    parser.add_argument("--stride", type=int, default=Config.stride, help="Stride in samples")
    parser.add_argument("--epochs", type=int, default=Config.epochs, help="Training epochs")
    parser.add_argument("--batch", type=int, default=Config.batch_size, help="Batch size")
    parser.add_argument("--lr", type=float, default=Config.lr, help="Learning rate")
    parser.add_argument("--tol-ms", type=int, default=Config.sync_tolerance_ms, help="ARM/FOOT sync tolerance in ms")
    parser.add_argument("--seed", type=int, default=Config.seed, help="Random seed")
    parser.add_argument("--min-sys", type=int, default=Config.min_sys_cal if Config.min_sys_cal is not None else -1, help="Min sysCal (both bands). -1 disables")
    parser.add_argument("--min-gyro", type=int, default=Config.min_gyro_cal if Config.min_gyro_cal is not None else -1, help="Min gyroCal (both bands). -1 disables")
    parser.add_argument("--min-acc", type=int, default=Config.min_accel_cal if Config.min_accel_cal is not None else -1, help="Min accelCal (both bands). -1 disables")
    parser.add_argument("--min-mag", type=int, default=Config.min_mag_cal if Config.min_mag_cal is not None else -1, help="Min magCal (both bands). -1 disables")
    args = parser.parse_args()

    def _arg_to_optional_min(v: int) -> int | None:
        return None if v < 0 else v

    cfg = Config(
        csv_path=args.csv,
        out_dir=args.out,
        window_size=args.window,
        stride=args.stride,
        epochs=args.epochs,
        batch_size=args.batch,
        lr=args.lr,
        sync_tolerance_ms=args.tol_ms,
        seed=args.seed,
        min_sys_cal=_arg_to_optional_min(args.min_sys),
        min_gyro_cal=_arg_to_optional_min(args.min_gyro),
        min_accel_cal=_arg_to_optional_min(args.min_acc),
        min_mag_cal=_arg_to_optional_min(args.min_mag),
    )

    train_model(cfg)
    print("Training finished.")