const splitSuffix = (label: string): { base: string; suffix: string } => {
  const parts = label.split('_');
  if (parts.length <= 1) return { base: label, suffix: '' };
  const suffix = parts[parts.length - 1];
  const base = parts.slice(0, -1).join('_');
  return { base, suffix };
};

export class RepCounter {
  private prevLabel: string | null = null;
  private repsByExercise: Record<string, number> = {};

  update(currentLabel: string): { totalReps: number; repsByExercise: Record<string, number> } {
    const label = (currentLabel || '').trim();
    if (!label) {
      return { totalReps: this.totalReps(), repsByExercise: { ...this.repsByExercise } };
    }

    if (this.prevLabel) {
      const a = splitSuffix(this.prevLabel);
      const b = splitSuffix(label);

      // Generic pattern: <exercise>_down -> <exercise>_up counts 1 rep.
      if (a.base === b.base && a.suffix === 'down' && (b.suffix === 'up' || b.suffix === 'top')) {
        this.repsByExercise[a.base] = (this.repsByExercise[a.base] || 0) + 1;
      }
    }

    this.prevLabel = label;
    return { totalReps: this.totalReps(), repsByExercise: { ...this.repsByExercise } };
  }

  totalReps(): number {
    return Object.values(this.repsByExercise).reduce((a, b) => a + b, 0);
  }

  getRepsByExercise(): Record<string, number> {
    return { ...this.repsByExercise };
  }

  reset() {
    this.prevLabel = null;
    this.repsByExercise = {};
  }
}
