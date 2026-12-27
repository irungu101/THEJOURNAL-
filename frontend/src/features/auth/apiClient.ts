const apiBaseUrl = '/api/v1'

let unauthorizedHandler: (() => void) | null = null

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler
}

export class ApiError extends Error {
  readonly status: number
  readonly fieldErrors: Record<string, string>
  readonly stepUpRequired: boolean

  constructor(
    message: string,
    status: number,
    fieldErrors: Record<string, string> = {},
    stepUpRequired = false,
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.fieldErrors = fieldErrors
    this.stepUpRequired = stepUpRequired
  }
}

function getErrorDetails(
  payload: unknown,
): { message: string; fieldErrors: Record<string, string>; stepUpRequired: boolean } {
  if (!payload || typeof payload !== 'object') {
    return {
      message: 'The request could not be completed.',
      fieldErrors: {},
      stepUpRequired: false,
    }
  }

  const body = payload as Record<string, unknown>
  const fieldErrors: Record<string, string> = {}
  for (const [field, value] of Object.entries(body)) {
    if (field === 'detail' || field === 'non_field_errors' || field === 'step_up_required') continue
    const message = Array.isArray(value) ? value[0] : value
    if (typeof message === 'string') fieldErrors[field] = message
  }

  const detail = body.detail ?? body.non_field_errors
  const message = Array.isArray(detail) ? detail[0] : detail
  const firstFieldError = Object.values(fieldErrors)[0]
  return {
    message:
      typeof message === 'string'
        ? message
        : typeof firstFieldError === 'string'
          ? firstFieldError
          : 'Please correct the highlighted fields and try again.',
    fieldErrors,
    stepUpRequired: body.step_up_required === true,
  }
}

function announceWaking(active: boolean): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('api-waking', { detail: active }))
  }
}

function announceBusy(active: boolean): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('api-busy', { detail: active }))
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function request<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const method = (options.method ?? 'GET').toUpperCase()
  const retryDelays = method === 'GET' ? [0, 400, 1200] : [0]
  let response: Response | undefined
  let lastError: unknown
  let busy = false

  for (let attempt = 0; attempt < retryDelays.length; attempt += 1) {
    if (retryDelays[attempt] > 0) {
      if (!busy) announceWaking(true)
      await wait(retryDelays[attempt])
    }
    const slowTimer = setTimeout(() => announceWaking(true), 4500)
    try {
      response = await fetch(`${apiBaseUrl}${path}`, {
        ...options,
        credentials: 'include',
        headers: {
          Accept: 'application/json',
          ...options.headers,
        },
      })
      clearTimeout(slowTimer)
      const retryAfter = response.headers?.get?.('Retry-After')
      if (
        response.status === 503 &&
        retryAfter !== null &&
        retryAfter !== undefined &&
        method === 'GET' &&
        attempt < retryDelays.length - 1
      ) {
        // The server is busy and asked us to retry. Keep the calm notice visible.
        busy = true
        announceWaking(false)
        announceBusy(true)
        response = undefined
        continue
      }
      break
    } catch (error) {
      clearTimeout(slowTimer)
      lastError = error
      if (
        options.signal?.aborted ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) {
        announceWaking(false)
        announceBusy(false)
        throw new ApiError('The request was cancelled.', 0)
      }
      if (attempt === retryDelays.length - 1) {
        announceWaking(false)
        announceBusy(false)
        throw new ApiError(
          'The reader service could not be reached. Please check your connection and try again.',
          0,
        )
      }
    }
  }

  announceWaking(false)
  announceBusy(false)
  if (!response) {
    throw lastError instanceof Error
      ? lastError
      : new ApiError('The reader service could not be reached. Please try again.', 0)
  }

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    payload = null
  }

  if (!response.ok) {
    if (response.status === 401 && !path.startsWith('/auth/')) {
      unauthorizedHandler?.()
    }
    const details = getErrorDetails(payload)
    throw new ApiError(
      details.message,
      response.status,
      details.fieldErrors,
      details.stepUpRequired,
    )
  }

  return payload as T
}

export async function postJson<T>(
  path: string,
  data: Record<string, unknown>,
): Promise<T> {
  const csrf = await request<{ csrf_token: string }>('/auth/csrf/')
  return request<T>(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRFToken': csrf.csrf_token,
    },
    body: JSON.stringify(data),
  })
}

export async function patchJson<T>(
  path: string,
  data: Record<string, unknown>,
): Promise<T> {
  const csrf = await request<{ csrf_token: string }>('/auth/csrf/')
  return request<T>(path, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRFToken': csrf.csrf_token,
    },
    body: JSON.stringify(data),
  })
}

export async function putJson<T>(
  path: string,
  data: Record<string, unknown>,
): Promise<T> {
  const csrf = await request<{ csrf_token: string }>('/auth/csrf/')
  return request<T>(path, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRFToken': csrf.csrf_token,
    },
    body: JSON.stringify(data),
  })
}

export async function postForm<T>(path: string, formData: FormData): Promise<T> {
  const csrf = await request<{ csrf_token: string }>('/auth/csrf/')
  return request<T>(path, {
    method: 'POST',
    headers: {
      'X-CSRFToken': csrf.csrf_token,
    },
    body: formData,
  })
}

export async function deleteJson<T = void>(path: string): Promise<T> {
  const csrf = await request<{ csrf_token: string }>('/auth/csrf/')
  return request<T>(path, {
    method: 'DELETE',
    headers: {
      'X-CSRFToken': csrf.csrf_token,
    },
  })
}

export function getJson<T>(
  path: string,
  options: Pick<RequestInit, 'signal' | 'cache'> = {},
): Promise<T> {
  return request<T>(path, options)
}
