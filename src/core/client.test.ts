import { describe, it, expect, vi, beforeEach } from 'vitest'

import { createClient } from './client.js'
import { RetrySignal } from './retry.js'
import { setupSuccessMock, setupErrorMock, mockSuccessResponse, mockErrorResponse, createRequestWithHeaders } from './test-utils.js'
import { HTTPError } from '../errors/http-error.js'
import { TimeoutError } from '../errors/timeout-error.js'

describe('fetcher Client', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    globalThis.fetch = vi.fn()
  })

  it('should fetch data successfully with prefixUrl', async () => {
    setupSuccessMock({ id: 1, title: 'Test' })

    const client = createClient({ prefixUrl: 'https://api.example.com' })
    const { data, error } = await client.get('/posts/1')

    expect(error).toBeNull()
    expect(data).toEqual({ id: 1, title: 'Test' })
  })

  it('should handle POST with JSON body', async () => {
    setupSuccessMock({ id: 1 })

    const client = createClient()
    const { data, error } = await client.post('https://api.com/posts', {
      body: { title: 'Test' },
    })

    expect(error).toBeNull()
    expect(data).toEqual({ id: 1 })
  })

  it('should handle HTTP errors and timeout', async () => {
    setupErrorMock(404, 'Not Found')

    const client = createClient()
    const { error: httpError } = await client.get('https://api.com/not-found')
    expect(httpError).toBeInstanceOf(HTTPError)

    globalThis.fetch = vi.fn().mockImplementation(
      (input: Request) =>
        new Promise((resolve, reject) => {
          const timeout = setTimeout(
            () => {
              resolve({
                ok: true,
                status: 200,
              })
            },
            100,
          )
          input.signal?.addEventListener('abort', () => {
            clearTimeout(timeout)
            reject(new Error('aborted'))
          })
        }),
    )

    const timeoutClient = createClient({ timeout: 10 })
    const { error: timeoutError } = await timeoutClient.get('https://api.com')
    expect(timeoutError).toBeInstanceOf(TimeoutError)
  })

  it('should extend client with new options and inherit hooks', async () => {
    setupSuccessMock({})

    let parentHookCalled = false
    let childHookCalled = false

    const client = createClient({
      prefixUrl: 'https://api.com',
      onRequest: [
        () => {
          parentHookCalled = true
        },
      ],
    })

    const extendedClient = client.extend({
      headers: { Authorization: 'Bearer token' },
      onRequest: [
        () => {
          childHookCalled = true
        },
      ],
    })

    const { error } = await extendedClient.get('/posts/1')
    expect(error).toBeNull()
    expect(parentHookCalled).toBe(true)
    expect(childHookCalled).toBe(true)
  })

  it('should handle non-JSON response', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'text/html' }),
      text: () => Promise.resolve('<html></html>'),
      clone: function () {
        return this
      },
    } as Response)

    const client = createClient()
    const { data, response, error } = await client.get('https://api.com')

    expect(error).toBeNull()
    expect(data).toBeNull()
    expect(response).not.toBeNull()
  })

  describe('declarative Hooks', () => {
    it('should execute hooks with correct parameters and order', async () => {
      setupSuccessMock()
      const order: number[] = []
      let capturedUrl = ''
      let capturedRetryCount: number | null = null

      const client = createClient({
        prefixUrl: 'https://api.com',
        onRequest: [
          (request, _options, state) => {
            order.push(1)
            capturedUrl = request.url
            capturedRetryCount = state.retryCount
          },
          () => {
            order.push(2)
          },
        ],
      })

      await client.get('/users')
      expect(order).toEqual([1, 2])
      expect(capturedUrl).toBe('https://api.com/users')
      expect(capturedRetryCount).toBe(0)
    })

    it('should allow modifying request in onRequest hook', async () => {
      let capturedAuth = ''
      globalThis.fetch = vi.fn().mockImplementation((request: Request) => {
        capturedAuth = request.headers.get('authorization') ?? ''
        return Promise.resolve(mockSuccessResponse())
      })

      const client = createClient({
        onRequest: [
          (request) => {
            return createRequestWithHeaders(request, {
              Authorization: 'Bearer token123',
            })
          },
        ],
      })

      await client.get('https://api.com/secure')
      expect(capturedAuth).toBe('Bearer token123')
    })

    it('should force retry when onResponse hook returns RetrySignal', async () => {
      let callCount = 0
      globalThis.fetch = vi.fn().mockImplementation(() => {
        callCount++
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: () => Promise.resolve({ retry: callCount === 1 }),
          clone: function () {
            return {
              json: () => Promise.resolve({ retry: callCount === 1 }),
              headers: this.headers,
              ok: this.ok,
              status: this.status,
            }
          },
        } as Response)
      })

      const client = createClient({
        onResponse: [
          async (_req, _opts, res) => {
            const data = (await res.json()) as { retry: boolean }
            if (data.retry) {
              return RetrySignal
            }
            return
          },
        ],
      })

      await client.get('https://api.com/test')
      expect(callCount).toBe(2)
    })

    it('should pass correct parameters to onRetry hook and allow modifying request', async () => {
      let requestCount = 0
      let token = 'old-token'

      globalThis.fetch = vi.fn().mockImplementation((request: Request) => {
        requestCount++
        const auth = request.headers.get('authorization')

        if (requestCount === 1 || auth === 'Bearer old-token') {
          return Promise.resolve(mockErrorResponse(401))
        }

        return Promise.resolve(mockSuccessResponse({ success: true }))
      })

      const client = createClient({
        retry: { limit: 1, methods: ['get'], statusCodes: [401], retryOnTimeout: false },
        onRequest: [
          (request) => {
            return createRequestWithHeaders(request, {
              Authorization: `Bearer ${token}`,
            })
          },
        ],
        onRetry: [
          ({ request, error }) => {
            expect(error).toBeInstanceOf(HTTPError)
            token = 'new-token'
            return createRequestWithHeaders(request, {
              Authorization: `Bearer ${token}`,
            })
          },
        ],
      })

      const { data, error } = await client.get('https://api.com/secure')

      expect(error).toBeNull()
      expect(data).toEqual({ success: true })
      expect(requestCount).toBe(2)
    })

    it('should execute onError hook after all retries fail', async () => {
      setupErrorMock(500)

      let errorHookCalled = false
      let capturedRetryCount: number | null = null

      const client = createClient({
        retry: { limit: 2, methods: ['get'], statusCodes: [500], retryOnTimeout: false },
        onError: [
          (error, state) => {
            errorHookCalled = true
            capturedRetryCount = state.retryCount
            expect(error).toBeInstanceOf(HTTPError)
          },
        ],
      })

      await client.get('https://api.com/test')
      expect(errorHookCalled).toBe(true)
      expect(capturedRetryCount).toBe(2)
    })

    it('should execute parent and child hooks in correct order with extend()', async () => {
      setupSuccessMock()
      const order: string[] = []

      const parentClient = createClient({
        onRequest: [
          () => {
            order.push('parent-request-1')
          },
          () => {
            order.push('parent-request-2')
          },
        ],
        onResponse: [
          () => {
            order.push('parent-response')
          },
        ],
      })

      const childClient = parentClient.extend({
        onRequest: [
          () => {
            order.push('child-request')
          },
        ],
        onResponse: [
          () => {
            order.push('child-response')
          },
        ],
      })

      await childClient.get('https://api.com/test')
      expect(order).toEqual([
        'parent-request-1',
        'parent-request-2',
        'child-request',
        'parent-response',
        'child-response',
      ])
    })

    it('should support all hook types working together in complete flow', async () => {
      let requestCount = 0
      globalThis.fetch = vi.fn().mockImplementation(() => {
        requestCount++
        if (requestCount === 1) {
          return Promise.resolve(mockErrorResponse(401))
        }
        return Promise.resolve(mockSuccessResponse({ success: true }))
      })

      const events: string[] = []
      const client = createClient({
        retry: { limit: 1, methods: ['get'], statusCodes: [401], retryOnTimeout: false },
        onRequest: [
          () => {
            events.push('request')
          },
        ],
        onResponse: [
          () => {
            events.push('response')
          },
        ],
        onRetry: [
          () => {
            events.push('retry')
          },
        ],
      })

      await client.get('https://api.com/test')

      expect(events).toEqual(['request', 'response', 'retry', 'request', 'response'])
      expect(requestCount).toBe(2)
    })
  })
})
