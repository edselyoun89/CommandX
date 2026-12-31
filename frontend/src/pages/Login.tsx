import { tr } from '../locale'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Eye, EyeOff } from 'lucide-react'
import { errorText } from '../ui'
import { authApi, type EmailChallenge } from '../api/auth'
import { useAuth } from '../hooks/useAuth'
import SecondFactor from '../components/SecondFactor'
import VerifyEmail from './VerifyEmail'
import axios from 'axios'
export default function Login({ register = false }: { register?: boolean }) {
  const { login } = useAuth()
  const [challenge, setChallenge] = useState<EmailChallenge | undefined>(() => {
    const saved = history.state?.emailChallenge
    if (!saved || saved.expires <= Date.now()) return undefined
    return {
      ...saved.data,
      retry_after: Math.max(0, Math.ceil((saved.retryAt - Date.now()) / 1000)),
    }
  })
  const [busy, setBusy] = useState(false),
    [show, toggle] = useState(false),
    [otp, ask] = useState(false),
    [errors, set] = useState<Record<string, string>>({})
  const next =
    (location.pathname === '/verify-email'
      ? new URLSearchParams(location.hash.slice(1))
      : new URLSearchParams(location.search)
    ).get('next') || ''
  const [target] = useState(() =>
    next === 'cloud'
      ? '/cloud'
      : /^\/(?:servers|spaces|billing|subscriptions|deposit|payments|transactions|balance|tariffs|overview|monitoring|profile|security|activity|cloud|admin)(?:\/[a-z0-9-]+)*(?:\?.*)?$/.test(
            next,
          )
        ? next
        : '/overview',
  )
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const fields = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    const { username, email, password, password_confirm, recovery_code } = fields
    if (register && password !== password_confirm)
      return set({
        password_confirm: tr('Пароли не совпадают', 'Passwords do not match'),
      })
    set({})
    setBusy(true)
    try {
      const pair = register
        ? await authApi.register({
            username,
            email,
            password,
            password_confirm,
            next: target,
          })
        : await authApi.login({
            username,
            password,
            next: target,
            ...(recovery_code ? { recovery_code } : { otp: fields.otp }),
          })
      if ('verification_required' in pair) {
        setChallenge(pair)
        return
      }
      login(pair.access, pair.refresh, username)
      window.location.replace(target)
    } catch (err) {
      const body = axios.isAxiosError(err) && err.response?.data
      if (body?.recovery_consumed) {
        const input = document.getElementById('recovery_code') as HTMLInputElement | null
        if (input) input.value = ''
        return set({
          error: tr(
            'Не удалось отправить письмо. Резервный код уже использован. Проверьте адрес у администратора или повторите позже с новым кодом.',
            'Could not send email. Your recovery code has been used. Check the email address with an administrator or try again later with a new code.',
          ),
        })
      }
      if (axios.isAxiosError(err) && err.response?.status === 503)
        return set({
          error: tr(
            'Не удалось отправить письмо. Повторите через минуту.',
            'Email delivery failed. Try again in a minute.',
          ),
        })
      if (axios.isAxiosError(err) && err.response?.status === 429)
        return set({
          error: tr(
            'Слишком много попыток. Подождите перед повторной отправкой.',
            'Too many attempts. Please wait before retrying.',
          ),
        })
      if (body?.otp_required) {
        ask(true)
        if (otp)
          set({
            error: recovery_code
              ? tr('Введите другой неиспользованный резервный код.', 'Enter another unused recovery code.')
              : tr('Введите новый код из приложения.', 'Enter a fresh authenticator code.'),
          })
        return
      }
      const validation: Record<string, string> = {}
      for (const key of Object.keys(fields)) if (body?.[key]) validation[key] = [body[key]].flat().join(' ')
      if (validation.otp || validation.recovery_code)
        validation.error = validation.otp || validation.recovery_code
      set(Object.keys(validation).length ? validation : { error: errorText(err) })
    } finally {
      setBusy(false)
    }
  }
  if (challenge || location.pathname === '/verify-email')
    return (
      <VerifyEmail
        initial={challenge}
        target={target}
        reset={() => {
          history.replaceState({ ...history.state, emailChallenge: null }, '')
          setChallenge(undefined)
          ask(false)
          toggle(false)
        }}
      />
    )
  return (
    <div>
      <h1>{register ? tr('Регистрация', 'Sign up') : tr('Вход в CommandX', 'Sign in to CommandX')}</h1>
      <p>
        {register ? tr('Уже есть аккаунт?', 'Already have an account?') : tr('Впервые здесь?', 'New here?')}{' '}
        <Link
          className="orange"
          to={(register ? '/login' : '/register') + (next ? '?next=' + encodeURIComponent(target) : '')}
        >
          {register ? tr('Войти', 'Sign in') : tr('Зарегистрироваться', 'Sign up')}
        </Link>
      </p>
      <form onSubmit={submit} className="stack">
        {(register ? ['username', 'email', 'password', 'password_confirm'] : ['username', 'password']).map(
          (key) => {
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
                    }[key]
                  }
                </label>
                <div className="pass">
                  <input
                    id={key}
                    name={key}
                    autoComplete={secret ? (register ? 'new-password' : 'current-password') : key}
                    type={secret && !show ? 'password' : key === 'email' ? 'email' : 'text'}
                    required
                    minLength={register ? (secret ? 8 : key === 'username' ? 3 : 1) : 1}
                    maxLength={secret ? 256 : 254}
                    autoFocus={key === 'username'}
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
          },
        )}
        {otp && <SecondFactor busy={busy} allowRecovery signIn autoFocus clearError={() => set({})} />}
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
  )
}
