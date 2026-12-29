import axios from 'axios'

const API_BASE_URL = import.meta.env.VITE_API_URL || ''

export const apiClient = axios.create({
  baseURL: `${API_BASE_URL}/api`,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 60000, // 60 секунд таймаут по умолчанию (увеличено для длительных команд)
})

const authPaths = ['/auth/register/', '/auth/token/', '/auth/token/refresh/', '/auth/logout/']
apiClient.interceptors.request.use((config) => {
  const token = sessionStorage.getItem('access_token')
  if (token && !authPaths.includes(config.url || '')) config.headers.Authorization = 'Bearer ' + token
  return config
})

// Store operation labels only. Never persist URLs, credentials or command arguments here.
const labels: Record<string, string> = {
  exec: 'Команда',
  create_file: 'Создание файла',
  create_directory: 'Создание каталога',
  delete_file: 'Удаление',
  rename_file: 'Переименование',
  upload_file: 'Загрузка файла',
  write_file: 'Запись файла',
  test_connection: 'Проверка SSH',
  toggle_status: 'Изменение доступа',
  'create-allocated': 'Создание пространства',
  servers: 'Добавление сервера',
  deposit: 'Пополнение',
  'buy-subscription': 'Подписка',
  profile: 'Изменение профиля',
  security: 'Безопасность',
}
function record(config: { method?: string; url?: string } | undefined, code: number, failed = false) {
  if (!config?.url || config.method === 'get' || code === 401 || !sessionStorage.getItem('access_token'))
    return
  const match = config.url.match(/^\/servers\/(allocated\/)?(\d+)\//)
  const label =
    labels[config.url.split('/').filter(Boolean).pop() || ''] ||
    (match ? (config.method === 'delete' ? 'Удаление' : config.method === 'patch' ? 'Изменение' : '') : '')
  if (!label) return
  const target = match ? (match[1] ? 'Пространство ' : 'SSH ') + '№' + match[2] : 'Аккаунт'
  const event = { time: new Date().toISOString(), action: label + (failed ? ' · ошибка' : ''), target, code }
  try {
    sessionStorage.setItem(
      'cx-log',
      JSON.stringify([event, ...JSON.parse(sessionStorage.getItem('cx-log') || '[]')].slice(0, 100)),
    )
  } catch {
    /* A full browser store must not interrupt an operation. */
  }
}
apiClient.interceptors.response.use(
  (r) => {
    record(r.config, r.status, r.data?.success === false)
    return r
  },
  (e) => {
    record(e.config, e.response?.status || 0, true)
    return Promise.reject(e)
  },
)
let refreshing: Promise<string> | undefined
apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = error.config
    if (!config || error.response?.status !== 401 || authPaths.includes(config.url) || config.retried)
      throw error
    config.retried = true
    const refresh = sessionStorage.getItem('refresh_token')
    try {
      if (!refresh) throw error
      const latest = sessionStorage.getItem('access_token')
      if (config.headers.Authorization === 'Bearer ' + latest) {
        refreshing ??= apiClient
          .post('/auth/token/refresh/', { refresh })
          .then(({ data }) => {
            if (sessionStorage.getItem('refresh_token') !== refresh) throw error
            sessionStorage.setItem('access_token', data.access)
            if (data.refresh) sessionStorage.setItem('refresh_token', data.refresh)
            return data.access as string
          })
          .finally(() => {
            refreshing = undefined
          })
        await refreshing
      }
      return apiClient.request(config)
    } catch (reason) {
      if (
        !refresh ||
        (axios.isAxiosError(reason) && [400, 401, 403].includes(reason.response?.status || 0))
      ) {
        sessionStorage.clear()
        window.location.replace('/login')
      }
      throw reason
    }
  },
)
export default apiClient
