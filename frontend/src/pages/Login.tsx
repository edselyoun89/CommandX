import { tr } from '../locale'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Eye, EyeOff } from 'lucide-react'
import { Brand, Language, Theme, errorText } from '../ui'
import { authApi } from '../api/auth'
import { useAuth } from '../hooks/useAuth'
import Orbit from '../components/Orbit'
import axios from 'axios'
export default function Login({ register = false }: { register?: boolean }) {
  const { login } = useAuth()
  const [busy, setBusy] = useState(false),
    [show, toggle] = useState(false),
    [otp, ask] = useState(false),
    [errors, set] = useState<Record<string, string>>({})
  const next = new URLSearchParams(location.search).get('next') || ''
  const target =
    next === 'cloud'
      ? '/cloud'
      : /^\/(?:servers|spaces|billing|subscriptions|deposit|payments|transactions|balance|tariffs|overview|monitoring|profile|security|activity|cloud|admin)(?:\/[a-z0-9-]+)*(?:\?.*)?$/.test(
            next,
          )
        ? next
        : '/overview'
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fields = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    const { username, email, password, password_confirm, otp: code } = fields
    if (register && password !== password_confirm)
      return set({ password_confirm: tr('Пароли не совпадают', 'Passwords do not match') })
    set({})
    setBusy(true)
    try {
      const pair = register
        ? await authApi.register({ username, email, password, password_confirm })
        : await authApi.login({ username, password, otp: code })
      login(pair.access, pair.refresh, username)
      window.location.replace(target)
    } catch (err) {
      const body = axios.isAxiosError(err) && err.response?.data
      if (body?.otp_required) ask(true)
      const validation: Record<string, string> = {}
      for (const key of Object.keys(fields)) if (body?.[key]) validation[key] = [body[key]].flat().join(' ')
      set(Object.keys(validation).length ? validation : { error: errorText(err) })
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="auth-page">
      <header className="row spread">
        <Brand />
        <div className="row switches">
          <Language />
          <Theme />
        </div>
      </header>
      <main>
        <div>
          <h1>{register ? tr('Регистрация', 'Sign up') : tr('Вход в CommandX', 'Sign in to CommandX')}</h1>
          <p>
            {register
              ? tr('Уже есть аккаунт?', 'Already have an account?')
              : tr('Впервые здесь?', 'New here?')}{' '}
            <Link
              className="orange"
              to={(register ? '/login' : '/register') + (next ? '?next=' + encodeURIComponent(target) : '')}
            >
              {register ? tr('Войти', 'Sign in') : tr('Зарегистрироваться', 'Sign up')}
            </Link>
          </p>
          <form onSubmit={submit} className="stack">
            {(register
              ? ['username', 'email', 'password', 'password_confirm']
              : otp
                ? ['username', 'password', 'otp']
                : ['username', 'password']
            ).map((key) => {
              const secret = key.startsWith('password')
              return (
                <div key={key}>
                  <label htmlFor={key}>
                    {
                      {
                        username: tr('Имя пользователя', 'Username'),
                        email: tr('Электронная почта', 'Email address'),
                        password: tr('Пароль', 'Password'),
                        password_confirm: tr('Подтверждение пароля', 'Confirm password'),
                        otp: tr('Код из приложения', 'Authenticator code'),
                      }[key]
                    }
                  </label>
                  <div className="pass">
                    <input
                      id={key}
                      name={key}
                      autoComplete={
                        secret
                          ? register
                            ? 'new-password'
                            : 'current-password'
                          : key === 'otp'
                            ? 'one-time-code'
                            : key
                      }
                      type={secret && !show ? 'password' : key === 'email' ? 'email' : 'text'}
                      required
                      minLength={register ? (secret ? 8 : key === 'username' ? 3 : 1) : 1}
                      maxLength={key === 'otp' ? 6 : 254}
                      autoFocus={key === 'otp' || key === 'username'}
                      inputMode={key === 'otp' ? 'numeric' : undefined}
                      pattern={key === 'otp' ? '[0-9]{6}' : undefined}
                    />
                    {key === 'password' && (
                      <button
                        type="button"
                        className="ghost icon"
                        aria-label={tr('Показать пароль', 'Show password')}
                        aria-pressed={show}
                        onClick={() => toggle(!show)}
                      >
                        {show ? <EyeOff /> : <Eye />}
                      </button>
                    )}
                  </div>
                  {register && key === 'password' && (
                    <small>{tr('Минимум 8 символов', 'At least 8 characters')}</small>
                  )}
                  {errors[key] && <p role="alert">{errors[key]}</p>}
                </div>
              )
            })}
            {errors.error && <p role="alert">{errors.error}</p>}
            <button type="submit" className="primary" disabled={busy}>
              {busy
                ? tr('Проверяем…', 'Checking…')
                : register
                  ? tr('Создать аккаунт', 'Create account')
                  : tr('Войти', 'Sign in')}
              <ArrowRight />
            </button>
          </form>
        </div>
        <Orbit />
      </main>
    </div>
  )
}
