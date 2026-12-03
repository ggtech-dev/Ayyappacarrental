import { z } from 'zod';

// Short, friendly default messages shown under form fields. Messages written in a schema
// (e.g. 'Enter a valid 10-digit Indian mobile number') always take priority over these.
const NOUN = { string: 'characters', array: 'items', set: 'items' };
z.config({
  customError: (iss) => {
    if (iss.code === 'invalid_type') {
      if (iss.input === undefined || iss.input === null) return 'Required';
      if (iss.expected === 'number') return 'Enter a number';
      if (iss.expected === 'boolean') return 'Choose yes or no';
      return 'Invalid value';
    }
    if (iss.code === 'too_small') {
      const n = Number(iss.minimum);
      if (iss.origin === 'number') return iss.inclusive ? `Must be at least ${n}` : `Must be more than ${n}`;
      if (n <= 1 && iss.origin === 'string') return 'Required';
      if (n <= 1) return 'Add at least one';
      return `Enter at least ${n} ${NOUN[iss.origin] || ''}`.trim();
    }
    if (iss.code === 'too_big') {
      const n = Number(iss.maximum);
      if (iss.origin === 'number') return iss.inclusive ? `Must be at most ${n}` : `Must be less than ${n}`;
      return `Keep it to ${n} ${NOUN[iss.origin] || ''} or fewer`.trim();
    }
    if (iss.code === 'invalid_value') return 'Please choose one of the options';
    if (iss.code === 'invalid_format') {
      if (iss.format === 'date') return 'Enter a valid date';
      if (iss.format === 'datetime') return 'Enter a valid date and time';
      if (iss.format === 'email') return 'Enter a valid email';
      return 'Invalid format';
    }
    return undefined;   // zod's default
  },
});

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const badRequest = (m, d) => new HttpError(400, m, d);
export const notFound = (m = 'Not found') => new HttpError(404, m);
export const forbidden = (m = 'You do not have access to this.') => new HttpError(403, m);

/** Validate with a zod schema; throws a 400 listing field errors. */
export function parse(schema, data) {
  const r = schema.safeParse(data);
  if (!r.success) {
    const fields = {};
    for (const i of r.error.issues) fields[i.path.join('.') || '_'] = i.message;
    throw badRequest('Please check the highlighted fields.', fields);
  }
  return r.data;
}

export function errorHandler(isProd) {
  // eslint-disable-next-line no-unused-vars
  return (err, req, res, next) => {
    let status = err.status || 500;
    let message = err.message || 'Something went wrong';
    let details = err.details;

    if (typeof err.code === 'string' && /^CR\d{3}$/.test(err.code)) {
      status = Number(err.code.slice(2));           // business rule raised in PL/pgSQL
    } else if (err.code === '23505') {
      status = 409;
      message = err.constraint === 'ux_pe_verified_ref'
        ? 'This UPI transaction ID is already verified on another payment. Check the bank/UPI app — it may be a reused screenshot.'
        : 'This record already exists (duplicate value).';
    } else if (err.code === '23503') {
      status = 409; message = 'This record is linked to other data and cannot be changed.';
    } else if (err.code === '22P02' || err.code === '22007' || err.code === '22008') {
      status = 400; message = 'Invalid value supplied.';
    } else if (err.name === 'MulterError') {
      status = 400; message = err.code === 'LIMIT_FILE_SIZE' ? 'File is too large.' : 'Upload failed: ' + err.message;
    }
    if (status >= 500) {
      console.error('[error]', req.method, req.originalUrl, err);
      if (isProd) message = 'Something went wrong. Please try again.';
    }
    res.status(status).json({ ok: false, error: { message, ...(details ? { fields: details } : {}) } });
  };
}
