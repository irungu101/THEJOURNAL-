const apiBaseUrl = '/api/v1'

let unauthorizedHandler: (() => void) | null = null

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler
}

export class ApiError extends Error {
  readonly status: number
  readonly fieldErrors: Record<string, string>

  constructor(
    message: string,
    status: number,
    fieldErrors: Record<string, string> = {},
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.fieldErrors = fieldErrors
  }
}

function getErrorDetails(
  payload: unknown,
): { message: string; fieldErrors: Record<string, string> } {
  if (!payload || typeof payload !== 'object') {
    return { message: 'The request could not be completed.', fieldErrors: {} }
  }

  const body = payload as Record<string, unknown>
  const fieldErrors: Record<string, string> = {}
  for (const [field, value] of Object.entries(body)) {
    if (field === 'detail' || field === 'non_field_errors') continue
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
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${apiBaseUrl}${path}`, {
      ...options,
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        ...options.headers,
      },
    })
  } catch {
    throw new ApiError(
      'The reader service could not be reached. Please try again.',
      0,
    )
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
    throw new ApiError(details.message, response.status, details.fieldErrors)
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
  options: Pick<RequestInit, 'signal'> = {},
): Promise<T> {
  return request<T>(path, options)
}
