import { query } from '../db.js';
import { signedMediaUrl } from './signed.js';

/** Both inspection stages of a booking, each with its photo/video gallery (signed links, no storage keys). */
export async function loadInspections(bookingId) {
  const { rows } = await query(
    `SELECT bi.id, bi.stage, bi.odometer_km, bi.fuel_level, bi.notes, bi.recorded_at, u.full_name AS recorded_by_name,
            bi.customer_response, bi.customer_note, bi.customer_responded_at,
            COALESCE((SELECT json_agg(json_build_object('id', m.id, 'type', m.media_type, 'mime', m.mime_type,
                        'size', m.size_bytes, 'caption', m.caption, 'created_at', m.created_at) ORDER BY m.created_at, m.id)
                      FROM inspection_media m WHERE m.inspection_id = bi.id), '[]') AS media
       FROM booking_inspections bi LEFT JOIN users u ON u.id = bi.recorded_by
      WHERE bi.booking_id = $1`, [bookingId]);
  const out = { pickup: null, return: null };
  for (const r of rows) {
    out[r.stage] = { ...r, media: r.media.map((m) => ({ ...m, url: signedMediaUrl(m.id) })) };
  }
  const p = out.pickup?.odometer_km;
  const rt = out.return?.odometer_km;
  out.km_driven = p != null && rt != null ? rt - p : null;
  return out;
}
