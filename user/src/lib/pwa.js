// PWA install support for Android (Chrome), Samsung Internet, iPhone/iPad (Safari) and laptops (Chrome/Edge).
import { useEffect, useState } from 'react';

let deferredPrompt = null;
const subs = new Set();
const emit = () => subs.forEach((f) => f());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {   // Chrome, Edge, Samsung Internet
    e.preventDefault();
    deferredPrompt = e;
    emit();
  });
  window.addEventListener('appinstalled', () => { deferredPrompt = null; localStorageSafe.set('ayr_installed', '1'); emit(); });
}

const localStorageSafe = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};

export function detectPlatform() {
  const ua = navigator.userAgent || '';
  const isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isSamsung = /SamsungBrowser/i.test(ua);
  const isAndroid = /Android/i.test(ua);
  const isMobile = isIOS || isAndroid;
  const isEdge = /Edg\//.test(ua);
  const isFirefox = /Firefox|FxiOS/.test(ua);
  const isIOSSafari = isIOS && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
  const platform = isIOS ? 'ios' : isSamsung ? 'samsung' : isAndroid ? 'android' : 'desktop';
  return { platform, isIOS, isIOSSafari, isSamsung, isAndroid, isMobile, isEdge, isFirefox };
}

export const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;

export function usePWAInstall() {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force((n) => n + 1); subs.add(f); return () => subs.delete(f); }, []);
  const info = detectPlatform();
  return {
    ...info,
    canPrompt: !!deferredPrompt,
    installed: isStandalone() || localStorageSafe.get('ayr_installed') === '1',
    secure: window.isSecureContext,
    async prompt() {
      if (!deferredPrompt) return 'unavailable';
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      deferredPrompt = null;
      emit();
      return outcome;
    },
  };
}

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (!import.meta.env.PROD && import.meta.env.VITE_PWA_DEV !== 'true') return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('SW registration failed', e));
  });
}

export const INSTALL_STEPS = {
  android: {
    title: 'Android phone (Chrome)',
    steps: ['Open this website in Google Chrome.', 'Tap “Install app” below — or tap the ⋮ menu (top-right).',
      'Choose “Install app” / “Add to Home screen”.', 'Tap Install. The Ayyappa Cars icon appears on your home screen.'],
  },
  samsung: {
    title: 'Samsung phone (Samsung Internet)',
    steps: ['Open this website in Samsung Internet.', 'Tap “Install app” below — or tap the ≡ menu (bottom-right).',
      'Choose “Add page to” → “Home screen” (or the ⬇ install icon in the address bar).', 'Tap Add. Open the app from your home screen.'],
  },
  ios: {
    title: 'iPhone / iPad (Safari)',
    steps: ['Open this website in Safari (Apple does not allow installing from Chrome on older iOS).',
      'Tap the Share button (square with an ↑ arrow) at the bottom of the screen.',
      'Scroll down and tap “Add to Home Screen”.', 'Tap Add (top-right). The Ayyappa Cars icon appears on your home screen.'],
  },
  desktop: {
    title: 'Laptop / PC (Chrome or Edge)',
    steps: ['Open this website in Google Chrome or Microsoft Edge.', 'Click “Install app” below — or click the install icon (⊕ / monitor with ↓) at the right end of the address bar.',
      'Click Install. The app opens in its own window and gets a Desktop / Start-menu shortcut.',
      'Mac users: Safari 17+ → File → “Add to Dock”.'],
  },
};
