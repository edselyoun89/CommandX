import { tr, english, localizeNotice } from '../locale'
import axios from 'axios'

const API_BASE_URL = import.meta.env.VITE_API_URL || ''

export const apiClient = axios.create({
  baseURL: `${API_BASE_URL}/api`,
  headers: {
    'Content-Type': 'application/json',
    'Accept-Language': english ? 'en' : 'ru',
  },
  timeout: 60000, // 60 секунд таймаут по умолчанию (увеличено для длительных команд)
})

const authPaths = [
  '/auth/email/verify/',
  '/auth/email/resend/',
  '/auth/register/',
  '/auth/token/',
  '/auth/token/refresh/',
  '/auth/logout/',
]
apiClient.interceptors.request.use((config) => {
  const token = sessionStorage.getItem('access_token')
  if (token && !authPaths.includes(config.url || '')) config.headers.Authorization = 'Bearer ' + token
  return config
})

// Store operation labels only. Never persist URLs, credentials or command arguments here.
const labels: Record<string, string> = {
  exec: tr('Команда', 'Command'),
  create_file: tr('Создание файла', 'Create file'),
  create_directory: tr('Создание каталога', 'Create folder'),
  delete_file: tr('Удаление', 'Delete'),
  rename_file: tr('Переименование', 'Rename'),
  upload_file: tr('Загрузка файла', 'Upload file'),
  write_file: tr('Запись файла', 'Write file'),
  test_connection: tr('Проверка SSH', 'SSH check'),
  toggle_status: tr('Изменение доступа', 'Change access'),
  'create-allocated': tr('Создание пространства', 'Create workspace'),
  servers: tr('Добавление сервера', 'Add server'),
  deposit: tr('Пополнение', 'Top up'),
  local: tr('Локальный заказ', 'Local order'),
  orders: tr('Оформление заказа', 'Checkout'),
  'buy-subscription': tr('Подписка', 'Subscription'),
  profile: tr('Изменение профиля', 'Update profile'),
  security: tr('Безопасность', 'Security'),
}
function record(config: { method?: string; url?: string } | undefined, code: number, failed = false) {
  if (!config?.url || config.method === 'get' || code === 401 || !sessionStorage.getItem('access_token'))
    return
  const match = config.url.match(/^\/servers\/(allocated\/)?(\d+)\//)
  const label =
    labels[config.url.split('/').filter(Boolean).pop() || ''] ||
    (match
      ? config.method === 'delete'
        ? tr('Удаление', 'Delete')
        : config.method === 'patch'
          ? tr('Изменение', 'Edit')
          : ''
      : '')
  if (!label) return
  const target = match
    ? (match[1] ? tr('Пространство ', 'Workspace ') : 'SSH ') + '№' + match[2]
    : tr('Аккаунт', 'Account')
  const event = {
    time: new Date().toISOString(),
    action: label + (failed ? tr(' · ошибка', ' · failed') : ''),
    target,
    code,
  }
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
    localizeNotice(r.data)
    record(r.config, r.status, r.data?.success === false)
    return r
  },
  (e) => {
    localizeNotice(e.response?.data, true)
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
      // A completed sign-out may leave requests in flight. They no longer own the session.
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
        sessionStorage.getItem('access_token') &&
        sessionStorage.getItem('refresh_token') === refresh &&
        (!refresh || (axios.isAxiosError(reason) && [400, 401, 403].includes(reason.response?.status || 0)))
      ) {
        sessionStorage.clear()
        window.location.replace('/login')
      }
      throw reason
    }
  },
)
export default apiClient
