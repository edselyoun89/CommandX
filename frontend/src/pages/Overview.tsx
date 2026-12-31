import { Link } from 'react-router-dom'
import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Plus,
  Star,
  Cloud,
  ArrowUpRight,
  Layers,
  Terminal,
  Folder,
  ChartLine,
  ShieldCheck,
  Cable,
  ChevronRight,
  RotateCw,
  Server,
} from 'lucide-react'
import { useWorkspace } from '../api/workspace'
import { serversApi, type Server as Host } from '../api/servers'
import { tr as t } from '../locale'
import { useServers, useProfile, Loading, Failure, date, errorText } from '../ui'
import Notifications, { Inbox } from '../components/Notifications'

export function StarHost({ host }: { host: Host }) {
  const cache = useQueryClient()
  const star = useMutation({
    mutationFn: () => serversApi.update(host.id, { favorite: !host.favorite }),
    onSuccess: () =>
      Promise.all([
        cache.invalidateQueries({ queryKey: ['servers'] }),
        cache.invalidateQueries({ queryKey: ['server', String(host.id)] }),
      ]),
  })
  const title = t('Избранное', 'Favorite') + ' · ' + host.name
  return (
    <>
      <button
        className="icon ghost star-host"
        aria-label={title}
        aria-pressed={!!host.favorite}
        disabled={star.isPending}
        title={title}
        onClick={() => star.mutate()}
      >
        <Star />
      </button>
      {star.isError && <span role="alert">{errorText(star.error)}</span>}
    </>
  )
}

export default function Overview() {
  const { data: profile } = useProfile()
  const hosts = useServers()
  const workspace = useWorkspace()
  const [filter, set] = useState(false)
  const [project, select] = useState('')
  const all = hosts.data || []
  const projects = [...new Set(all.map((s) => s.project).filter(Boolean))].sort()
  const selected = all
    .filter((s) => (!filter || s.favorite) && (!project || s.project === project))
    .sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name))
  const enabled = all.filter((s) => s.is_active && !workspace.data?.locked.includes(s.id))
  const failed = enabled.filter((s) => s.check_code && s.check_code !== 'ok')
  const unchecked = enabled.filter((s) => !s.check_code)
  if (hosts.isLoading) return <Loading />
  if (!hosts.data) return <Failure retry={hosts.refetch} />
  return (
    <div className="ops">
      <div className="ops-title row spread wrap">
        <div>
          <p className="eyebrow">
            <i />
            {t('Рабочее пространство', 'Workspace')} / {profile?.username}
          </p>
          <h1>{t('Обзор серверов', 'Server overview')}</h1>
        </div>
        <Link className="btn primary" to="/servers/create">
          <Plus />
          {t('Добавить сервер', 'Add server')}
        </Link>
      </div>
      <div className="ops-totals">
        {[
          [t('Подключения', 'Connections'), all.length, Server],
          [t('Проекты', 'Projects'), projects.length, Layers],
          [t('Без проверки', 'Unchecked'), unchecked.length, Cable],
          [t('Ошибки SSH', 'SSH errors'), failed.length, ShieldCheck],
        ].map(([label, n, Icon], i) => {
          const Mark = Icon as typeof Server
          return (
            <div key={i} className={i === 3 && n ? 'attention' : ''}>
              <span>
                <Mark />
                {String(label)}
              </span>
              <strong>{String(n).padStart(2, '0')}</strong>
            </div>
          )
        })}
      </div>
      <div className="ops-columns">
        <section>
          <div className="ops-sub row wrap">
            <h2>{t('Мои серверы', 'My servers')}</h2>
            <button
              className="icon ghost"
              onClick={() => {
                hosts.refetch()
                workspace.refetch()
              }}
              title={t('Обновить', 'Refresh')}
            >
              <RotateCw />
            </button>
            <Link className="row" to="/servers">
              {t('Управление', 'Manage')}
              <ArrowUpRight />
            </Link>
          </div>
          {!all.length ? (
            <div className="first-run">
              <div className="wire">
                <Server />
                <span />
                <Terminal />
              </div>
              <h2>{t('Подключите первый сервер', 'Connect your first server')}</h2>
              <p>
                {t(
                  'Понадобятся адрес, имя пользователя и данные входа. Для проверки подлинности скопируйте открытый ключ хоста из консоли провайдера.',
                  'Have your address, username and login details ready. Copy the host public key from your provider console to verify the server.',
                )}
              </p>
              <div className="row wrap">
                <Link to="/servers/create" className="btn">
                  {t('Настроить SSH', 'Set up SSH')} <ChevronRight />
                </Link>
                {profile?.local_mode === false && (
                  <Link to="/cloud" className="text orange">
                    {t('Посмотреть аренду', 'View VPS rentals')}
                  </Link>
                )}
              </div>
            </div>
          ) : (
            <>
              <div className="project-picks row wrap">
                <button
                  aria-pressed={!filter && !project}
                  onClick={() => {
                    select('')
                    set(false)
                  }}
                >
                  {t('Все', 'All')} · {all.length}
                </button>
                <button aria-pressed={filter} onClick={() => set(!filter)}>
                  <Star />
                  {t('Избранное', 'Favorites')}
                </button>
                {projects.map((p) => (
                  <button
                    key={p}
                    aria-pressed={project === p}
                    onClick={() => select(project === p ? '' : p || '')}
                  >
                    {p}
                  </button>
                ))}
              </div>
              <div className="ops-list">
                {selected.map((h) => {
                  const path = '/servers/' + h.id
                  const locked = workspace.data?.locked.includes(h.id)
                  const checked = h.check_code
                  const bad = checked && checked !== 'ok'
                  return (
                    <article key={h.id}>
                      <StarHost host={h} />
                      <Link className="ops-identity" to={path}>
                        <b>{h.name}</b>
                        <small>
                          {h.project && h.project + ' / '}
                          {h.host}
                        </small>
                      </Link>
                      <Link className="last-check" to={locked ? '/subscriptions' : path + '?tab=diagnostics'}>
                        <span
                          className={
                            'state ' + (!h.is_active || locked ? '' : bad ? 'bad' : checked ? 'good' : '')
                          }
                        >
                          {locked
                            ? t('Лимит тарифа', 'Plan limit')
                            : !h.is_active
                              ? t('Отключён', 'Disabled')
                              : bad
                                ? t('Ошибка SSH', 'SSH error')
                                : checked
                                  ? t('Проверен', 'Verified')
                                  : t('Проверить SSH', 'Check SSH')}
                        </span>
                        {h.checked_at && <small>{date(h.checked_at)}</small>}
                      </Link>
                      <div className="row">
                        {(
                          [
                            [Terminal, 'console', t('Консоль', 'Console')],
                            [Folder, 'files', t('Файлы', 'Files')],
                            [ChartLine, 'monitoring', t('Мониторинг', 'Monitoring')],
                          ] as const
                        ).map(([Icon, tab, title]) => (
                          <Link
                            key={tab}
                            className="btn ghost icon"
                            title={title}
                            aria-label={title + ' · ' + h.name}
                            to={locked ? '/subscriptions' : path + '?tab=' + tab}
                          >
                            <Icon />
                          </Link>
                        ))}
                      </div>
                    </article>
                  )
                })}
                {!selected.length && (
                  <p className="first-run">
                    {t('Нет серверов с выбранными фильтрами.', 'No servers match these filters.')}
                  </p>
                )}
              </div>
              <small className="ops-note">
                {t('Показан результат последней ручной проверки SSH.', 'Showing the last manual SSH check.')}
              </small>
            </>
          )}
        </section>
        <aside className="ops-aside">
          <div className="ops-sub row spread">
            <Notifications full />
          </div>
          <Inbox compact />
          {profile?.local_mode === false && (
            <Link to="/cloud" className="cloud-short">
              <Cloud />
              <div>
                <strong>{t('Аренда VPS', 'VPS rentals')}</strong>
                <p>{t('Доступные конфигурации и продление', 'Configurations and renewals')}</p>
              </div>
              <ChevronRight />
            </Link>
          )}
          <Link to="/security" className="cloud-short">
            <ShieldCheck />
            <div>
              <strong>{t('Защита аккаунта', 'Account protection')}</strong>
              <p>{t('Пароль и двухфакторный вход', 'Password and two-factor login')}</p>
            </div>
            <ChevronRight />
          </Link>
        </aside>
      </div>
    </div>
  )
}
