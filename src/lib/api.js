export class ApiError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export function createApiClient(baseUrl = '/api', fetcher = globalThis.fetch) {
  const base = baseUrl.replace(/\/+$/, '');
  return async function request(path, { method = 'GET', body, token, signal } = {}) {
    if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\'))
      throw new TypeError('Use an API path such as /events.');

    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;

    let response;
    try {
      response = await fetcher(`${base}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: 'omit',
        redirect: 'error',
        signal,
      });
    } catch (error) {
      if (signal?.aborted || error.name === 'AbortError') throw error;
      throw new ApiError(0, 'NETWORK_ERROR', 'The server could not be reached.');
    }

    if (response.status === 204) return undefined;
    let data;
    try {
      data = await response.json();
    } catch (error) {
      if (signal?.aborted || error.name === 'AbortError') throw error;
      if (response.ok)
        throw new ApiError(
          response.status,
          'INVALID_RESPONSE',
          'The server sent an invalid response.',
        );
    }
    if (!response.ok) {
      const problem = data?.error;
      throw new ApiError(
        response.status,
        problem?.code ?? 'REQUEST_FAILED',
        problem?.message ?? 'The request could not be completed.',
        problem?.fields,
      );
    }
    return data;
  };
}

export const apiRequest = createApiClient(import.meta.env?.VITE_API_URL || '/api');
