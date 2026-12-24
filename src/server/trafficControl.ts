/**
 * 1 Mb/s (megabit per second) = 1,000,000 bits/s = 125,000 bytes/s.
 */
export const BYTES_PER_MBPS = 125_000;

/**
 * Token-bucket bandwidth limiter that computes the delay (in ms) needed before
 * forwarding a chunk of `bytes` to stay within a configured `maxSpeedMbps`.
 * When `maxSpeedMbps` is null, traffic is unlimited (always returns 0ms).
 */
export class BandwidthLimiter {
  private bytesPerSec: number | null;
  private tokens: number;
  private lastRefillMs: number;

  constructor(maxSpeedMbps: number | null, nowMs = Date.now()) {
    this.bytesPerSec =
      maxSpeedMbps !== null && maxSpeedMbps > 0 ? maxSpeedMbps * BYTES_PER_MBPS : null;
    this.tokens = this.bytesPerSec ?? 0;
    this.lastRefillMs = nowMs;
  }

  updateLimit(maxSpeedMbps: number | null, nowMs = Date.now()): void {
    this.bytesPerSec =
      maxSpeedMbps !== null && maxSpeedMbps > 0 ? maxSpeedMbps * BYTES_PER_MBPS : null;
    this.tokens = this.bytesPerSec ?? 0;
    this.lastRefillMs = nowMs;
  }

  /**
   * Consumes `bytes` from the bucket and returns the delay in milliseconds
   * the caller should wait before emitting/continuing reads.
   */
  consume(bytes: number, nowMs = Date.now()): number {
    if (this.bytesPerSec === null || bytes <= 0) {
      return 0;
    }

    const elapsedSec = Math.max(0, (nowMs - this.lastRefillMs) / 1000);
    // Allow a small burst (up to 1 second of tokens) for smooth TCP windowing
    this.tokens = Math.min(this.bytesPerSec, this.tokens + elapsedSec * this.bytesPerSec);
    this.lastRefillMs = nowMs;

    this.tokens -= bytes;
    if (this.tokens >= 0) {
      return 0;
    }

    const deficitBytes = -this.tokens;
    const delayMs = Math.ceil((deficitBytes / this.bytesPerSec) * 1000);
    return Math.min(delayMs, 5000);
  }
}

interface TrafficSample {
  timestampMs: number;
  bytes: number;
}

/**
 * Tracks rolling throughput in bytes/second over a sliding window (default 3s).
 */
export class ThroughputTracker {
  private samples: TrafficSample[] = [];
  private readonly windowMs: number;

  constructor(windowMs = 3000) {
    this.windowMs = windowMs;
  }

  record(bytes: number, nowMs = Date.now()): void {
    if (bytes <= 0) {
      return;
    }
    this.samples.push({ timestampMs: nowMs, bytes });
    this.prune(nowMs);
  }

  getBytesPerSecond(nowMs = Date.now()): number {
    this.prune(nowMs);
    if (this.samples.length === 0) {
      return 0;
    }
    let total = 0;
    for (const sample of this.samples) {
      total += sample.bytes;
    }
    return Math.round(total / (this.windowMs / 1000));
  }

  private prune(nowMs: number): void {
    const cutoff = nowMs - this.windowMs;
    while (this.samples.length > 0 && this.samples[0].timestampMs < cutoff) {
      this.samples.shift();
    }
  }
}
