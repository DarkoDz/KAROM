export interface QueueStats {
  queued: number;
  processing: boolean;
  totalAccepted: number;
  totalRetried: number;
}

interface QueueEntry<T> {
  value: T;
  attempts: number;
}

/**
 * Bounded, in-memory FIFO for Discord message work.
 * Failed entries are retried with exponential backoff and remain queued.
 * This intentionally does not discard entries after a provider/network error.
 */
export class RetryMessageQueue<T> {
  private readonly entries: QueueEntry<T>[] = [];
  private processing = false;
  private wakeTimer: ReturnType<typeof setTimeout> | null = null;
  private totalAccepted = 0;
  private totalRetried = 0;

  constructor(
    private readonly worker: (value: T) => Promise<void>,
    private readonly options: {
      maxQueued?: number;
      baseDelayMs?: number;
      maxDelayMs?: number;
      onError?: (error: unknown, attempts: number) => void;
    } = {}
  ) {}

  public enqueue(value: T): boolean {
    const maxQueued = this.options.maxQueued ?? 1000;
    if (this.entries.length >= maxQueued) return false;
    this.entries.push({ value, attempts: 0 });
    this.totalAccepted++;
    void this.drain();
    return true;
  }

  public stats(): QueueStats {
    return {
      queued: this.entries.length,
      processing: this.processing,
      totalAccepted: this.totalAccepted,
      totalRetried: this.totalRetried,
    };
  }

  private schedule(delayMs: number): void {
    if (this.wakeTimer) clearTimeout(this.wakeTimer);
    this.wakeTimer = setTimeout(() => {
      this.wakeTimer = null;
      void this.drain();
    }, delayMs);
    this.wakeTimer.unref?.();
  }

  private async drain(): Promise<void> {
    if (this.processing || this.entries.length === 0) return;
    this.processing = true;
    const entry = this.entries[0];
    try {
      await this.worker(entry.value);
      this.entries.shift();
    } catch (error) {
      entry.attempts++;
      this.totalRetried++;
      try { this.options.onError?.(error, entry.attempts); } catch (callbackError) {
        console.error('[message-queue] onError callback failed:', callbackError);
      }
      const base = this.options.baseDelayMs ?? 1000;
      const max = this.options.maxDelayMs ?? 60_000;
      const delay = Math.min(max, base * 2 ** Math.min(entry.attempts - 1, 10));
      this.processing = false;
      this.schedule(delay);
      return;
    } finally {
      if (this.processing) this.processing = false;
    }
    if (this.entries.length > 0) queueMicrotask(() => void this.drain());
  }
}
