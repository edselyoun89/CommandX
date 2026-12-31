import { Link } from 'react-router-dom'
import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Plus,
  Star,
  Cloud,
  ArrowUpRight,
  Activity,
  Terminal,
  Folder,
  ChartLine,
  ShieldCheck,
  Cable,
  ChevronRight,
  RotateCw,
  Server,
} from 'lucide-react'
import { useWorkspace, type Snapshot } from '../api/workspace'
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

function LoadSummary({ hosts, samples }: { hosts: Host[]; samples: Snapshot['samples'] }) {
  const series = [
    ['cpu_percent', 'CPU'],
    ['memory_percent', 'RAM'],
    ['disk_percent', t('Диск', 'Disk')],
  ] as const
  const measured = hosts.filter((h) => samples[h.id])
  return (
    <section className="load-panel">
      <div className="row spread">
        <h2>{t('Нагрузка', 'Load')}</h2>
        <Link to="/monitoring" aria-label={t('Все замеры', 'All readings')}>
          <ArrowUpRight />
        </Link>
      </div>
      {measured.length ? (
        <>
          <p>{t('Максимум из последних замеров', 'Highest recent readings')}</p>
          <div className="load-grid">
            {series.map(([key, label]) => {
              const highest = measured.reduce<{ host: Host; value: number } | undefined>((peak, host) => {
                const value = samples[host.id]?.[key]
                return value != null && (!peak || peak.value < value) ? { value, host } : peak
              }, undefined)
              return (
                <Link
                  key={key}
                  to={highest ? '/servers/' + highest.host.id + '?tab=monitoring' : '/monitoring'}
                  title={
                    highest ? highest.host.name + ' · ' + date(samples[highest.host.id].timestamp) : label
                  }
                >
                  <span>{label}</span>
                  <div className="dial">
                    <svg aria-hidden="true" viewBox="0 0 100 80">
                      <path pathLength="100" d="M14 71a42 42 0 1 1 72 0" />
                      <path
                        pathLength="100"
                        d="M14 71a42 42 0 1 1 72 0"
                        strokeDasharray={highest ? highest.value + ' 100' : '0 100'}
                      />
                    </svg>
                    <b>{highest ? Math.round(highest.value) + '%' : '—'}</b>
                  </div>
                  <small>{highest?.host.name || '—'}</small>
                </Link>
              )
            })}
          </div>
        </>
      ) : (
        <>
          <Activity className="load-empty" />
          <p>
            {t(
              'Пока нет свежих замеров. Включите сбор данных в мониторинге сервера.',
              'No recent readings. Enable data collection in server monitoring.',
            )}
          </p>
          <Link
            className="row"
            to={hosts.length ? '/servers/' + hosts[0].id + '?tab=monitoring' : '/servers/create'}
          >
            {hosts.length
              ? t('Настроить сбор', 'Configure monitoring')
              : t('Подключить сервер', 'Connect a server')}{' '}
            <ChevronRight />
          </Link>
        </>
      )}
    </section>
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
        {(
          [
            [t('Подключения', 'Connections'), all.length, Server, '/servers'],
            [
              t('Избранное', 'Favorites'),
              all.filter((h) => h.favorite).length,
              Star,
              '/servers?filter=favorite',
            ],
            [t('Без проверки', 'Unchecked'), unchecked.length, Cable, '/servers?filter=unchecked'],
            [t('Ошибки SSH', 'SSH errors'), failed.length, ShieldCheck, '/servers?filter=failed'],
          ] as const
        ).map(([label, n, Icon, to], i) => (
          <Link key={to} to={to} className={i === 3 && n ? 'attention' : ''}>
            <span>
              <Icon />
              {label}
            </span>
            <strong>{String(n).padStart(2, '0')}</strong>
            <ArrowUpRight />
          </Link>
        ))}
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
              <RotateCw className={hosts.isFetching || workspace.isFetching ? 'is-refreshing' : ''} />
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
                <Link to="/cloud" className="text orange">
                  {t('Посмотреть аренду', 'View VPS rentals')}
                </Link>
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
                    <article key={h.id} className={bad && h.is_active && !locked ? 'host-failed' : ''}>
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
          {workspace.data && all.length > 0 && (
            <LoadSummary hosts={enabled} samples={workspace.data.samples} />
          )}
          <div className="ops-sub row spread">
            <Notifications full />
          </div>
          <Inbox compact />
          <Link to="/cloud" className="cloud-short">
            <Cloud />
            <div>
              <strong>{t('Аренда VPS', 'VPS rentals')}</strong>
              <p>{t('Доступные конфигурации и продление', 'Configurations and renewals')}</p>
            </div>
            <ChevronRight />
          </Link>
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
