import { ApiError, getJson, patchJson, postJson } from './apiClient'
import type {
  AuthApi,
  LoginCredentials,
  ReaderProfile,
  RegistrationDetails,
} from './authTypes'

export async function requestPasswordReset(
  email: string,
  turnstileToken?: string,
): Promise<{ detail: string }> {
  return postJson<{ detail: string }>('/auth/password-reset/', {
    email,
    turnstile_token: turnstileToken,
  })
}

export async function confirmPasswordReset(
  token: string,
  password: string,
  passwordConfirmation: string,
): Promise<{ detail: string }> {
  return postJson<{ detail: string }>('/auth/password-reset/confirm/', {
    token,
    password,
    password_confirmation: passwordConfirmation,
  })
}

export async function redeemAccountInvitation(
  purpose: 'owner' | 'manager',
  token: string,
  password: string,
  passwordConfirmation: string,
): Promise<{ detail: string }> {
  const endpoint = purpose === 'owner'
    ? '/auth/owner-invitations/redeem/'
    : '/auth/manager-invitations/redeem/'
  return postJson<{ detail: string }>(endpoint, {
    token,
    password,
    password_confirmation: passwordConfirmation,
  })
}

interface UserResponse {
  user: {
    id: number
    email: string
    display_name: string
    username?: string
    needs_username_confirmation?: boolean
    role: ReaderProfile['role']
    created_at: string
    is_platform_owner?: unknown
    is_publication_manager?: unknown
    is_primary_owner?: unknown
  }
}

function toReaderProfile(user: UserResponse['user']): ReaderProfile {
  return {
    id: user.id,
    email: user.email,
    displayName: user.display_name,
    username: user.username,
    needsUsernameConfirmation: user.needs_username_confirmation === true,
    role: user.role,
    createdAt: user.created_at,
    isPlatformOwner: user.is_platform_owner === true,
    isPublicationManager: user.is_publication_manager === true,
    isPrimaryOwner: user.is_primary_owner === true,
  }
}

const RETRYABLE_SESSION_STATUS = 500

function shouldRetrySessionCheck(error: unknown): boolean {
  return (
    error instanceof ApiError
    && (error.status === 0 || error.status >= RETRYABLE_SESSION_STATUS)
  )
}

async function fetchCurrentUser(): Promise<ReaderProfile | null> {
  try {
    const response = await getJson<UserResponse>('/auth/me/')
    return toReaderProfile(response.user)
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      return null
    }
    throw error
  }
}

async function runSessionCheck(): Promise<ReaderProfile | null> {
  try {
    return await fetchCurrentUser()
  } catch (error) {
    if (!shouldRetrySessionCheck(error)) throw error
    return fetchCurrentUser()
  }
}

let pendingSessionCheck: Promise<ReaderProfile | null> | null = null

export const authApi: AuthApi = {
  async login(credentials: LoginCredentials) {
    const response = await postJson<UserResponse>('/auth/login/', {
      email: credentials.email,
      password: credentials.password,
      remember_me: credentials.rememberMe,
      turnstile_token: credentials.turnstileToken,
    })
    return toReaderProfile(response.user)
  },
  async register(details: RegistrationDetails) {
    const response = await postJson<UserResponse>('/auth/register/', {
      display_name: details.displayName,
      username: details.username,
      email: details.email,
      password: details.password,
      password_confirmation: details.passwordConfirmation,
      terms_accepted: details.termsAccepted,
      turnstile_token: details.turnstileToken,
    })
    return toReaderProfile(response.user)
  },
  async logout() {
    await postJson<{ detail: string }>('/auth/logout/', {})
  },
  getCurrentUser() {
    if (!pendingSessionCheck) {
      pendingSessionCheck = runSessionCheck().finally(() => {
        pendingSessionCheck = null
      })
    }
    return pendingSessionCheck
  },
  async chooseUsername(username: string, termsAccepted?: boolean) {
    const body: { username: string; terms_accepted?: boolean } = { username }
    if (termsAccepted) body.terms_accepted = true
    const response = await postJson<UserResponse>('/auth/username/', body)
    return toReaderProfile(response.user)
  },
}

export async function updateDisplayName(displayName: string): Promise<ReaderProfile> {
  const response = await patchJson<UserResponse>('/auth/me/', {
    display_name: displayName,
  })
  return toReaderProfile(response.user)
}

export async function changePassword(
  currentPassword: string,
  newPassword: string,
  confirmation: string,
): Promise<{ detail: string }> {
  return postJson<{ detail: string }>('/auth/password/change/', {
    current_password: currentPassword,
    new_password: newPassword,
    new_password_confirmation: confirmation,
  })
}

export async function checkUsernameAvailability(
  username: string,
): Promise<{ available: boolean; detail: string }> {
  return getJson<{ available: boolean; detail: string }>(
    `/auth/username-available/?username=${encodeURIComponent(username)}`,
  )
}
