export class RingBuffer<T> {
  private readonly capacity: number;
  private buf: T[] = [];

  constructor(capacity: number) {
    if (!Number.isFinite(capacity) || capacity <= 0) throw new Error('capacity must be > 0');
    this.capacity = capacity;
  }

  push(value: T) {
    this.buf.push(value);
    if (this.buf.length > this.capacity) {
      this.buf.shift();
    }
  }

  get length() {
    return this.buf.length;
  }

  toArray(): T[] {
    return this.buf.slice();
  }

  last(n: number): T[] {
    if (n <= 0) return [];
    if (n >= this.buf.length) return this.buf.slice();
    return this.buf.slice(this.buf.length - n);
  }

  clear() {
    this.buf = [];
  }
}
