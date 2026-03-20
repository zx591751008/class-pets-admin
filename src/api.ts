const BASE = import.meta.env.VITE_ADMIN_API_BASE || '/api/v1/admin'

const TOKEN_KEY = 'cp_admin_token'

export type ApiResp<T> = {
  code: number
  message: string
  data: T
}

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || ''
}

export function setToken(token: string) {
  if (!token) {
    localStorage.removeItem(TOKEN_KEY)
  } else {
    localStorage.setItem(TOKEN_KEY, token)
  }
}

export async function request<T>(path: string, options: RequestInit = {}, withAuth = true): Promise<T> {
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string> || {}),
  }
  if (withAuth && getToken()) {
    headers.Authorization = `Bearer ${getToken()}`
  }
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json'
  }

  const res = await fetch(`${BASE}${path}`, { ...options, headers })
  const payload = await res.json().catch(() => null) as ApiResp<T> | null
  if (!res.ok || !payload || payload.code !== 0) {
    throw new Error(payload?.message || `请求失败(${res.status})`)
  }
  return payload.data
}
