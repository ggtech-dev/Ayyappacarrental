import { useEffect, useRef, useState } from 'react';
import { usePublicSettings } from './Layout.jsx';

const digits = (s) => String(s || '').replace(/\D/g, '').slice(-10);
const isMobile = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

/** Floating "Chat" button: WhatsApp, Email (Gmail) and Call — numbers come from Admin → Settings. */
export default function ChatWidget() {
  const s = usePublicSettings();
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  const wa = digits(s.whatsapp_number || s.contact_phone);
  const phone = digits(s.contact_phone || s.whatsapp_number);
  const email = String(s.contact_email || '').trim();
  if (!wa && !phone && !email) return null;

  const name = s.business_name || 'Ayyappa Car Rental';
  const msg = `Hello ${name}, I would like to enquire about renting a car.`;
  const subject = `Car rental enquiry – ${name}`;
  // On a laptop, open Gmail compose in the browser; on phones, mailto opens the Gmail / mail app.
  const mailHref = isMobile()
    ? `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(msg)}`
    : `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(email)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(msg)}`;

  return (
    <div className="chat-widget" ref={box}>
      {open && (
        <div className="chat-menu" role="menu" aria-label="Contact us">
          <div className="chat-head"><strong>Need help?</strong><span>We usually reply within minutes</span></div>
          {wa && (
            <a role="menuitem" className="chat-opt wa" href={`https://wa.me/91${wa}?text=${encodeURIComponent(msg)}`} target="_blank" rel="noreferrer">
              <span className="ic" aria-hidden><svg viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z"/></svg></span>
              <span><b>WhatsApp</b><small>+91 {wa}</small></span>
            </a>
          )}
          {email && (
            <a role="menuitem" className="chat-opt mail" href={mailHref} target="_blank" rel="noreferrer">
              <span className="ic" aria-hidden><svg viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2Zm0 4.2-8 5-8-5V6l8 5 8-5Z"/></svg></span>
              <span><b>Email</b><small>{email}</small></span>
            </a>
          )}
          {phone && (
            <a role="menuitem" className="chat-opt call" href={`tel:+91${phone}`}>
              <span className="ic" aria-hidden><svg viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.2 11.4 11.4 0 0 0 3.6.6 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.2.2 2.4.6 3.6a1 1 0 0 1-.3 1Z"/></svg></span>
              <span><b>Call us</b><small>+91 {phone}</small></span>
            </a>
          )}
        </div>
      )}
      <button className="chat-fab" aria-expanded={open} aria-label={open ? 'Close contact options' : 'Chat with us'} onClick={() => setOpen(!open)}>
        {open ? '✕' : 'Chat'}
      </button>
    </div>
  );
}
