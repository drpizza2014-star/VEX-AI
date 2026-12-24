import React, { useEffect, useState } from 'react';
import { Check, Lock, RotateCcw, ShieldAlert, X } from 'lucide-react';
import {
  ALLOWED_LANGUAGE_MODES,
  ALLOWED_REPLY_LENGTHS,
  toPublicBakeryConfig,
  validateBakeryConfig,
  type ConfigFieldErrors,
} from '../config/bakeryConfig.ts';
import { apiUrl } from '../lib/runtimeOrigin.ts';
import type {
  BakeryRuntimeConfig,
  LanguageMode,
  PublicBakeryConfig,
  ReplyLengthMode,
} from '../types/crust.ts';

interface StaffSettingsModalProps {
  open: boolean;
  hasStaffPin: boolean;
  onClose: () => void;
  onConfigUpdated: (nextPublic: PublicBakeryConfig) => void;
}

export function StaffSettingsModal({
  open,
  hasStaffPin,
  onClose,
  onConfigUpdated,
}: StaffSettingsModalProps) {
  const [staffToken, setStaffToken] = useState<string | null>(null);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [pinExists, setPinExists] = useState(hasStaffPin);

  const [lastValidConfig, setLastValidConfig] = useState<BakeryRuntimeConfig | null>(null);
  const [draftConfig, setDraftConfig] = useState<BakeryRuntimeConfig | null>(null);
  const [fieldErrors, setFieldErrors] = useState<ConfigFieldErrors>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  useEffect(() => {
    setPinExists(hasStaffPin);
  }, [hasStaffPin]);

  useEffect(() => {
    if (!savedAt) return;
    const timer = window.setTimeout(() => setSavedAt(null), 2000);
    return () => window.clearTimeout(timer);
  }, [savedAt]);

  if (!open) return null;

  const broadcastUpdate = (fullConfig: BakeryRuntimeConfig) => {
    onConfigUpdated(toPublicBakeryConfig(fullConfig));
    try {
      const ch = new BroadcastChannel('crust-bakery-config');
      ch.postMessage({ type: 'updated' });
      ch.close();
    } catch {
      // Ignore if BroadcastChannel unsupported
    }
  };

  const handleUnlockOrBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = pinInput.trim();
    if (!trimmed) {
      setPinError('Enter a staff PIN (4 to 24 characters).');
      return;
    }

    setVerifying(true);
    setPinError(null);
    try {
      const endpoint = pinExists
        ? apiUrl('/api/bakery-config/verify')
        : apiUrl('/api/staff-pin/bootstrap');
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: trimmed }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        staffToken?: string;
        config?: BakeryRuntimeConfig;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.staffToken || !data.config) {
        setPinError(data.error || 'Unable to verify staff PIN.');
        return;
      }
      setStaffToken(data.staffToken);
      setPinExists(true);
      setLastValidConfig(data.config);
      setDraftConfig(data.config);
      setPinInput('');
      setFieldErrors({});
      setSaveError(null);
    } catch {
      setPinError('Network error while checking PIN.');
    } finally {
      setVerifying(false);
    }
  };

  const persistCandidate = async (nextCandidate: BakeryRuntimeConfig) => {
    if (!lastValidConfig || !staffToken) return;
    const validation = validateBakeryConfig(nextCandidate, lastValidConfig);
    setFieldErrors(validation.errors);
    if (!validation.valid) {
      setSaveError('Invalid setting kept at last valid value.');
      return;
    }

    setIsSaving(true);
    setSaveError(null);
    try {
      const res = await fetch(apiUrl('/api/bakery-config'), {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${staffToken}`,
        },
        body: JSON.stringify({ config: validation.sanitized }),
      });
      if (res.status === 401) {
        setStaffToken(null);
        setPinError('Session expired. Enter staff PIN again.');
        return;
      }
      const payload = (await res.json()) as {
        ok?: boolean;
        error?: string;
        errors?: ConfigFieldErrors;
        config?: BakeryRuntimeConfig;
      };
      if (!res.ok || !payload.ok || !payload.config) {
        if (payload.errors) setFieldErrors(payload.errors);
        if (payload.config) setLastValidConfig(payload.config);
        setSaveError(payload.error || 'Could not save settings.');
        return;
      }
      setLastValidConfig(payload.config);
      setDraftConfig(payload.config);
      setFieldErrors({});
      setSavedAt(Date.now());
      broadcastUpdate(payload.config);
    } catch {
      setSaveError('Network error while saving.');
    } finally {
      setIsSaving(false);
    }
  };

  const updateField = <K extends keyof BakeryRuntimeConfig>(
    key: K,
    value: BakeryRuntimeConfig[K],
    instantSave = false
  ) => {
    if (!draftConfig || !lastValidConfig) return;
    const nextDraft = { ...draftConfig, [key]: value };
    setDraftConfig(nextDraft);
    const validation = validateBakeryConfig(nextDraft, lastValidConfig);
    setFieldErrors(validation.errors);
    if (instantSave && validation.valid) {
      void persistCandidate(nextDraft);
    }
  };

  const handleConfirmResetDefaults = async () => {
    if (!staffToken) return;
    setIsSaving(true);
    setSaveError(null);
    try {
      const res = await fetch(apiUrl('/api/bakery-config/reset'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${staffToken}`,
        },
        body: JSON.stringify({}),
      });
      if (res.status === 401) {
        setStaffToken(null);
        setPinError('Session expired. Enter staff PIN again.');
        return;
      }
      const payload = (await res.json()) as {
        ok?: boolean;
        config?: BakeryRuntimeConfig;
        error?: string;
      };
      if (!res.ok || !payload.ok || !payload.config) {
        setSaveError(payload.error || 'Could not reset settings.');
        return;
      }
      setLastValidConfig(payload.config);
      setDraftConfig(payload.config);
      setFieldErrors({});
      setConfirmResetOpen(false);
      setSavedAt(Date.now());
      broadcastUpdate(payload.config);
    } catch {
      setSaveError('Network error while resetting settings.');
    } finally {
      setIsSaving(false);
    }
  };

  const inputClass =
    'w-full min-h-[48px] md:min-h-[44px] px-4 py-1.5 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] text-base md:text-sm text-[#09090B] dark:text-[#FAFAFA] focus:outline-2 focus:outline-[var(--accent-text)]';
  const labelClass = 'block text-sm font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Staff settings"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#09090B]/40"
      onClick={onClose}
    >
      <div
        className="w-full max-w-none md:max-w-[720px] max-h-[88dvh] overflow-y-auto rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#111113] p-4 sm:p-5 space-y-5 shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-[var(--accent-text)]" aria-hidden="true" />
            <h2 className="font-display text-base font-semibold text-[#09090B] dark:text-[#FAFAFA]">
              Staff Settings
            </h2>
            {savedAt && (
              <span
                role="status"
                className="inline-flex items-center gap-1 text-sm md:text-xs font-medium text-[#C86A4B] dark:text-[#D97757] px-2 py-0.5 rounded-lg bg-[#D97757]/12"
              >
                <Check className="w-3 h-3" aria-hidden="true" />
                <span>Saved</span>
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close staff settings"
            className="min-h-[48px] min-w-[48px] md:min-h-[44px] md:min-w-[44px] rounded-lg flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {!staffToken || !draftConfig ? (
          <form onSubmit={(e) => void handleUnlockOrBootstrap(e)} className="space-y-4">
            <p className="text-base md:text-sm text-[#52525B] dark:text-[#A1A1AA]">
              {pinExists
                ? 'Staff only. Enter the staff PIN to view or update bakery settings.'
                : 'First-time setup: create a staff PIN (4-24 characters) to protect bakery settings.'}
            </p>
            <div>
              <label htmlFor="staff-pin-modal-input" className={labelClass}>
                {pinExists ? 'Staff PIN' : 'New Staff PIN'}
              </label>
              <input
                id="staff-pin-modal-input"
                type="password"
                autoComplete="off"
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="Enter staff PIN"
                className={inputClass}
              />
              {pinError && (
                <p role="alert" className="mt-1.5 text-sm text-[#962B27] dark:text-[#F2B8B5]">
                  {pinError}
                </p>
              )}
              {pinExists && (
                <p className="mt-1.5 text-sm md:text-xs text-[#52525B] dark:text-[#A1A1AA]">
                  Need to reset a forgotten PIN? Clear or rotate it from the Staff Admin Dashboard or Settings &gt; Secrets.
                </p>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[48px] md:min-h-[44px] px-4 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] text-sm font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={verifying}
                className="min-h-[48px] md:min-h-[44px] px-4 rounded-xl bg-zinc-950 dark:bg-white hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-sm font-medium cursor-pointer disabled:opacity-50"
              >
                {verifying ? 'Checking…' : pinExists ? 'Unlock settings' : 'Save PIN & open'}
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-5">
            {saveError && (
              <div
                role="alert"
                className="rounded-xl border border-[#D4756D]/40 bg-[#962B27]/10 px-4 py-2.5 text-sm md:text-xs text-[#962B27] dark:text-[#F2B8B5]"
              >
                {saveError}
              </div>
            )}

            <p className="text-sm md:text-xs text-[#52525B] dark:text-[#A1A1AA]">
              Changes apply immediately to the next message. VEX AI always discloses that it is a virtual assistant.
            </p>

            {/* 1. Bakery Info */}
            <section className="space-y-3 border-t border-[#E4E4E7] dark:border-[#27272A] pt-4">
              <h3 className="text-sm md:text-xs font-semibold uppercase tracking-wide text-[#52525B] dark:text-[#A1A1AA]">
                1. Bakery Info
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ss-bakery-name" className={labelClass}>
                    Bakery Name
                  </label>
                  <input
                    id="ss-bakery-name"
                    type="text"
                    value={draftConfig.BAKERY_NAME}
                    onChange={(e) => updateField('BAKERY_NAME', e.target.value)}
                    onBlur={() => void persistCandidate(draftConfig)}
                    className={inputClass}
                  />
                  {fieldErrors.BAKERY_NAME && (
                    <p className="mt-1 text-sm text-[#962B27]">{fieldErrors.BAKERY_NAME}</p>
                  )}
                </div>
                <div>
                  <label htmlFor="ss-main-phone" className={labelClass}>
                    Main Phone
                  </label>
                  <input
                    id="ss-main-phone"
                    type="text"
                    value={draftConfig.MAIN_PHONE}
                    onChange={(e) => updateField('MAIN_PHONE', e.target.value)}
                    onBlur={() => void persistCandidate(draftConfig)}
                    className={inputClass}
                  />
                  {fieldErrors.MAIN_PHONE && (
                    <p className="mt-1 text-sm text-[#962B27]">{fieldErrors.MAIN_PHONE}</p>
                  )}
                </div>
                <div>
                  <label htmlFor="ss-order-email" className={labelClass}>
                    Order Email
                  </label>
                  <input
                    id="ss-order-email"
                    type="email"
                    value={draftConfig.ORDER_EMAIL}
                    onChange={(e) => updateField('ORDER_EMAIL', e.target.value)}
                    onBlur={() => void persistCandidate(draftConfig)}
                    className={inputClass}
                  />
                  {fieldErrors.ORDER_EMAIL && (
                    <p className="mt-1 text-sm text-[#962B27]">{fieldErrors.ORDER_EMAIL}</p>
                  )}
                </div>
                <div>
                  <label htmlFor="ss-address" className={labelClass}>
                    Store Address
                  </label>
                  <input
                    id="ss-address"
                    type="text"
                    value={draftConfig.ADDRESS}
                    onChange={(e) => updateField('ADDRESS', e.target.value)}
                    onBlur={() => void persistCandidate(draftConfig)}
                    className={inputClass}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="ss-allergens" className={labelClass}>
                    Allergen Info (Config Only)
                  </label>
                  <textarea
                    id="ss-allergens"
                    rows={2}
                    value={draftConfig.ALLERGEN_INFO}
                    onChange={(e) => updateField('ALLERGEN_INFO', e.target.value)}
                    onBlur={() => void persistCandidate(draftConfig)}
                    className={inputClass}
                  />
                </div>
              </div>
            </section>

            {/* 2. Assistant Behavior */}
            <section className="space-y-3 border-t border-[#E4E4E7] dark:border-[#27272A] pt-4">
              <h3 className="text-sm md:text-xs font-semibold uppercase tracking-wide text-[#52525B] dark:text-[#A1A1AA]">
                2. Assistant Behavior
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label htmlFor="ss-greeting" className={labelClass}>
                    Greeting
                  </label>
                  <input
                    id="ss-greeting"
                    type="text"
                    value={draftConfig.GREETING}
                    onChange={(e) => updateField('GREETING', e.target.value)}
                    onBlur={() => void persistCandidate(draftConfig)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="ss-lang" className={labelClass}>
                    Language Mode
                  </label>
                  <select
                    id="ss-lang"
                    value={draftConfig.LANGUAGE_MODE}
                    onChange={(e) =>
                      updateField('LANGUAGE_MODE', e.target.value as LanguageMode, true)
                    }
                    className={inputClass}
                  >
                    {ALLOWED_LANGUAGE_MODES.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="ss-len" className={labelClass}>
                    Reply Length
                  </label>
                  <select
                    id="ss-len"
                    value={draftConfig.REPLY_LENGTH}
                    onChange={(e) =>
                      updateField('REPLY_LENGTH', e.target.value as ReplyLengthMode, true)
                    }
                    className={inputClass}
                  >
                    {ALLOWED_REPLY_LENGTHS.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </section>

            {/* 3. Features */}
            <section className="space-y-3 border-t border-[#E4E4E7] dark:border-[#27272A] pt-4">
              <h3 className="text-sm md:text-xs font-semibold uppercase tracking-wide text-[#52525B] dark:text-[#A1A1AA]">
                3. Features
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="min-h-[48px] md:min-h-[36px] flex items-center gap-2.5 text-sm md:text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftConfig.SEARCH_ENABLED}
                    onChange={(e) => updateField('SEARCH_ENABLED', e.target.checked, true)}
                    className="w-4 h-4 accent-[#09090B]"
                  />
                  <span>Google Search grounding</span>
                </label>
                <label className="min-h-[48px] md:min-h-[36px] flex items-center gap-2.5 text-sm md:text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftConfig.PREORDER_ENABLED}
                    onChange={(e) => updateField('PREORDER_ENABLED', e.target.checked, true)}
                    className="w-4 h-4 accent-[#09090B]"
                  />
                  <span>Pre-orders in chat</span>
                </label>
                <label className="min-h-[48px] md:min-h-[36px] flex items-center gap-2.5 text-sm md:text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftConfig.TIP_CARD_ENABLED}
                    onChange={(e) => updateField('TIP_CARD_ENABLED', e.target.checked, true)}
                    className="w-4 h-4 accent-[#09090B]"
                  />
                  <span>Support / Tip card</span>
                </label>
                <label className="min-h-[48px] md:min-h-[36px] flex items-center gap-2.5 text-sm md:text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftConfig.PERSIST_CUSTOMER_MEMORY}
                    onChange={(e) =>
                      updateField('PERSIST_CUSTOMER_MEMORY', e.target.checked, true)
                    }
                    className="w-4 h-4 accent-[#09090B]"
                  />
                  <span>Remember customer across sessions</span>
                </label>
                <label className="min-h-[48px] md:min-h-[36px] flex items-center gap-2.5 text-sm md:text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftConfig.TIPS_ENABLED !== false}
                    onChange={(e) => updateField('TIPS_ENABLED', e.target.checked, true)}
                    className="w-4 h-4 accent-[#09090B]"
                  />
                  <span>Robot chat tips</span>
                </label>
              </div>
            </section>

            {/* 4. Today's Update */}
            <section className="space-y-3 border-t border-[#E4E4E7] dark:border-[#27272A] pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm md:text-xs font-semibold uppercase tracking-wide text-[#52525B] dark:text-[#A1A1AA]">
                  4. Today&apos;s Update
                </h3>
                <label className="min-h-[48px] md:min-h-[36px] inline-flex items-center gap-2.5 text-sm md:text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftConfig.SHOW_TODAY_UPDATE}
                    onChange={(e) => updateField('SHOW_TODAY_UPDATE', e.target.checked, true)}
                    className="w-4 h-4 accent-[#09090B]"
                  />
                  <span>Show update &amp; banner</span>
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ss-specials" className={labelClass}>
                    Today&apos;s Specials
                  </label>
                  <textarea
                    id="ss-specials"
                    rows={2}
                    value={draftConfig.TODAY_SPECIALS}
                    onChange={(e) => updateField('TODAY_SPECIALS', e.target.value)}
                    onBlur={() => void persistCandidate(draftConfig)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="ss-soldout" className={labelClass}>
                    Sold Out Today
                  </label>
                  <textarea
                    id="ss-soldout"
                    rows={2}
                    value={draftConfig.TODAY_SOLD_OUT}
                    onChange={(e) => updateField('TODAY_SOLD_OUT', e.target.value)}
                    onBlur={() => void persistCandidate(draftConfig)}
                    className={inputClass}
                  />
                </div>
              </div>
            </section>

            {/* Footer actions: Reset to defaults confirmation + Save */}
            <div className="border-t border-[#E4E4E7] dark:border-[#27272A] pt-4 flex flex-wrap items-center justify-between gap-3">
              {confirmResetOpen ? (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#D4756D]/40 bg-[#962B27]/10 px-3 py-2 text-sm md:text-xs">
                  <ShieldAlert className="w-4 h-4 text-[#962B27]" aria-hidden="true" />
                  <span>Restore all settings to defaults?</span>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => void handleConfirmResetDefaults()}
                    className="min-h-[48px] md:min-h-[36px] px-4 md:px-2.5 py-1 rounded-lg bg-[#962B27] text-white font-medium cursor-pointer"
                  >
                    Confirm reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmResetOpen(false)}
                    className="min-h-[48px] md:min-h-[36px] px-4 md:px-2.5 py-1 rounded-lg border border-[#E4E4E7] dark:border-[#27272A] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmResetOpen(true)}
                  className="min-h-[48px] md:min-h-[44px] px-4 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#F4F4F5] dark:hover:bg-[#18181B]"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Reset to defaults</span>
                </button>
              )}

              <button
                type="button"
                disabled={isSaving}
                onClick={() => void persistCandidate(draftConfig)}
                className="min-h-[48px] md:min-h-[44px] px-4 rounded-xl bg-zinc-950 dark:bg-white hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-sm font-medium cursor-pointer disabled:opacity-50"
              >
                {isSaving ? 'Saving…' : 'Save now'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
