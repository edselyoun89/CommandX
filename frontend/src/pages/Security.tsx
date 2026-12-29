import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import axios from 'axios'
import apiClient from '../api/client'

type Action = 'begin' | 'enable' | 'disable' | 'password' | 'revoke'

export default function Security() {
  const security = useQuery({
    queryKey: ['security'],
    queryFn: async () => (await apiClient.get<{ enabled: boolean }>('/auth/security/')).data,
  })
  const [action, setAction] = useState<Action | null>(null)
  const [password, setPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [otp, setOtp] = useState('')
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const enabled = security.data?.enabled
  const actions: { id: Action; label: string; text: string }[] = [
    {
      id: enabled ? 'disable' : 'begin',
      label: enabled ? 'Отключить второй фактор' : 'Включить второй фактор',
      text: enabled
        ? 'Код из приложения требуется при каждом входе.'
        : 'Подойдёт приложение для одноразовых кодов TOTP.',
    },
    { id: 'password', label: 'Сменить пароль', text: 'Укажите новый пароль длиной от 8 символов.' },
    {
      id: 'revoke',
      label: 'Завершить все сеансы',
      text: 'Потребуется заново войти на всех устройствах, включая это.',
    },
  ]
  function reset(next: Action | null) {
    setPassword('')
    setNewPassword('')
    setOtp('')
    setSetup(null)
    setError('')
    setAction(next)
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!action || busy) return
    setBusy(true)
    setError('')
    try {
      const { data } = await apiClient.post('/auth/security/', {
        action,
        password,
        new_password: newPassword,
        otp,
      })
      if (action === 'begin') {
        setSetup(data)
        setAction('enable')
      } else {
        sessionStorage.clear()
        window.location.replace('/login')
      }
    } catch (reason) {
      const body = axios.isAxiosError(reason) && reason.response?.data
      setError(body?.error || body?.detail || 'Не удалось сохранить изменения. Повторите попытку.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="security-page">
      <article>
        <Link to="/profile">← Профиль</Link>
        <h1>Безопасность и вход</h1>
        {security.isLoading && <p role="status">Загрузка…</p>}
        {security.isError && (
          <p role="alert">
            Настройки недоступны. <button onClick={() => security.refetch()}>Повторить</button>
          </p>
        )}
        {security.data && !action && (
          <>
            <p>
              Двухфакторная аутентификация <strong>{enabled ? 'включена' : 'выключена'}</strong>
            </p>
            {actions.map((item) => (
              <section key={item.id}>
                <div>
                  <h2>{item.label}</h2>
                  <p>{item.text}</p>
                </div>
                <button onClick={() => reset(item.id)}>Настроить</button>
              </section>
            ))}
          </>
        )}
        {action && (
          <form className="stack" onSubmit={submit}>
            <h2>
              {action === 'enable'
                ? 'Подтверждение второго фактора'
                : actions.find((a) => a.id === action)?.label}
            </h2>
            {setup && (
              <>
                <p>
                  Отсканируйте QR-код или внесите ключ вручную. На настройку есть 5 минут. Сохраните ключ в
                  менеджере паролей на случай потери устройства.
                </p>
                <img alt="QR-код для приложения" src={setup.qr} />
                <code>{setup.secret}</code>
              </>
            )}
            <label>
              Текущий пароль
              <input
                required
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            {action === 'password' && (
              <label>
                Новый пароль
                <input
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  minLength={8}
                  maxLength={256}
                  required
                />
              </label>
            )}
            {(enabled || setup) && (
              <label>
                Код из приложения
                <input
                  required
                  pattern="[0-9]{6}"
                  inputMode="numeric"
                  maxLength={6}
                  value={otp}
                  autoComplete="one-time-code"
                  onChange={(e) => setOtp(e.target.value)}
                />
              </label>
            )}
            {action !== 'begin' && (
              <p>
                После подтверждения все сеансы завершатся. Для входа дождитесь следующего кода, если включён
                второй фактор.
              </p>
            )}
            {error && <p role="alert">{error}</p>}
            <button className="primary" type="submit" disabled={busy}>
              {action === 'begin' ? 'Получить QR-код' : 'Подтвердить'}
            </button>
            <button type="button" disabled={busy} onClick={() => reset(null)}>
              Отмена
            </button>
          </form>
        )}
      </article>
    </div>
  )
}
