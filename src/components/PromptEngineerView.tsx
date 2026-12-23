import React, { useState } from 'react';
import {
  Wand2,
  Sparkles,
  Copy,
  Check,
  ArrowRight,
  Shield,
  Layers,
  Code,
  CheckCircle2,
  Terminal,
  Loader2,
  Globe,
  Clapperboard,
  MessageSquare,
  History,
  RotateCcw,
} from 'lucide-react';
import type { PromptEngineerResult } from '../types/promptEngineer';
import { apiUrl, crustAuthHeaders } from '../lib/runtimeOrigin';

interface PromptEngineerViewProps {
  onNavigateTab?: (tab: 'assistant' | 'html-studio' | 'video3d' | 'code') => void;
  onSendToChat?: (promptText: string) => void;
  onSendToVideo3D?: (promptText: string) => void;
  onSendToHtmlStudio?: (promptText: string) => void;
}

interface PromptHistoryEntry {
  input: string;
  result: PromptEngineerResult;
  timestamp: string;
}

export function PromptEngineerView({
  onNavigateTab,
  onSendToChat,
  onSendToVideo3D,
  onSendToHtmlStudio,
}: PromptEngineerViewProps) {
  const [inputIdea, setInputIdea] = useState('');
  const [isEnhancing, setIsEnhancing] = useState(false);
  const [result, setResult] = useState<PromptEngineerResult | null>(null);
  const [history, setHistory] = useState<PromptHistoryEntry[]>([]);
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleEnhance = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const text = inputIdea.trim();
    if (!text || isEnhancing) return;

    setErrorMsg(null);
    setIsEnhancing(true);

    try {
      const res = await fetch(apiUrl('/api/prompt-engineer/enhance'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...crustAuthHeaders(),
        },
        body: JSON.stringify({
          prompt: text,
          history: history.slice(-4).map((h) => ({
            role: 'user',
            content: `User requested: ${h.input}. Target role: ${h.result.role}. Objective: ${h.result.objective}`,
          })),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to enhance prompt.');
      }

      setResult(data.result);
      setHistory((prev) => [
        {
          input: text,
          result: data.result,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
        ...prev,
      ]);
      setInputIdea('');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to enhance prompt.');
    } finally {
      setIsEnhancing(false);
    }
  };

  const copyToClipboard = () => {
    if (!result?.enhancedPrompt) return;
    navigator.clipboard.writeText(result.enhancedPrompt);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const suggestedTarget = result?.suggestedStudioTarget || 'chat';

  return (
    <div className="flex flex-col h-full bg-zinc-950 text-zinc-100 overflow-y-auto touch-scroll p-4 sm:p-8">
      {/* Header */}
      <div className="max-w-4xl mx-auto w-full mb-6">
        <div className="flex items-center gap-3 mb-3">
          <div className="p-2.5 rounded-2xl bg-gradient-to-br from-zinc-800 to-zinc-900 border border-zinc-700 shadow-xl">
            <Wand2 className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
              Advanced Prompt Intelligence System
            </h1>
            <p className="text-xs text-zinc-400">
              Convert short or vague requests into production-grade specifications and route them across VEX AI creative engines.
            </p>
          </div>
        </div>

        {errorMsg && (
          <div className="mb-4 bg-red-950/80 border border-red-800 text-red-200 px-4 py-3 rounded-xl text-xs">
            {errorMsg}
          </div>
        )}

        {/* Input Form */}
        <form onSubmit={handleEnhance} className="bg-zinc-900/60 border border-zinc-800 rounded-2xl p-4 sm:p-6 shadow-2xl backdrop-blur-md">
          <div className="flex items-center justify-between mb-2">
            <label className="block text-xs font-semibold text-zinc-300 uppercase tracking-wider">
              {result ? 'Refine Prompt or New Request' : 'Your Idea or Raw Request'}
            </label>
            {history.length > 0 && (
              <span className="text-[11px] text-zinc-500 font-mono">
                Preserving context ({history.length} refinement{history.length > 1 ? 's' : ''})
              </span>
            )}
          </div>
          <textarea
            value={inputIdea}
            onChange={(e) => setInputIdea(e.target.value)}
            placeholder={
              result
                ? 'Follow-up refinement (e.g. "Add a PostgreSQL schema", "Make the theme luxury obsidian & gold", "Include mobile gestures")...'
                : 'e.g. "make a 3d video of spinning vex logo in space", "gaming site with dark mode and login", "portfolio for developer"...'
            }
            rows={3}
            className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-4 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-zinc-600 resize-none mb-4 shadow-inner"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-zinc-500 hidden sm:inline">
              Autonomously extracts roles, UI guidelines, constraints, and acceptance criteria.
            </span>
            <button
              type="submit"
              disabled={isEnhancing || !inputIdea.trim()}
              className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-white text-zinc-950 font-bold text-xs hover:bg-zinc-200 disabled:opacity-40 transition shadow-md cursor-pointer ml-auto"
            >
              {isEnhancing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Engineering Specification...
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  {result ? 'Refine Specification' : 'Engineer Advanced Prompt'}
                </>
              )}
            </button>
          </div>
        </form>
      </div>

      {/* Result Display */}
      {result && (
        <div className="max-w-4xl mx-auto w-full space-y-6 pb-12 animate-in fade-in duration-300">
          {/* Action Bar with Direct Studio Routing */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-zinc-900 border border-zinc-800 rounded-2xl p-4 shadow-xl">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Specification Engineered Successfully</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={copyToClipboard}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white font-medium text-xs transition border border-zinc-700 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied!' : 'Copy'}
              </button>

              {onSendToChat && (
                <button
                  type="button"
                  onClick={() => onSendToChat(result.enhancedPrompt)}
                  className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
                    suggestedTarget === 'chat'
                      ? 'bg-white text-zinc-950 hover:bg-zinc-200 shadow-md ring-2 ring-[#22c55e]'
                      : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700'
                  }`}
                  title="Send to VEX AI Chat"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  Send to Chat
                </button>
              )}

              {onSendToHtmlStudio && (
                <button
                  type="button"
                  onClick={() => onSendToHtmlStudio(result.enhancedPrompt)}
                  className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
                    suggestedTarget === 'html-studio'
                      ? 'bg-white text-zinc-950 hover:bg-zinc-200 shadow-md ring-2 ring-[#22c55e]'
                      : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700'
                  }`}
                  title="Send to VEX AI HTML Studio"
                >
                  <Globe className="w-3.5 h-3.5" />
                  Website Studio
                </button>
              )}

              {onSendToVideo3D && (
                <button
                  type="button"
                  onClick={() => onSendToVideo3D(result.enhancedPrompt)}
                  className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
                    suggestedTarget === 'video3d'
                      ? 'bg-white text-zinc-950 hover:bg-zinc-200 shadow-md ring-2 ring-[#22c55e]'
                      : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700'
                  }`}
                  title="Send to 3D Video Studio"
                >
                  <Clapperboard className="w-3.5 h-3.5" />
                  3D Video Studio
                </button>
              )}
            </div>
          </div>

          {/* Breakdown Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5 shadow-lg">
              <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-wider mb-2 flex items-center gap-2">
                <Shield className="w-3.5 h-3.5 text-white" />
                Role &amp; Technical Expertise
              </h3>
              <p className="text-sm text-zinc-200 leading-relaxed">{result.role}</p>
            </div>

            <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5 shadow-lg">
              <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-wider mb-2 flex items-center gap-2">
                <Layers className="w-3.5 h-3.5 text-white" />
                Identified Objective &amp; Intent
              </h3>
              <p className="text-sm text-zinc-200 leading-relaxed">{result.objective}</p>
            </div>
          </div>

          {/* Detailed Lists Grid */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5 shadow-lg">
              <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-wider mb-3">
                Functional Requirements
              </h3>
              <ul className="space-y-2 text-xs text-zinc-300">
                {result.requirements.map((req, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="text-[#22c55e] font-bold">•</span>
                    <span>{req}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5 shadow-lg">
              <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-wider mb-3">
                Design &amp; UI Architecture
              </h3>
              <ul className="space-y-2 text-xs text-zinc-300">
                {result.designSpecs.map((spec, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="text-[#22c55e] font-bold">•</span>
                    <span>{spec}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5 shadow-lg">
              <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-wider mb-3">
                Technical Standards &amp; Safety
              </h3>
              <ul className="space-y-2 text-xs text-zinc-300">
                {result.technicalSpecs.map((tech, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="text-[#22c55e] font-bold">•</span>
                    <span>{tech}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Full Enhanced Prompt Box */}
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Terminal className="w-4 h-4 text-white" />
                Fully Assembled Engineering Prompt
              </h3>
              <button
                type="button"
                onClick={copyToClipboard}
                className="text-xs text-zinc-400 hover:text-white flex items-center gap-1 font-medium transition cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 font-mono text-xs text-zinc-300 whitespace-pre-wrap leading-relaxed max-h-96 overflow-y-auto touch-scroll">
              {result.enhancedPrompt}
            </div>
          </div>

          {/* Previous Turn History */}
          {history.length > 1 && (
            <div className="border border-zinc-800/80 rounded-2xl bg-zinc-900/40 p-4 space-y-3">
              <h4 className="text-xs font-bold text-zinc-400 uppercase tracking-wider flex items-center gap-1.5">
                <History className="w-3.5 h-3.5" />
                Refinement History ({history.length} versions)
              </h4>
              <div className="space-y-2">
                {history.map((entry, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800 text-xs flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-white truncate">&ldquo;{entry.input}&rdquo;</p>
                      <p className="text-[11px] text-zinc-500 truncate mt-0.5">
                        {entry.result.objective} · {entry.timestamp}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setResult(entry.result)}
                      className="px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white text-[11px] font-medium border border-zinc-700 cursor-pointer shrink-0"
                    >
                      Restore
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
