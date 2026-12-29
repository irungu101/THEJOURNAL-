export interface ReaderProfile {
  id: number
  displayName: string
  email: string
  username?: string
  needsUsernameConfirmation?: boolean
  role: 'READER' | 'CREATOR' | 'ADMIN'
  createdAt: string
  isPlatformOwner: boolean
  isPublicationManager: boolean
  isPrimaryOwner: boolean
}

export type AuthUser = ReaderProfile

export interface LoginCredentials {
  email: string
  password: string
  rememberMe: boolean
  turnstileToken?: string
}

export interface RegistrationDetails {
  displayName: string
  username: string
  email: string
  password: string
  passwordConfirmation: string
  termsAccepted: boolean
  turnstileToken?: string
}

export interface AuthApi {
  login(credentials: LoginCredentials): Promise<ReaderProfile>
  register(details: RegistrationDetails): Promise<ReaderProfile>
  logout(): Promise<void>
  getCurrentUser(): Promise<ReaderProfile | null>
  chooseUsername(username: string, termsAccepted?: boolean): Promise<ReaderProfile>
}

export interface AuthContextValue {
  user: AuthUser | null
  isLoading: boolean
  authError: string | null
  login: (credentials: LoginCredentials) => Promise<void>
  register: (details: RegistrationDetails) => Promise<void>
  chooseUsername?: (username: string, termsAccepted?: boolean) => Promise<void>
  logout: (onSuccess?: () => void) => Promise<void>
  retrySession: () => Promise<void>
}
