import { RetrySignal } from './retry.js'
import { HTTPError } from '../errors/http-error.js'
import { TimeoutError } from '../errors/timeout-error.js'

import type { FetchResult } from '../types/client.js'
import type { Hooks, NormalizedOptions } from '../types/hooks.js'
import type { Input, RequestOptions } from '../types/options.js'

/**
 * Internal error class for forced retry signaling.
 * Thrown when onResponse hook returns RetrySignal.
 */
class ForceRetryError extends Error {
  constructor() {
    super('Internal forced retry signal')
    this.name = 'ForceRetryError'
  }
}

export class RequestExecutor {
  #hooks: Hooks
  #options: NormalizedOptions
  #retryCount = 0
  #currentRequest: Request | null = null

  constructor(options: NormalizedOptions, hooks: Hooks) {
    this.#options = options
    this.#hooks = hooks
  }

  async execute<T = unknown>(input: Input, reqOptions?: RequestOptions): Promise<FetchResult<T>> {
    this.#retryCount = 0

    try {
      return await this.#retry(() => this.#executeOnce<T>(input, reqOptions))
    } catch (error) {
      return await this.#createErrorResult<T>(error as Error)
    }
  }

  async #executeOnce<T = unknown>(input: Input, reqOptions?: RequestOptions): Promise<FetchResult<T>> {
    const mergedOptions = { ...this.#options, ...reqOptions } as NormalizedOptions

    let request = this.#createRequest(input, mergedOptions)
    this.#currentRequest = request

    for (const hook of this.#hooks.onRequest ?? []) {
      const result = await hook(request, mergedOptions, {
        retryCount: this.#retryCount,
      })
      if (result instanceof Request) {
        request = result
        this.#currentRequest = request
      }
    }

    let response = await this.#fetchWithTimeout(request, mergedOptions)

    for (const hook of this.#hooks.onResponse ?? []) {
      const result = await hook(request, mergedOptions, response.clone(), {
        retryCount: this.#retryCount,
      })

      if (result === RetrySignal) {
        throw new ForceRetryError()
      }

      if (result instanceof Response) {
        response = result
      }
    }

    if (!response.ok && this.#shouldThrowHttpError(response.status, mergedOptions)) {
      throw new HTTPError(response, request, mergedOptions)
    }

    const data = await this.#parseResponse(response) as T

    return { data, response, error: null }
  }

  async #retry<T>(fn: () => Promise<T>): Promise<T> {
    while (true) {
      try {
        return await fn()
      } catch (error) {
        const shouldRetry = this.#shouldRetry(error as Error)

        if (!shouldRetry) {
          throw error
        }

        const delay = this.#calculateDelay()
        await this.#delay(delay)

        let request = this.#currentRequest!
        for (const hook of this.#hooks.onRetry ?? []) {
          const result = await hook({
            request,
            options: this.#options,
            error: error as Error,
            retryCount: this.#retryCount,
          })

          if (result instanceof Request) {
            request = result
            this.#currentRequest = request
          }
        }

        this.#retryCount++
      }
    }
  }

  async #createErrorResult<T = unknown>(error: Error): Promise<FetchResult<T>> {
    let finalError = error
    for (const hook of this.#hooks.onError ?? []) {
      const result = await hook(finalError, { retryCount: this.#retryCount })
      if (result instanceof Error) {
        finalError = result
      }
    }

    const response = error instanceof HTTPError ? error.response : null
    return { data: null, response, error: finalError }
  }

  #createRequest(input: Input, options: RequestOptions): Request {
    let url = typeof input === 'string' ? input : (input instanceof URL ? input.href : input.url)

    if (options.prefixUrl && !url.startsWith('http')) {
      const prefix = typeof options.prefixUrl === 'string'
        ? options.prefixUrl
        : options.prefixUrl.href
      url = prefix.replace(/\/$/, '') + '/' + url.replace(/^\//, '')
    }

    if (options.searchParams) {
      const params = this.#normalizeSearchParams(options.searchParams)
      const separator = url.includes('?') ? '&' : '?'
      url += separator + params.toString()
    }

    let body = options.body
    const headers = new Headers(options.headers)

    if (this.#isPlainObject(body)) {
      body = JSON.stringify(body)
      if (!headers.has('content-type')) {
        headers.set('content-type', 'application/json')
      }
    }

    const method = options.method ?? 'GET'

    return new Request(url, {
      ...options,
      method,
      headers,
      body: (method === 'GET' || method === 'HEAD') ? undefined : body,
    } as RequestInit)
  }

  #normalizeSearchParams(params: unknown): URLSearchParams {
    if (params instanceof URLSearchParams) {
      return params
    }

    if (typeof params === 'string') {
      return new URLSearchParams(params)
    }

    if (typeof params === 'object' && params !== null) {
      const filtered = Object.entries(params as Record<string, unknown>)
        .filter(([, value]) => value !== undefined)
        .map(([key, value]): [string, string] => [key, String(value)])

      return new URLSearchParams(filtered)
    }

    return new URLSearchParams()
  }

  #isPlainObject(value: unknown): boolean {
    if (value === null || typeof value !== 'object') return false
    if (value instanceof FormData || value instanceof Blob
      || value instanceof URLSearchParams || value instanceof ReadableStream
      || value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
      return false
    }
    return true
  }

  async #fetchWithTimeout(request: Request, options: NormalizedOptions): Promise<Response> {
    const timeout = options.timeout

    if (timeout === false) {
      return options.fetch(request)
    }

    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), timeout)

    const signals = [controller.signal]
    if (request.signal) {
      signals.push(request.signal)
    }

    const reqWithSignal = new Request(request, {
      signal: AbortSignal.any(signals),
    })

    try {
      const response = await options.fetch(reqWithSignal)
      clearTimeout(timeoutId)
      return response
    } catch (error) {
      clearTimeout(timeoutId)
      if (controller.signal.aborted) {
        throw new TimeoutError(request)
      }
      throw error
    }
  }

  async #parseResponse(response: Response): Promise<unknown> {
    const contentType = response.headers.get('content-type') ?? ''

    if (contentType.includes('application/json')) {
      try {
        return await response.clone().json()
      } catch {
        return null
      }
    }

    return null
  }

  #shouldRetry(error: Error): boolean {
    const retry = this.#options.retry
    if (!retry || this.#retryCount >= retry.limit) {
      return false
    }

    if (error instanceof TimeoutError && retry.retryOnTimeout) {
      return true
    }

    if (error instanceof HTTPError && retry.statusCodes.includes(error.response.status)) {
      return true
    }

    if (error instanceof ForceRetryError) {
      return true
    }

    return false
  }

  #shouldThrowHttpError(status: number, options: NormalizedOptions): boolean {
    const { throwHttpErrors } = options

    if (typeof throwHttpErrors === 'function') {
      return throwHttpErrors(status)
    }

    return throwHttpErrors
  }

  #calculateDelay(): number {
    const retry = this.#options.retry
    const attempt = this.#retryCount + 1

    const base = retry.delay?.(attempt) ?? (0.3 * (2 ** (attempt - 1)) * 1000)
    const limited = Math.min(base, retry.backoffLimit ?? Number.POSITIVE_INFINITY)

    if (retry.jitter === true) {
      return Math.random() * limited
    }

    if (typeof retry.jitter === 'function') {
      return retry.jitter(limited)
    }

    return limited
  }

  #delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms))
  }
}
