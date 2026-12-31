import { tr, locale, english } from './locale'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Moon, Sun, X, Search, Check, Copy, FolderOpen, AlertCircle } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import axios from 'axios'
import { userApi } from './api/user'
import { serversApi } from './api/servers'
import { paymentApi } from './api/payment'

export const useProfile = () =>
  useQuery({ queryKey: ['userProfile'], queryFn: userApi.getProfile, staleTime: 60000 })
export const useServers = () =>
  useQuery({ queryKey: ['servers'], queryFn: serversApi.list, staleTime: 20000 })
export const useSpaces = (enabled = true) =>
  useQuery({
    queryKey: ['allocatedServers'],
    queryFn: paymentApi.getAllocatedServers,
    staleTime: 20000,
    enabled,
  })
export const date = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' }) : '—'
export const errorText = (e: unknown) => {
  if (axios.isAxiosError(e)) {
    const body = e.response?.data
    if (e.response?.status === 429)
      return tr(
        'Слишком много попыток. Подождите перед повтором.',
        'Too many attempts. Wait before trying again.',
      )
    if (body && typeof body === 'object')
      return body.detail || body.error || body.message || Object.values(body).flat().join(' ')
    return tr(
      'Не удалось получить ответ сервера. Проверьте соединение.',
      'No response from server. Check your connection.',
    )
  }
  return e instanceof Error ? e.message : tr('Не удалось выполнить операцию', 'Operation failed')
}
export function Brand() {
  return (
    <Link className="brand" to="/" aria-label={tr('CommandX · Главная', 'CommandX · Home')}>
      <svg width="35" height="28" viewBox="0 0 38 28" fill="currentColor" aria-hidden="true">
        <path d="M0 1h8l10 13L8 27H0l10-13zM13 1h8l4 5L29 1h8L27 14l10 13h-8L13 6z" />
        <path d="M13 27l7-9 4 5-3 4z" />
      </svg>
      CommandX
    </Link>
  )
}
export function Language() {
  return (
    <button
      type="button"
      className="lang ghost"
      aria-label={english ? 'Переключить на русский' : 'Switch to English'}
      onClick={() => {
        localStorage.setItem('cx-lang', english ? 'ru' : 'en')
        window.dispatchEvent(new Event('commandx:language-reload'))
        window.location.reload()
      }}
    >
      {english ? 'RU' : 'EN'}
    </button>
  )
}
export function Theme() {
  const [light, set] = useState(document.documentElement.dataset.theme === 'light')
  return (
    <button
      className="icon ghost"
      title={light ? tr('Тёмная тема', 'Dark mode') : tr('Светлая тема', 'Light mode')}
      aria-label={light ? tr('Тёмная тема', 'Dark mode') : tr('Светлая тема', 'Light mode')}
      onClick={() => {
        const val = light ? 'dark' : 'light'
        document.documentElement.dataset.theme = val
        localStorage.setItem('cx-theme', val)
        set(!light)
      }}
    >
      {light ? <Moon /> : <Sun />}
    </button>
  )
}
export function Modal({
  title,
  children,
  close,
  wide = false,
  drawer = false,
}: {
  title: string
  children: ReactNode
  close: () => void
  wide?: boolean
  drawer?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    el.querySelector<HTMLInputElement>('input[type=search]')?.focus()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={drawer ? 'drawer' : wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="modal-body">
        <header className="row spread">
          <h2>{title}</h2>
          <button className="icon ghost" aria-label={tr('Закрыть', 'Close')} onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}
export function Empty({ title, hint, children }: { title: string; hint?: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <FolderOpen />
      <h2>{title}</h2>
      {hint && <p>{hint}</p>}
      {children}
    </div>
  )
}
export function Failure({
  retry,
  text = tr('Не удалось загрузить данные', 'Could not load data'),
}: {
  retry?: () => void
  text?: string
}) {
  return (
    <div role="alert" className="row wrap">
      <AlertCircle />
      {text}
      {retry && <button onClick={retry}>{tr('Повторить', 'Retry')}</button>}
    </div>
  )
}
export function Loading() {
  return (
    <div className="skeleton" role="status" aria-label={tr('Загрузка', 'Loading')}>
      <i />
      <i />
      <i />
    </div>
  )
}
export function Filter({
  value,
  change,
  label = tr('Поиск', 'Search'),
}: {
  value: string
  change: (s: string) => void
  label?: string
}) {
  return (
    <div className="filter">
      <Search />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => change(e.target.value)}
      />
    </div>
  )
}
export function CopyText({ text }: { text: string }) {
  const [state, set] = useState('')
  return (
    <button
      type="button"
      className="icon ghost"
      aria-label={tr('Скопировать', 'Copy')}
      title={tr('Скопировать', 'Copy')}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          set('ok')
        } catch {
          set('error')
        }
        setTimeout(() => set(''), 1800)
      }}
    >
      {state === 'ok' ? <Check /> : state ? <AlertCircle /> : <Copy />}
    </button>
  )
}
export function Title({ title, hint, children }: { title: string; hint?: string; children?: ReactNode }) {
  return (
    <header className="page-title row spread wrap">
      <div>
        <h1>{title}</h1>
        {hint && <p>{hint}</p>}
      </div>
      {children}
    </header>
  )
}
export function Meter({ n }: { n: number | null | undefined }) {
  return n == null ? (
    <span className="muted" title={tr('Нет данных', 'No data')}>
      —
    </span>
  ) : (
    <div className="meter">
      <div>
        <i
          style={{
            width: Math.min(100, n) + '%',
            background: n >= 90 ? 'var(--red)' : n >= 70 ? 'var(--accent)' : undefined,
          }}
        />
      </div>
      {Math.round(n)}%
    </div>
  )
}
