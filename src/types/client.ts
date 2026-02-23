import type { ClientOptions, Input, RequestOptions } from './options.js'

export interface FetchResult<T = unknown> {
  /** 自动解析的响应数据（JSON），如果不是 JSON 响应则为 null */
  data: T | null
  /** 原始 Response 对象，可访问 status、headers 等 */
  response: Response | null
  /** 错误对象，请求成功时为 null */
  error: Error | null
}

export interface FetchClient {
  <T = unknown>(input: Input, options?: RequestOptions): Promise<FetchResult<T>>

  get<T = unknown>(input: Input, options?: RequestOptions): Promise<FetchResult<T>>
  post<T = unknown>(input: Input, options?: RequestOptions): Promise<FetchResult<T>>
  put<T = unknown>(input: Input, options?: RequestOptions): Promise<FetchResult<T>>
  patch<T = unknown>(input: Input, options?: RequestOptions): Promise<FetchResult<T>>
  delete<T = unknown>(input: Input, options?: RequestOptions): Promise<FetchResult<T>>
  head<T = unknown>(input: Input, options?: RequestOptions): Promise<FetchResult<T>>

  extend(options: ClientOptions): FetchClient
}
