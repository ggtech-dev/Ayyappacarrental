import { useNavigate } from 'react-router-dom';

/**
 * Header back arrow. Goes to the previous page inside the app when there is one
 * (so the car list keeps its filters), otherwise to `to` — e.g. when the page was
 * opened straight from a WhatsApp link — so it never leaves the site or closes the app.
 * `mobileOnly` hides it on wide screens (for main pages that are already in the menu).
 */
export function BackButton({ to, mobileOnly = false }) {
  const nav = useNavigate();
  const goBack = () => {
    const canGoBack = (window.history.state?.idx ?? 0) > 0;   // set by React Router for in-app history
    if (canGoBack) nav(-1);
    else nav(to, { replace: true });
  };
  return (
    <button type="button" className={`back-btn${mobileOnly ? ' mobile-only' : ''}`} onClick={goBack} aria-label="Go back">
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor"
        strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M15 5l-7 7 7 7" />
      </svg>
      <span className="back-label">Back</span>
    </button>
  );
}
