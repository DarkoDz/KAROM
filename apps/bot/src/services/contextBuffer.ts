import type { ContextMessage } from '@league-mod/shared';

export class ChannelContextBuffer {
  private readonly buffers = new Map<string, { messages: ContextMessage[]; touched: number }>();
  private readonly maxChannels = 500;
  private readonly idleMs = 30 * 60_000;
  private readonly maxPerChannel: number;

  constructor(maxPerChannel = 30) {
    this.maxPerChannel = maxPerChannel;
  }

  public hasChannel(channelId: string): boolean {
    return this.getEntry(channelId) !== undefined;
  }

  private getEntry(channelId: string) {
    const entry = this.buffers.get(channelId);
    if (!entry) return undefined;
    if (Date.now() - entry.touched >= this.idleMs) {
      this.buffers.delete(channelId);
      return undefined;
    }
    entry.touched = Date.now();
    this.buffers.delete(channelId);
    this.buffers.set(channelId, entry);
    return entry;
  }

  private store(channelId: string, messages: ContextMessage[]): void {
    this.buffers.delete(channelId);
    this.buffers.set(channelId, { messages, touched: Date.now() });
    while (this.buffers.size > this.maxChannels) {
      const oldest = this.buffers.keys().next().value;
      if (oldest === undefined) break;
      this.buffers.delete(oldest);
    }
  }

  public prune(now = Date.now()): void {
    for (const [id, entry] of this.buffers) {
      if (now - entry.touched >= this.idleMs) this.buffers.delete(id);
    }
  }

  public size(): number {
    return this.buffers.size;
  }

  public seedChannel(channelId: string, messages: ContextMessage[]): void {
    const sorted = [...messages]
      .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
      .slice(-this.maxPerChannel);
    this.store(channelId, sorted);
  }

  public getRecent(channelId: string, limit: number, excludeMessageId?: string): ContextMessage[] {
    const list = this.getEntry(channelId)?.messages ?? [];
    const filtered = excludeMessageId
      ? list.filter((m) => m.messageId !== excludeMessageId)
      : list;
    return filtered.slice(-Math.max(1, limit));
  }

  public pushMessage(channelId: string, message: ContextMessage): void {
    const list = this.getEntry(channelId)?.messages ?? [];
    if (!list.some((m) => m.messageId === message.messageId)) {
      list.push(message);
      if (list.length > this.maxPerChannel) {
        list.splice(0, list.length - this.maxPerChannel);
      }
      this.store(channelId, list);
    }
  }
}
