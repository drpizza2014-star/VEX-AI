import React, { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { apiUrl } from '../lib/runtimeOrigin.ts';

interface OpenAiKeyManagerCardProps {
  firebaseUser: User | null;
  getFreshToken: (user: User | null) => Promise<string | null>;
}

interface OpenAiKeyStatusResponse {
  configured: boolean;
  source: 'admin' | 'env' | 'none';
  maskedPreview: string | null;
  lastUpdatedAt: string | null;
  status: 'connected' | 'invalid' | 'missing' | 'configured';
  geminiConfigured?: boolean;
  ok?: boolean;
  message?: string;
  error?: string;
}

export function OpenAiKeyManagerCard({
  firebaseUser,
  getFreshToken,
}: OpenAiKeyManagerCardProps) {
  const [statusData, setStatusData] = useState<OpenAiKeyStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [testing, setTesting] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const loadStatus = useCallback(async () => {
    const token = await getFreshToken(firebaseUser);
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(apiUrl('/api/admin/openai-key/status'), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        throw new Error('Could not fetch OpenAI key status.');
      }
      const data = (await res.json()) as OpenAiKeyStatusResponse;
      setStatusData(data);
    } catch {
      setFeedback({ kind: 'error', text: 'Could not load OpenAI key status.' });
    } finally {
      setLoading(false);
    }
  }, [firebaseUser, getFreshToken]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleSaveKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const candidate = apiKeyInput.trim();
    if (!candidate) {
      setFeedback({ kind: 'error', text: 'Enter an OpenAI API key starting with "sk-".' });
      return;
    }
    const token = await getFreshToken(firebaseUser);
    if (!token) return;

    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(apiUrl('/api/admin/openai-key'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ apiKey: candidate }),
      });
      const data = (await res.json().catch(() => null)) as OpenAiKeyStatusResponse | null;
      if (!res.ok || !data) {
        setFeedback({ kind: 'error', text: data?.error || 'Could not save OpenAI API key.' });
        return;
      }
      setApiKeyInput('');
      setStatusData(data);
      setFeedback({
        kind: data.ok ? 'ok' : 'error',
        text: data.message || 'OpenAI API key saved securely on the server.',
      });
    } catch {
      setFeedback({ kind: 'error', text: 'Network error while saving OpenAI API key.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleTestKey = async () => {
    const token = await getFreshToken(firebaseUser);
    if (!token) return;

    setTesting(true);
    setFeedback(null);
    try {
      const res = await fetch(apiUrl('/api/admin/openai-key/test'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json().catch(() => null)) as OpenAiKeyStatusResponse | null;
      if (!res.ok || !data) {
        setFeedback({ kind: 'error', text: data?.error || 'Connection test failed.' });
        return;
      }
      setStatusData(data);
      setFeedback({
        kind: data.ok ? 'ok' : 'error',
        text: data.message || (data.ok ? 'Connected to OpenAI.' : 'Connection check failed.'),
      });
    } catch {
      setFeedback({ kind: 'error', text: 'Network error while testing OpenAI connection.' });
    } finally {
      setTesting(false);
    }
  };

  const handleRemoveKey = async () => {
    const token = await getFreshToken(firebaseUser);
    if (!token) return;

    setRemoving(true);
    setFeedback(null);
    try {
      const res = await fetch(apiUrl('/api/admin/openai-key'), {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json().catch(() => null)) as OpenAiKeyStatusResponse | null;
      if (!res.ok || !data) {
        setFeedback({ kind: 'error', text: data?.error || 'Could not remove OpenAI API key.' });
        return;
      }
      setStatusData(data);
      setConfirmRemove(false);
      setFeedback({
        kind: 'ok',
        text:
          data.source === 'env'
            ? 'Admin override removed. The server is now using the OPENAI_API_KEY environment variable.'
            : 'OpenAI API key removed from server storage.',
      });
    } catch {
      setFeedback({ kind: 'error', text: 'Network error while removing OpenAI API key.' });
    } finally {
      setRemoving(false);
    }
  };

  const statusBadge = (() => {
    if (loading) {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-zinc-400">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          Checking…
        </span>
      );
    }
    if (!statusData?.configured) {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400">
          <AlertCircle className="w-3.5 h-3.5" />
          Not Configured
        </span>
      );
    }
    if (statusData.status === 'invalid') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400">
          <AlertCircle className="w-3.5 h-3.5" />
          Invalid Key
        </span>
      );
    }
    if (statusData.status === 'connected') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="w-3.5 h-3.5" />
          Connected
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200">
        <ShieldCheck className="w-3.5 h-3.5" />
        Configured
      </span>
    );
  })();

  return (
    <section
      aria-labelledby="openai-key-heading"
      className="rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#111113] p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-[var(--accent-text)]" aria-hidden="true" />
          <h2 id="openai-key-heading" className="font-display text-base font-semibold">
            OpenAI API Key Management
          </h2>
        </div>
        {statusBadge}
      </div>

      <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
        Stored encrypted on the server (AES-256-GCM) and never returned in full to browsers, logs, or source control. Existing Gemini integration remains active regardless of this setting.
      </p>

      {/* Current Status Box */}
      <div className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FAFAFA] dark:bg-[#09090B] p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]">
            {statusData?.configured ? (
              <>
                Key: <span className="font-mono">{statusData.maskedPreview}</span>
              </>
            ) : (
              'OPENAI_API_KEY is not configured'
            )}
          </div>
          <div className="text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
            {statusData?.source === 'admin'
              ? `Source: Encrypted admin secret${
                  statusData.lastUpdatedAt
                    ? ` · Updated ${new Date(statusData.lastUpdatedAt).toLocaleString()}`
                    : ''
                }`
              : statusData?.source === 'env'
              ? 'Source: Server environment variable (OPENAI_API_KEY)'
              : 'Add a key below or set OPENAI_API_KEY in your server environment variables.'}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {statusData?.configured && (
            <button
              type="button"
              disabled={testing}
              onClick={() => void handleTestKey()}
              className="min-h-[36px] px-3 rounded-lg border border-[#E4E4E7] dark:border-[#27272A] bg-white dark:bg-[#111113] hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
              Test
            </button>
          )}
          {statusData?.source === 'admin' && !confirmRemove && (
            <button
              type="button"
              onClick={() => setConfirmRemove(true)}
              className="min-h-[36px] px-3 rounded-lg border border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-500/10 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Remove
            </button>
          )}
          {confirmRemove && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={removing}
                onClick={() => void handleRemoveKey()}
                className="min-h-[36px] px-3 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-500 cursor-pointer disabled:opacity-50"
              >
                {removing ? 'Removing…' : 'Confirm remove'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmRemove(false)}
                className="min-h-[36px] px-2.5 rounded-lg border border-[#E4E4E7] dark:border-[#27272A] text-xs cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Add / Update Form */}
      <form onSubmit={(e) => void handleSaveKey(e)} className="flex flex-col sm:flex-row gap-2">
        <input
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={apiKeyInput}
          onChange={(e) => setApiKeyInput(e.target.value)}
          placeholder={
            statusData?.configured
              ? 'Enter new sk-... key to replace current key'
              : 'Enter OPENAI_API_KEY (sk-...)'
          }
          aria-label="OpenAI API key"
          className="flex-1 min-w-0 min-h-[42px] px-3.5 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FAFAFA] dark:bg-[#09090B] text-xs font-mono text-[#09090B] dark:text-[#FAFAFA] focus:outline-none focus:border-zinc-500"
        />
        <button
          type="submit"
          disabled={submitting || !apiKeyInput.trim()}
          className="min-h-[42px] px-4 rounded-xl bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
        >
          {submitting ? 'Saving & testing…' : statusData?.configured ? 'Update Key' : 'Save Key'}
        </button>
      </form>

      {/* Gemini Health Note */}
      <div className="text-[11px] text-[#52525B] dark:text-[#A1A1AA] flex items-center gap-1.5">
        <span
          className={`w-2 h-2 rounded-full ${
            statusData?.geminiConfigured === false ? 'bg-amber-500' : 'bg-emerald-500'
          }`}
        />
        <span>
          Gemini API:{' '}
          {statusData?.geminiConfigured === false
            ? 'Not configured (set GEMINI_API_KEY in server secrets)'
            : 'Active (configured via server environment)'}
        </span>
      </div>

      {feedback && (
        <div
          role={feedback.kind === 'error' ? 'alert' : 'status'}
          className={`rounded-xl px-3.5 py-2.5 text-xs border ${
            feedback.kind === 'error'
              ? 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300'
              : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          {feedback.text}
        </div>
      )}
    </section>
  );
}
