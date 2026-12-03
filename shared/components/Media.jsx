import { useEffect, useState } from 'react';
import { dateTime } from '../lib/format.js';

/** Grid of inspection photos/videos with a full-screen viewer. onDelete is admin-only. */
export function MediaGallery({ media, onDelete, empty = 'No photos or videos yet.' }) {
  const [idx, setIdx] = useState(null);
  useEffect(() => {
    if (idx === null) return undefined;
    const k = (e) => {
      if (e.key === 'Escape') setIdx(null);
      if (e.key === 'ArrowRight') setIdx((i) => Math.min(media.length - 1, i + 1));
      if (e.key === 'ArrowLeft') setIdx((i) => Math.max(0, i - 1));
    };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [idx, media.length]);
  if (!media?.length) return <p className="small muted" style={{ margin: 0 }}>{empty}</p>;
  const cur = idx !== null ? media[idx] : null;
  const photos = media.filter((m) => m.type === 'photo').length;
  return (
    <>
      <div className="small muted" style={{ marginBottom: 6 }}>{photos} photo{photos === 1 ? '' : 's'} · {media.length - photos} video{media.length - photos === 1 ? '' : 's'}</div>
      <div className="media-grid">
        {media.map((m, i) => (
          <div key={m.id} style={{ position: 'relative' }}>
            <button type="button" className="media-tile" onClick={() => setIdx(i)} aria-label={`Open ${m.type} ${i + 1}`}>
              {m.type === 'photo'
                ? <img src={m.url} alt={m.caption || `Photo ${i + 1}`} loading="lazy" />
                : <><video src={`${m.url}#t=0.5`} preload="metadata" muted playsInline /><span className="play">▶</span></>}
            </button>
            {onDelete && <button type="button" className="del" onClick={() => onDelete(m)} aria-label="Delete">✕ Delete</button>}
          </div>
        ))}
      </div>
      {cur && (
        <div className="lightbox" role="dialog" aria-modal="true" onMouseDown={(e) => e.target === e.currentTarget && setIdx(null)}>
          {cur.type === 'photo'
            ? <img src={cur.url} alt={cur.caption || ''} />
            : <video key={cur.id} src={cur.url} controls autoPlay playsInline />}
          <div className="bar">
            <button onClick={() => setIdx(Math.max(0, idx - 1))} disabled={idx === 0}>← Prev</button>
            <span className="small">{idx + 1} / {media.length} · {dateTime(cur.created_at)}{cur.caption ? ` · ${cur.caption}` : ''}</span>
            <button onClick={() => setIdx(Math.min(media.length - 1, idx + 1))} disabled={idx === media.length - 1}>Next →</button>
            <a href={cur.url} target="_blank" rel="noreferrer" style={{ color: '#fff' }} className="small">Open full size</a>
            <button onClick={() => setIdx(null)}>✕ Close</button>
          </div>
        </div>
      )}
    </>
  );
}

export const FUEL_LABELS = { empty: 'Empty', '1/4': '¼ tank', '1/2': '½ tank', '3/4': '¾ tank', full: 'Full' };
