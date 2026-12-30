import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  HelpCircle,
  Loader2,
  Lock,
  MessageSquare,
  Plus,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useLanguage } from '../contexts/LanguageContext.tsx';
import type { BotConfiguration, DiscordChannelInfo } from '../types.ts';

interface WelcomeConfig {
  enabled: boolean;
  channelId: string | null;
  messageEn: string;
  messageAr: string;
  embedTitle: string;
  embedDescription: string;
  embedColor: string;
  imageUrl: string | null;
  thumbnailUrl: string | null;
  sendDm: boolean;
  autoRoleId: string | null;
}

interface FaqEntry {
  id: string;
  question: string;
  answerEn: string;
  answerAr: string;
  keywords: string[];
  enabled: boolean;
}

interface RaidConfig {
  enabled: boolean;
  joinThreshold: number;
  joinWindowSeconds: number;
  activityBurstThreshold: number;
  alertChannelId: string | null;
  autoAlertEnabled: boolean;
  lockdownActive: boolean;
  lockdownReason: string | null;
}

interface RaidEvent {
  id: string;
  eventType: string;
  severity: string;
  memberCount: number;
  windowSeconds: number;
  createdAt: string;
}

interface Ticket {
  id: string;
  ticketNumber: string;
  discordUserId: string;
  discordUsername: string;
  channelId: string | null;
  subject: string;
  category: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'WAITING_USER' | 'CLOSED';
  priority: string;
  summary: string;
  suggestedReply: string;
  claimedByUsername?: string | null;
  createdAt: string;
  updatedAt: string;
}

interface TicketMessage {
  id: string;
  authorType: string;
  authorUsername: string;
  content: string;
  createdAt: string;
}

function previewWelcomeText(tpl: string): string {
  return (tpl || '')
    .replace(/\[user\]|\{user\}/gi, '@NewPlayer')
    .replace(/\[server\]|\{server\}/gi, 'AFL Private League');
}

export function CommunityPage() {
  const { canEditConfig, canReviewCases } = useAuth();
  const { t } = useLanguage();

  const [tab, setTab] = useState<'tickets' | 'raids' | 'faq' | 'welcome'>('tickets');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [channels, setChannels] = useState<DiscordChannelInfo[]>([]);
  const [welcome, setWelcome] = useState<WelcomeConfig | null>(null);
  const [faqs, setFaqs] = useState<FaqEntry[]>([]);
  const [raidConfig, setRaidConfig] = useState<RaidConfig | null>(null);
  const [raidEvents, setRaidEvents] = useState<RaidEvent[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);

  // Tickets detail
  const [selectedTicket, setSelectedTicket] = useState<{
    ticket: Ticket;
    messages: TicketMessage[];
  } | null>(null);
  const [ticketReply, setTicketReply] = useState('');

  // FAQ form + edit + search + ask
  const [faqQuestion, setFaqQuestion] = useState('');
  const [faqAnswerEn, setFaqAnswerEn] = useState('');
  const [faqAnswerAr, setFaqAnswerAr] = useState('');
  const [faqKeywords, setFaqKeywords] = useState('');
  const [faqSearch, setFaqSearch] = useState('');
  const [editingFaq, setEditingFaq] = useState<FaqEntry | null>(null);
  const [faqTestQ, setFaqTestQ] = useState('');
  const [faqTestLang, setFaqTestLang] = useState<'auto' | 'ar' | 'en'>('auto');
  const [faqTestRes, setFaqTestRes] = useState<{
    answered: boolean;
    escalateToAdmin: boolean;
    answer: string;
  } | null>(null);

  // Raid lockdown reason
  const [lockdownReason, setLockdownReason] = useState('Suspicious raid join spike detected');

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [wRes, fRes, rcRes, reRes, tRes, dcRes] = await Promise.all([
        apiRequest<{ config: WelcomeConfig }>('/welcome'),
        apiRequest<{ entries: FaqEntry[] }>('/faq'),
        apiRequest<{ config: RaidConfig }>('/raids/config'),
        apiRequest<{ events: RaidEvent[] }>('/raids/events'),
        apiRequest<{ tickets: Ticket[] }>('/tickets'),
        apiRequest<{ config: BotConfiguration }>('/discord-config').catch(() => null),
      ]);
      setWelcome(wRes.config);
      setFaqs(fRes.entries);
      setRaidConfig(rcRes.config);
      setRaidEvents(reRes.events);
      setTickets(tRes.tickets);
      if (dcRes?.config?.guildChannels) {
        setChannels(dcRes.config.guildChannels);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load server operations data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const openTicketDetail = async (ticketId: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const detail = await apiRequest<{ ticket: Ticket; messages: TicketMessage[] }>(
        `/tickets/${ticketId}`
      );
      setSelectedTicket(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load ticket details');
    } finally {
      setBusy(false);
    }
  };

  const updateTicketStatus = async (
    ticketId: string,
    status: Ticket['status'],
    claim = false
  ) => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await apiRequest<{ ticket: Ticket }>(`/tickets/${ticketId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, claim }),
      });
      setNotice(
        t(`تم تحديث حالة التذكرة ${res.ticket.ticketNumber} إلى ${status}.`, `Ticket ${res.ticket.ticketNumber} updated to ${status}.`)
      );
      await loadAll();
      if (selectedTicket?.ticket.id === ticketId) {
        const detail = await apiRequest<{ ticket: Ticket; messages: TicketMessage[] }>(
          `/tickets/${ticketId}`
        );
        setSelectedTicket(detail);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update ticket status');
    } finally {
      setBusy(false);
    }
  };

  const sendTicketReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !ticketReply.trim() || busy) return;
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      await apiRequest(`/tickets/${selectedTicket.ticket.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({ content: ticketReply.trim() }),
      });
      setTicketReply('');
      const detail = await apiRequest<{ ticket: Ticket; messages: TicketMessage[] }>(
        `/tickets/${selectedTicket.ticket.id}`
      );
      setSelectedTicket(detail);
      await loadAll();
      setNotice(t('تم إرسال الرد وحفظه في التذكرة.', 'Reply saved to ticket.'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send ticket reply');
    } finally {
      setBusy(false);
    }
  };

  const saveWelcome = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!welcome || busy) return;
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await apiRequest<{ config: WelcomeConfig }>('/welcome', {
        method: 'PUT',
        body: JSON.stringify({
          enabled: welcome.enabled,
          channelId: welcome.channelId || null,
          messageEn: welcome.messageEn,
          messageAr: welcome.messageAr,
          embedTitle: welcome.embedTitle,
          embedDescription: welcome.embedDescription,
          embedColor: welcome.embedColor,
          imageUrl: welcome.imageUrl || null,
          thumbnailUrl: welcome.thumbnailUrl || null,
          sendDm: welcome.sendDm,
          autoRoleId: welcome.autoRoleId || null,
        }),
      });
      setWelcome(res.config);
      setNotice(t('تم حفظ إعدادات الترحيب في قاعدة البيانات بنجاح.', 'Welcome settings saved to database.'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save welcome settings');
    } finally {
      setBusy(false);
    }
  };

  const addFaq = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      await apiRequest('/faq', {
        method: 'POST',
        body: JSON.stringify({
          question: faqQuestion,
          answerEn: faqAnswerEn,
          answerAr: faqAnswerAr,
          keywords: faqKeywords
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          enabled: true,
        }),
      });
      setFaqQuestion('');
      setFaqAnswerEn('');
      setFaqAnswerAr('');
      setFaqKeywords('');
      await loadAll();
      setNotice(t('تمت إضافة السؤال إلى قاعدة المعرفة.', 'FAQ entry added to database.'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add FAQ');
    } finally {
      setBusy(false);
    }
  };

  const saveEditFaq = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFaq || busy) return;
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      await apiRequest(`/faq/${editingFaq.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          question: editingFaq.question,
          answerEn: editingFaq.answerEn,
          answerAr: editingFaq.answerAr,
          keywords: editingFaq.keywords,
          enabled: editingFaq.enabled,
        }),
      });
      setEditingFaq(null);
      await loadAll();
      setNotice(t('تم تحديث السؤال بنجاح.', 'FAQ entry updated.'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update FAQ');
    } finally {
      setBusy(false);
    }
  };

  const deleteFaq = async (id: string) => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      await apiRequest(`/faq/${id}`, { method: 'DELETE' });
      await loadAll();
      setNotice(t('تم حذف السؤال.', 'FAQ entry deleted.'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete FAQ');
    } finally {
      setBusy(false);
    }
  };

  const askFaq = async () => {
    if (!faqTestQ.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{
        answered: boolean;
        escalateToAdmin: boolean;
        answer: string;
      }>('/faq/ask', {
        method: 'POST',
        body: JSON.stringify({ question: faqTestQ.trim(), language: faqTestLang }),
      });
      setFaqTestRes(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'FAQ query failed');
    } finally {
      setBusy(false);
    }
  };

  const saveRaid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!raidConfig || busy) return;
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await apiRequest<{ config: RaidConfig }>('/raids/config', {
        method: 'PUT',
        body: JSON.stringify({
          enabled: raidConfig.enabled,
          joinThreshold: Number(raidConfig.joinThreshold),
          joinWindowSeconds: Number(raidConfig.joinWindowSeconds),
          activityBurstThreshold: Number(raidConfig.activityBurstThreshold),
          alertChannelId: raidConfig.alertChannelId || null,
          autoAlertEnabled: raidConfig.autoAlertEnabled,
        }),
      });
      setRaidConfig(res.config);
      await loadAll();
      setNotice(t('تم حفظ إعدادات الحماية من الهجمات بنجاح.', 'Raid protection configuration saved.'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save raid config');
    } finally {
      setBusy(false);
    }
  };

  const toggleLockdown = async (active: boolean) => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await apiRequest<{ config: RaidConfig }>('/raids/lockdown', {
        method: 'POST',
        body: JSON.stringify({ active, reason: lockdownReason }),
      });
      setRaidConfig(res.config);
      setNotice(
        active
          ? t('تم تفعيل الإغلاق الطارئ وإرسال الأمر للبوت.', 'Emergency Lockdown command dispatched.')
          : t('تم رفع الإغلاق الطارئ.', 'Server lockdown lifted.')
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to toggle lockdown');
    } finally {
      setBusy(false);
    }
  };

  const filteredFaqs = useMemo(() => {
    const q = faqSearch.trim().toLowerCase();
    if (!q) return faqs;
    return faqs.filter(
      (f) =>
        f.question.toLowerCase().includes(q) ||
        f.answerEn.toLowerCase().includes(q) ||
        f.answerAr.toLowerCase().includes(q) ||
        f.keywords.some((k) => k.toLowerCase().includes(q))
    );
  }, [faqs, faqSearch]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-zinc-400">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>{t('جاري تحميل عمليات السيرفر...', 'Loading Server Operations...')}</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-white tracking-tight">
            {t('عمليات السيرفر (Server Operations)', 'Server Operations')}
          </h1>
          <p className="text-sm text-zinc-400">
            {t(
              'إدارة التذاكر، الحماية من الهجمات، مساعد الأسئلة الشائعة، ونظام الترحيب المرتبط بـ Discord.',
              'Support Tickets, defensive Raid Protection, bilingual FAQ Assistant, and Welcome Embed System.'
            )}
          </p>
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={() => void loadAll()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs text-zinc-200"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
          <span>{t('تحديث البيانات', 'Refresh')}</span>
        </button>
      </div>

      {notice && (
        <div className="panel-card p-3 border-emerald-500/40 text-xs text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="panel-card p-3 border-rose-500/40 text-xs text-rose-300">{error}</div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['tickets', t(`تذاكر الدعم (${tickets.length})`, `Support Tickets (${tickets.length})`)],
            ['raids', t(`الحماية من الهجمات (${raidEvents.length})`, `Raid Protection (${raidEvents.length})`)],
            ['faq', t(`مساعد الأسئلة (${faqs.length})`, `FAQ Assistant (${faqs.length})`)],
            ['welcome', t('نظام الترحيب', 'Welcome System')],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`px-4 py-2 rounded-lg text-xs font-medium border transition-colors ${
              tab === key
                ? 'accent-active text-white'
                : 'bg-white/[0.03] border-white/[0.08] text-zinc-400 hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* 1. SUPPORT TICKETS */}
      {tab === 'tickets' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <div className="xl:col-span-7 space-y-3">
            {tickets.length === 0 ? (
              <div className="panel-card p-10 text-center text-xs text-zinc-500">
                {t('لا توجد تذاكر دعم مسجلة بعد.', 'No support tickets created yet.')}
              </div>
            ) : (
              tickets.map((tk) => (
                <div
                  key={tk.id}
                  onClick={() => void openTicketDetail(tk.id)}
                  className={`panel-card p-4 space-y-2 text-xs cursor-pointer transition-all hover:border-white/25 ${
                    selectedTicket?.ticket.id === tk.id ? 'accent-active' : ''
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-white font-semibold">{tk.ticketNumber}</span>
                      <span className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-300">{tk.category}</span>
                      <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 font-mono">
                        {tk.status}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-zinc-500">{tk.createdAt}</span>
                  </div>
                  <div className="text-sm font-semibold text-white">{tk.subject}</div>
                  <div className="text-zinc-400 flex flex-wrap gap-3">
                    <span>
                      {t('صاحب التذكرة:', 'Owner:')}{' '}
                      <strong className="text-zinc-200">{tk.discordUsername}</strong>
                    </span>
                    <span className="font-mono text-zinc-500">ID: {tk.discordUserId || '—'}</span>
                    <span>
                      {t('آخر تحديث:', 'Updated:')} <span className="font-mono">{tk.updatedAt}</span>
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="xl:col-span-5 panel-card-elevated p-5 space-y-4 text-xs">
            {!selectedTicket ? (
              <div className="py-12 text-center text-zinc-500">
                {t('اختر تذكرة لعرض تفاصيلها وتحديث حالتها.', 'Select a ticket to inspect details and update status.')}
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between gap-2 pb-3 border-b border-white/[0.08]">
                  <div>
                    <div className="font-mono text-white font-semibold">
                      {selectedTicket.ticket.ticketNumber} · {selectedTicket.ticket.status}
                    </div>
                    <div className="text-sm font-semibold text-white mt-1">
                      {selectedTicket.ticket.subject}
                    </div>
                    <div className="text-zinc-400 mt-1">
                      {selectedTicket.ticket.discordUsername} (
                      <span className="font-mono">{selectedTicket.ticket.discordUserId}</span>)
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedTicket(null)}
                    className="p-1 text-zinc-400 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {selectedTicket.ticket.summary && (
                  <div className="p-3 rounded-lg bg-[#080a0f] border border-white/[0.07] text-zinc-300">
                    {selectedTicket.ticket.summary}
                  </div>
                )}

                {canReviewCases && (
                  <div className="flex flex-wrap gap-2">
                    {(['OPEN', 'IN_PROGRESS', 'WAITING_USER', 'CLOSED'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void updateTicketStatus(
                            selectedTicket.ticket.id,
                            st,
                            st === 'IN_PROGRESS'
                          )
                        }
                        className={`px-2.5 py-1.5 rounded border text-[11px] font-mono ${
                          selectedTicket.ticket.status === st
                            ? 'accent-active text-white'
                            : 'bg-white/[0.04] border-white/[0.08] text-zinc-300 hover:bg-white/[0.1]'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                )}

                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {selectedTicket.messages.map((m) => (
                    <div key={m.id} className="p-2.5 rounded-lg bg-[#080a0f] border border-white/[0.06]">
                      <div className="flex items-center justify-between text-[11px] text-zinc-400 mb-1">
                        <span className="font-semibold text-zinc-200">
                          {m.authorUsername} ({m.authorType})
                        </span>
                        <span className="font-mono">{m.createdAt}</span>
                      </div>
                      <div className="text-zinc-300 whitespace-pre-wrap">{m.content}</div>
                    </div>
                  ))}
                </div>

                {canReviewCases && (
                  <form onSubmit={(e) => void sendTicketReply(e)} className="flex gap-2">
                    <input
                      value={ticketReply}
                      onChange={(e) => setTicketReply(e.target.value)}
                      placeholder={t('اكتب ردًا على التذكرة...', 'Write a reply...')}
                      className="flex-1 px-3 py-2 input-dark"
                    />
                    <button
                      type="submit"
                      disabled={busy || !ticketReply.trim()}
                      className="inline-flex items-center gap-1 px-3 py-2 accent-btn"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{t('إرسال', 'Send')}</span>
                    </button>
                  </form>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* 2. RAID PROTECTION */}
      {tab === 'raids' && raidConfig && (
        <div className="space-y-6">
          <div className="panel-card p-6 space-y-5 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-amber-400" />
                  <span>{t('الحماية الدفاعية من الهجمات (Raid Protection)', 'Defensive Raid Protection')}</span>
                </h2>
                <p className="text-zinc-400 mt-1">
                  {t(
                    'مراقبة الانضمامات الجماعية المشبوهة وتسجيل التنبيهات فقط — بدون أي عقوبات تلقائية على الأعضاء.',
                    'Detects suspicious join bursts and sends alerts only — zero automatic punishments or role changes.'
                  )}
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canEditConfig}
                  checked={raidConfig.enabled}
                  onChange={(e) => setRaidConfig({ ...raidConfig, enabled: e.target.checked })}
                />
                <span>{raidConfig.enabled ? t('مفعّل', 'Enabled') : t('معطّل', 'Disabled')}</span>
              </label>
            </div>

            <form onSubmit={(e) => void saveRaid(e)} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-zinc-400 mb-1">{t('حد الانضمامات (Joins)', 'Join Threshold')}</label>
                <input
                  type="number"
                  min={2}
                  max={100}
                  disabled={!canEditConfig}
                  value={raidConfig.joinThreshold}
                  onChange={(e) => setRaidConfig({ ...raidConfig, joinThreshold: Number(e.target.value) })}
                  className="w-full px-3 py-2 input-dark font-mono"
                />
              </div>
              <div>
                <label className="block text-zinc-400 mb-1">{t('النافذة الزمنية (ثانية)', 'Window (Seconds)')}</label>
                <input
                  type="number"
                  min={5}
                  max={300}
                  disabled={!canEditConfig}
                  value={raidConfig.joinWindowSeconds}
                  onChange={(e) => setRaidConfig({ ...raidConfig, joinWindowSeconds: Number(e.target.value) })}
                  className="w-full px-3 py-2 input-dark font-mono"
                />
              </div>
              <div>
                <label className="block text-zinc-400 mb-1">{t('قناة التنبيهات', 'Alert Channel')}</label>
                {channels.length > 0 ? (
                  <select
                    disabled={!canEditConfig}
                    value={raidConfig.alertChannelId || ''}
                    onChange={(e) => setRaidConfig({ ...raidConfig, alertChannelId: e.target.value || null })}
                    className="w-full px-3 py-2 input-dark"
                  >
                    <option value="">{t('بدون قناة', 'None')}</option>
                    {channels.map((c) => (
                      <option key={c.id} value={c.id}>
                        #{c.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    disabled={!canEditConfig}
                    value={raidConfig.alertChannelId || ''}
                    onChange={(e) => setRaidConfig({ ...raidConfig, alertChannelId: e.target.value || null })}
                    placeholder="Channel ID"
                    className="w-full px-3 py-2 input-dark font-mono"
                  />
                )}
              </div>
              {canEditConfig && (
                <div className="flex items-end">
                  <button type="submit" disabled={busy} className="w-full px-4 py-2 accent-btn font-medium">
                    {t('حفظ إعدادات الحماية', 'Save Raid Config')}
                  </button>
                </div>
              )}
            </form>

            {canEditConfig && (
              <div className="pt-4 border-t border-white/[0.08] flex flex-wrap items-center gap-3">
                <input
                  value={lockdownReason}
                  onChange={(e) => setLockdownReason(e.target.value)}
                  className="flex-1 min-w-[220px] px-3 py-2 input-dark"
                  placeholder={t('سبب الإغلاق الطارئ', 'Lockdown reason')}
                />
                {raidConfig.lockdownActive ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void toggleLockdown(false)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                  >
                    <Unlock className="w-3.5 h-3.5" />
                    <span>{t('رفع الإغلاق', 'Lift Lockdown')}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void toggleLockdown(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-500/20 text-rose-300 border border-rose-500/40"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>{t('تفعيل الإغلاق الطارئ', 'Enable Lockdown')}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="panel-card overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#090b0f] text-zinc-400 border-b border-white/[0.08]">
                <tr>
                  <th className="px-4 py-3">{t('الحدث', 'Event')}</th>
                  <th className="px-4 py-3">{t('الخطورة', 'Severity')}</th>
                  <th className="px-4 py-3">{t('عدد الأعضاء', 'Members')}</th>
                  <th className="px-4 py-3">{t('الوقت', 'Timestamp')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {raidEvents.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-zinc-500">
                      {t('لا توجد أحداث هجمات مسجلة.', 'No raid events recorded.')}
                    </td>
                  </tr>
                ) : (
                  raidEvents.map((ev) => (
                    <tr key={ev.id}>
                      <td className="px-4 py-3 font-mono text-white">{ev.eventType}</td>
                      <td className="px-4 py-3 font-mono text-amber-300">{ev.severity}</td>
                      <td className="px-4 py-3 font-mono">{ev.memberCount}</td>
                      <td className="px-4 py-3 font-mono text-zinc-500">{ev.createdAt}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. FAQ ASSISTANT */}
      {tab === 'faq' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <div className="xl:col-span-7 space-y-5">
            {canEditConfig && (
              <form onSubmit={(e) => void addFaq(e)} className="panel-card p-5 space-y-3 text-xs">
                <div className="text-sm font-semibold text-white flex items-center gap-2">
                  <HelpCircle className="w-4 h-4" style={{ color: 'var(--ui-icon)' }} />
                  <span>{t('إضافة سؤال لقاعدة المعرفة', 'Add FAQ Entry')}</span>
                </div>
                <input
                  required
                  value={faqQuestion}
                  onChange={(e) => setFaqQuestion(e.target.value)}
                  placeholder={t('السؤال (عربي أو إنجليزي)', 'Question (Arabic or English)')}
                  className="w-full px-3 py-2 input-dark"
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <textarea
                    rows={3}
                    required
                    value={faqAnswerAr}
                    onChange={(e) => setFaqAnswerAr(e.target.value)}
                    placeholder={t('الإجابة بالعربية', 'Arabic Answer')}
                    className="w-full px-3 py-2 input-dark"
                  />
                  <textarea
                    rows={3}
                    required
                    value={faqAnswerEn}
                    onChange={(e) => setFaqAnswerEn(e.target.value)}
                    placeholder={t('الإجابة بالإنجليزية', 'English Answer')}
                    className="w-full px-3 py-2 input-dark"
                  />
                </div>
                <input
                  value={faqKeywords}
                  onChange={(e) => setFaqKeywords(e.target.value)}
                  placeholder={t('كلمات مفتاحية مفصولة بفاصلة (مثال: تسجيل, دوري, register)', 'Keywords comma-separated')}
                  className="w-full px-3 py-2 input-dark"
                />
                <button type="submit" disabled={busy} className="inline-flex items-center gap-1.5 px-4 py-2 accent-btn">
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t('إضافة FAQ', 'Add FAQ')}</span>
                </button>
              </form>
            )}

            <div className="panel-card p-4 space-y-3 text-xs">
              <div className="flex items-center gap-2">
                <Search className="w-4 h-4 text-zinc-400" />
                <input
                  value={faqSearch}
                  onChange={(e) => setFaqSearch(e.target.value)}
                  placeholder={t('بحث في الأسئلة والكلمات المفتاحية...', 'Search FAQs and keywords...')}
                  className="flex-1 px-3 py-1.5 input-dark"
                />
              </div>

              {filteredFaqs.length === 0 ? (
                <div className="py-8 text-center text-zinc-500">
                  {t('لا توجد أسئلة مطابقة.', 'No matching FAQ entries.')}
                </div>
              ) : (
                filteredFaqs.map((f) => (
                  <div key={f.id} className="p-3.5 rounded-lg bg-[#080a0f] border border-white/[0.07] space-y-2">
                    {editingFaq?.id === f.id ? (
                      <form onSubmit={(e) => void saveEditFaq(e)} className="space-y-2">
                        <input
                          value={editingFaq.question}
                          onChange={(e) => setEditingFaq({ ...editingFaq, question: e.target.value })}
                          className="w-full px-2.5 py-1.5 input-dark"
                        />
                        <textarea
                          rows={2}
                          value={editingFaq.answerAr}
                          onChange={(e) => setEditingFaq({ ...editingFaq, answerAr: e.target.value })}
                          className="w-full px-2.5 py-1.5 input-dark"
                        />
                        <textarea
                          rows={2}
                          value={editingFaq.answerEn}
                          onChange={(e) => setEditingFaq({ ...editingFaq, answerEn: e.target.value })}
                          className="w-full px-2.5 py-1.5 input-dark"
                        />
                        <div className="flex gap-2">
                          <button type="submit" disabled={busy} className="px-3 py-1 accent-btn">
                            {t('حفظ', 'Save')}
                          </button>
                          <button type="button" onClick={() => setEditingFaq(null)} className="px-3 py-1 rounded bg-white/[0.06]">
                            {t('إلغاء', 'Cancel')}
                          </button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <div className="flex items-start justify-between gap-2">
                          <div className="font-semibold text-white">{f.question}</div>
                          {canEditConfig && (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button type="button" onClick={() => setEditingFaq(f)} className="p-1 text-zinc-400 hover:text-white">
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button type="button" onClick={() => void deleteFaq(f.id)} className="p-1 text-rose-400 hover:text-rose-300">
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                        <div className="text-zinc-300">{f.answerAr}</div>
                        <div className="text-zinc-400">{f.answerEn}</div>
                        {f.keywords.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {f.keywords.map((k, i) => (
                              <span key={i} className="px-2 py-0.5 rounded bg-white/[0.05] font-mono text-[10px] text-zinc-300">
                                {k}
                              </span>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="xl:col-span-5 panel-card-elevated p-5 space-y-4 text-xs">
            <div className="text-sm font-semibold text-white flex items-center gap-2">
              <MessageSquare className="w-4 h-4" style={{ color: 'var(--ui-icon)' }} />
              <span>{t('مساعد الأسئلة (Ask Assistant)', 'Ask FAQ Assistant')}</span>
            </div>
            <p className="text-zinc-400">
              {t(
                'يعتمد المساعد فقط على الإجابات المعتمدة في قاعدة البيانات ولا يخترع إجابات.',
                'Strictly answers from saved database FAQs; never invents answers.'
              )}
            </p>
            <select
              value={faqTestLang}
              onChange={(e) => setFaqTestLang(e.target.value as 'auto' | 'ar' | 'en')}
              className="w-full px-3 py-2 input-dark"
            >
              <option value="auto">{t('تلقائي (عربي/إنجليزي)', 'Auto Detect')}</option>
              <option value="ar">{t('العربية', 'Arabic')}</option>
              <option value="en">{t('الإنجليزية', 'English')}</option>
            </select>
            <textarea
              rows={3}
              value={faqTestQ}
              onChange={(e) => setFaqTestQ(e.target.value)}
              placeholder={t('اكتب سؤالًا للاختبار...', 'Ask a question...')}
              className="w-full px-3 py-2 input-dark"
            />
            <button
              type="button"
              disabled={busy || !faqTestQ.trim()}
              onClick={() => void askFaq()}
              className="w-full px-4 py-2 accent-btn font-medium"
            >
              {t('اسأل المساعد (Ask Assistant)', 'Ask Assistant')}
            </button>

            {faqTestRes && (
              <div
                className={`p-3.5 rounded-lg border space-y-1 ${
                  faqTestRes.answered
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                    : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                }`}
              >
                <div className="font-semibold">
                  {faqTestRes.answered
                    ? t('تم العثور على إجابة معتمدة:', 'Matched Approved Answer:')
                    : t('الإجابة غير موجودة في قاعدة المعرفة:', 'Not found in knowledge base:')}
                </div>
                <div className="whitespace-pre-wrap">{faqTestRes.answer}</div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4. WELCOME SYSTEM */}
      {tab === 'welcome' && welcome && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <form onSubmit={(e) => void saveWelcome(e)} className="xl:col-span-7 panel-card p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
              <div className="text-sm font-semibold text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4" style={{ color: 'var(--ui-icon)' }} />
                <span>{t('إعدادات رسالة الترحيب (Welcome Embed)', 'Welcome Embed Settings')}</span>
              </div>
              <label className="inline-flex items-center gap-2 text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canEditConfig}
                  checked={welcome.enabled}
                  onChange={(e) => setWelcome({ ...welcome, enabled: e.target.checked })}
                />
                <span>{welcome.enabled ? t('مفعّل', 'Enabled') : t('معطّل', 'Disabled')}</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-zinc-400 mb-1">{t('قناة الترحيب', 'Welcome Channel')}</label>
                {channels.length > 0 ? (
                  <select
                    disabled={!canEditConfig}
                    value={welcome.channelId || ''}
                    onChange={(e) => setWelcome({ ...welcome, channelId: e.target.value || null })}
                    className="w-full px-3 py-2 input-dark"
                  >
                    <option value="">{t('اختر قناة...', 'Select channel...')}</option>
                    {channels.map((c) => (
                      <option key={c.id} value={c.id}>
                        #{c.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    disabled={!canEditConfig}
                    value={welcome.channelId || ''}
                    onChange={(e) => setWelcome({ ...welcome, channelId: e.target.value || null })}
                    placeholder="Channel ID"
                    className="w-full px-3 py-2 input-dark font-mono"
                  />
                )}
              </div>

              <div>
                <label className="block text-zinc-400 mb-1">{t('لون الـ Embed', 'Embed Color')}</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    disabled={!canEditConfig}
                    value={welcome.embedColor || '#3b82f6'}
                    onChange={(e) => setWelcome({ ...welcome, embedColor: e.target.value })}
                    className="w-9 h-9 rounded bg-transparent border border-white/10"
                  />
                  <input
                    disabled={!canEditConfig}
                    value={welcome.embedColor || '#3b82f6'}
                    onChange={(e) => setWelcome({ ...welcome, embedColor: e.target.value })}
                    className="flex-1 px-3 py-2 input-dark font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-zinc-400">{t('المتغيرات:', 'Variables:')}</span>
              {['[user]', '[server]'].map((v) => (
                <button
                  key={v}
                  type="button"
                  disabled={!canEditConfig}
                  onClick={() =>
                    setWelcome({ ...welcome, embedDescription: `${welcome.embedDescription} ${v}`.trim() })
                  }
                  className="px-2 py-1 rounded bg-white/[0.06] hover:bg-white/[0.12] font-mono text-zinc-200"
                >
                  {v}
                </button>
              ))}
            </div>

            <div>
              <label className="block text-zinc-400 mb-1">{t('عنوان الترحيب (Embed Title)', 'Embed Title')}</label>
              <input
                disabled={!canEditConfig}
                value={welcome.embedTitle}
                onChange={(e) => setWelcome({ ...welcome, embedTitle: e.target.value })}
                className="w-full px-3 py-2 input-dark"
              />
            </div>

            <div>
              <label className="block text-zinc-400 mb-1">{t('وصف الترحيب (Embed Description)', 'Embed Description')}</label>
              <textarea
                rows={4}
                disabled={!canEditConfig}
                value={welcome.embedDescription}
                onChange={(e) => setWelcome({ ...welcome, embedDescription: e.target.value })}
                className="w-full px-3 py-2 input-dark"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-zinc-400 mb-1">{t('الصورة الرئيسية (Image URL)', 'Main Image URL')}</label>
                <input
                  type="url"
                  disabled={!canEditConfig}
                  value={welcome.imageUrl ?? ''}
                  onChange={(e) => setWelcome({ ...welcome, imageUrl: e.target.value || null })}
                  placeholder="https://..."
                  className="w-full px-3 py-2 input-dark font-mono"
                />
              </div>
              <div>
                <label className="block text-zinc-400 mb-1">{t('الصورة المصغرة (Thumbnail URL)', 'Thumbnail URL')}</label>
                <input
                  type="url"
                  disabled={!canEditConfig}
                  value={welcome.thumbnailUrl ?? ''}
                  onChange={(e) => setWelcome({ ...welcome, thumbnailUrl: e.target.value || null })}
                  placeholder="https://..."
                  className="w-full px-3 py-2 input-dark font-mono"
                />
              </div>
            </div>

            {canEditConfig && (
              <div className="pt-2 flex justify-end">
                <button type="submit" disabled={busy} className="inline-flex items-center gap-1.5 px-5 py-2.5 accent-btn font-medium">
                  <Save className="w-4 h-4" />
                  <span>{busy ? t('جاري الحفظ...', 'Saving...') : t('حفظ إعدادات الترحيب', 'Save Welcome Settings')}</span>
                </button>
              </div>
            )}
          </form>

          {/* Live Welcome Embed Preview */}
          <div className="xl:col-span-5 panel-card-elevated p-5 space-y-3">
            <div className="text-xs font-semibold text-white">
              {t('معاينة رسالة الترحيب في Discord', 'Discord Welcome Embed Preview')}
            </div>
            <div dir="ltr" className="rounded-xl bg-[#313338] p-4 text-[#dbdee1] font-sans text-sm">
              <div
                className="rounded bg-[#2b2d31] p-3.5 border-l-4 space-y-2.5"
                style={{ borderLeftColor: welcome.embedColor || '#3b82f6' }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <div className="font-semibold text-white text-[15px]">
                      {previewWelcomeText(welcome.embedTitle)}
                    </div>
                    <div className="text-[13px] whitespace-pre-wrap leading-relaxed">
                      {previewWelcomeText(welcome.embedDescription)}
                    </div>
                  </div>
                  {welcome.thumbnailUrl && (
                    <img src={welcome.thumbnailUrl} alt="Thumbnail" className="w-16 h-16 rounded object-cover shrink-0" />
                  )}
                </div>
                {welcome.imageUrl && (
                  <img src={welcome.imageUrl} alt="Welcome Banner" className="w-full max-h-56 rounded object-contain bg-black/20" />
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
