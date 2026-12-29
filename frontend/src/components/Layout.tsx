import { useEffect, useState } from 'react'
import { Outlet, Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard,
  Server,
  FolderOpen,
  Activity,
  History,
  PanelLeft,
  UserRound,
  ShieldCheck,
  CreditCard,
  Users,
  ChevronRight,
  Menu,
  Search,
  LogOut,
  BookOpen,
} from 'lucide-react'
import { Brand, Theme, Modal, Filter, useServers, useSpaces, useProfile } from '../ui'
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
  const nav = [
    { to: '/overview', label: 'Обзор', icon: LayoutDashboard },
    { to: '/servers', label: 'Мои серверы', icon: Server },
    ...(profile?.local_mode ? [{ to: '/spaces', label: 'Файлы', icon: FolderOpen }] : []),
    { to: '/monitoring', label: 'Мониторинг', icon: Activity },
    { to: '/activity', label: 'Журнал действий', icon: History },
    { to: '/profile', label: 'Профиль', icon: UserRound },
    { to: '/security', label: 'Безопасность', icon: ShieldCheck },
    { to: '/transactions', label: 'Транзакции', icon: CreditCard },
    ...(profile?.is_staff ? [{ to: '/admin', label: 'Администрирование', icon: Users }] : []),
  ]
  const current = nav.find((x) => pathname.startsWith(x.to)),
    sub = pathname.split('/')[2],
    name =
      sub === 'create'
        ? 'Создание'
        : (pathname.startsWith('/spaces') ? spaces : servers).find((x) => x.id === Number(sub))?.name
  useEffect(() => {
    set('')
    window.scrollTo(0, 0)
  }, [pathname])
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
    ...servers.map((s) => ({ to: '/servers/' + s.id, label: s.name + ' · ' + s.host, icon: Server })),
    ...spaces.map((s) => ({ to: '/spaces/' + s.id, label: s.name, icon: FolderOpen })),
    { to: '/servers/create', label: 'Создать подключение', icon: Server },
    ...nav,
  ].filter((x) => x.label.toLowerCase().includes(q.toLowerCase().trim()))
  const links = (
    <nav>
      {nav.map(({ to, label, icon: Icon }) => (
        <div key={to}>
          {to === '/profile' && <hr />}
          <NavLink title={label} to={to} onClick={() => set('')}>
            <Icon />
            <span>{label}</span>
            {to === '/servers' && <small>{servers.length}</small>}
          </NavLink>
        </div>
      ))}
    </nav>
  )
  const account = (
    <button className="profile-menu-toggle ghost" aria-label="Меню профиля" onClick={() => set('account')}>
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
          <button className="ghost" title="Справка" onClick={() => set('guide')}>
            <BookOpen />
            <span>Справка</span>
          </button>
          {account}
        </div>
      </aside>
      <div className="workspace">
        <header className="top">
          <button
            className="icon ghost desktop"
            title={compact ? 'Развернуть меню' : 'Свернуть меню'}
            onClick={() => {
              localStorage.setItem('cx-side', compact ? '0' : '1')
              shrink(!compact)
            }}
          >
            <PanelLeft />
          </button>
          <button className="icon ghost mobile" aria-label="Открыть меню" onClick={() => set('nav')}>
            <Menu />
          </button>
          <Link className="crumb" to={current?.to || pathname}>
            {current?.label || (pathname === '/deposit' ? 'Баланс' : 'Подписки')}
          </Link>
          {name && (
            <>
              <ChevronRight />
              <b className="crumb">{name}</b>
            </>
          )}
          <button className="quick" onClick={palette} aria-label="Поиск и команды">
            <Search />
            <span>Найти…</span>
            <kbd>Ctrl K</kbd>
          </button>
          <Theme />
          <div className="mobile">{account}</div>
        </header>
        <main className="page">
          <Outlet />
        </main>
      </div>
      {panel === 'nav' && (
        <Modal drawer title="CommandX" close={() => set('')}>
          {links}
          <button onClick={() => set('guide')}>
            <BookOpen />
            Справка
          </button>
        </Modal>
      )}
      {panel === 'guide' && <Guide close={() => set('')} />}
      {panel === 'account' && (
        <Modal title={profile?.username || 'Аккаунт'} close={() => set('')}>
          <div className="stack">
            <p>{profile?.email}</p>
            <Link to="/profile" onClick={() => set('')}>
              Профиль
            </Link>
            <Link to="/security" onClick={() => set('')}>
              Безопасность и вход
            </Link>
            <button className="menu-item-danger danger" onClick={() => void logout().catch(() => undefined)}>
              <LogOut />
              Выйти
            </button>
          </div>
        </Modal>
      )}
      {panel === 'search' && (
        <Modal title="Поиск и команды" close={() => set('')}>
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
              label="Сервер, хост или раздел"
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
              {!results.length && <p>Совпадений нет</p>}
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
