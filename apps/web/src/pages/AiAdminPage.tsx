import React, { useCallback, useEffect, useState } from 'react';
import { Bot, MessageSquarePlus, Send, ShieldCheck, Wrench } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';

interface ToolCallRecord {
  toolName: string;
  args: Record<string, unknown>;
  status: 'OK' | 'DENIED' | 'ERROR';
  summary: string;
}

interface ChatSession {
  id: string;
  title: string;
  updatedAt: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  toolCalls: ToolCallRecord[];
  createdAt: string;
}

const QUICK_PROMPTS = [
  'Analyze my Discord server',
  'Show pending moderation cases',
  'Find repeated offenders',
  'Which rules are violated most frequently?',
  'Recommend improvements to server rules',
  'ملخص آخر 24 ساعة في السيرفر',
];

export function AiAdminPage() {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    try {
      const res = await apiRequest<{ sessions: ChatSession[] }>('/ai-admin/sessions');
      setSessions(res.sessions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load sessions');
    }
  }, []);

  const loadSessionMessages = useCallback(async (sessionId: string) => {
    try {
      const res = await apiRequest<{ messages: ChatMessage[] }>(
        `/ai-admin/sessions/${sessionId}/messages`
      );
      setActiveSessionId(sessionId);
      setMessages(res.messages);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load messages');
    }
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setError(null);
    setInput('');
    try {
      const res = await apiRequest<{
        session: ChatSession;
        userMessage: ChatMessage;
        assistantMessage: ChatMessage;
      }>('/ai-admin/chat', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: activeSessionId ?? undefined,
          message: trimmed,
        }),
      });
      setActiveSessionId(res.session.id);
      setMessages((prev) => [...prev, res.userMessage, res.assistantMessage]);
      void loadSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send prompt');
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-white tracking-tight">AI Administrator</h1>
          <p className="text-sm text-zinc-400">
            Ask questions in Arabic or English using verified, read-only, server-isolated database tools.
          </p>
        </div>
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-300">
          <ShieldCheck className="w-4 h-4" />
          <span>Read-Only Audited Tools</span>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-5 min-h-[560px]">
        {/* Sessions Sidebar */}
        <div className="panel-card p-4 flex flex-col gap-3">
          <button
            onClick={() => {
              setActiveSessionId(null);
              setMessages([]);
            }}
            className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200"
          >
            <MessageSquarePlus className="w-4 h-4" />
            <span>New Conversation</span>
          </button>

          <div className="flex-1 overflow-y-auto space-y-1.5 pt-2 border-t border-white/[0.08]">
            {sessions.length === 0 ? (
              <div className="text-xs text-zinc-500 text-center py-6">No saved chats yet.</div>
            ) : (
              sessions.map((s) => (
                <button
                  key={s.id}
                  onClick={() => void loadSessionMessages(s.id)}
                  className={`w-full text-left px-3 py-2 rounded-lg text-xs transition-colors truncate ${
                    activeSessionId === s.id
                      ? 'bg-white/[0.1] text-white font-medium'
                      : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
                  }`}
                >
                  {s.title}
                </button>
              ))
            )}
          </div>
        </div>

        {/* Chat Area */}
        <div className="lg:col-span-3 panel-card flex flex-col overflow-hidden">
          <div className="flex-1 p-5 overflow-y-auto space-y-4">
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center space-y-5 py-8">
                <div className="w-12 h-12 rounded-xl bg-white/[0.06] border border-white/[0.1] flex items-center justify-center">
                  <Bot className="w-6 h-6 text-zinc-200" />
                </div>
                <div className="space-y-1 max-w-md">
                  <h2 className="text-base font-semibold text-white">League Sentinel Admin Brain</h2>
                  <p className="text-xs text-zinc-400">
                    Queries live moderation data without inventing statistics. Every tool call is logged.
                  </p>
                </div>
                <div className="flex flex-wrap justify-center gap-2 max-w-2xl">
                  {QUICK_PROMPTS.map((qp) => (
                    <button
                      key={qp}
                      onClick={() => void sendMessage(qp)}
                      className="px-3 py-1.5 rounded-lg bg-[#090b0f] hover:bg-white/[0.06] border border-white/[0.08] text-xs text-zinc-300 transition-colors"
                      dir="auto"
                    >
                      {qp}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col gap-1.5 ${
                    m.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                      m.role === 'user'
                        ? 'bg-zinc-100 text-zinc-950'
                        : 'bg-[#090b0f] border border-white/[0.08] text-zinc-200'
                    }`}
                    dir="auto"
                  >
                    {m.content}
                  </div>
                  {m.toolCalls && m.toolCalls.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 max-w-[85%]">
                      {m.toolCalls.map((tc, idx) => (
                        <span
                          key={idx}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono border ${
                            tc.status === 'OK'
                              ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20'
                              : 'bg-rose-500/10 text-rose-300 border-rose-500/20'
                          }`}
                        >
                          <Wrench className="w-2.5 h-2.5" />
                          {tc.toolName}: {tc.status}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={handleSubmit}
            className="p-4 border-t border-white/[0.08] bg-[#090b0f] flex gap-2"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={sending}
              dir="auto"
              placeholder="Ask in English or Arabic (e.g. 'Summarize the last 24 hours')..."
              className="flex-1 px-3.5 py-2.5 input-dark text-sm"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 disabled:opacity-40"
            >
              <Send className="w-4 h-4" />
              <span>{sending ? 'Thinking...' : 'Send'}</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
