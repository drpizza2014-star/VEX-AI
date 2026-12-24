import React, { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiUrl, crustAuthHeaders } from '../lib/runtimeOrigin.ts';
import type { VexModelConfig } from '../lib/vexModels.ts';

interface OpenAiKeyManagerCardProps {
  firebaseUser?: User | null;
  getFreshToken?: (user: User | null) => Promise<string | null>;
  authToken?: string | null;
  onKeyUpdated?: () => void;
  showIntelligenceModelControl?: boolean;
  darkSurface?: boolean;
}

interface OpenAiKeyStatusResponse {
  configured: boolean;
  source: 'admin' | 'env' | 'none';
  maskedPreview: string | null;
  lastUpdatedAt: string | null;
  status: 'connected' | 'invalid' | 'missing' | 'configured';
  geminiConfigured?: boolean;
  testedUnsaved?: boolean;
  ok?: boolean;
  message?: string;
  error?: string;
}

interface OpenAiPresetOption {
  id: string;
  label: string;
}

export function OpenAiKeyManagerCard({
  firebaseUser = null,
  getFreshToken,
  authToken = null,
  onKeyUpdated,
  showIntelligenceModelControl = false,
  darkSurface = false,
}: OpenAiKeyManagerCardProps) {
  const [statusData, setStatusData] = useState<OpenAiKeyStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [testing, setTesting] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const [intelligenceConfig, setIntelligenceConfig] = useState<VexModelConfig | null>(null);
  const [modelPresets, setModelPresets] = useState<OpenAiPresetOption[]>([]);
  const [intelligenceModelInput, setIntelligenceModelInput] = useState('');
  const [savingModel, setSavingModel] = useState(false);

  const resolveRequestHeaders = useCallback(
    async (withJson = false): Promise<Record<string, string> | null> => {
      let token: string | null = null;
      if (getFreshToken) {
        token = await getFreshToken(firebaseUser);
        if (!token && authToken) token = authToken;
      } else if (authToken) {
        token = authToken;
      }

      // If no explicit Bearer token is available, rely on HttpOnly crust_session cookie when not in Firebase-only mode
      if (!token && getFreshToken && !authToken) {
        return null;
      }

      return crustAuthHeaders({
        ...(withJson ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      });
    },
    [authToken, firebaseUser, getFreshToken]
  );

  const loadStatus = useCallback(async () => {
    const headers = await resolveRequestHeaders(false);
    if (!headers) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(apiUrl('/api/admin/openai-key/status'), {
        credentials: 'include',
        headers,
      });
      if (!res.ok) {
        throw new Error('Could not fetch OpenAI key status.');
      }
      const data = (await res.json()) as OpenAiKeyStatusResponse;
      setStatusData(data);

      if (showIntelligenceModelControl) {
        const modelsRes = await fetch(apiUrl('/api/admin/vex-models'), {
          credentials: 'include',
          headers,
        });
        if (modelsRes.ok) {
          const modelsData = (await modelsRes.json()) as {
            models?: VexModelConfig[];
            openAiModelPresets?: OpenAiPresetOption[];
          };
          const intel = modelsData.models?.find((m) => m.id === 'vex-intelligence') ?? null;
          if (intel) {
            setIntelligenceConfig(intel);
            setIntelligenceModelInput(intel.providerModelId);
          }
          if (Array.isArray(modelsData.openAiModelPresets)) {
            setModelPresets(modelsData.openAiModelPresets);
          }
        }
      }
    } catch {
      setFeedback({ kind: 'error', text: 'Could not load OPENAI_API_KEY status.' });
    } finally {
      setLoading(false);
    }
  }, [resolveRequestHeaders, showIntelligenceModelControl]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    return () => {
      setApiKeyInput('');
      setShowKey(false);
    };
  }, []);

  const handleSaveKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const candidate = apiKeyInput.trim();
    if (!candidate) {
      setFeedback({ kind: 'error', text: 'Enter an OpenAI API key starting with "sk-".' });
      return;
    }
    const headers = await resolveRequestHeaders(true);
    if (!headers) return;

    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(apiUrl('/api/admin/openai-key'), {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ apiKey: candidate }),
      });
      const data = (await res.json().catch(() => null)) as OpenAiKeyStatusResponse | null;
      if (!res.ok || !data) {
        setFeedback({ kind: 'error', text: data?.error || 'Could not save OPENAI_API_KEY.' });
        return;
      }
      setApiKeyInput('');
      setShowKey(false);
      setStatusData(data);
      setFeedback({
        kind: data.ok ? 'ok' : 'error',
        text: data.message || 'OPENAI_API_KEY saved securely on the server.',
      });
      onKeyUpdated?.();
    } catch {
      setFeedback({ kind: 'error', text: 'Network error while saving OPENAI_API_KEY.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleTestKey = async () => {
    const candidate = apiKeyInput.trim();
    const headers = await resolveRequestHeaders(Boolean(candidate));
    if (!headers) return;

    setTesting(true);
    setFeedback(null);
    try {
      const res = await fetch(apiUrl('/api/admin/openai-key/test'), {
        method: 'POST',
        credentials: 'include',
        headers,
        ...(candidate ? { body: JSON.stringify({ apiKey: candidate }) } : {}),
      });
      const data = (await res.json().catch(() => null)) as OpenAiKeyStatusResponse | null;
      if (!res.ok || !data) {
        setFeedback({ kind: 'error', text: data?.error || 'OpenAI connection test failed.' });
        return;
      }
      setStatusData(data);
      setFeedback({
        kind: data.ok ? 'ok' : 'error',
        text: data.message || (data.ok ? 'Connected to OpenAI API.' : 'Connection check failed.'),
      });
    } catch {
      setFeedback({ kind: 'error', text: 'Network error while testing OpenAI connection.' });
    } finally {
      setTesting(false);
    }
  };

  const handleRemoveKey = async () => {
    const headers = await resolveRequestHeaders(false);
    if (!headers) return;

    setRemoving(true);
    setFeedback(null);
    try {
      const res = await fetch(apiUrl('/api/admin/openai-key'), {
        method: 'DELETE',
        credentials: 'include',
        headers,
      });
      const data = (await res.json().catch(() => null)) as OpenAiKeyStatusResponse | null;
      if (!res.ok || !data) {
        setFeedback({ kind: 'error', text: data?.error || 'Could not remove OPENAI_API_KEY.' });
        return;
      }
      setStatusData(data);
      setConfirmRemove(false);
      setShowKey(false);
      setFeedback({
        kind: 'ok',
        text:
          data.source === 'env'
            ? 'Admin override removed. Server is now using the OPENAI_API_KEY environment variable.'
            : 'OPENAI_API_KEY removed from server storage.',
      });
      onKeyUpdated?.();
    } catch {
      setFeedback({ kind: 'error', text: 'Network error while removing OPENAI_API_KEY.' });
    } finally {
      setRemoving(false);
    }
  };

  const handleSaveIntelligenceModel = async () => {
    const trimmedModel = intelligenceModelInput.trim();
    if (!intelligenceConfig || !trimmedModel) return;
    const headers = await resolveRequestHeaders(true);
    if (!headers) return;

    setSavingModel(true);
    setFeedback(null);
    try {
      const res = await fetch(apiUrl('/api/admin/vex-models'), {
        method: 'PUT',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          models: [
            {
              id: 'vex-intelligence',
              provider: 'openai',
              providerModelId: trimmedModel,
            },
          ],
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        models?: VexModelConfig[];
        error?: string;
      } | null;
      if (!res.ok || !data?.ok) {
        setFeedback({
          kind: 'error',
          text: data?.error || 'Could not update VEX Intelligence OpenAI model.',
        });
        return;
      }
      const updated = data.models?.find((m) => m.id === 'vex-intelligence');
      if (updated) {
        setIntelligenceConfig(updated);
        setIntelligenceModelInput(updated.providerModelId);
      }
      setFeedback({
        kind: 'ok',
        text: `VEX Intelligence updated to use OpenAI model "${trimmedModel}". VEX Flash & VEX Turbo remain separate.`,
      });
      onKeyUpdated?.();
    } catch {
      setFeedback({
        kind: 'error',
        text: 'Network error while saving VEX Intelligence OpenAI model.',
      });
    } finally {
      setSavingModel(false);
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
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-500 dark:text-amber-400">
          <AlertCircle className="w-3.5 h-3.5" />
          Not Configured
        </span>
      );
    }
    if (statusData.status === 'invalid') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-500 dark:text-red-400">
          <AlertCircle className="w-3.5 h-3.5" />
          Invalid Key
        </span>
      );
    }
    if (statusData.status === 'connected') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-500 dark:text-emerald-400">
          <CheckCircle2 className="w-3.5 h-3.5" />
          Connected
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300">
        <ShieldCheck className="w-3.5 h-3.5" />
        Configured
      </span>
    );
  })();

  const cardSurfaceClass = darkSurface
    ? 'rounded-2xl border border-[#30302E] bg-[#181816] text-[#F5F4F0] p-4 space-y-3.5'
    : 'rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#111113] p-5 space-y-4';

  const innerSurfaceClass = darkSurface
    ? 'rounded-xl border border-[#30302E] bg-[#111110] p-3 flex flex-wrap items-center justify-between gap-3'
    : 'rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FAFAFA] dark:bg-[#09090B] p-3.5 flex flex-wrap items-center justify-between gap-3';

  const inputClass = darkSurface
    ? 'w-full min-w-0 min-h-[42px] pl-3.5 pr-20 rounded-xl border border-[#343431] bg-[#111110] text-xs font-mono text-[#F5F4F0] placeholder:text-[#787770] focus:outline-none focus:border-[#D97757]'
    : 'w-full min-w-0 min-h-[42px] pl-3.5 pr-20 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FAFAFA] dark:bg-[#09090B] text-xs font-mono text-[#09090B] dark:text-[#FAFAFA] focus:outline-none focus:border-[#D97757]';

  const mutedTextClass = darkSurface ? 'text-[#A5A49F]' : 'text-[#52525B] dark:text-[#A1A1AA]';
  const presetIds = new Set(modelPresets.map((p) => p.id));
  const isCustomModelSelected =
    Boolean(intelligenceModelInput) && !presetIds.has(intelligenceModelInput);

  return (
    <section aria-labelledby="openai-key-heading" className={cardSurfaceClass}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-[#D97757]" aria-hidden="true" />
          <h2 id="openai-key-heading" className="font-display text-sm sm:text-base font-semibold">
            OPENAI_API_KEY
          </h2>
        </div>
        {statusBadge}
      </div>

      <p className={`text-xs leading-relaxed ${mutedTextClass}`}>
        Powers <strong className={darkSurface ? 'text-white' : 'text-zinc-900 dark:text-white'}>VEX Intelligence</strong> via the official OpenAI API. Encrypted server-side (AES-256-GCM) and never returned in full to browsers or logs. VEX Flash &amp; VEX Turbo remain separate.
      </p>

      {/* Current Connection Status Box */}
      <div className={innerSurfaceClass}>
        <div className="space-y-0.5 min-w-0">
          <div className={`text-xs font-medium ${darkSurface ? 'text-[#F5F4F0]' : 'text-[#09090B] dark:text-[#FAFAFA]'}`}>
            {statusData?.configured ? (
              <>
                Key: <span className="font-mono">{statusData.maskedPreview}</span>
              </>
            ) : (
              'OPENAI_API_KEY is not configured'
            )}
          </div>
          <div className={`text-[11px] ${mutedTextClass}`}>
            {statusData?.source === 'admin'
              ? `Source: Encrypted admin secret${
                  statusData.lastUpdatedAt
                    ? ` · Updated ${new Date(statusData.lastUpdatedAt).toLocaleString()}`
                    : ''
                }`
              : statusData?.source === 'env'
              ? 'Source: Server environment variable (OPENAI_API_KEY)'
              : 'Paste your OpenAI API key below or set OPENAI_API_KEY on the server.'}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {statusData?.source === 'admin' && !confirmRemove && (
            <button
              type="button"
              onClick={() => setConfirmRemove(true)}
              className="min-h-[34px] px-3 rounded-lg border border-red-500/30 text-red-500 dark:text-red-400 hover:bg-red-500/10 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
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
                className="min-h-[34px] px-3 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-500 cursor-pointer disabled:opacity-50"
              >
                {removing ? 'Removing…' : 'Confirm remove'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmRemove(false)}
                className={`min-h-[34px] px-2.5 rounded-lg border text-xs cursor-pointer ${
                  darkSurface
                    ? 'border-[#343431] text-[#D6D5CE]'
                    : 'border-[#E4E4E7] dark:border-[#27272A]'
                }`}
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Add / Update + Show/Hide + Test Connection Form */}
      <form onSubmit={(e) => void handleSaveKey(e)} className="space-y-2.5">
        <div className="relative">
          <input
            type={showKey ? 'text' : 'password'}
            autoComplete="new-password"
            spellCheck={false}
            value={apiKeyInput}
            onChange={(e) => setApiKeyInput(e.target.value)}
            placeholder={
              statusData?.configured
                ? 'Paste new OpenAI API key (sk-...) to replace'
                : 'Paste OpenAI API key (sk-...)'
            }
            aria-label="OPENAI_API_KEY"
            className={inputClass}
          />
          <button
            type="button"
            onClick={() => setShowKey((prev) => !prev)}
            aria-label={showKey ? 'Hide API key' : 'Show API key'}
            className={`absolute right-2 top-1/2 -translate-y-1/2 h-7 px-2 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
              darkSurface
                ? 'bg-[#252522] hover:bg-[#30302E] text-[#D6D5CE]'
                : 'bg-zinc-200/80 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200'
            }`}
          >
            {showKey ? (
              <>
                <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Hide</span>
              </>
            ) : (
              <>
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Show</span>
              </>
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={submitting || !apiKeyInput.trim()}
            className="min-h-[38px] px-4 rounded-xl bg-[#D97757] hover:bg-[#e18466] text-[#141413] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed transition-colors"
          >
            {submitting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{submitting ? 'Saving…' : 'Save API Key'}</span>
          </button>

          <button
            type="button"
            disabled={testing || (!statusData?.configured && !apiKeyInput.trim())}
            onClick={() => void handleTestKey()}
            className={`min-h-[38px] px-3.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors ${
              darkSurface
                ? 'border-[#343431] bg-[#20201E] hover:bg-[#2A2A27] text-[#F5F4F0]'
                : 'border-[#E4E4E7] dark:border-[#27272A] bg-white dark:bg-[#18181B] hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-900 dark:text-zinc-100'
            }`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{testing ? 'Testing…' : 'Test Connection'}</span>
          </button>
        </div>
      </form>

      {/* Optional VEX Intelligence OpenAI Model Selector (used in AdminDashboard) */}
      {showIntelligenceModelControl && intelligenceConfig && (
        <div
          className={`pt-3 border-t space-y-2 ${
            darkSurface ? 'border-[#30302E]' : 'border-[#E4E4E7] dark:border-[#27272A]'
          }`}
        >
          <div className="flex items-center gap-1.5 text-xs font-semibold">
            <Sparkles className="w-3.5 h-3.5 text-[#D97757]" aria-hidden="true" />
            <span>VEX Intelligence · OpenAI Model</span>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            {modelPresets.length > 0 && (
              <select
                aria-label="VEX Intelligence OpenAI model preset"
                value={isCustomModelSelected ? '__custom__' : intelligenceModelInput}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val !== '__custom__') {
                    setIntelligenceModelInput(val);
                  }
                }}
                className={`min-h-[38px] px-3 rounded-xl border text-xs ${
                  darkSurface
                    ? 'border-[#343431] bg-[#111110] text-[#F5F4F0]'
                    : 'border-[#E4E4E7] dark:border-[#27272A] bg-[#FAFAFA] dark:bg-[#09090B] text-zinc-900 dark:text-zinc-100'
                }`}
              >
                {modelPresets.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label}
                  </option>
                ))}
                <option value="__custom__">Custom OpenAI model ID…</option>
              </select>
            )}
            <input
              type="text"
              value={intelligenceModelInput}
              onChange={(e) => setIntelligenceModelInput(e.target.value)}
              placeholder="e.g. gpt-4o"
              aria-label="Custom VEX Intelligence OpenAI model ID"
              className={`flex-1 min-w-0 min-h-[38px] px-3 rounded-xl border text-xs font-mono ${
                darkSurface
                  ? 'border-[#343431] bg-[#111110] text-[#F5F4F0]'
                  : 'border-[#E4E4E7] dark:border-[#27272A] bg-[#FAFAFA] dark:bg-[#09090B] text-zinc-900 dark:text-zinc-100'
              }`}
            />
            <button
              type="button"
              disabled={savingModel || !intelligenceModelInput.trim()}
              onClick={() => void handleSaveIntelligenceModel()}
              className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-45 whitespace-nowrap ${
                darkSurface
                  ? 'bg-white text-zinc-950 hover:bg-zinc-200'
                  : 'bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 hover:opacity-90'
              }`}
            >
              {savingModel ? 'Saving…' : 'Save Model'}
            </button>
          </div>
        </div>
      )}

      {/* Gemini Health Note */}
      <div className={`text-[11px] flex items-center gap-1.5 ${mutedTextClass}`}>
        <span
          className={`w-2 h-2 rounded-full ${
            statusData?.geminiConfigured === false ? 'bg-amber-500' : 'bg-emerald-500'
          }`}
        />
        <span>
          VEX Flash &amp; VEX Turbo (Gemini):{' '}
          {statusData?.geminiConfigured === false
            ? 'Not configured (set GEMINI_API_KEY in server secrets)'
            : 'Active (independent from OpenAI)'}
        </span>
      </div>

      {feedback && (
        <div
          role={feedback.kind === 'error' ? 'alert' : 'status'}
          className={`rounded-xl px-3.5 py-2.5 text-xs border ${
            feedback.kind === 'error'
              ? 'border-red-500/35 bg-red-500/10 text-red-500 dark:text-red-300'
              : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
          }`}
        >
          {feedback.text}
        </div>
      )}
    </section>
  );
}
