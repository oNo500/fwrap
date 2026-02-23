import { describe, it, expect, vi, beforeEach } from 'vitest'

import { RequestExecutor } from './executor.js'
import { RetrySignal } from './retry.js'
import { mockSuccessResponse, setupSuccessMock, setupErrorMock } from './test-utils.js'
import { HTTPError } from '../errors/http-error.js'
import { TimeoutError } from '../errors/timeout-error.js'

import type { Hooks, NormalizedOptions } from '../types/hooks.js'

function createMockOptions(overrides?: Partial<NormalizedOptions>): NormalizedOptions {
  return {
    retry: {
      limit: 2,
      methods: ['get', 'post'],
      statusCodes: [408, 500, 502],
      retryOnTimeout: false,
    },
    timeout: 10_000,
    throwHttpErrors: true,
    fetch: globalThis.fetch,
    ...overrides,
  }
}

describe('requestExecutor', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('should execute hooks in correct order and handle responses', async () => {
    const order: string[] = []
    const hooks: Hooks = {
      onRequest: [() => {
        order.push('request')
      }],
      onResponse: [() => {
        order.push('response')
      }],
    }

    setupSuccessMock({ success: true })

    const executor = new RequestExecutor(createMockOptions(), hooks)
    await executor.execute('https://api.example.com')

    expect(order).toEqual(['request', 'response'])
  })

  it('should handle searchParams as object and filter undefined values', async () => {
    let capturedUrl = ''
    globalThis.fetch = vi.fn().mockImplementation((request: Request) => {
      capturedUrl = request.url
      return Promise.resolve(mockSuccessResponse())
    })

    const executor = new RequestExecutor(createMockOptions(), {})
    await executor.execute('https://api.com/data', {
      searchParams: { key1: 'value1', key2: undefined, key3: 'value3' },
    })

    expect(capturedUrl).toBe('https://api.com/data?key1=value1&key3=value3')
  })

  it('should force retry from onResponse hook', async () => {
    let callCount = 0

    globalThis.fetch = vi.fn().mockImplementation(() => {
      callCount++
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: () => Promise.resolve({ needRetry: callCount === 1 }),
        clone: function () {
          return {
            json: () => Promise.resolve({ needRetry: callCount === 1 }),
            headers: this.headers,
            ok: this.ok,
            status: this.status,
          }
        },
      } as Response)
    })

    const hooks: Hooks = {
      onResponse: [
        async (_req, _opts, res) => {
          const data = await res.json() as { needRetry: boolean }
          if (data.needRetry) {
            return RetrySignal
          }
          return
        },
      ],
    }

    const executor = new RequestExecutor(createMockOptions(), hooks)
    await executor.execute('https://api.com')

    expect(callCount).toBe(2)
  })

  it('should call onRetry and onError hooks correctly', async () => {
    let retryHookCalled = false
    let errorHookCalled = false

    setupErrorMock(500, 'Internal Server Error')

    const hooks: Hooks = {
      onRetry: [
        () => {
          retryHookCalled = true
        },
      ],
      onError: [
        (error, { retryCount }) => {
          errorHookCalled = true
          expect(error).toBeInstanceOf(HTTPError)
          expect(retryCount).toBe(2)
        },
      ],
    }

    const executor = new RequestExecutor(createMockOptions(), hooks)
    const result = await executor.execute('https://api.com')

    expect(retryHookCalled).toBe(true)
    expect(errorHookCalled).toBe(true)
    expect(result.error).toBeInstanceOf(HTTPError)
  })

  it('should handle timeout correctly', async () => {
    globalThis.fetch = vi.fn().mockImplementation((request: Request) => {
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
          resolve({
            ok: true,
            status: 200,
          })
        }, 100)

        request.signal?.addEventListener('abort', () => {
          clearTimeout(timeout)
          reject(new Error('aborted'))
        })
      })
    })

    const options = createMockOptions({ timeout: 10 })
    const executor = new RequestExecutor(options, {})
    const result = await executor.execute('https://api.com')

    expect(result.error).toBeInstanceOf(TimeoutError)
  })

  it('should automatically serialize plain object as JSON', async () => {
    let capturedBody = ''
    let capturedContentType = ''

    globalThis.fetch = vi.fn().mockImplementation((request: Request) => {
      capturedContentType = request.headers.get('content-type') ?? ''
      void request.text().then((text) => {
        capturedBody = text
      })
      return Promise.resolve(mockSuccessResponse())
    })

    const executor = new RequestExecutor(createMockOptions(), {})
    await executor.execute('https://api.com/posts', {
      method: 'POST',
      body: { title: 'Test', count: 42 },
    })

    await new Promise((resolve) => {
      setTimeout(resolve, 10)
    })
    expect(capturedBody).toBe('{"title":"Test","count":42}')
    expect(capturedContentType).toBe('application/json')
  })
})
