import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  Activity,
  Bot,
  BrainCircuit,
  FileBarChart2,
  Gavel,
  Globe,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Menu,
  MessageSquareCode,
  Palette,
  Scale,
  Settings,
  Shield,
  ShieldAlert,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useLanguage } from '../contexts/LanguageContext.tsx';
import { apiRequest } from '../lib/api.ts';
import { loadOverviewStatus, type HeaderStatus } from '../lib/overviewStatus.ts';

const NAV_ITEMS = [
  { to: '/', ar: 'نظرة عامة', en: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/ai-admin', ar: 'مساعد الإدارة', en: 'AI Administrator', icon: MessageSquareCode },
  { to: '/cases', ar: 'القضايا', en: 'Moderation Cases', icon: ShieldAlert, showPending: true },
  { to: '/members', ar: 'الأعضاء', en: 'Member Intel', icon: Users },
  { to: '/feedback', ar: 'ملاحظات AI', en: 'AI Feedback', icon: Sparkles },
  { to: '/rules', ar: 'القوانين', en: 'Rules', icon: Scale },
  { to: '/punishments', ar: 'العقوبات', en: 'Punishments', icon: Gavel },
  { to: '/community', ar: 'إدارة السيرفر', en: 'Server Ops', icon: LifeBuoy },
  { to: '/reports', ar: 'التقارير', en: 'Reports', icon: FileBarChart2 },
  { to: '/discord-config', ar: 'إعدادات Discord', en: 'Discord Config', icon: Bot },
  { to: '/embed-editor', ar: 'محرر الرسائل', en: 'Embed Editor', icon: Palette },
  { to: '/ai-config', ar: 'محرك AI', en: 'AI Engine', icon: BrainCircuit },
  { to: '/settings', ar: 'إعدادات المظهر', en: 'Settings', icon: Settings },
  { to: '/security', ar: 'الأمان والسجل', en: 'Security & Audit', icon: Shield },
];

export function Layout() {
  const { admin, activeServerId, logout } = useAuth();
  const { lang, setLang, t } = useLanguage();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [headerStatus, setHeaderStatus] = useState<HeaderStatus>({
    online: null,
    latencyMs: null,
    autoModMode: 'review_required',
    pendingReviews: 0,
  });

  useEffect(() => {
    let active = true;
    let latestRequest = 0;
    const loadHeader = async () => {
      const requestId = ++latestRequest;
      const status = await loadOverviewStatus(() => apiRequest<{
          botStatus: { online: boolean; latencyMs: number | null; autoModMode: string };
          metrics: { pendingReviews: number };
        }>('/overview'));
      if (!active || requestId !== latestRequest) return;
      setHeaderStatus((previous) => status ?? { ...previous, online: null, latencyMs: null });
    };
    void loadHeader();
    const refreshTimer = window.setInterval(() => void loadHeader(), 15_000);

    const es = new EventSource('/api/stream', { withCredentials: true });
    es.addEventListener('bot_status', () => void loadHeader());
    es.addEventListener('new_case', () => void loadHeader());
    es.addEventListener('case_updated', () => void loadHeader());

    return () => {
      active = false;
      window.clearInterval(refreshTimer);
      es.close();
    };
  }, []);

  const SidebarContent = (
    <div className="flex flex-col h-full bg-[#090b0f] border-r border-white/[0.08]">
      <div className="px-5 py-5 border-b border-white/[0.08] flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-zinc-100 text-zinc-950 flex items-center justify-center font-bold text-sm tracking-tight">
            LS
          </div>
          <div>
            <div className="text-sm font-semibold text-white tracking-tight">League Sentinel</div>
            <div className="text-[11px] text-zinc-500 font-mono">AI MOD CONTROL</div>
          </div>
        </div>
        <button
          onClick={() => setMobileOpen(false)}
          className="lg:hidden text-zinc-400 hover:text-white"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `flex items-center justify-between px-3 py-2.5 rounded-lg text-sm transition-colors ${
                  isActive
                    ? 'bg-white/[0.09] text-white font-medium border border-white/[0.08]'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04] border border-transparent'
                }`
              }
            >
              <span className="flex items-center gap-3">
                <Icon className="w-4 h-4 shrink-0" />
                <span>{lang === 'ar' ? item.ar : item.en}</span>
              </span>
              {item.showPending && headerStatus.pendingReviews > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[11px] font-mono">
                  {headerStatus.pendingReviews}
                </span>
              )}
            </NavLink>
          );
        })}
      </nav>

      <div className="p-4 border-t border-white/[0.08] space-y-3">
        <div className="px-3 py-2 rounded-lg bg-white/[0.03] border border-white/[0.06] text-xs space-y-1">
          <div className="flex items-center justify-between text-zinc-400">
            <span>Guild ID</span>
            <span className="font-mono text-zinc-200 truncate max-w-[130px]">{activeServerId || '—'}</span>
          </div>
          <div className="flex items-center justify-between text-zinc-400">
            <span>Mode</span>
            <span className="font-mono text-zinc-200">{headerStatus.autoModMode}</span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 px-2">
          <div className="min-w-0">
            <div className="text-xs font-medium text-white truncate">
              {admin?.displayName || admin?.username}
            </div>
            <div className="text-[11px] text-zinc-500 font-mono">{admin?.role}</div>
          </div>
          <button
            onClick={() => void logout()}
            title="Sign out"
            className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#07080a] text-zinc-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 h-full">{SidebarContent}</div>
          <div
            className="flex-1 bg-black/70 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 border-b border-white/[0.08] bg-[#090b0f]/90 backdrop-blur-md sticky top-0 z-30 px-4 lg:px-8 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.06]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <Activity className="w-3.5 h-3.5 text-zinc-500" />
              <span>{t('لوحة إدارة الدوري الخاصة', 'Private League Operations Console')}</span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => void setLang(lang === 'ar' ? 'en' : 'ar', true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-zinc-200 transition-colors"
              title={t('تبديل اللغة إلى الإنجليزية', 'Switch language to Arabic')}
            >
              <Globe className="w-3.5 h-3.5 text-zinc-400" />
              <span>{lang === 'ar' ? 'EN' : 'AR'}</span>
            </button>

            <div
              className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium border ${
                headerStatus.online
                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                  : 'bg-zinc-800/70 text-zinc-400 border-zinc-700'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  headerStatus.online ? 'bg-emerald-400 animate-pulse' : 'bg-zinc-500'
                }`}
              />
              <span>
                {headerStatus.online === null
                  ? t('غير معروف', 'Bot Unknown')
                  : headerStatus.online
                    ? t('متصل', 'Bot Online')
                    : t('غير متصل', 'Bot Offline')}
              </span>
              {headerStatus.online && headerStatus.latencyMs !== null && (
                <span className="font-mono text-[11px] opacity-80">{headerStatus.latencyMs}ms</span>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-8 max-w-[1440px] w-full mx-auto animate-fade-in">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
