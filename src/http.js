/**
 * Small wrappers around Node's built-in `fetch` (Node 18+).
 *
 * Replaces the previous axios dependency. Every helper throws an `HttpError`
 * on a non-2xx response so callers can rely on plain try/catch instead of
 * checking status codes by hand.
 */
import fs from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

/** Maximum number of characters of a response body to include in errors. */
const MAX_ERROR_BODY_LENGTH = 1000;

export class HttpError extends Error {
  /**
   * @param {string} method - HTTP method of the failed request
   * @param {string} url - URL of the failed request (without credentials)
   * @param {number} status - HTTP status code returned by the server
   * @param {string} body - Response body (truncated)
   */
  constructor(method, url, status, body) {
    super(`${method} ${url} failed with status ${status}: ${body}`);
    this.name = 'HttpError';
    this.status = status;
    this.body = body;
  }
}

/**
 * Throw an `HttpError` if the response is not successful.
 *
 * @param {Response} response - The fetch response
 * @param {string} method - The HTTP method used
 * @param {string} url - The URL requested
 * @returns {Promise<Response>} The same response, if it was successful
 */
const ensureOk = async (response, method, url) => {
  if (response.ok) {
    return response;
  }

  let body = '';
  try {
    body = (await response.text()).slice(0, MAX_ERROR_BODY_LENGTH);
  } catch {
    // The body is only used to make the error message more helpful.
  }

  throw new HttpError(method, url, response.status, body);
};

/**
 * Perform an HTTP request and parse the JSON response.
 *
 * @param {string} url - The URL to request
 * @param {object} [options]
 * @param {string} [options.method='GET'] - The HTTP method
 * @param {Record<string, string>} [options.headers] - Extra request headers
 * @param {unknown} [options.json] - A value to send as a JSON body
 * @returns {Promise<any>} The parsed JSON body, or `null` for empty responses
 */
export const requestJSON = async (
  url,
  { method = 'GET', headers, json } = {},
) => {
  const init = { method, headers: { Accept: 'application/json', ...headers } };

  if (json !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(json);
  }

  const response = await ensureOk(await fetch(url, init), method, url);

  // 204 No Content (e.g. Zenodo DELETE) has no body to parse.
  const text = await response.text();
  return text ? JSON.parse(text) : null;
};

/**
 * Stream a remote file to disk without buffering it in memory.
 * Redirects (e.g. GitHub release assets and zipballs) are followed.
 *
 * @param {string} url - The URL to download
 * @param {string} filePath - Where to write the file
 * @param {Record<string, string>} [headers] - Extra request headers
 * @returns {Promise<void>}
 */
export const downloadToFile = async (url, filePath, headers = {}) => {
  const response = await ensureOk(await fetch(url, { headers }), 'GET', url);

  await pipeline(
    Readable.fromWeb(response.body),
    fs.createWriteStream(filePath),
  );
};

/**
 * Stream a local file to a URL with a PUT request.
 *
 * @param {string} url - The URL to upload to
 * @param {string} filePath - The file to upload
 * @param {Record<string, string>} [headers] - Extra request headers
 * @returns {Promise<any>} The parsed JSON response body
 */
export const uploadFile = async (url, filePath, headers = {}) => {
  const { size } = await fs.promises.stat(filePath);

  const response = await fetch(url, {
    method: 'PUT',
    headers: {
      // Zenodo's bucket API expects raw bytes, not multipart form data.
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(size),
      ...headers,
    },
    body: fs.createReadStream(filePath),
    // Required by fetch when the request body is a stream.
    duplex: 'half',
  });

  await ensureOk(response, 'PUT', url);

  const text = await response.text();
  return text ? JSON.parse(text) : null;
};
