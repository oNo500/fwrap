import { vi } from 'vitest'

export function mockSuccessResponse(data?: unknown): Response {
  return {
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: () => Promise.resolve(data ?? { success: true }),
    clone: function () { return this },
  } as Response
}

export function mockErrorResponse(status: number, statusText?: string): Response {
  return {
    ok: false,
    status,
    statusText: statusText ?? '',
    headers: new Headers(),
    clone: function () { return this },
  } as Response
}

export function createRequestWithHeaders(
  request: Request,
  newHeaders: Record<string, string>,
): Request {
  return new Request(request, {
    headers: new Headers({
      ...Object.fromEntries(request.headers.entries()),
      ...newHeaders,
    }),
  })
}

export function setupSuccessMock(data?: unknown): void {
  globalThis.fetch = vi.fn().mockResolvedValue(mockSuccessResponse(data))
}

export function setupErrorMock(status: number, statusText?: string): void {
  globalThis.fetch = vi.fn().mockResolvedValue(mockErrorResponse(status, statusText))
}

export function setupMockResponse(response: Response): void {
  globalThis.fetch = vi.fn().mockResolvedValue(response)
}

export function setupRejectedMock(error: Error): void {
  globalThis.fetch = vi.fn().mockRejectedValue(error)
}
