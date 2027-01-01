import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Server as HttpServer } from 'node:http';
import type { Response } from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import type { BotCommandType } from '@league-mod/shared';
import type { AuthRepository } from '../db/repositories/authRepo.js';
import type { ConfigRepository } from '../db/repositories/configRepo.js';
import type { CaseRepository } from '../db/repositories/caseRepo.js';
import type { ReportRepository } from '../db/repositories/reportRepo.js';

export interface BotBridgeDeps {
  botApiSecret: string;
  authRepo: AuthRepository;
  configRepo: ConfigRepository;
  caseRepo: CaseRepository;
  reportRepo: ReportRepository;
}

export class BotBridgeService {
  private wss: WebSocketServer | null = null;
  private pingTimer: NodeJS.Timeout | null = null;
  private readonly botSockets = new Map<string, Set<WebSocket>>();
  private readonly sseClients = new Map<Response, string>();

  constructor(private readonly deps: BotBridgeDeps) {}

  public attach(server: HttpServer): void {
    this.wss = new WebSocketServer({ noServer: true });
    const aliveSockets = new WeakMap<WebSocket, boolean>();

    this.pingTimer = setInterval(() => {
      for (const sockets of this.botSockets.values()) {
        for (const ws of sockets) {
          if (ws.readyState !== WebSocket.OPEN) continue;
          if (aliveSockets.get(ws) === false) {
            ws.terminate();
            continue;
          }
          aliveSockets.set(ws, false);
          ws.ping();
        }
      }
    }, 25_000);
    this.pingTimer.unref();

    server.on('upgrade', (request: IncomingMessage, socket, head) => {
      const url = new URL(request.url || '/', 'http://localhost');
      if (url.pathname !== '/ws/bot') {
        socket.destroy();
        return;
      }

      const providedSecret = String(request.headers['x-bot-secret'] || '');
      if (!this.verifySecret(providedSecret)) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      this.wss!.handleUpgrade(request, socket, head, (ws) => {
        this.wss!.emit('connection', ws, request);
      });
    });

    this.wss.on('connection', (ws, request) => {
      const serverIdHeader = String(request.headers['x-server-id'] || '').trim();
      const serverId = serverIdHeader || this.deps.configRepo.getPrimaryServerId();

      if (!this.botSockets.has(serverId)) {
        this.botSockets.set(serverId, new Set());
      }
      this.botSockets.get(serverId)!.add(ws);
      aliveSockets.set(ws, true);
      ws.on('pong', () => {
        aliveSockets.set(ws, true);
      });

      // Flush any queued pending commands immediately on connect
      const pending = this.deps.authRepo.listPendingBotCommands(serverId);
      for (const cmd of pending) {
        this.sendWsPayload(ws, { type: 'COMMAND', command: cmd });
      }

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as {
            type: string;
            serverId?: string;
            payload?: Record<string, unknown>;
          };
          this.handleBotWsMessage(serverId, msg);
        } catch (err) {
          console.error('[bot-bridge] Invalid WS message from bot:', err);
        }
      });

      ws.on('close', () => {
        const set = this.botSockets.get(serverId);
        if (set) {
          set.delete(ws);
          if (set.size === 0) {
            this.botSockets.delete(serverId);
            this.broadcastDashboardEvent('bot_status', { serverId });
          }
        }
      });
    });
  }

  public addSseClient(res: Response, serverId: string): void {
    this.sseClients.set(res, serverId);
    res.on('close', () => {
      this.sseClients.delete(res);
    });
  }

  public broadcastDashboardEvent(event: string, data: Record<string, unknown>): void {
    const eventServerId = typeof data.serverId === 'string' ? data.serverId : null;
    if (!eventServerId) return;
    const payload = `event: ${event}
data: ${JSON.stringify(data)}

`;
    for (const [client, serverId] of this.sseClients) {
      if (serverId !== eventServerId) continue;
      try {
        client.write(payload);
      } catch {
        this.sseClients.delete(client);
      }
    }
  }

  public dispatchCommand(
    serverId: string,
    commandType: BotCommandType,
    payload: Record<string, unknown>
  ): { commandId: string; deliveredViaWs: boolean } {
    const cmd = this.deps.authRepo.enqueueBotCommand(serverId, commandType, payload);
    const sockets = this.botSockets.get(serverId);
    let delivered = false;

    if (sockets && sockets.size > 0) {
      for (const ws of sockets) {
        if (ws.readyState === WebSocket.OPEN) {
          this.sendWsPayload(ws, { type: 'COMMAND', command: cmd });
          delivered = true;
        }
      }
    }

    if (commandType === 'EXECUTE_ACTION') {
      console.info('[bot-bridge] Command queued', {
        commandId: cmd.id, actionId: payload.actionId, serverId, deliveredViaWs: delivered,
      });
    }
    return { commandId: cmd.id, deliveredViaWs: delivered };
  }

  public isSocketConnected(serverId: string): boolean {
    const sockets = this.botSockets.get(serverId);
    if (!sockets) return false;
    for (const ws of sockets) {
      if (ws.readyState === WebSocket.OPEN) return true;
    }
    return false;
  }

  public verifySecret(provided: string): boolean {
    const expectedBuf = Buffer.from(this.deps.botApiSecret, 'utf8');
    const providedBuf = Buffer.from(provided, 'utf8');
    if (expectedBuf.length !== providedBuf.length) return false;
    return timingSafeEqual(expectedBuf, providedBuf);
  }

  public close(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    for (const [client] of this.sseClients) {
      client.end();
    }
    this.sseClients.clear();
    for (const sockets of this.botSockets.values()) {
      for (const ws of sockets) {
        ws.terminate();
      }
    }
    this.botSockets.clear();
    if (this.wss) {
      this.wss.close();
      this.wss = null;
    }
  }

  private sendWsPayload(ws: WebSocket, data: unknown): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(data));
    }
  }

  private handleBotWsMessage(
    serverId: string,
    msg: { type: string; serverId?: string; payload?: Record<string, unknown> }
  ): void {
    const targetServer = msg.serverId || serverId;
    if (msg.type === 'HEARTBEAT' && msg.payload) {
      // Socket activity does not count as an HTTP bot heartbeat.
      this.broadcastDashboardEvent('bot_status', { serverId: targetServer });
    }
  }
}
