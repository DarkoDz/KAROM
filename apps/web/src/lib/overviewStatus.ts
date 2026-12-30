export interface HeaderStatus {
  online: boolean | null;
  latencyMs: number | null;
  autoModMode: string;
  pendingReviews: number;
}

type OverviewHeader = {
  botStatus: { online: boolean; latencyMs: number | null; autoModMode: string };
  metrics: { pendingReviews: number };
};

export async function loadOverviewStatus(request: () => Promise<OverviewHeader>): Promise<HeaderStatus | null> {
  try {
    const res = await request();
    return {
      online: res.botStatus.online,
      latencyMs: res.botStatus.latencyMs,
      autoModMode: res.botStatus.autoModMode,
      pendingReviews: res.metrics.pendingReviews,
    };
  } catch {
    return null;
  }
}
