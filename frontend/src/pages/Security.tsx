import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Download,
  History,
  KeyRound,
  LogOut,
  Monitor,
  ShieldCheck,
  Tickets,
} from 'lucide-react'
import apiClient from '../api/client'
import SecondFactor, { recoveryHint } from '../components/SecondFactor'
import { tr } from '../locale'
import { date, errorText } from '../ui'
import './Security.css'

type Action = 'begin' | 'enable' | 'disable' | 'regenerate' | 'password' | 'revoke'
type Setup = { secret: string; qr: string }
type LoginEvent = {
  created_at: string
  device: string
  method: 'password' | 'totp' | 'recovery'
}
type Settings = {
  enabled: boolean
  recovery_remaining: number
  recent_logins: LoginEvent[]
}

const titles = {
  begin: tr('Включить второй фактор', 'Enable two-factor authentication'),
  enable: tr('Подтвердите настройку', 'Confirm setup'),
  disable: tr('Отключить второй фактор', 'Disable two-factor authentication'),
  regenerate: tr('Создать новые резервные коды', 'Generate new recovery codes'),
  password: tr('Сменить пароль', 'Change password'),
  revoke: tr('Завершить все сеансы', 'End all sessions'),
}

const methods = {
  password: tr('Пароль', 'Password'),
  totp: tr('Пароль и код из приложения', 'Password and authenticator code'),
  recovery: tr('Пароль и резервный код', 'Password and recovery code'),
}

function RecentLogins({ events }: { events: LoginEvent[] }) {
  const [all, setAll] = useState(false)
  return (
    <article className="security-history">
      <h2 className="row">
        <History aria-hidden />
        {tr('Последние входы', 'Recent sign-ins')}
      </h2>
      <p>
        {events.length
          ? tr('Успешные входы по местному времени.', 'Successful sign-ins in your local time.')
          : tr('История входов пока пуста.', 'No sign-ins recorded yet.')}
      </p>
      <ol id="recent-logins">
        {(all ? events : events.slice(0, 5)).map(({ created_at, device, method }, index) => (
          <li key={created_at + index}>
            <Monitor aria-hidden />
            <div>
              <strong>
                {device === 'Unknown' ? tr('Неизвестное устройство', 'Unknown device') : device}
              </strong>
              <time dateTime={created_at}>{date(created_at)}</time>
              <small>{methods[method]}</small>
            </div>
          </li>
        ))}
      </ol>
      {events.length > 5 && (
        <button
          className="ghost"
          aria-expanded={all}
          aria-controls="recent-logins"
          onClick={() => setAll(!all)}
        >
          {all ? tr('Свернуть', 'Show less') : tr('Показать все', 'Show all') + ' (' + events.length + ')'}
          <ChevronDown aria-hidden />
        </button>
      )}
    </article>
  )
}

function warnBeforeLeaving(event: BeforeUnloadEvent) {
  event.preventDefault()
  event.returnValue = true
}

export function RecoveryCodes({
  codes,
  clearCodes,
}: {
  codes: string[]
  clearCodes: (codes: string[]) => void
}) {
  const page = useRef<HTMLElement>(null)
  useEffect(() => {
    document.title = tr('Резервные коды', 'Recovery codes') + ' · CommandX'
    page.current?.focus()
    function hide() {
      if (page.current) page.current.hidden = true
      clearCodes([])
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) window.location.replace('/login')
    }
    window.addEventListener('beforeunload', warnBeforeLeaving)
    window.addEventListener('pagehide', hide)
    window.addEventListener('pageshow', restore)
    return () => {
      window.removeEventListener('beforeunload', warnBeforeLeaving)
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', restore)
    }
  }, [clearCodes])

  function download() {
    const blob = new Blob([codes.join('\r\n') + '\r\n'], {
      type: 'text/plain;charset=utf-8',
    })
    const link = document.createElement('a')
    link.download = 'commandx-recovery-codes.txt'
    link.href = URL.createObjectURL(blob)
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }

  function finish() {
    window.removeEventListener('beforeunload', warnBeforeLeaving)
    clearCodes([])
    window.location.replace('/login')
  }

  return (
    <main ref={page} className="security-page recovery-sheet" tabIndex={-1}>
      <article>
        <span className="eyebrow">
          <ShieldCheck aria-hidden />
          CommandX
        </span>
        <h1>{tr('Сохраните резервные коды', 'Save your recovery codes')}</h1>
        <p>
          {tr(
            'Все сеансы завершены. Коды показываются только один раз. Сохраните их в надёжном месте отдельно от телефона. Каждый код можно использовать один раз.',
            'All sessions have ended. These codes are shown only once. Keep them somewhere safe, separate from your phone. Each code works once.',
          )}
        </p>
        <div className="recovery-list">
          {codes.map((code) => (
            <code key={code}>{code}</code>
          ))}
        </div>
        <p>{recoveryHint}</p>
        <p>
          {tr(
            'Для следующего входа дождитесь нового кода из приложения.',
            'Wait for a fresh authenticator code before signing in again.',
          )}
        </p>
        <div className="row wrap">
          <button onClick={download}>
            <Download aria-hidden />
            {tr('Скачать .txt', 'Download .txt')}
          </button>
          <button className="primary" onClick={finish}>
            <Check aria-hidden />
            {tr('Я сохранил', 'I saved the codes')}
          </button>
        </div>
      </article>
    </main>
  )
}

function SecurityForm({
  initial,
  settings,
  cancel,
  onRecoveryCodes,
}: {
  initial: Action
  settings: Settings
  cancel: () => void
  onRecoveryCodes: (codes: string[]) => void
}) {
  const cache = useQueryClient()
  const [setup, setSetup] = useState<Setup>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const action = setup ? 'enable' : initial

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    setBusy(true)
    setError('')
    try {
      const { data } = await apiClient.post('/auth/security/', {
        action,
        ...fields,
      })
      if (action === 'begin') {
        if (!data.secret || !data.qr)
          throw new Error(tr('Не удалось получить QR-код.', 'Could not load the QR code.'))
        setSetup({ qr: data.qr, secret: data.secret })
        return
      }
      if (!data.success)
        throw new Error(tr('Сервер не подтвердил изменения.', 'The server did not confirm the changes.'))
      sessionStorage.clear()
      cache.clear()
      if (action === 'enable' || action === 'regenerate') {
        if (Array.isArray(data.recovery_codes) && data.recovery_codes.length) {
          onRecoveryCodes(data.recovery_codes)
          return
        }
      }
      window.location.replace('/login')
    } catch (reason) {
      const message = errorText(reason)
      setError(message === 'Проверьте резервный код' ? tr(message, 'Check your recovery code.') : message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="stack security-form" onSubmit={submit} aria-busy={busy}>
      <h2>{titles[action]}</h2>
      {setup && (
        <>
          <p>
            {tr(
              'Отсканируйте QR-код в приложении или введите ключ вручную. На настройку есть 5 минут.',
              'Scan the QR code in your authenticator app or enter the key manually within five minutes.',
            )}
          </p>
          <img alt={tr('QR-код для приложения', 'Authenticator QR code')} src={setup.qr} />
          <code>{setup.secret}</code>
        </>
      )}
      {action === 'regenerate' && (
        <p>
          {tr(
            'Прежние резервные коды перестанут действовать. Для выпуска новых нужен свежий код из приложения.',
            'All previous recovery codes will stop working. Enter a fresh authenticator code to generate a new set.',
          )}
        </p>
      )}
      {action === 'disable' && (
        <p>
          {tr(
            'Резервные коды перестанут действовать. Для входа останется только пароль.',
            'Your recovery codes will stop working. You will sign in with just your password.',
          )}
        </p>
      )}
      <label>
        {tr('Текущий пароль', 'Current password')}
        <input
          required
          autoFocus
          name="password"
          type="password"
          autoComplete="current-password"
          readOnly={busy}
        />
      </label>
      {action === 'password' && (
        <label>
          {tr('Новый пароль', 'New password')}
          <input
            required
            name="new_password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            maxLength={256}
            readOnly={busy}
          />
          <small>{tr('От 8 до 256 символов', '8 to 256 characters')}</small>
        </label>
      )}
      {(settings.enabled || setup) && (
        <SecondFactor
          busy={busy}
          autoFocus={!!setup}
          allowRecovery={action === 'disable' && settings.recovery_remaining > 0}
          clearError={() => setError('')}
        />
      )}
      {action !== 'begin' && (
        <p>
          {tr(
            'После подтверждения все сеансы завершатся, включая этот.',
            'Confirming ends all sessions, including this one.',
          )}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="row wrap">
        <button className="primary" type="submit" disabled={busy}>
          {busy
            ? tr('Проверяем…', 'Checking…')
            : action === 'begin'
              ? tr('Получить QR-код', 'Get QR code')
              : tr('Подтвердить', 'Confirm')}
        </button>
        <button type="button" disabled={busy} onClick={cancel}>
          {tr('Отмена', 'Cancel')}
        </button>
      </div>
    </form>
  )
}

export default function Security({ onRecoveryCodes }: { onRecoveryCodes: (codes: string[]) => void }) {
  const security = useQuery({
    queryKey: ['security'],
    queryFn: async ({ signal }) => (await apiClient.get<Settings>('/auth/security/', { signal })).data,
  })
  const [action, setAction] = useState<Action | null>(null)
  const trigger = useRef<Action | null>(null)
  const settings = security.data
  const enabled = settings?.enabled
  const remaining = settings?.recovery_remaining ?? 0

  const actions = [
    {
      id: enabled ? 'disable' : 'begin',
      icon: ShieldCheck,
      title: tr('Двухфакторная аутентификация', 'Two-factor authentication'),
      text: enabled
        ? tr('После пароля запрашиваем одноразовый код.', 'A one-time code is required after your password.')
        : tr(
            'Добавьте проверку через приложение с кодами TOTP.',
            'Add a verification step with a TOTP authenticator app.',
          ),
      button: enabled ? tr('Отключить', 'Disable') : tr('Настроить', 'Configure'),
    },
    {
      id: 'regenerate',
      icon: Tickets,
      title: tr('Резервные коды', 'Recovery codes'),
      text: recoveryHint,
      button: tr('Создать новые', 'Generate new codes'),
    },
    {
      id: 'password',
      icon: KeyRound,
      title: tr('Пароль', 'Password'),
      text: tr(
        'Используйте уникальный пароль от 8 символов.',
        'Use a unique password with at least 8 characters.',
      ),
      button: tr('Сменить', 'Change'),
    },
    {
      id: 'revoke',
      icon: LogOut,
      title: tr('Все сеансы', 'All sessions'),
      text: tr(
        'Выйдите из аккаунта на всех устройствах, включая это.',
        'Sign out on every device, including this one.',
      ),
      button: tr('Завершить все', 'End all'),
    },
  ] as const

  return (
    <div className="security-page">
      <div className="page-title">
        <Link className="row" to="/profile">
          <ArrowLeft aria-hidden />
          {tr('Профиль', 'Profile')}
        </Link>
        <h1>{tr('Безопасность и вход', 'Sign-in & security')}</h1>
      </div>
      {security.isLoading && <p role="status">{tr('Загрузка…', 'Loading…')}</p>}
      {(security.isError || security.isPaused) && (
        <p role="alert" className="row wrap">
          {tr(
            'Не удалось загрузить настройки. Проверьте соединение.',
            'Could not load settings. Check your connection.',
          )}
          <button disabled={security.isFetching} onClick={() => security.refetch()}>
            {tr('Повторить', 'Retry')}
          </button>
        </p>
      )}
      {settings &&
        (action ? (
          <SecurityForm
            initial={action}
            settings={settings}
            onRecoveryCodes={onRecoveryCodes}
            cancel={() => setAction(null)}
          />
        ) : (
          <div className="security-columns">
            <article className="security-settings">
              {actions.map(({ id, icon: Icon, title, text, button }) => {
                if (id === 'regenerate' && (!enabled || settings.recovery_remaining == null)) return null
                return (
                  <section key={id}>
                    <Icon aria-hidden />
                    <div>
                      <h2>{title}</h2>
                      {(id === 'begin' || id === 'disable') && (
                        <span className={enabled ? 'good' : 'muted'}>
                          {enabled ? tr('Включена', 'Enabled') : tr('Выключена', 'Disabled')}
                        </span>
                      )}
                      {id === 'regenerate' && (
                        <span className={remaining < 2 ? 'bad' : 'good'}>
                          {tr('Осталось ', 'Remaining ')}
                          {remaining}
                          {tr(' из 10', ' of 10')}
                        </span>
                      )}
                      <p>{text}</p>
                    </div>
                    <button
                      className={id === 'begin' ? 'primary' : undefined}
                      title={titles[id]}
                      autoFocus={trigger.current === id}
                      onClick={() => {
                        trigger.current = id
                        setAction(id)
                      }}
                    >
                      {button}
                    </button>
                  </section>
                )
              })}
            </article>
            {Array.isArray(settings.recent_logins) ? (
              <RecentLogins events={settings.recent_logins} />
            ) : (
              <p role="status">
                {tr(
                  'Для истории входов и резервных кодов обновите серверную часть CommandX.',
                  'Update the CommandX backend to use sign-in history and recovery codes.',
                )}
              </p>
            )}
          </div>
        ))}
    </div>
  )
}
