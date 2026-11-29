/**
 * Turn any thrown error into a safe JSON response.
 * Internal details (stack traces, upstream bodies) are logged, never sent.
 */
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, _req, res, _next) {
  // Malformed JSON or oversized bodies raised by express.json().
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Request body must be valid JSON' } });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large' } });
  }

  const status = Number.isInteger(err.status) && err.status >= 400 && err.status < 600 ? err.status : 500;
  if (status >= 500) {
    console.error(JSON.stringify({ level: 'error', name: err.name, message: err.message, service: err.service }));
  }

  const message = status === 500
    ? 'Something went wrong on our side. Please try again.'
    : status === 502
      ? 'A live data service is busy right now. Please try again in a minute.'
      : err.message;
  return res.status(status).json({
    error: { code: err.code ?? 'INTERNAL_ERROR', message, ...(err.field ? { field: err.field } : {}) },
  });
}

export function notFound(_req, res) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } });
}
