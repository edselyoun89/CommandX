import { tr } from '../locale'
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
      label: enabled
        ? tr('Отключить второй фактор', 'Disable two-factor authentication')
        : tr('Включить второй фактор', 'Enable two-factor authentication'),
      text: enabled
        ? tr(
            'Код из приложения требуется при каждом входе.',
            'An authenticator code is required on each sign-in.',
          )
        : tr(
            'Подойдёт приложение для одноразовых кодов TOTP.',
            'Use an authenticator app that supports TOTP.',
          ),
    },
    {
      id: 'password',
      label: tr('Сменить пароль', 'Change password'),
      text: tr(
        'Укажите новый пароль длиной от 8 символов.',
        'Choose a new password with at least 8 characters.',
      ),
    },
    {
      id: 'revoke',
      label: tr('Завершить все сеансы', 'End all sessions'),
      text: tr(
        'Потребуется заново войти на всех устройствах, включая это.',
        'You will need to sign in again on every device, including this one.',
      ),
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
      setError(
        body?.error ||
          body?.detail ||
          tr('Не удалось сохранить изменения. Повторите попытку.', 'Could not save your changes. Try again.'),
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="security-page">
      <article>
        <Link to="/profile">{tr('← Профиль', '← Profile')}</Link>
        <h1>{tr('Безопасность и вход', 'Sign-in & security')}</h1>
        {security.isLoading && <p role="status">{tr('Загрузка…', 'Loading…')}</p>}
        {security.isError && (
          <p role="alert">
            {tr('Настройки недоступны.', 'Settings unavailable.')}{' '}
            <button onClick={() => security.refetch()}>{tr('Повторить', 'Retry')}</button>
          </p>
        )}
        {security.data && !action && (
          <>
            <p>
              {tr('Двухфакторная аутентификация', 'Two-factor authentication')}{' '}
              <strong className={enabled ? 'good' : 'security-off'}>
                {enabled ? tr('включена', 'enabled') : tr('выключена', 'disabled')}
              </strong>
            </p>
            {actions.map((item) => (
              <section key={item.id}>
                <div>
                  <h2>{item.label}</h2>
                  <p>{item.text}</p>
                </div>
                <button title={item.label} onClick={() => reset(item.id)}>
                  {tr('Настроить', 'Configure')}
                </button>
              </section>
            ))}
          </>
        )}
        {action && (
          <form className="stack" onSubmit={submit}>
            <h2>
              {action === 'enable'
                ? tr('Подтверждение второго фактора', 'Confirm two-factor authentication')
                : actions.find((a) => a.id === action)?.label}
            </h2>
            {setup && (
              <>
                <p>
                  {tr(
                    'Отсканируйте QR-код или внесите ключ вручную. На настройку есть 5 минут. Сохраните ключ в менеджере паролей на случай потери устройства.',
                    'Scan the QR code or enter the key manually within five minutes. Save the key in a password manager in case you lose your device.',
                  )}{' '}
                </p>
                <img alt={tr('QR-код для приложения', 'Authenticator QR code')} src={setup.qr} />
                <code>{setup.secret}</code>
              </>
            )}
            <label>
              {tr('Текущий пароль', 'Current password')}{' '}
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
                {tr('Новый пароль', 'New password')}{' '}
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
                {tr('Код из приложения', 'Authenticator code')}{' '}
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
                {tr(
                  'После подтверждения все сеансы завершатся. Для входа дождитесь следующего кода, если включён второй фактор.',
                  'Confirming ends all sessions. If two-factor authentication is enabled, wait for the next code before signing in.',
                )}{' '}
              </p>
            )}
            {error && <p role="alert">{error}</p>}
            <button className="primary" type="submit" disabled={busy}>
              {action === 'begin' ? tr('Получить QR-код', 'Get QR code') : tr('Подтвердить', 'Confirm')}
            </button>
            <button type="button" disabled={busy} onClick={() => reset(null)}>
              {tr('Отмена', 'Cancel')}{' '}
            </button>
          </form>
        )}
      </article>
    </div>
  )
}
