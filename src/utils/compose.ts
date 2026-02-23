import type { ClientOptions, RetryConfig } from '../types/options.js'

const DEFAULT_RETRY_CONFIG = {
  methods: ['get', 'put', 'head', 'delete', 'options', 'trace'],
  statusCodes: [408, 413, 429, 500, 502, 503, 504],
}

const DEFAULT_RETRY: RetryConfig = {
  limit: 2,
  ...DEFAULT_RETRY_CONFIG,
}

export function mergeOptions(
  base?: ClientOptions,
  extend?: ClientOptions,
): ClientOptions {
  if (!base) {
    return extend ?? {}
  }

  if (!extend) {
    return base
  }

  const merged: ClientOptions = { ...base, ...extend }

  if (base.headers || extend.headers) {
    const headers: Record<string, string> = {}

    if (base.headers) {
      const baseHeaders = new Headers(base.headers)
      for (const [key, value] of baseHeaders.entries()) {
        headers[key] = value
      }
    }

    if (extend.headers) {
      const extendHeaders = new Headers(extend.headers)
      for (const [key, value] of extendHeaders.entries()) {
        headers[key] = value
      }
    }

    merged.headers = headers
  }

  return merged
}

export function normalizeRetry(retry?: RetryConfig | number): RetryConfig {
  if (typeof retry === 'number') {
    return { ...DEFAULT_RETRY, limit: retry }
  }

  return retry ?? DEFAULT_RETRY
}
