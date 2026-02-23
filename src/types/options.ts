import type { OnRequestHook, OnResponseHook, OnRetryHook, OnErrorHook } from './hooks.js'

export type Input = string | URL | Request

export interface RetryConfig {
  limit: number
  methods: string[]
  statusCodes: number[]
  delay?: (attemptCount: number) => number
  jitter?: boolean | ((delay: number) => number)
  backoffLimit?: number
  retryOnTimeout?: boolean
}

export interface ClientOptions extends Omit<RequestInit, 'method' | 'body'> {
  prefixUrl?: string | URL
  timeout?: number | false
  retry?: RetryConfig | number
  throwHttpErrors?: boolean | ((status: number) => boolean)
  body?:
    | Blob
    | ArrayBuffer
    | DataView
    | FormData
    | URLSearchParams
    | ReadableStream
    | string
    | Record<string, unknown>
    | unknown[]
    | null
  fetch?: typeof fetch
  onRequest?: OnRequestHook[]
  onResponse?: OnResponseHook[]
  onRetry?: OnRetryHook[]
  onError?: OnErrorHook[]
  searchParams?: Record<string, unknown> | URLSearchParams | string
}

export interface RequestOptions extends ClientOptions {
  method?: string
}

export interface ForceRetryOptions {
  delay?: number
  code?: string
  cause?: Error
  request?: Request
}
