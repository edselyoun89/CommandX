import apiClient from '../api/client'
import { useState, useEffect } from 'react'

// Запоминание сессии на 1 устройстве (используем sessionStorage)
const STORAGE_KEY_ACCESS = 'access_token'
const STORAGE_KEY_REFRESH = 'refresh_token'
const STORAGE_KEY_USERNAME = 'username'

export const useAuth = () => {
  const [token, setToken] = useState<string | null>(null)
  const [username, setUsername] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    // Проверяем наличие токена при загрузке
    const storedToken = sessionStorage.getItem(STORAGE_KEY_ACCESS)
    const storedUsername = sessionStorage.getItem(STORAGE_KEY_USERNAME)
    
    if (storedToken) {
      setToken(storedToken)
    }
    if (storedUsername) {
      setUsername(storedUsername)
    }
    setIsLoading(false)
  }, [])

  const login = (accessToken: string, refreshToken: string, userUsername?: string) => {
    // Сохраняем токены в sessionStorage для запоминания сессии
    sessionStorage.setItem(STORAGE_KEY_ACCESS, accessToken)
    sessionStorage.setItem(STORAGE_KEY_REFRESH, refreshToken)
    
    if (userUsername) {
      sessionStorage.setItem(STORAGE_KEY_USERNAME, userUsername)
      setUsername(userUsername)
    }
    
    setToken(accessToken)
  }

  const logout = async () => {
    const refresh = sessionStorage.getItem(STORAGE_KEY_REFRESH)
    sessionStorage.clear()
    setToken(null)
    setUsername(null)
    try {
      if (refresh) await apiClient.post('/auth/logout/', {refresh}, {timeout: 3000})
    } finally {
      window.location.replace('/login')
    }
  }
  return { token, username, login, logout, isLoading }
}
