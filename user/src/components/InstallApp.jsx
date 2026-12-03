import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { usePWAInstall, INSTALL_STEPS } from '../lib/pwa.js';
import { Modal } from '@shared/components/ui.jsx';
import { Icon } from './Icons.jsx';

const PLATFORMS = [
  { key: 'android', ico: <Icon name="robot" size={22} />, label: 'Android' },
  { key: 'ios', ico: <Icon name="tablet" size={22} />, label: 'iPhone / iPad' },
  { key: 'samsung', ico: <Icon name="mobile" size={22} />, label: 'Samsung' },
  { key: 'desktop', ico: <Icon name="laptop" size={22} />, label: 'Laptop / PC' },
];

export function InstallSteps({ platform, pwa, onDone }) {
  const s = INSTALL_STEPS[platform];
  const sameDevice = pwa.platform === platform || (platform === 'android' && pwa.platform === 'samsung');
  return (
    <div className="stack">
      <h3>{s.title}</h3>
      {sameDevice && pwa.canPrompt && (
        <button className="btn btn-primary btn-block" onClick={async () => { await pwa.prompt(); onDone?.(); }}>
          <Icon name="download" size={18} /> Install Ayyappa Cars now
        </button>
      )}
      {platform === 'ios' && pwa.isIOS && !pwa.isIOSSafari && (
        <div className="alert alert-warn">You are not in Safari. Copy this link and open it in Safari to install.</div>
      )}
      {!pwa.secure && (
        <div className="alert alert-warn small">Installing needs a secure (https://) website. This works once the site is hosted with SSL.</div>
      )}
      <ol>{s.steps.map((t) => <li key={t}>{t}</li>)}</ol>
    </div>
  );
}

/** Shareable direct link + QR so a laptop visitor can scan and install on a phone. */
export function InstallLink() {
  const url = `${window.location.origin}/install`;
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => { QRCode.toDataURL(url, { margin: 1, width: 360, color: { dark: '#0f2742' } }).then(setQr).catch(() => {}); }, [url]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* ignore */ }
  };
  const share = () => navigator.share?.({ title: 'Ayyappa Car Rental app', text: 'Install the Ayyappa Cars app', url }).catch(() => {});
  return (
    <div className="row" style={{ alignItems: 'flex-start' }}>
      {qr && <img className="qr" src={qr} alt="QR code to open the install page on your phone" />}
      <div className="stack" style={{ flex: '1 1 220px' }}>
        <p className="small muted" style={{ margin: 0 }}>Scan with your phone camera, or share this direct download link:</p>
        <code className="mono small" style={{ wordBreak: 'break-all' }}>{url}</code>
        <div className="row">
          <button className="btn btn-ghost btn-sm" onClick={copy}>{copied ? '✓ Copied' : 'Copy link'}</button>
          {navigator.share && <button className="btn btn-ghost btn-sm" onClick={share}>Share…</button>}
        </div>
      </div>
    </div>
  );
}

/** Banner shown at the top of Login / Register pages. */
export function InstallBanner() {
  const pwa = usePWAInstall();
  const [open, setOpen] = useState(null);
  if (pwa.installed) return null;
  const quick = async (key) => {
    if (key === pwa.platform && pwa.canPrompt) { await pwa.prompt(); return; }
    setOpen(key);
  };
  return (
    <section className="install-banner" aria-label="Download the app">
      <img src="/icons/icon-192.png" alt="" />
      <div className="txt">
        <strong>Download the Ayyappa Cars app</strong>
        <div className="small muted">Free · no app store needed · works on Android, iPhone, Samsung and laptop.</div>
      </div>
      {pwa.canPrompt && (
        <button className="btn btn-primary" onClick={() => pwa.prompt()}><Icon name="download" size={18} /> Install app</button>
      )}
      <div className="platforms">
        {PLATFORMS.map((p) => (
          <button key={p.key} type="button" className={pwa.platform === p.key ? 'mine' : ''} onClick={() => quick(p.key)}>
            <span className="ico" aria-hidden>{p.ico}</span>{p.label}
          </button>
        ))}
      </div>
      {open && (
        <Modal title="Install the app" onClose={() => setOpen(null)}>
          <InstallSteps platform={open} pwa={pwa} onDone={() => setOpen(null)} />
          {open !== pwa.platform && (
            <>
              <hr style={{ border: 0, borderTop: '1px solid var(--border)', margin: '16px 0' }} />
              <p className="small"><strong>Installing on a different device?</strong></p>
              <InstallLink />
            </>
          )}
        </Modal>
      )}
    </section>
  );
}

/** Full /install page — the direct download link customers can be sent. */
export function InstallPage() {
  const pwa = usePWAInstall();
  const [tab, setTab] = useState(pwa.platform);
  return (
    <div className="container page" style={{ maxWidth: 760 }}>
      <div className="card stack">
        <div className="row">
          <img src="/icons/icon-192.png" alt="" width="64" height="64" style={{ borderRadius: 14 }} />
          <div>
            <h1 style={{ margin: 0 }}>Ayyappa Cars app</h1>
            <p className="muted" style={{ margin: 0 }}>Book cars, upload documents and track bookings from your home screen.</p>
          </div>
        </div>
        {pwa.installed ? (
          <div className="alert alert-ok">✓ The app is installed on this device. Open it from your home screen or app list.</div>
        ) : pwa.canPrompt ? (
          <button className="btn btn-primary btn-block" onClick={() => pwa.prompt()}><Icon name="download" size={18} /> Install on this device</button>
        ) : null}
        <div className="tabs" role="tablist">
          {PLATFORMS.map((p) => (
            <button key={p.key} role="tab" aria-selected={tab === p.key} className={tab === p.key ? 'on' : ''} onClick={() => setTab(p.key)}>
              <span className="ico" aria-hidden>{p.ico}</span> {p.label}
            </button>
          ))}
        </div>
        <InstallSteps platform={tab} pwa={pwa} />
        <hr style={{ border: 0, borderTop: '1px solid var(--border)' }} />
        <h3>Send to another phone</h3>
        <InstallLink />
      </div>
    </div>
  );
}
