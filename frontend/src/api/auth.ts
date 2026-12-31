import { english } from '../locale'
import apiClient from './client'

export type SecondFactorProof =
  { otp?: string; recovery_code?: never } | { recovery_code: string; otp?: never }

export type LoginCredentials = SecondFactorProof & {
  next?: string
  username: string
  password: string
}

export interface RegisterCredentials {
  next?: string
  username: string
  email: string
  password: string
  password_confirm: string
}

export interface TokenResponse {
  access: string
  refresh: string
}

export interface EmailChallenge {
  verification_required: true
  challenge: string
  email: string
  retry_after: number
}

const language = english ? 'en' : 'ru'

export interface RegisterResponse {
  message: string
  username: string
  email: string
  access: string
  refresh: string
}

export interface RegisterError {
  username?: string[]
  email?: string[]
  password?: string[]
  password_confirm?: string[]
  error?: string
}

export const authApi = {
  login: async (credentials: LoginCredentials): Promise<TokenResponse | EmailChallenge> => {
    const response = await apiClient.post<TokenResponse | EmailChallenge>('/auth/token/', {
      ...credentials,
      language,
    })
    return response.data
  },

  register: async (credentials: RegisterCredentials): Promise<RegisterResponse | EmailChallenge> => {
    const response = await apiClient.post<RegisterResponse | EmailChallenge>('/auth/register/', {
      ...credentials,
      language,
    })
    return response.data
  },

  verify: async (challenge: string, proof: { code: string } | { token: string }) => {
    const { data } = await apiClient.post<{ verified: boolean }>('/auth/email/verify/', {
      challenge,
      ...proof,
    })
    return data.verified
  },
  resend: async (challenge: string, next: string) => {
    const { data } = await apiClient.post<EmailChallenge>('/auth/email/resend/', {
      challenge,
      language,
      next,
    })
    return data
  },
  refreshToken: async (refresh: string): Promise<TokenResponse> => {
    const response = await apiClient.post<TokenResponse>('/auth/token/refresh/', { refresh })
    return response.data
  },
}
