import { useEffect, useState } from 'react';
import {
  getBrowserLaunchUrl,
  isEmbeddedIframe,
  isLocalFileContext,
  isRunningInsideInstalledApp,
} from '../lib/runtimeOrigin.ts';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => isRunningInsideInstalledApp());
  const [isIOS, setIsIOS] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);
  const [isEmbedded, setIsEmbedded] = useState(false);
  const [isLocalContext, setIsLocalContext] = useState(false);

  useEffect(() => {
    const syncInstalledState = () => {
      setIsInstalled(isRunningInsideInstalledApp());
    };
    syncInstalledState();

    const ua = (window.navigator?.userAgent || '').toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));
    setIsAndroid(/android/.test(ua));
    setIsEmbedded(isEmbeddedIframe());
    setIsLocalContext(isLocalFileContext());

    const standaloneQuery = window.matchMedia?.('(display-mode: standalone)');
    const fullscreenQuery = window.matchMedia?.('(display-mode: fullscreen)');
    standaloneQuery?.addEventListener?.('change', syncInstalledState);
    fullscreenQuery?.addEventListener?.('change', syncInstalledState);

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      if (isRunningInsideInstalledApp()) {
        setIsInstalled(true);
        setDeferredPrompt(null);
        return;
      }
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      standaloneQuery?.removeEventListener?.('change', syncInstalledState);
      fullscreenQuery?.removeEventListener?.('change', syncInstalledState);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async (): Promise<boolean> => {
    if (!deferredPrompt || isInstalled) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  const hostedBase = getBrowserLaunchUrl();

  return {
    isInstallable: !isInstalled && Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    isAndroid,
    isEmbedded,
    isLocalContext,
    hostedUrl: hostedBase,
    installUrl: `${hostedBase}/download`,
    install,
  };
}
