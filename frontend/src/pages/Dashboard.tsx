import { useWorkspace } from '../api/workspace'
import { StarHost } from './Overview'
import { tr, locale } from '../locale'
import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  FolderOpen,
  Plus,
  ChevronRight,
  Trash2,
  Pencil,
  Power,
  ArrowUpDown,
  Rows3,
  LayoutGrid,
  RefreshCw,
  Ellipsis,
  Activity,
  Plug,
} from 'lucide-react'
import {
  useProfile,
  useServers,
  useSpaces,
  Title,
  Filter,
  date,
  Loading,
  Failure,
  Empty,
  Modal,
  errorText,
  Meter,
} from '../ui'
import { serversApi, type Server as SSH } from '../api/servers'
import { paymentApi, type AllocatedServer } from '../api/payment'
import ServerForm from '../components/ServerForm'
type Resource = SSH | AllocatedServer
type Mode = 'servers' | 'metrics' | 'spaces' | 'activity'
const headings = {
  servers: tr('Мои серверы', 'My servers'),
  metrics: tr('Мониторинг', 'Monitoring'),
  spaces: tr('Файловые пространства', 'File workspaces'),
  activity: tr('Журнал действий', 'Activity log'),
}
type Log = { time: string; action: string; code: number; target: string }
function Journal() {
  const [q, filter] = useState(''),
    [events, update] = useState<Log[]>(() => JSON.parse(sessionStorage.getItem('cx-log') || '[]'))
  const [errorsOnly, showErrors] = useState(false)
  const rows = events.filter(
    (x) =>
      (!errorsOnly || !x.code || x.code >= 400) &&
      (x.action + ' ' + x.target + ' ' + x.code).toLowerCase().includes(q.trim().toLowerCase()),
  )
  return (
    <div className="stack">
      <Title
        title={tr('Журнал действий', 'Activity log')}
        hint={tr(
          'Последние 100 операций в этой вкладке. Журнал очищается при выходе.',
          'Last 100 actions in this tab. Signing out clears the log.',
        )}
      >
        <button
          onClick={() => {
            sessionStorage.removeItem('cx-log')
            update([])
          }}
          disabled={!events.length}
        >
          {tr('Очистить', 'Clear')}{' '}
        </button>
      </Title>
      <div className="row wrap tools">
        <Filter
          label={tr('Действие, объект или код', 'Action, resource or code')}
          value={q}
          change={filter}
        />
        <button aria-pressed={errorsOnly} onClick={() => showErrors(!errorsOnly)}>
          {tr('Только ошибки', 'Errors only')}
        </button>
        <small>
          {tr('Найдено', 'Matches')} · {rows.length}
        </small>
      </div>
      {rows.length ? (
        <div className="table scroll">
          <table>
            <thead>
              <tr>
                <th>{tr('Время', 'Time')}</th>
                <th>{tr('Действие', 'Action')}</th>
                <th>{tr('Объект', 'Resource')}</th>
                <th>HTTP</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((event, i) => (
                <tr key={i}>
                  <td className="mono">{date(event.time)}</td>
                  <td>{event.action}</td>
                  <td>{event.target}</td>
                  <td className={event.code > 0 && event.code < 400 ? 'good' : 'bad'}>
                    {event.code || tr('Сеть', 'Network')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty
          title={
            q || errorsOnly ? tr('Совпадений нет', 'No matches') : tr('Пока нет событий', 'No events yet')
          }
        />
      )}
    </div>
  )
}
export default function Dashboard({ mode = 'servers' }: { mode?: Mode }) {
  const initialFilter = new URLSearchParams(useLocation().search).get('filter')
  const profile = useProfile(),
    remote = useServers(),
    local = useSpaces(!!profile.data?.local_mode),
    cache = useQueryClient(),
    go = useNavigate()
  const [q, search] = useState(''),
    [kind, filter] = useState(
      mode !== 'spaces' && ['failed', 'unchecked', 'favorite'].includes(initialFilter || '')
        ? initialFilter!
        : 'all',
    ),
    [order, sort] = useState(1),
    [cards, view] = useState(() => localStorage.getItem('cx-view-' + mode) === 'cards'),
    [page, jump] = useState(0),
    [chosen, set] = useState<Resource>(),
    [edit, editing] = useState<SSH>(),
    [statuses, record] = useState<Record<number, boolean>>({})
  const spaces = mode === 'spaces',
    metrics = mode === 'metrics'
  const all: Resource[] = spaces ? local.data || [] : remote.data || []
  function matchesStatus(host: Resource) {
    switch (kind) {
      case 'enabled':
        return host.is_active
      case 'disabled':
        return !host.is_active
      case 'favorite':
        return (host as SSH).favorite
      case 'failed':
        return (
          host.is_active &&
          !!(host as SSH).check_code &&
          (host as SSH).check_code !== 'ok' &&
          !snapshot.data?.locked.includes(host.id)
        )
      case 'unchecked':
        return host.is_active && !(host as SSH).check_code && !snapshot.data?.locked.includes(host.id)
      default:
        return true
    }
  }
  const snapshot = useWorkspace()
  const found = all
    .filter(
      (s) =>
        matchesStatus(s) &&
        [s.name, s.host, s.username, (s as SSH).project]
          .join(' ')
          .toLowerCase()
          .includes(q.toLowerCase().trim()),
    )
    .sort(
      (a, b) =>
        Number(!!(b as SSH).favorite) - Number(!!(a as SSH).favorite) ||
        order * a.name.localeCompare(b.name, 'ru', { numeric: true }),
    )
  const last = Math.max(0, Math.ceil(found.length / 12) - 1),
    num = Math.min(page, last),
    rows = found.slice(num * 12, num * 12 + 12)
  const op = useMutation({
    mutationFn: async ({ r, action }: { r: Resource; action: string }) => {
      if (action === 'test') {
        const result = await serversApi.testConnection(r.id)
        cache.invalidateQueries({ queryKey: ['workspace'] })
        cache.invalidateQueries({ queryKey: ['servers'] })
        cache.invalidateQueries({ queryKey: ['server', String(r.id)] })
        record((prev) => ({ ...prev, [r.id]: result.success }))
        return result.message
      }
      if (action === 'toggle') {
        if (spaces) await paymentApi.toggleAllocatedServerStatus(r.id)
        else await serversApi.toggleStatus(r.id)
      }
      if (action === 'remove') {
        if (spaces) await paymentApi.deleteAllocatedServer(r.id)
        else await serversApi.delete(r.id)
      }
      cache.invalidateQueries({ queryKey: [spaces ? 'allocatedServers' : 'servers'] })
      cache.invalidateQueries({ queryKey: ['server', String(r.id)] })
      set(undefined)
      return action === 'toggle' ? tr('Статус изменён', 'Status changed') : tr('Удалено', 'Deleted')
    },
  })
  if (mode === 'activity') return <Journal />
  if (profile.isLoading || remote.isLoading || (spaces && local.isLoading)) return <Loading />
  if (remote.isError || (spaces && local.isError))
    return (
      <Failure
        retry={() => {
          remote.refetch()
          if (spaces) local.refetch()
        }}
      />
    )
  const create = () => go('/servers/create' + (spaces ? '?type=space' : ''))
  const open = (r: Resource) =>
    (spaces ? '/spaces/' : '/servers/') + r.id + (metrics ? '?tab=monitoring' : '')
  return (
    <>
      <header className="dashboard-header row spread wrap page-title">
        <div>
          <h1>{headings[mode]}</h1>
          <p>
            {spaces
              ? tr('Папки на компьютере с CommandX', 'Folders on the computer running CommandX')
              : metrics
                ? tr(
                    'Последние замеры за 30 минут. Включите фоновый сбор в мониторинге сервера.',
                    'Latest readings from the last 30 minutes. Enable background collection in the server’s Monitoring tab.',
                  )
                : tr('Подключения по SSH · ', 'SSH connections · ') + all.length}
          </p>
        </div>
        {!metrics && (
          <button className="primary" onClick={create}>
            <Plus />
            {spaces ? tr('Создать папку', 'Create folder') : tr('Добавить сервер', 'Add server')}
          </button>
        )}
      </header>
      {all.length > 0 && (
        <div className="row wrap tools">
          <Filter
            label={
              spaces
                ? tr('Поиск по названию', 'Search by name')
                : tr('Название, хост или пользователь', 'Name, host or user')
            }
            value={q}
            change={(v) => {
              search(v)
              jump(0)
            }}
          />
          <select
            value={kind}
            aria-label={tr('Доступ', 'Access')}
            onChange={(e) => {
              filter(e.target.value)
              jump(0)
            }}
          >
            <option value="all">{tr('Все статусы', 'All statuses')}</option>
            {!spaces && (
              <>
                <option value="failed">{tr('Ошибки SSH', 'SSH errors')}</option>
                <option value="unchecked">{tr('Без проверки', 'Unchecked')}</option>
                <option value="favorite">{tr('Избранное', 'Favorites')}</option>
              </>
            )}
            <option value="enabled">{tr('Доступ включён', 'Access enabled')}</option>
            <option value="disabled">{tr('Отключены', 'Disabled')}</option>
          </select>
          <button
            className="icon"
            title={
              order === 1
                ? tr('Сортировать от Я до А', 'Sort Z to A')
                : tr('Сортировать от А до Я', 'Sort A to Z')
            }
            onClick={() => sort(-order)}
          >
            <ArrowUpDown />
          </button>
          <button
            className="icon"
            title={tr('Изменить вид', 'Switch view')}
            aria-pressed={cards}
            onClick={() => {
              localStorage.setItem('cx-view-' + mode, cards ? 'list' : 'cards')
              view(!cards)
            }}
          >
            {cards ? <Rows3 /> : <LayoutGrid />}
          </button>
          <button
            className="icon"
            title={tr('Обновить список', 'Refresh list')}
            onClick={() => {
              ;(spaces ? local : remote).refetch()
              cache.invalidateQueries({ queryKey: ['workspace'] })
            }}
          >
            <RefreshCw className={remote.isFetching || snapshot.isFetching ? 'is-refreshing' : ''} />
          </button>
        </div>
      )}
      {op.isSuccess && !chosen && <p role="status">{op.data}</p>}
      {rows.length ? (
        <div className={'resources ' + (cards ? 'cards' : '')}>
          <div className={'resource labels ' + (spaces ? 'allocated' : '')}>
            <span>{tr('Название', 'Name')}</span>
            <span>{spaces ? tr('Создано', 'Created') : tr('Хост', 'Host')}</span>
            <span>{tr('Доступ', 'Access')}</span>
            {!spaces && (
              <>
                <span>CPU</span>
                <span>RAM</span>
                <span>{tr('Диск', 'Disk')}</span>
                <span>{tr('Замер', 'Sample')}</span>
              </>
            )}
          </div>
          {rows.map((r) => {
            const m = r.is_active ? snapshot.data?.samples[r.id] : null
            const ssh = r as SSH
            const locked = !spaces && snapshot.data?.locked.includes(r.id)
            const online = statuses[r.id] ?? (ssh.check_code ? ssh.check_code === 'ok' : undefined)
            return (
              <div key={r.id} className={'resource server-card ' + (spaces ? 'allocated' : '')}>
                <div className="row object-name">
                  {spaces ? <FolderOpen /> : <StarHost host={ssh} />}
                  <Link to={open(r)}>
                    <b>{r.name}</b>
                    {!spaces && ssh.project && <small>{ssh.project}</small>}
                  </Link>
                </div>
                <span className="mono">{spaces ? date(r.created_at) : r.host + ':' + r.port}</span>
                <span
                  className={
                    'state ' +
                    (locked || !r.is_active || (!spaces && online === undefined)
                      ? ''
                      : !spaces && online === false
                        ? 'bad'
                        : 'good')
                  }
                >
                  {locked
                    ? tr('Лимит', 'Plan limit')
                    : !r.is_active
                      ? tr('Отключён', 'Disabled')
                      : spaces
                        ? tr('Включён', 'Enabled')
                        : online === true
                          ? tr('Проверен', 'Verified')
                          : online === false
                            ? tr('Ошибка SSH', 'SSH error')
                            : tr('Не проверен', 'Unchecked')}
                </span>
                {!spaces && (
                  <>
                    {[m?.cpu_percent, m?.memory_percent, m?.disk_percent].map((n, j) => (
                      <div className="measurement" key={j}>
                        <small>{['CPU', 'RAM', tr('Диск', 'Disk')][j]}</small>
                        <Meter n={n} />
                      </div>
                    ))}
                    <small title={date(m?.timestamp)}>
                      {snapshot.isFetching
                        ? '…'
                        : snapshot.isError
                          ? tr('Ошибка', 'Error')
                          : m
                            ? new Date(m.timestamp).toLocaleTimeString(locale)
                            : '—'}
                    </small>
                  </>
                )}
                <div className="row controls">
                  <button
                    className="ghost icon"
                    aria-label={tr('Действия · ', 'Actions · ') + r.name}
                    onClick={() => {
                      op.reset()
                      set(r)
                    }}
                  >
                    <Ellipsis />
                  </button>
                  <button
                    className="btn-secondary ghost icon"
                    aria-label={tr('Открыть', 'Open')}
                    title={tr('Открыть', 'Open')}
                    onClick={() => go(open(r))}
                  >
                    <ChevronRight />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <Empty
          title={
            all.length
              ? tr('Совпадений нет', 'No matches')
              : spaces
                ? tr('Нет файловых пространств', 'No file workspaces')
                : tr('Пока нет SSH-подключений', 'No SSH connections yet')
          }
          hint={
            all.length
              ? tr('Измените запрос или фильтр.', 'Try a different query or filter.')
              : spaces
                ? tr(
                    'Создайте локальную папку для документов и кода.',
                    'Create a local folder for documents and code.',
                  )
                : tr(
                    'Добавьте адрес сервера и данные входа для работы по SSH.',
                    'Enter a host address and credentials to connect via SSH.',
                  )
          }
        >
          {!!all.length && (
            <button
              onClick={() => {
                search('')
                filter('all')
                jump(0)
              }}
            >
              {tr('Сбросить фильтры', 'Reset filters')}
            </button>
          )}
          {!all.length && (
            <button onClick={create}>
              {spaces ? tr('Создать папку', 'Create folder') : tr('Добавить подключение', 'Add connection')}
            </button>
          )}
        </Empty>
      )}
      {last > 0 && (
        <div className="actions">
          <button disabled={!num} onClick={() => jump(num - 1)}>
            {tr('Назад', 'Back')}{' '}
          </button>
          {num + 1} / {last + 1}
          <button disabled={num === last} onClick={() => jump(num + 1)}>
            {tr('Далее', 'Next')}{' '}
          </button>
        </div>
      )}
      {mode === 'servers' && !!local.data?.length && (
        <div className="stack spaces-below">
          <Link to="/spaces">
            <h2>{tr('Файловые пространства', 'File workspaces')}</h2>
          </Link>
          {local.data.map((s) => (
            <div key={s.id} className="server-card allocated row spread">
              <span className="row">
                <FolderOpen />
                {s.name}
              </span>
              <button className="btn-secondary" onClick={() => go('/spaces/' + s.id)}>
                {tr('Открыть', 'Open')}{' '}
              </button>
            </div>
          ))}
        </div>
      )}
      {chosen && (
        <Modal title={chosen.name} close={() => set(undefined)}>
          <div className="stack">
            {!spaces && (
              <>
                <button
                  disabled={op.isPending || !chosen.is_active}
                  onClick={() => op.mutate({ r: chosen, action: 'test' })}
                >
                  <Plug />
                  {tr('Проверить подключение', 'Test connection')}{' '}
                </button>
                <button onClick={() => go('/servers/' + chosen.id + '?tab=monitoring')}>
                  <Activity />
                  {tr('Мониторинг', 'Monitoring')}{' '}
                </button>
                <button
                  onClick={() => {
                    editing(chosen as SSH)
                    set(undefined)
                  }}
                >
                  <Pencil />
                  {tr('Редактировать', 'Edit')}{' '}
                </button>
              </>
            )}
            <button disabled={op.isPending} onClick={() => op.mutate({ r: chosen, action: 'toggle' })}>
              <Power />
              {chosen.is_active ? tr('Отключить', 'Disable') : tr('Включить', 'Enable')}{' '}
              {tr('доступ из панели', 'panel access')}{' '}
            </button>
            <button
              disabled={op.isPending}
              className="danger"
              onClick={() =>
                confirm(
                  spaces
                    ? tr(
                        'Удалить папку и всё её содержимое без восстановления?',
                        'Permanently delete the folder and everything in it?',
                      )
                    : tr('Удалить подключение и его историю?', 'Delete this connection and its history?'),
                ) && op.mutate({ r: chosen, action: 'remove' })
              }
            >
              <Trash2 />
              {tr('Удалить', 'Delete')}{' '}
            </button>
            {op.isSuccess && <p>{op.data}</p>}
            {op.isError && <Failure text={errorText(op.error)} />}
          </div>
        </Modal>
      )}
      {edit && (
        <ServerForm
          server={edit}
          onClose={() => editing(undefined)}
          onSuccess={() => {
            editing(undefined)
            record({})
          }}
        />
      )}
    </>
  )
}
