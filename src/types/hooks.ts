import type { RequestOptions } from './options.js'

export interface HookState {
  retryCount: number
}

export interface NormalizedOptions extends RequestOptions {
  retry: {
    limit: number
    methods: string[]
    statusCodes: number[]
    delay?: (attemptCount: number) => number
    jitter?: boolean | ((delay: number) => number)
    backoffLimit?: number
    retryOnTimeout?: boolean
  }
  timeout: number | false
  throwHttpErrors: boolean | ((status: number) => boolean)
  fetch: typeof fetch
}

export type OnRequestHook = (
  request: Request,
  options: NormalizedOptions,
  state: HookState,
) => Request | void | Promise<Request | void>

export type OnResponseHook = (
  request: Request,
  options: NormalizedOptions,
  response: Response,
  state: HookState,
) => Response | symbol | void | Promise<Response | symbol | void>

export interface OnRetryContext {
  request: Request
  options: NormalizedOptions
  error: Error
  retryCount: number
}

export type OnRetryHook = (context: OnRetryContext) => Request | void | Promise<Request | void>

export type OnErrorHook = (error: Error, state: HookState) => Error | void | Promise<Error | void>

export interface Hooks {
  onRequest?: OnRequestHook[]
  onResponse?: OnResponseHook[]
  onRetry?: OnRetryHook[]
  onError?: OnErrorHook[]
}
