const DEFAULT_EPOCH = 1_704_067_200_000n; // 2024-01-01T00:00:00.000Z
const WORKER_ID_BITS = 10n;
const SEQUENCE_BITS = 12n;
const MAX_WORKER_ID = (1n << WORKER_ID_BITS) - 1n;
const MAX_SEQUENCE = (1n << SEQUENCE_BITS) - 1n;
const WORKER_SHIFT = SEQUENCE_BITS;
const TIMESTAMP_SHIFT = WORKER_ID_BITS + SEQUENCE_BITS;

export interface SnowflakeIdGeneratorOptions {
  workerId?: number;
  epochMs?: bigint;
  now?: () => number;
}

export class SnowflakeIdGenerator {
  private readonly workerId: bigint;
  private readonly epochMs: bigint;
  private readonly now: () => number;
  private lastTimestamp = -1n;
  private sequence = 0n;

  constructor(options: SnowflakeIdGeneratorOptions = {}) {
    const workerId = BigInt(options.workerId ?? 1);
    if (workerId < 0n || workerId > MAX_WORKER_ID) {
      throw new Error(`SNOWFLAKE_WORKER_ID must be between 0 and ${MAX_WORKER_ID.toString()}`);
    }
    this.workerId = workerId;
    this.epochMs = options.epochMs ?? DEFAULT_EPOCH;
    this.now = options.now ?? Date.now;
  }

  nextId(): bigint {
    let timestamp = BigInt(this.now());
    if (timestamp < this.lastTimestamp) {
      throw new Error(`Clock moved backwards while generating Snowflake ID: ${timestamp} < ${this.lastTimestamp}`);
    }

    if (timestamp === this.lastTimestamp) {
      this.sequence = (this.sequence + 1n) & MAX_SEQUENCE;
      if (this.sequence === 0n) {
        timestamp = this.waitNextMillis(this.lastTimestamp);
      }
    } else {
      this.sequence = 0n;
    }

    this.lastTimestamp = timestamp;
    return ((timestamp - this.epochMs) << TIMESTAMP_SHIFT) | (this.workerId << WORKER_SHIFT) | this.sequence;
  }

  private waitNextMillis(lastTimestamp: bigint): bigint {
    let timestamp = BigInt(this.now());
    while (timestamp <= lastTimestamp) {
      timestamp = BigInt(this.now());
    }
    return timestamp;
  }
}
