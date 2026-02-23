import { RequestExecutor } from './executor.js'
import { normalizeRetry, mergeOptions } from '../utils/compose.js'

import type { FetchClient, FetchResult } from '../types/client.js'
import type { Hooks, NormalizedOptions } from '../types/hooks.js'
import type { ClientOptions, Input, RequestOptions } from '../types/options.js'

function normalizeOptions(options: ClientOptions = {}): NormalizedOptions {
  const retry = normalizeRetry(options.retry)

  return {
    ...options,
    retry: {
      limit: retry.limit,
      methods: retry.methods,
      statusCodes: retry.statusCodes,
      delay: retry.delay,
      jitter: retry.jitter,
      backoffLimit: retry.backoffLimit,
      retryOnTimeout: retry.retryOnTimeout ?? false,
    },
    timeout: options.timeout ?? 10_000,
    throwHttpErrors: options.throwHttpErrors ?? true,
    fetch: options.fetch ?? globalThis.fetch,
  } as NormalizedOptions
}

export function createClient(options: ClientOptions = {}): FetchClient {
  const hooks: Hooks = {
    onRequest: [...(options.onRequest ?? [])],
    onResponse: [...(options.onResponse ?? [])],
    onRetry: [...(options.onRetry ?? [])],
    onError: [...(options.onError ?? [])],
  }

  const internalOptions = normalizeOptions(options)

  const executor = new RequestExecutor(internalOptions, hooks)

  const execute = <T = unknown>(
    input: Input,
    reqOptions?: RequestOptions,
  ): Promise<FetchResult<T>> => {
    return executor.execute(input, reqOptions)
  }

  const client = Object.assign(execute, {
    get: <T = unknown>(input: Input, opts?: RequestOptions) =>
      execute<T>(input, { ...opts, method: 'GET' }),

    post: <T = unknown>(input: Input, opts?: RequestOptions) =>
      execute<T>(input, { ...opts, method: 'POST' }),

    put: <T = unknown>(input: Input, opts?: RequestOptions) =>
      execute<T>(input, { ...opts, method: 'PUT' }),

    patch: <T = unknown>(input: Input, opts?: RequestOptions) =>
      execute<T>(input, { ...opts, method: 'PATCH' }),

    delete: <T = unknown>(input: Input, opts?: RequestOptions) =>
      execute<T>(input, { ...opts, method: 'DELETE' }),

    head: <T = unknown>(input: Input, opts?: RequestOptions) =>
      execute<T>(input, { ...opts, method: 'HEAD' }),

    extend: (newOptions: ClientOptions) => {
      const merged = mergeOptions(options, newOptions)

      return createClient({
        ...merged,
        onRequest: [...hooks.onRequest!, ...(newOptions.onRequest ?? [])],
        onResponse: [...hooks.onResponse!, ...(newOptions.onResponse ?? [])],
        onRetry: [...hooks.onRetry!, ...(newOptions.onRetry ?? [])],
        onError: [...hooks.onError!, ...(newOptions.onError ?? [])],
      })
    },
  })

  return client as FetchClient
}
