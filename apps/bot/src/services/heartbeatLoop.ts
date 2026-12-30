export function createHeartbeatLoop(
  run: (includeMetadata: boolean, signal: AbortSignal) => Promise<void>,
  onError: (error: unknown) => void
) {
  let interval: NodeJS.Timeout | null = null;
  let active: AbortController | null = null;
  let stopped = false;

  const tick = async (includeMetadata = false): Promise<void> => {
    if (stopped || active) return;
    const controller = new AbortController();
    active = controller;
    try {
      await run(includeMetadata, controller.signal);
    } catch (err) {
      if (!stopped) onError(err);
    } finally {
      active = null;
    }
  };

  return {
    tick,
    start(): void {
      if (interval) return;
      stopped = false;
      interval = setInterval(() => void tick(false), 15_000);
      interval.unref();
      void tick(true);
    },
    stop(): void {
      stopped = true;
      if (interval) clearInterval(interval);
      interval = null;
      active?.abort();
    },
  };
}

export function stopBotTimers(
  heartbeat: ReturnType<typeof createHeartbeatLoop> | null,
  memoryMonitor: NodeJS.Timeout
): void {
  heartbeat?.stop();
  clearInterval(memoryMonitor);
}
