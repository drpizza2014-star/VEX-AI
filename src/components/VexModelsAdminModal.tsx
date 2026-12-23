import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, RotateCcw, Save, ShieldCheck, X } from 'lucide-react';
import {
  bpsToPct,
  type VexModelConfig,
  type VexModelPlanRequirement,
  type VexModelProvider,
  type VexModelsPublicState,
  type VexThinkingTier,
} from '../lib/vexModels.ts';
import { apiUrl, crustAuthHeaders } from '../lib/runtimeOrigin.ts';

interface VexModelsAdminModalProps {
  open: boolean;
  onClose: () => void;
  authToken?: string | null;
  onSaved: (state?: VexModelsPublicState) => void;
}

interface EditableModelDraft {
  id: VexModelConfig['id'];
  name: string;
  enabled: boolean;
  statusMessage: string;
  description: string;
  requiredPlan: VexModelPlanRequirement;
  separateProQuota: boolean;
  provider: VexModelProvider;
  providerModelId: string;
  thinkingLevel: VexThinkingTier;
  maxOutputTokens: number;
  contextHistoryLimit: number;
  systemInstruction: string;
  defaultQuotaPct: number;
  standardCostPct: number;
  complexCostPct: number;
}

function toDraft(m: VexModelConfig): EditableModelDraft {
  return {
    id: m.id,
    name: m.name,
    enabled: m.enabled,
    statusMessage: m.statusMessage || '',
    description: m.description,
    requiredPlan: m.requiredPlan,
    separateProQuota: m.separateProQuota,
    provider: m.provider,
    providerModelId: m.providerModelId,
    thinkingLevel: m.thinkingLevel,
    maxOutputTokens: m.maxOutputTokens,
    contextHistoryLimit: m.contextHistoryLimit,
    systemInstruction: m.systemInstruction,
    defaultQuotaPct: bpsToPct(m.defaultQuotaBps),
    standardCostPct: bpsToPct(m.standardCostBps),
    complexCostPct: bpsToPct(m.complexCostBps),
  };
}

export function VexModelsAdminModal({
  open,
  onClose,
  authToken = null,
  onSaved,
}: VexModelsAdminModalProps) {
  const [drafts, setDrafts] = useState<EditableModelDraft[]>([]);
  const [availability, setAvailability] = useState<Record<VexModelProvider, boolean> | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAdminConfigs = useCallback(async () => {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(apiUrl('/api/admin/vex-models'), {
        credentials: 'include',
        headers: crustAuthHeaders(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      });
      const data = (await res.json()) as {
        models?: VexModelConfig[];
        providerAvailability?: Record<VexModelProvider, boolean>;
        error?: string;
      };
      if (!res.ok || !data.models) {
        throw new Error(data.error || 'Could not load admin model configuration.');
      }
      setDrafts(data.models.map(toDraft));
      if (data.providerAvailability) setAvailability(data.providerAvailability);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin access required.');
    } finally {
      setLoading(false);
    }
  }, [authToken]);

  useEffect(() => {
    if (open) {
      void loadAdminConfigs();
    }
  }, [open, loadAdminConfigs]);

  const updateDraft = (id: EditableModelDraft['id'], patch: Partial<EditableModelDraft>) => {
    setDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(apiUrl('/api/admin/vex-models'), {
        method: 'PUT',
        credentials: 'include',
        headers: crustAuthHeaders({
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        }),
        body: JSON.stringify({ models: drafts }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to save model settings.');
      setNotice('Model settings and quota costs saved.');
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetQuota = async (scope: 'self' | 'all') => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(apiUrl('/api/admin/vex-models/reset-quota'), {
        method: 'POST',
        credentials: 'include',
        headers: crustAuthHeaders({
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        }),
        body: JSON.stringify({ modelId: 'all', scope }),
      });
      const data = (await res.json()) as { resetAccounts?: number; state?: VexModelsPublicState; error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to reset quotas.');
      setNotice(`Reset independent quotas for ${data.resetAccounts ?? 1} account(s).`);
      onSaved(data.state);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reset failed.');
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Administrator Model Configuration"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl rounded-t-2xl sm:rounded-2xl border border-zinc-800 bg-[#111113] text-zinc-100 shadow-2xl overflow-hidden max-h-[88dvh] flex flex-col"
      >
        <div className="flex items-center justify-between gap-3 px-4 py-3.5 border-b border-zinc-800 shrink-0">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-white" />
            <div>
              <h2 className="text-sm font-bold text-white">Admin · VEX Model Controls</h2>
              <p className="text-[11px] text-zinc-400">
                Manage availability, quota costs, starting limits, system instructions, and provider routing.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close admin panel"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-900 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {availability && (
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="px-2.5 py-1 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-300">
                Gemini server key: <strong className="text-white">{availability.gemini ? 'Configured' : 'Missing'}</strong>
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-300">
                OpenAI server key: <strong className="text-white">{availability.openai ? 'Configured' : 'Missing'}</strong>
              </span>
            </div>
          )}

          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-zinc-400">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading model configuration…
            </div>
          ) : (
            drafts.map((d) => (
              <div
                key={d.id}
                className="rounded-xl border border-zinc-800 bg-zinc-950 p-3.5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-white">{d.name}</h3>
                  <label className="inline-flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={d.enabled}
                      onChange={(e) => updateDraft(d.id, { enabled: e.target.checked })}
                      className="rounded border-zinc-700"
                    />
                    Enabled
                  </label>
                </div>

                {!d.enabled && (
                  <input
                    type="text"
                    value={d.statusMessage}
                    onChange={(e) => updateDraft(d.id, { statusMessage: e.target.value })}
                    placeholder="Unavailable message shown to users"
                    className="w-full rounded-lg bg-zinc-900 border border-zinc-800 px-3 py-1.5 text-xs text-white"
                  />
                )}

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
                  <label className="space-y-1">
                    <span className="text-[10px] text-zinc-400">Plan access</span>
                    <select
                      value={d.requiredPlan}
                      onChange={(e) => {
                        const nextPlan = e.target.value as VexModelPlanRequirement;
                        updateDraft(d.id, {
                          requiredPlan: nextPlan,
                          ...(nextPlan === 'pro' ? { separateProQuota: true } : { separateProQuota: false }),
                        });
                      }}
                      className="w-full rounded-lg bg-zinc-900 border border-zinc-800 px-2 py-1.5 text-white"
                    >
                      <option value="free">Free / Regular</option>
                      <option value="pro">Pro required</option>
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="text-[10px] text-zinc-400">Provider</span>
                    <select
                      value={d.provider}
                      onChange={(e) => updateDraft(d.id, { provider: e.target.value as VexModelProvider })}
                      className="w-full rounded-lg bg-zinc-900 border border-zinc-800 px-2 py-1.5 text-white"
                    >
                      <option value="gemini">Gemini</option>
                      <option value="openai">OpenAI</option>
                    </select>
                  </label>

                  <label className="space-y-1 sm:col-span-2">
                    <span className="text-[10px] text-zinc-400">Underlying model ID</span>
                    <input
                      type="text"
                      value={d.providerModelId}
                      onChange={(e) => updateDraft(d.id, { providerModelId: e.target.value })}
                      className="w-full rounded-lg bg-zinc-900 border border-zinc-800 px-2.5 py-1.5 text-white font-mono text-[11px]"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
                  <label className="space-y-1">
                    <span className="text-[10px] text-zinc-400">Thinking</span>
                    <select
                      value={d.thinkingLevel}
                      onChange={(e) => updateDraft(d.id, { thinkingLevel: e.target.value as VexThinkingTier })}
                      className="w-full rounded-lg bg-zinc-900 border border-zinc-800 px-2 py-1.5 text-white"
                    >
                      <option value="minimal">minimal</option>
                      <option value="low">low</option>
                      <option value="medium">medium</option>
                      <option value="high">high</option>
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="text-[10px] text-zinc-400">Context msgs</span>
                    <input
                      type="number"
                      min={4}
                      max={50}
                      value={d.contextHistoryLimit}
                      onChange={(e) => updateDraft(d.id, { contextHistoryLimit: Number(e.target.value) })}
                      className="w-full rounded-lg bg-zinc-900 border border-zinc-800 px-2 py-1.5 text-white tabular-nums"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[10px] text-zinc-400">Max tokens</span>
                    <input
                      type="number"
                      min={128}
                      max={8192}
                      value={d.maxOutputTokens}
                      onChange={(e) => updateDraft(d.id, { maxOutputTokens: Number(e.target.value) })}
                      className="w-full rounded-lg bg-zinc-900 border border-zinc-800 px-2 py-1.5 text-white tabular-nums"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[10px] text-zinc-400">Start quota %</span>
                    <input
                      type="number"
                      min={1}
                      max={1000}
                      step={1}
                      value={d.defaultQuotaPct}
                      onChange={(e) => updateDraft(d.id, { defaultQuotaPct: Number(e.target.value) })}
                      className="w-full rounded-lg bg-zinc-900 border border-zinc-800 px-2 py-1.5 text-white tabular-nums"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[10px] text-zinc-400">Std cost %</span>
                    <input
                      type="number"
                      min={0.1}
                      max={50}
                      step={0.1}
                      value={d.standardCostPct}
                      onChange={(e) => updateDraft(d.id, { standardCostPct: Number(e.target.value) })}
                      className="w-full rounded-lg bg-zinc-900 border border-zinc-800 px-2 py-1.5 text-white tabular-nums"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[10px] text-zinc-400">Complex %</span>
                    <input
                      type="number"
                      min={0.1}
                      max={50}
                      step={0.1}
                      value={d.complexCostPct}
                      onChange={(e) => updateDraft(d.id, { complexCostPct: Number(e.target.value) })}
                      className="w-full rounded-lg bg-zinc-900 border border-zinc-800 px-2 py-1.5 text-white tabular-nums"
                    />
                  </label>
                </div>

                <label className="block space-y-1 text-xs">
                  <span className="text-[10px] text-zinc-400">Model system instruction</span>
                  <textarea
                    value={d.systemInstruction}
                    onChange={(e) => updateDraft(d.id, { systemInstruction: e.target.value })}
                    rows={2}
                    className="w-full rounded-lg bg-zinc-900 border border-zinc-800 px-2.5 py-1.5 text-xs text-zinc-200"
                  />
                </label>
              </div>
            ))
          )}

          {notice && (
            <div className="rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-white">
              {notice}
            </div>
          )}
          {error && (
            <div className="rounded-xl border border-red-900 bg-red-950/60 px-3 py-2 text-xs text-red-200">
              {error}
            </div>
          )}
        </div>

        <div className="border-t border-zinc-800 bg-zinc-950 px-4 py-3 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving || loading}
              onClick={() => void handleResetQuota('self')}
              className="min-h-[36px] px-3 rounded-lg border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-xs text-zinc-200 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset my quota
            </button>
            <button
              type="button"
              disabled={saving || loading}
              onClick={() => void handleResetQuota('all')}
              className="min-h-[36px] px-3 rounded-lg border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-xs text-zinc-300 cursor-pointer disabled:opacity-50"
            >
              Reset all
            </button>
          </div>
          <button
            type="button"
            disabled={saving || loading}
            onClick={() => void handleSave()}
            className="min-h-[36px] px-4 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Save settings
          </button>
        </div>
      </div>
    </div>
  );
}
