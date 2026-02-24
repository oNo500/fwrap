/**
 * Symbol for triggering forced retries from onResponse hooks.
 *
 * Return this symbol from an onResponse hook to force a retry regardless of
 * the response status or retry configuration. This is useful for custom retry
 * logic based on response content.
 *
 * @example
 * ```typescript
 * import { createClient, RetrySignal } from '@infra-x/fwrap'
 *
 * const client = createClient({
 *   onResponse: [(req, opts, res) => {
 *     // Force retry on 401 Unauthorized
 *     if (res.status === 401) {
 *       return RetrySignal
 *     }
 *     return res
 *   }]
 * })
 * ```
 */
export const RetrySignal: unique symbol = Symbol('RetrySignal')
