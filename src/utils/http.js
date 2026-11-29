import { UpstreamError } from '../errors.js';

/**
 * fetch() wrapper with a hard timeout and consistent error handling.
 * @param {string} url
 * @param {{ service: string, timeoutMs: number, fetchImpl?: typeof fetch, init?: RequestInit }} options
 */
export async function fetchJson(url, { service, timeoutMs, fetchImpl = fetch, init = {} }) {
  let response;
  try {
    response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    const reason = error?.name === 'TimeoutError' ? 'timed out' : 'could not be reached';
    throw new UpstreamError(`${service} ${reason}`, { service });
  }

  if (!response.ok) {
    throw new UpstreamError(`${service} responded with ${response.status}`, {
      service,
      status: response.status,
    });
  }

  try {
    return await response.json();
  } catch {
    throw new UpstreamError(`${service} returned invalid JSON`, { service });
  }
}
