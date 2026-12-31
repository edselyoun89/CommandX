import Notifications from './Notifications'
import { tr } from '../locale'
import { useEffect, useState } from 'react'
import { Outlet, Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard,
  Cloud,
  Layers,
  Server,
  FolderOpen,
  Activity,
  History,
  PanelLeft,
  UserRound,
  ShieldCheck,
  CreditCard,
  Boxes,
  Wallet,
  ReceiptText,
  Users,
  ChevronRight,
  Menu,
  Search,
  LogOut,
  BookOpen,
} from 'lucide-react'
import { Brand, Language, Theme, Modal, Filter, useServers, useSpaces, useProfile } from '../ui'
import { useAuth } from '../hooks/useAuth'
import { Guide } from './Guide'

export default function Layout() {
  const { data: profile } = useProfile(),
    { data: servers = [] } = useServers(),
    { data: spaces = [] } = useSpaces(!!profile?.local_mode)
  const { logout, username } = useAuth(),
    { pathname } = useLocation(),
    go = useNavigate()
  const [compact, shrink] = useState(localStorage.getItem('cx-side') === '1'),
    [panel, set] = useState(''),
    [q, search] = useState(''),
    [idx, focus] = useState(0)
  const finance = [
    { to: '/subscriptions', label: tr('Подписка', 'Subscription'), icon: Layers },
    { to: '/billing', label: tr('Тарифы', 'Plans'), icon: Boxes },
    { to: '/deposit', label: tr('Баланс', 'Balance'), icon: Wallet },
    { to: '/payments', label: tr('Платежи', 'Payments'), icon: CreditCard },
    { to: '/transactions', label: tr('История операций', 'Transactions'), icon: ReceiptText },
  ]
  const [expanded, expand] = useState(() => finance.some((item) => item.to === pathname))
  const nav = [
    { to: '/overview', label: tr('Обзор', 'Overview'), icon: LayoutDashboard },
    { to: '/servers', label: tr('Мои серверы', 'My servers'), icon: Server },
    ...(profile?.local_mode ? [{ to: '/spaces', label: tr('Файлы', 'Files'), icon: FolderOpen }] : []),
    { to: '/cloud', label: tr('Аренда VPS', 'VPS rentals'), icon: Cloud },
    { to: '/monitoring', label: tr('Мониторинг', 'Monitoring'), icon: Activity },
    { to: '/activity', label: tr('Журнал действий', 'Activity log'), icon: History },
    { to: '/profile', label: tr('Профиль', 'Profile'), icon: UserRound },
    { to: '/security', label: tr('Безопасность', 'Security'), icon: ShieldCheck },
    ...finance,
    ...(profile?.is_staff
      ? [{ to: '/admin', label: tr('Администрирование', 'Administration'), icon: Users }]
      : []),
  ]
  const current = nav.find((x) => pathname.startsWith(x.to)),
    sub = pathname.split('/')[2],
    name = pathname.startsWith('/cloud')
      ? undefined
      : sub === 'create'
        ? tr('Создание', 'Create')
        : (pathname.startsWith('/spaces') ? spaces : servers).find((x) => x.id === Number(sub))?.name
  useEffect(() => {
    set('')
    if (/^\/(subscriptions|billing|deposit|payments|transactions)(\/|$)/.test(pathname)) expand(true)
    window.scrollTo(0, 0)
  }, [pathname])
  useEffect(() => {
    document.title = (current?.label || tr('Управление серверами', 'Server management')) + ' · CommandX'
    return () => {
      document.title = tr('CommandX · Управление серверами', 'CommandX · Server management')
    }
  }, [current?.label])
  function palette() {
    search('')
    focus(0)
    set('search')
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') ||
        ((e.ctrlKey || e.metaKey) && e.code === 'KeyK')
      ) {
        e.preventDefault()
        if (!document.querySelector('dialog[open]')) palette()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const results = [
    ...[...servers]
      .sort((a, b) => Number(b.favorite) - Number(a.favorite))
      .map((s) => ({
        to: '/servers/' + s.id,
        label: [s.name, s.project, s.host].filter(Boolean).join(' · '),
        icon: Server,
      })),
    ...spaces.map((s) => ({ to: '/spaces/' + s.id, label: s.name, icon: FolderOpen })),
    { to: '/servers/create', label: tr('Создать подключение', 'New connection'), icon: Server },
    ...nav,
  ].filter((x) => x.label.toLowerCase().includes(q.toLowerCase().trim()))
  function link({ to, label, icon: Icon }: (typeof nav)[number]) {
    return (
      <NavLink key={to} title={label} to={to} onClick={() => set('')}>
        <Icon />
        <span>{label}</span>
        {to === '/servers' && <small>{servers.length}</small>}
      </NavLink>
    )
  }
  const mainLinks = nav.filter((n) => !finance.some((f) => f.to === n.to))
  const accountStart = mainLinks.findIndex((n) => n.to === '/profile')
  const links = (
    <nav aria-label={tr('Главное меню', 'Main menu')}>
      <span className="nav-caption">{tr('Рабочая область', 'Workspace')}</span>
      {mainLinks.slice(0, accountStart).map(link)}
      <hr />
      <button
        className="nav-finance ghost"
        title={tr('Финансы', 'Billing')}
        aria-expanded={expanded}
        onClick={() => expand(!expanded)}
      >
        <Wallet />
        <span>{tr('Финансы', 'Billing')}</span>
        <ChevronRight />
      </button>
      {expanded && <div className="nav-ledger">{finance.map(link)}</div>}
      <hr />
      <span className="nav-caption">{tr('Аккаунт', 'Account')}</span>
      {mainLinks.slice(accountStart).map(link)}
    </nav>
  )
  const account = (
    <button
      className="profile-menu-toggle ghost"
      aria-label={tr('Меню профиля', 'Profile menu')}
      onClick={() => set('account')}
    >
      {profile?.avatar ? <img src={profile.avatar} alt="" /> : <UserRound />}
      <span>{profile?.username || username}</span>
      <ChevronRight />
    </button>
  )
  return (
    <div className={'shell ' + (compact ? 'compact' : '')}>
      <aside className="side">
        <Brand />
        {links}
        <div className="side-end">
          <button className="ghost" title={tr('Справка', 'Help')} onClick={() => set('guide')}>
            <BookOpen />
            <span>{tr('Справка', 'Help')}</span>
          </button>
          {account}
        </div>
      </aside>
      <div className="workspace">
        <header className="top">
          <button
            className="icon ghost desktop"
            title={compact ? tr('Развернуть меню', 'Expand menu') : tr('Свернуть меню', 'Collapse menu')}
            onClick={() => {
              localStorage.setItem('cx-side', compact ? '0' : '1')
              shrink(!compact)
            }}
          >
            <PanelLeft />
          </button>
          <button
            className="icon ghost mobile"
            aria-label={tr('Открыть меню', 'Open menu')}
            onClick={() => set('nav')}
          >
            <Menu />
          </button>
          <Link className="crumb" to={current?.to || pathname}>
            {current?.label ||
              (pathname === '/deposit' ? tr('Баланс', 'Balance') : tr('Подписки', 'Subscriptions'))}
          </Link>
          {name && (
            <>
              <ChevronRight />
              <b className="crumb">{name}</b>
            </>
          )}
          <button
            className="quick"
            onClick={palette}
            aria-label={tr('Поиск и команды', 'Search and commands')}
          >
            <Search />
            <span>{tr('Найти…', 'Search…')}</span>
            <kbd>Ctrl K</kbd>
          </button>
          <Notifications />
          <div className="row switches">
            <Language />
            <Theme />
          </div>
          <div className="mobile">{account}</div>
        </header>
        <main className="page" key={pathname}>
          <Outlet />
        </main>
      </div>
      {panel === 'nav' && (
        <Modal drawer title="CommandX" close={() => set('')}>
          {links}
          <button onClick={() => set('guide')}>
            <BookOpen />
            {tr('Справка', 'Help')}{' '}
          </button>
        </Modal>
      )}
      {panel === 'guide' && <Guide close={() => set('')} />}
      {panel === 'account' && (
        <Modal title={profile?.username || tr('Аккаунт', 'Account')} close={() => set('')}>
          <div className="stack">
            <p>{profile?.email}</p>
            <Link to="/profile" onClick={() => set('')}>
              {tr('Профиль', 'Profile')}{' '}
            </Link>
            <Link to="/security" onClick={() => set('')}>
              {tr('Безопасность и вход', 'Sign-in & security')}{' '}
            </Link>
            <button className="menu-item-danger danger" onClick={() => void logout().catch(() => undefined)}>
              <LogOut />
              {tr('Выйти', 'Sign out')}{' '}
            </button>
          </div>
        </Modal>
      )}
      {panel === 'search' && (
        <Modal title={tr('Поиск и команды', 'Search and commands')} close={() => set('')}>
          <div
            className="stack"
            onKeyDown={(e) => {
              if (e.target instanceof HTMLInputElement) {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault()
                  focus(Math.max(0, Math.min(results.length - 1, idx + (e.key === 'ArrowDown' ? 1 : -1))))
                }
                if (e.key === 'Enter' && results[idx]) {
                  set('')
                  go(results[idx].to)
                }
              }
            }}
          >
            <Filter
              label={tr('Проект, сервер, хост или раздел', 'Project, server, host or section')}
              value={q}
              change={(s) => {
                search(s)
                focus(0)
              }}
            />
            <div className="choices">
              {results.map(({ to, label, icon: Icon }, i) => (
                <Link
                  key={to}
                  ref={(el) => {
                    if (el && i === idx) el.scrollIntoView({ block: 'nearest' })
                  }}
                  className={i === idx ? 'chosen' : ''}
                  to={to}
                  onClick={() => set('')}
                >
                  <Icon />
                  {label}
                </Link>
              ))}
              {!results.length && <p>{tr('Совпадений нет', 'No matches')}</p>}
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
