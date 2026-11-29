import { useAuth } from '@/auth'

/** Error with the backend's problem-detail message, ready to show. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

/** JSON call to this app's backend (/api, same host), with the user's token. */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await useAuth().getToken()
  const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {}
  if (init.body) headers['Content-Type'] = 'application/json'
  const res = await fetch(`/api${path}`, { ...init, headers: { ...headers, ...(init.headers as object) } })
  if (!res.ok) {
    let detail = `Request failed (${res.status}).`
    try {
      const body = await res.json()
      if (typeof body.detail === 'string') detail = body.detail
    } catch {
      // Not JSON (e.g. the backend is down and the proxy answered).
    }
    throw new ApiError(detail, res.status)
  }
  return (res.status === 204 ? undefined : await res.json()) as T
}
