import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle, Mail } from 'lucide-react'
import axios from 'axios'
import { authApi, type EmailChallenge } from '../api/auth'
import { tr } from '../locale'
import './VerifyEmail.css'

type Props = { initial?: EmailChallenge; target: string; reset: () => void }

export default function VerifyEmail({ initial, target, reset }: Props) {
  const [link] = useState(() => new URLSearchParams(location.hash.slice(1)))
  const [pending, setPending] = useState(initial)
  const [code, setCode] = useState('')
  const [conflict, setConflict] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [seconds, setSeconds] = useState(initial?.retry_after ?? 0)
  const challenge = pending?.challenge || link.get('challenge')
  const token = !pending && link.get('token')
  const invalid = !challenge || (!pending && !token)
  const signIn = '/login' + (target === '/overview' ? '' : '?next=' + encodeURIComponent(target))

  useEffect(() => {
    if (!initial && location.hash)
      history.replaceState(history.state, '', location.pathname + location.search)
    // A language switch reloads the document. Reuse the fragment only for
    // this navigation, never persist the token or code in browser storage.
    function beforeLanguageReload() {
      if (done) return
      if (pending) {
        const now = Date.now()
        const previous = history.state?.emailChallenge
        const expires = previous?.data?.challenge === pending.challenge ? previous.expires : now + 600000
        history.replaceState(
          { ...history.state, emailChallenge: { data: pending, expires, retryAt: now + seconds * 1000 } },
          '',
        )
      } else if (token && challenge) {
        history.replaceState(history.state, '', '#' + link.toString())
      }
    }
    window.addEventListener('commandx:language-reload', beforeLanguageReload)
    return () => window.removeEventListener('commandx:language-reload', beforeLanguageReload)
  }, [initial, pending, seconds, token, challenge, link, done])

  useEffect(() => {
    if (!seconds || done) return
    const id = setTimeout(() => setSeconds((s) => Math.max(0, s - 1)), 1000)
    return () => clearTimeout(id)
  }, [seconds, done])

  async function submit(resend = false) {
    if (!challenge || busy) return
    setBusy(true)
    setError('')
    setSent(false)
    try {
      if (resend) {
        const next = await authApi.resend(challenge, target)
        setPending(next)
        setCode('')
        setSeconds(next.retry_after)
        setSent(true)
      } else {
        const verified = await authApi.verify(challenge, token ? { token } : { code })
        if (verified) {
          history.replaceState({ ...history.state, emailChallenge: null }, '')
          setCode('')
          setDone(true)
        } else setError(tr('Не удалось подтвердить адрес.', 'Could not verify this email.'))
      }
    } catch (e) {
      const response = axios.isAxiosError(e) ? e.response : undefined
      if (response?.status === 409) {
        setConflict(true)
        setError(
          tr(
            'Это имя уже занято. Зарегистрируйтесь с другим именем.',
            'That username is taken. Register with a different name.',
          ),
        )
      } else if (response?.status === 429) {
        const delay = Number(response.headers['retry-after'] || response.data?.retry_after || 60)
        if (Number.isFinite(delay) && delay > 0) setSeconds(Math.ceil(delay))
        setError(
          tr(
            'Лимит попыток исчерпан. Подождите перед повторной отправкой.',
            'Too many attempts. Wait before requesting another email.',
          ),
        )
      } else if (response?.data?.code === 'same_browser_required') {
        setError(
          tr(
            'Откройте ссылку в браузере, где запросили письмо, или введите там код.',
            'Open this link in the browser that requested the email, or enter the code there.',
          ),
        )
      } else if (!response || response.status >= 500) {
        setError(
          tr(
            'Сервис временно недоступен. Повторите попытку позже.',
            'Service unavailable. Please try again later.',
          ),
        )
      } else {
        setError(
          token || resend
            ? tr(
                'Ссылка устарела или уже использована. Вернитесь к форме и запросите новое письмо.',
                'This link has expired or was already used. Return to the form to request another email.',
              )
            : tr(
                'Проверьте код из последнего письма. Если прошло 10 минут, запросите новый.',
                'Check the code in the latest email. Request a new one after 10 minutes.',
              ),
        )
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="verify-email">
      {done ? <CheckCircle aria-hidden /> : <Mail aria-hidden />}
      <h1>
        {done ? tr('Почта подтверждена', 'Email verified') : tr('Подтвердите почту', 'Verify your email')}
      </h1>
      {done ? (
        <p role="status">
          {tr(
            'Теперь войдите с именем пользователя и паролем.',
            'Sign in now using your username and password.',
          )}
        </p>
      ) : invalid ? (
        <p role="alert">
          {tr('Откройте полную ссылку из последнего письма.', 'Open the full link from your latest email.')}
        </p>
      ) : (
        <>
          {pending ? (
            <p>
              {tr('Отправили письмо на ', 'We sent an email to ')}
              <strong>{pending.email}</strong>.{' '}
              {tr(
                'Введите код или откройте ссылку в этом браузере. Оба варианта действуют 10 минут.',
                'Enter the code or open the link in this browser. Both expire in 10 minutes.',
              )}
            </p>
          ) : (
            <p>
              {tr(
                'Подтвердите адрес, только если сами запросили письмо от CommandX.',
                'Confirm only if you requested this email from CommandX.',
              )}
            </p>
          )}
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              void submit()
            }}
          >
            {pending && (
              <label>
                {tr('Код из письма', 'Email code')}
                <input
                  id="email-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  required
                  value={code}
                  pattern="[0-9]{6}"
                  maxLength={6}
                  onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, ''))}
                />
              </label>
            )}
            {sent && (
              <small role="status">
                {tr(
                  'Новое письмо отправлено. Предыдущий код больше не действует.',
                  'New email sent. The previous code has expired.',
                )}
              </small>
            )}
            {error && <p role="alert">{error}</p>}
            <button
              type="submit"
              className="primary"
              disabled={busy || conflict || (!!pending && code.length !== 6)}
            >
              {tr('Подтвердить почту', 'Verify email')}
            </button>
            {pending && (
              <button
                type="button"
                className="ghost"
                disabled={busy || conflict || seconds > 0}
                onClick={() => void submit(true)}
              >
                {tr('Отправить ещё раз', 'Resend email')}
                {seconds > 0 && ' · ' + seconds + tr(' с', 's')}
              </button>
            )}
          </form>
        </>
      )}
      {conflict ? (
        <Link
          className="btn primary"
          to={'/register?next=' + encodeURIComponent(target)}
          replace
          onClick={location.pathname === '/register' ? reset : undefined}
        >
          {tr('Выбрать другое имя', 'Choose another username')}
        </Link>
      ) : initial && !done ? (
        <button className="ghost" disabled={busy} onClick={reset}>
          {tr('Вернуться к форме', 'Back to form')}
        </button>
      ) : (
        <Link
          className="btn primary"
          to={signIn}
          replace
          onClick={location.pathname === '/login' ? reset : undefined}
        >
          {tr('Перейти ко входу', 'Go to sign in')}
        </Link>
      )}
    </div>
  )
}
