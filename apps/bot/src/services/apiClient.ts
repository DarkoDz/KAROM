import WebSocket from 'ws';
import type {
  AiConfiguration,
  BotCommandType,
  BotConfiguration,
  BotConnectionState,
  DiscordChannelInfo,
  DiscordRoleInfo,
  EmbedTemplate,
  PeriodReportSummary,
  PeriodReportType,
  Rule,
  SystemLanguage,
  TicketPanelConfig,
} from '@league-mod/shared';

async function readErrorExcerpt(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let remaining = 4096;
  let text = '';
  try {
    while (remaining > 0) {
      const chunk = await reader.read();
      if (chunk.done) break;
      const bytes = chunk.value.subarray(0, remaining);
      text += decoder.decode(bytes, { stream: true });
      remaining -= bytes.length;
    }
    return text + decoder.decode();
  } catch {
    return text;
  } finally {
    void reader.cancel().catch(() => {});
  }
}

export interface BotCommand {
  id: string;
  serverId: string;
  commandType: BotCommandType;
  payload: Record<string, unknown>;
}

export interface RemoteConfigResponse {
  serverId: string;
  dashboardBaseUrl?: string;
  botConfig: BotConfiguration;
  aiConfig: AiConfiguration;
  activeRules: Rule[];
  embedTemplates?: EmbedTemplate[];
  pendingCommands: BotCommand[];
}

export type ActionOutcome = {
  success: boolean;
  discordReferenceId?: string | null;
  errorMessage?: string | null;
};

// Retain the promise for this process, including failed attempts. A repeated
// delivery must not execute or report the same command again.
export function createCommandOnce() {
  const commands = new Map<string, { promise: Promise<void> | null; finishedAt: number | null }>();
  const completedResolved = Promise.resolve();
  const prune = (now = Date.now()) => {
    for (const [id, entry] of commands) {
      if (entry.finishedAt !== null && now - entry.finishedAt >= 600_000) commands.delete(id);
    }
    let completed = [...commands.values()].filter((entry) => entry.finishedAt !== null).length;
    for (const [id, entry] of commands) {
      if (completed <= 2048) break;
      if (entry.finishedAt !== null) {
        commands.delete(id);
        completed--;
      }
    }
  };
  const once = (id: string, run: () => Promise<void>): Promise<void> => {
    prune();
    const existing = commands.get(id);
    if (existing) return existing.promise ?? completedResolved;
    let inFlight = 0;
    for (const entry of commands.values()) if (entry.finishedAt === null) inFlight++;
    if (inFlight >= 128) return Promise.reject(new Error('Command processing capacity reached'));
    const entry = { promise: Promise.resolve().then(run) as Promise<void> | null, finishedAt: null as number | null };
    commands.set(id, entry);
    const activePromise = entry.promise!;
    const finish = () => {
      entry.finishedAt = Date.now();
      entry.promise = null;
      prune();
    };
    void activePromise.then(finish, finish);
    return activePromise;
  };
  return Object.assign(once, { prune, size: () => commands.size });
}

export function createNonActionCommandRunner(maxConcurrent = 32) {
  const inFlight = new Set<string>();
  const run = (id: string, task: () => Promise<void>): Promise<void> => {
    if (inFlight.has(id) || inFlight.size >= maxConcurrent) {
      return Promise.resolve();
    }
    inFlight.add(id);
    return Promise.resolve()
      .then(task)
      .finally(() => {
        inFlight.delete(id);
      });
  };
  return Object.assign(run, { inFlightCount: () => inFlight.size });
}

export async function sendOptionalNotice(send: () => Promise<void>): Promise<void> {
  try {
    await send();
  } catch (err) {
    console.warn('[bot] Failed to send optional moderation log:', err);
  }
}

// Keep execution and reporting separate. A failed report must never rerun the action.
export async function runAndReportAction(params: {
  client: Pick<BackendApiClient, 'reportActionResult' | 'reportCommandResult'>;
  actionId: string;
  commandId?: string;
  execute: () => Promise<ActionOutcome>;
}): Promise<ActionOutcome> {
  let outcome: ActionOutcome;
  try {
    outcome = await params.execute();
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    console.error('[bot] Action execution failed', { actionId: params.actionId, commandId: params.commandId }, err);
    outcome = { success: false, errorMessage };
  }

  let reportError: string | null = null;
  try {
    await params.client.reportActionResult(params.actionId, outcome);
  } catch (err) {
    console.error('[bot] Action result reporting unconfirmed', { actionId: params.actionId, commandId: params.commandId }, err);
    reportError = err instanceof Error ? err.message : String(err);
  }

  if (params.commandId) {
    try {
      await params.client.reportCommandResult(params.commandId, {
        status: outcome.success && reportError === null ? 'COMPLETED' : 'FAILED',
        result: outcome,
        errorMessage: reportError !== null
          ? `Action result reporting unconfirmed: ${reportError}`
          : outcome.errorMessage ?? null,
      });
    } catch (err) {
      console.error('[bot] Command result reporting unconfirmed', { commandId: params.commandId, actionId: params.actionId }, err);
    }
  }
  return outcome;
}

export class BackendApiClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private reconnectAttempts = 0;
  private closed = false;
  private analysisCooldownUntil = 0;

  public isAnalysisCoolingDown(): boolean {
    return Date.now() < this.analysisCooldownUntil;
  }

  constructor(
    private readonly httpUrl: string,
    private readonly wsUrl: string,
    private readonly botApiSecret: string,
    private readonly onCommand: (cmd: BotCommand) => Promise<void>
  ) {}

  private headers(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      'x-bot-secret': this.botApiSecret,
    };
  }

  private async postResult(path: string, payload: unknown): Promise<void> {
    try {
      const res = await fetch(`${this.httpUrl}${path}`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`.trim());
      }
    } catch (err) {
      console.error(`[bot-api] Failed to POST ${path}:`, err);
      throw err;
    }
  }

  public async fetchConfig(serverId?: string): Promise<RemoteConfigResponse> {
    const q = serverId ? `?serverId=${encodeURIComponent(serverId)}` : '';
    const res = await fetch(`${this.httpUrl}/api/bot/config${q}`, {
      headers: this.headers(),
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch bot config (${res.status})`);
    }
    return (await res.json()) as RemoteConfigResponse;
  }

  public async sendHeartbeat(payload: {
    serverId: string;
    botOnline: boolean;
    connectionState?: BotConnectionState;
    disconnectReason?: string | null;
    botLatencyMs: number | null;
    botUsername: string | null;
    guildName: string | null;
    guildChannels?: DiscordChannelInfo[];
    guildRoles?: DiscordRoleInfo[];
  }, signal?: AbortSignal): Promise<BotCommand[]> {
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (signal?.aborted) abort();
    else signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, 10_000);
    try {
      const res = await fetch(`${this.httpUrl}/api/bot/heartbeat`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`Heartbeat failed (${res.status})`);
      const data = (await res.json()) as { pendingCommands?: BotCommand[] };
      return data.pendingCommands ?? [];
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }

  public async sendDisconnectHeartbeat(serverId: string, disconnectReason: string): Promise<void> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    try {
      await fetch(`${this.httpUrl}/api/bot/heartbeat`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify({
          serverId,
          botOnline: false,
          connectionState: 'offline' satisfies BotConnectionState,
          disconnectReason,
          botLatencyMs: null,
          botUsername: null,
          guildName: null,
        }),
        signal: controller.signal,
      });
    } catch {
      // Best-effort offline notice during process shutdown
    } finally {
      clearTimeout(timer);
    }
  }

  public async submitMessageEvent(payload: Record<string, unknown>): Promise<{
    processed: boolean;
    violation?: boolean;
    moderationCase?: Record<string, unknown>;
    executeAction?: {
      actionId: string;
      actionType: string;
      durationMinutes: number | null;
      deleteMessage: boolean;
      notifyUserDm: boolean;
      reason: string;
    } | null;
    modLogChannelId?: string | null;
    logPendingReviewsToModChannel?: boolean;
    dashboardCaseUrl?: string | null;
    systemLanguage?: SystemLanguage;
    resultGifEnabled?: boolean;
    resultGifUrl?: string | null;
  }> {
    if (this.isAnalysisCoolingDown()) throw new Error('Message analysis is cooling down after a failure');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25_000);
    let receivedResponse = false;
    try {
      const res = await fetch(`${this.httpUrl}/api/bot/events/message`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      receivedResponse = true;
      if (!res.ok) {
        const text = await readErrorExcerpt(res);
        const rateLimited = res.status === 429 || /Gemini API error \(429\)/i.test(text);
        const providerOverloaded = res.status === 503 || /Gemini API error \(503\)/i.test(text);
        if (rateLimited || providerOverloaded) {
          this.analysisCooldownUntil = Math.max(this.analysisCooldownUntil, Date.now() + 30_000);
          console.warn(
            `[bot-api] Message analysis ${rateLimited ? 'rate limited (429)' : 'provider overloaded (503)'}; cooling down for 30 seconds`
          );
        } else if (res.status >= 500) {
          this.analysisCooldownUntil = Math.max(this.analysisCooldownUntil, Date.now() + 5_000);
        }
        throw new Error(
          `Message evaluation request failed (${res.status})${rateLimited ? ': rate limited' : providerOverloaded ? ': provider overloaded' : ''}`
        );
      }
      return (await res.json()) as ReturnType<BackendApiClient['submitMessageEvent']> extends Promise<infer T>
        ? T
        : never;
    } catch (err) {
      if (!receivedResponse) {
        this.analysisCooldownUntil = Math.max(this.analysisCooldownUntil, Date.now() + 5_000);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  public async reportActionResult(
    actionId: string,
    payload: {
      success: boolean;
      discordReferenceId?: string | null;
      errorMessage?: string | null;
    }
  ): Promise<void> {
    await this.postResult(`/api/bot/actions/${encodeURIComponent(actionId)}/result`, payload);
  }

  public async reportCommandResult(
    commandId: string,
    payload: {
      status: 'COMPLETED' | 'FAILED';
      result?: Record<string, unknown> | null;
      errorMessage?: string | null;
    }
  ): Promise<void> {
    await this.postResult(`/api/bot/commands/${encodeURIComponent(commandId)}/result`, payload);
  }

  public async submitMemberJoin(payload: {
    serverId: string;
    discordUserId: string;
    discordUsername: string;
    discordDisplayName?: string | null;
    avatarUrl?: string | null;
    accountCreatedAt?: string;
  }): Promise<{
    welcomeConfig?: {
      enabled: boolean;
      channelId: string | null;
      messageEn: string;
      messageAr: string;
      embedTitle?: string;
      embedDescription?: string;
      embedColor?: string;
      imageUrl?: string | null;
      thumbnailUrl?: string | null;
      sendDm: boolean;
      autoRoleId: string | null;
    } | null;
    raidAlert?: {
      detected: boolean;
      alertChannelId?: string | null;
      event?: { memberCount?: number; windowSeconds?: number };
    };
  }> {
    const res = await fetch(`${this.httpUrl}/api/bot/events/member-join`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(`Member join event failed (${res.status})`);
    }
    return (await res.json()) as {
      welcomeConfig?: {
        enabled: boolean;
        channelId: string | null;
        messageEn: string;
        messageAr: string;
        embedTitle?: string;
        embedDescription?: string;
        embedColor?: string;
        imageUrl?: string | null;
        thumbnailUrl?: string | null;
        sendDm: boolean;
        autoRoleId: string | null;
      } | null;
      raidAlert?: {
        detected: boolean;
        alertChannelId?: string | null;
        event?: { memberCount?: number; windowSeconds?: number };
      };
    };
  }

  public async claimAdminNotification(
    caseId: string,
    roleId: string
  ): Promise<{
    shouldNotify: boolean;
    reason?: string;
    caseData?: {
      caseId: string;
      caseNumber: string;
      discordUserId: string;
      discordUsername: string;
      actionType: string;
      reason: string;
      durationMinutes: number | null;
      moderatorName: string;
      caseUrl?: string | null;
    };
  }> {
    const res = await fetch(
      `${this.httpUrl}/api/bot/cases/${encodeURIComponent(caseId)}/admin-notify-claim`,
      {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify({ roleId }),
      }
    );
    if (!res.ok) {
      throw new Error(`Admin notify claim failed (${res.status})`);
    }
    return (await res.json()) as {
      shouldNotify: boolean;
      reason?: string;
      caseData?: {
        caseId: string;
        caseNumber: string;
        discordUserId: string;
        discordUsername: string;
        actionType: string;
        reason: string;
        durationMinutes: number | null;
        moderatorName: string;
        caseUrl?: string | null;
      };
    };
  }

  public async reportAdminNotificationResult(
    caseId: string,
    payload: {
      status: 'SENT' | 'PARTIAL' | 'FAILED' | 'NO_RECIPIENTS';
      recipientsCount: number;
      deliveredCount: number;
      errors: Array<{ userId: string; error: string }>;
    }
  ): Promise<void> {
    await this.postResult(
      `/api/bot/cases/${encodeURIComponent(caseId)}/admin-notify-result`,
      payload
    );
  }

  public async getTicketPanel(serverId: string): Promise<TicketPanelConfig> {
    const res = await fetch(
      `${this.httpUrl}/api/bot/ticket-panel?serverId=${encodeURIComponent(serverId)}`,
      { headers: this.headers() }
    );
    if (!res.ok) throw new Error(`Failed to load ticket panel (${res.status})`);
    const data = (await res.json()) as { panel: TicketPanelConfig };
    return data.panel;
  }

  public async saveTicketPanel(payload: {
    serverId: string;
    channelId: string | null;
    messageId: string | null;
    customMessage: string | null;
  }): Promise<TicketPanelConfig> {
    const res = await fetch(`${this.httpUrl}/api/bot/ticket-panel`, {
      method: 'PUT',
      headers: this.headers(),
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`Failed to save ticket panel (${res.status})`);
    const data = (await res.json()) as { panel: TicketPanelConfig };
    return data.panel;
  }

  public async createTicketFromDiscord(payload: {
    serverId: string;
    discordUserId: string;
    discordUsername: string;
    channelId: string;
    subject: string;
    initialMessage: string;
  }): Promise<{
    created: boolean;
    ticket?: { id: string; ticketNumber: string; channelId: string | null };
    existingTicket?: { id: string; ticketNumber: string; channelId: string | null };
  }> {
    const res = await fetch(`${this.httpUrl}/api/bot/events/ticket-create`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(payload),
    });
    if (res.status === 409) {
      const data = (await res.json()) as {
        existingTicket?: { id: string; ticketNumber: string; channelId: string | null };
      };
      return { created: false, existingTicket: data.existingTicket };
    }
    if (!res.ok) throw new Error(`Failed to create ticket (${res.status})`);
    const data = (await res.json()) as {
      ticket: { id: string; ticketNumber: string; channelId: string | null };
    };
    return { created: true, ticket: data.ticket };
  }

  public async closeTicketFromDiscord(payload: {
    serverId: string;
    ticketId?: string;
    channelId?: string;
    closedById?: string;
    closedByUsername?: string;
  }): Promise<{ alreadyClosed?: boolean }> {
    const res = await fetch(`${this.httpUrl}/api/bot/events/ticket-close`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(`Failed to close ticket (${res.status})`);
    }
    return (await res.json()) as { alreadyClosed?: boolean };
  }

  public async sendTicketMessageFromDiscord(payload: {
    serverId: string;
    channelId: string;
    authorId: string;
    authorUsername: string;
    content: string;
  }): Promise<void> {
    await this.postResult('/api/bot/events/ticket-message', payload);
  }

  public async setupReports(payload: {
    serverId: string;
    channelId?: string;
    daily?: boolean;
    weekly?: boolean;
    monthly?: boolean;
    timezone?: string;
    time?: string;
  }): Promise<{
    channelId: string | null;
    daily: boolean;
    weekly: boolean;
    monthly: boolean;
    timezone: string;
    time: string;
  }> {
    const res = await fetch(`${this.httpUrl}/api/bot/reports/setup`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`Failed to setup reports (${res.status})`);
    const data = (await res.json()) as {
      config: {
        channelId: string | null;
        daily: boolean;
        weekly: boolean;
        monthly: boolean;
        timezone: string;
        time: string;
      };
    };
    return data.config;
  }

  public async getReportSettings(serverId: string): Promise<{
    config: {
      channelId: string | null;
      daily: boolean;
      weekly: boolean;
      monthly: boolean;
      timezone: string;
      time: string;
    };
    lastSent: Record<PeriodReportType, { periodKey: string; publishedAt: string | null } | null>;
  }> {
    const res = await fetch(
      `${this.httpUrl}/api/bot/reports/settings?serverId=${encodeURIComponent(serverId)}`,
      { headers: this.headers() }
    );
    if (!res.ok) throw new Error(`Failed to get report settings (${res.status})`);
    return (await res.json()) as {
      config: {
        channelId: string | null;
        daily: boolean;
        weekly: boolean;
        monthly: boolean;
        timezone: string;
        time: string;
      };
      lastSent: Record<PeriodReportType, { periodKey: string; publishedAt: string | null } | null>;
    };
  }

  public async generatePeriodReport(payload: {
    serverId: string;
    reportType: PeriodReportType;
    isTest?: boolean;
  }): Promise<{ reportId: string | null; channelId: string | null; summary: PeriodReportSummary }> {
    const res = await fetch(`${this.httpUrl}/api/bot/reports/generate`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`Failed to generate report (${res.status})`);
    return (await res.json()) as {
      reportId: string | null;
      channelId: string | null;
      summary: PeriodReportSummary;
    };
  }

  public async reportPeriodDelivery(
    reportId: string,
    status: 'SENT' | 'FAILED',
    errorMessage?: string | null
  ): Promise<void> {
    await this.postResult(`/api/bot/reports/${encodeURIComponent(reportId)}/delivery`, {
      status,
      errorMessage: errorMessage ?? null,
    });
  }

  public connectWebSocket(serverId: string): void {
    if (this.closed) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const ws = new WebSocket(this.wsUrl, {
      headers: {
        'x-bot-secret': this.botApiSecret,
        'x-server-id': serverId,
      },
    });
    this.ws = ws;

    ws.on('open', () => {
      this.reconnectAttempts = 0;
      console.log('[bot-ws] Connected to Backend API control bridge.');
    });

    ws.on('ping', () => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.pong();
      }
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type: string; command?: BotCommand };
        if (msg.type === 'COMMAND' && msg.command) {
          void this.onCommand(msg.command).catch((err) => {
            console.error(`[bot-ws] Command ${msg.command?.id} failed:`, err);
          });
        }
      } catch (err) {
        console.error('[bot-ws] Error parsing command:', err);
      }
    });

    ws.on('close', () => {
      this.ws = null;
      if (!this.closed) {
        this.scheduleReconnect(serverId);
      }
    });

    ws.on('error', (err) => {
      console.warn('[bot-ws] Bridge error:', err.message);
    });
  }

  private scheduleReconnect(serverId: string): void {
    if (this.reconnectTimer || this.closed) return;
    const delayMs = Math.min(30_000, 2_000 * 2 ** Math.min(this.reconnectAttempts, 4));
    this.reconnectAttempts++;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connectWebSocket(serverId);
    }, delayMs);
    this.reconnectTimer.unref();
  }

  public close(): void {
    this.closed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
