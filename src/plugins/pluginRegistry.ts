import {
  buildPromptMakerSystemInstruction,
  PROMPT_MAKER_DEFAULTS,
  PROMPT_MAKER_PLUGIN_ID,
  type CrustPluginId,
  type UserPluginStates,
} from '../config/pluginsConfig.ts';

export interface CrustPluginHandlerContext {
  messageText: string;
  argumentText: string;
  isSignedIn: boolean;
  isVerified: boolean;
  enabled: boolean;
  maxWords: number;
}

export type CrustPluginHandlerResult =
  | {
      matched: false;
    }
  | {
      matched: true;
      allowed: false;
      pluginId: CrustPluginId;
      trigger: string;
      reason: 'unverified' | 'disabled' | 'empty_argument';
      errorMessage: string;
    }
  | {
      matched: true;
      allowed: true;
      pluginId: CrustPluginId;
      trigger: string;
      requestText: string;
      systemInstruction: string;
    };

export interface CrustPluginDefinition {
  id: CrustPluginId;
  name: string;
  trigger: string;
  description: string;
  defaultEnabled: boolean;
  maxWords: number;
  requiresVerifiedAccount: boolean;
  handler: (ctx: CrustPluginHandlerContext) => CrustPluginHandlerResult;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseSlashCommand(
  messageText: string,
  trigger: string
): { matched: boolean; argumentText: string } {
  const trimmed = messageText.trim();
  const pattern = new RegExp(`^${escapeRegExp(trigger)}(?:\\s+([\\s\\S]*))?$`, 'i');
  const match = trimmed.match(pattern);
  if (!match) {
    return { matched: false, argumentText: '' };
  }
  return {
    matched: true,
    argumentText: (match[1] ?? '').trim(),
  };
}

export const PROMPT_MAKER_PLUGIN: CrustPluginDefinition = {
  id: PROMPT_MAKER_PLUGIN_ID,
  name: PROMPT_MAKER_DEFAULTS.name,
  trigger: PROMPT_MAKER_DEFAULTS.trigger,
  description: PROMPT_MAKER_DEFAULTS.description,
  defaultEnabled: PROMPT_MAKER_DEFAULTS.defaultEnabled,
  maxWords: PROMPT_MAKER_DEFAULTS.maxWords,
  requiresVerifiedAccount: PROMPT_MAKER_DEFAULTS.requiresVerifiedAccount,
  handler(ctx: CrustPluginHandlerContext): CrustPluginHandlerResult {
    if (this.requiresVerifiedAccount && (!ctx.isSignedIn || !ctx.isVerified)) {
      return {
        matched: true,
        allowed: false,
        pluginId: this.id,
        trigger: this.trigger,
        reason: 'unverified',
        errorMessage: 'Sign in with a verified email account to use Prompt Maker.',
      };
    }

    if (!ctx.enabled) {
      return {
        matched: true,
        allowed: false,
        pluginId: this.id,
        trigger: this.trigger,
        reason: 'disabled',
        errorMessage:
          'Prompt Maker is turned off. Turn it on in the sidebar Plugins list to use /prompt.',
      };
    }

    if (!ctx.argumentText.trim()) {
      return {
        matched: true,
        allowed: false,
        pluginId: this.id,
        trigger: this.trigger,
        reason: 'empty_argument',
        errorMessage:
          'Add your request after /prompt, for example: /prompt make a login page with Google sign-in.',
      };
    }

    return {
      matched: true,
      allowed: true,
      pluginId: this.id,
      trigger: this.trigger,
      requestText: ctx.argumentText.trim(),
      systemInstruction: buildPromptMakerSystemInstruction(ctx.maxWords),
    };
  },
};

export const CRUST_PLUGINS: CrustPluginDefinition[] = [PROMPT_MAKER_PLUGIN];

export function getPluginById(id: string): CrustPluginDefinition | undefined {
  return CRUST_PLUGINS.find((plugin) => plugin.id === id);
}

export function matchPluginTrigger(
  messageText: string,
  options: {
    isSignedIn: boolean;
    isVerified: boolean;
    pluginsEnabled?: UserPluginStates | null;
  }
): CrustPluginHandlerResult {
  for (const plugin of CRUST_PLUGINS) {
    const parsed = parseSlashCommand(messageText, plugin.trigger);
    if (!parsed.matched) continue;
    const isEnabled =
      typeof options.pluginsEnabled?.[plugin.id] === 'boolean'
        ? Boolean(options.pluginsEnabled[plugin.id])
        : plugin.defaultEnabled;

    return plugin.handler({
      messageText,
      argumentText: parsed.argumentText,
      isSignedIn: options.isSignedIn,
      isVerified: options.isVerified,
      enabled: isEnabled,
      maxWords: plugin.maxWords,
    });
  }
  return { matched: false };
}
