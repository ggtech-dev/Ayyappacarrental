import { api } from '@shared/lib/api.js';
import { dateOnly } from '@shared/lib/format.js';
import { useLoad, Spinner, ErrorAlert } from '@shared/components/ui.jsx';
import { TermsText } from '@shared/components/TermsText.jsx';

export { TermsText };

export function TermsPage() {
  const [d, { loading, error }] = useLoad(() => api('/terms'), []);
  if (loading) return <Spinner />;
  return (
    <div className="container page" style={{ maxWidth: 820 }}>
      <ErrorAlert error={error} />
      {d?.terms ? (
        <div className="card stack">
          <div>
            <h1 style={{ margin: 0 }}>{d.terms.title}</h1>
            <div className="small muted">Version {d.terms.version} · effective {dateOnly(d.terms.published_at)}</div>
          </div>
          <TermsText terms={d.terms} />
        </div>
      ) : !error && <p className="muted">Terms will be published soon.</p>}
    </div>
  );
}
