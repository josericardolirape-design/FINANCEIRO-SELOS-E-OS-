import { useEffect, useState } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

declare global {
  interface Window {
    __pwaDeferredPrompt?: BeforeInstallPromptEvent | null;
    __pwaCaptureInitialized?: boolean;
  }
}

const PWA_PROMPT_READY_EVENT = 'pwa-prompt-ready';
const PWA_INSTALLED_EVENT = 'pwa-installed';

export function initPWACapture() {
  if (typeof window === 'undefined' || window.__pwaCaptureInitialized) return;
  window.__pwaCaptureInitialized = true;

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    window.__pwaDeferredPrompt = e as BeforeInstallPromptEvent;
    window.dispatchEvent(new Event(PWA_PROMPT_READY_EVENT));
  });

  window.addEventListener('appinstalled', () => {
    window.__pwaDeferredPrompt = null;
    window.dispatchEvent(new Event(PWA_INSTALLED_EVENT));
  });
}

function isRunningStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone ===
      true
  );
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(() =>
      typeof window !== 'undefined' ? window.__pwaDeferredPrompt ?? null : null
    );
  const [isInstalled, setIsInstalled] = useState<boolean>(isRunningStandalone);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    initPWACapture();
    setIsInstalled(isRunningStandalone());

    if (window.__pwaDeferredPrompt) {
      setDeferredPrompt(window.__pwaDeferredPrompt);
    }

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    const onDisplayModeChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        setIsInstalled(true);
        window.__pwaDeferredPrompt = null;
        setDeferredPrompt(null);
      }
    };

    const onPromptReady = () => {
      setDeferredPrompt(window.__pwaDeferredPrompt ?? null);
    };
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      window.__pwaDeferredPrompt = e as BeforeInstallPromptEvent;
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      window.__pwaDeferredPrompt = null;
      setDeferredPrompt(null);
    };

    window.addEventListener(PWA_PROMPT_READY_EVENT, onPromptReady);
    window.addEventListener(PWA_INSTALLED_EVENT, onInstalled);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    mediaQuery.addEventListener('change', onDisplayModeChange);
    return () => {
      window.removeEventListener(PWA_PROMPT_READY_EVENT, onPromptReady);
      window.removeEventListener(PWA_INSTALLED_EVENT, onInstalled);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
      mediaQuery.removeEventListener('change', onDisplayModeChange);
    };
  }, []);

  const install = async () => {
    const promptEvent = deferredPrompt ?? window.__pwaDeferredPrompt ?? null;
    if (!promptEvent) return false;
    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      window.__pwaDeferredPrompt = null;
      setDeferredPrompt(null);
      if (outcome === 'accepted') {
        setIsInstalled(true);
        return true;
      }
      return false;
    } catch {
      window.__pwaDeferredPrompt = null;
      setDeferredPrompt(null);
      return false;
    }
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    install,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return isOnline;
}
