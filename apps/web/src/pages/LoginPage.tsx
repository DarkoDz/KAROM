import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Lock, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useAuth } from '../contexts/AuthContext.tsx';

export function LoginPage() {
  const { admin, refreshAuth } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [providers, setProviders] = useState({
    discordOAuthEnabled: false,
    localAdminEnabled: false,
  });
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const oauthError = searchParams.get('error');

  useEffect(() => {
    if (admin) {
      navigate('/', { replace: true });
    }
  }, [admin, navigate]);

  useEffect(() => {
    apiRequest<{ discordOAuthEnabled: boolean; localAdminEnabled: boolean }>('/auth/providers')
      .then(setProviders)
      .catch(() => null);
  }, []);

  const handleLocalLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await apiRequest('/auth/local', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      await refreshAuth();
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#07080a] flex items-center justify-center p-4">
      <div className="w-full max-w-md panel-card-elevated p-8 space-y-6">
        <div className="space-y-2">
          <div className="w-10 h-10 rounded-lg bg-zinc-100 text-zinc-950 flex items-center justify-center">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <h1 className="text-xl font-semibold text-white tracking-tight">
            League Sentinel Control Center
          </h1>
          <p className="text-sm text-zinc-400">
            Authorized league staff and administrators only. All actions are audited.
          </p>
        </div>

        {(error || oauthError) && (
          <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
            {error ||
              (oauthError === 'unauthorized_discord_account'
                ? 'Your Discord account is not authorized as an administrator for this league.'
                : `Authentication error: ${oauthError}`)}
          </div>
        )}

        <div className="space-y-3">
          <a
            href="/api/auth/discord"
            className={`w-full flex items-center justify-center gap-2.5 py-2.5 px-4 rounded-lg text-sm font-medium transition-colors ${
              providers.discordOAuthEnabled
                ? 'bg-white text-zinc-950 hover:bg-zinc-200'
                : 'bg-zinc-800 text-zinc-400 cursor-not-allowed pointer-events-none'
            }`}
          >
            <Lock className="w-4 h-4" />
            <span>Continue with Discord OAuth2</span>
          </a>

          {!providers.discordOAuthEnabled && (
            <p className="text-xs text-zinc-500 text-center">
              Configure <code className="text-zinc-300">DISCORD_CLIENT_ID</code> and{' '}
              <code className="text-zinc-300">DISCORD_CLIENT_SECRET</code> in <code className="text-zinc-300">.env</code> to enable Discord sign-in.
            </p>
          )}
        </div>

        {providers.localAdminEnabled && (
          <form onSubmit={handleLocalLogin} className="pt-4 border-t border-white/[0.08] space-y-4">
            <div className="text-xs font-medium text-zinc-400 uppercase tracking-wider">
              Bootstrap Local Administrator
            </div>
            <div className="space-y-3">
              <input
                type="text"
                placeholder="Username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm input-dark"
              />
              <input
                type="password"
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm input-dark"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white text-sm font-medium border border-white/[0.08] transition-colors disabled:opacity-50"
            >
              {submitting ? 'Authenticating...' : 'Sign In'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
