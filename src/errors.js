/** Error raised for anything the client can fix (bad input). Maps to HTTP 400. */
export class ValidationError extends Error {
  constructor(message, field) {
    super(message);
    this.name = 'ValidationError';
    this.status = 400;
    this.code = 'INVALID_INPUT';
    this.field = field;
  }
}

/** Error raised when a third-party service (air data, Gemini) fails. Maps to HTTP 502. */
export class UpstreamError extends Error {
  constructor(message, { service, status } = {}) {
    super(message);
    this.name = 'UpstreamError';
    this.status = 502;
    this.code = 'UPSTREAM_UNAVAILABLE';
    this.service = service;
    this.upstreamStatus = status;
  }
}
