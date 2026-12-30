import { useDemo } from '../api/demo'
import RentalList from '../components/RentalList'
import { tr, locale } from '../locale'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQueryClient, useQueries } from '@tanstack/react-query'
import {
  Server,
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
type Mode = 'servers' | 'metrics' | 'overview' | 'spaces' | 'activity'
const headings = {
  servers: tr('Мои серверы', 'My servers'),
  metrics: tr('Мониторинг', 'Monitoring'),
  overview: tr('Обзор', 'Overview'),
  spaces: tr('Файловые пространства', 'File workspaces'),
  activity: tr('Журнал действий', 'Activity log'),
}
type Log = { time: string; action: string; code: number; target: string }
function Journal() {
  const [q, filter] = useState(''),
    [events, update] = useState<Log[]>(() => JSON.parse(sessionStorage.getItem('cx-log') || '[]'))
  const rows = events.filter((x) => (x.action + x.target).toLowerCase().includes(q.toLowerCase()))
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
      <Filter label={tr('Поиск по действию', 'Search actions')} value={q} change={filter} />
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
        <Empty title={q ? tr('Совпадений нет', 'No matches') : tr('Пока нет событий', 'No events yet')} />
      )}
    </div>
  )
}
export default function Dashboard({ mode = 'servers' }: { mode?: Mode }) {
  const profile = useProfile(),
    remote = useServers(),
    local = useSpaces(!!profile.data?.local_mode),
    cache = useQueryClient(),
    go = useNavigate()
  const demo = useDemo(!!profile.data?.local_mode && (mode === 'overview' || mode === 'servers'), true)
  const [q, search] = useState(''),
    [kind, filter] = useState('all'),
    [order, sort] = useState(1),
    [cards, view] = useState(false),
    [page, jump] = useState(0),
    [chosen, set] = useState<Resource>(),
    [edit, editing] = useState<SSH>(),
    [statuses, record] = useState<Record<number, boolean>>({})
  const spaces = mode === 'spaces',
    metrics = mode === 'metrics',
    overview = mode === 'overview'
  const all: Resource[] = spaces ? local.data || [] : remote.data || []
  const found = all
    .filter(
      (s) =>
        (kind === 'all' || s.is_active === (kind === 'enabled')) &&
        (s.name + ' ' + s.host + ' ' + s.username).toLowerCase().includes(q.toLowerCase().trim()),
    )
    .sort((a, b) => order * a.name.localeCompare(b.name, 'ru', { numeric: true }))
  const last = Math.max(0, Math.ceil(found.length / 12) - 1),
    num = Math.min(page, last),
    rows = found.slice(num * 12, num * 12 + 12)
  const history = useQueries({
    queries: rows.map((r) => ({
      queryKey: ['sample', r.id],
      queryFn: async () => (await serversApi.getMetricsHistory(r.id, 0.5)).slice(-1)[0] || null,
      enabled: !spaces && mode !== 'activity' && r.is_active,
      staleTime: 30000,
      retry: false,
    })),
  })
  const op = useMutation({
    mutationFn: async ({ r, action }: { r: Resource; action: string }) => {
      if (action === 'test') {
        const result = await serversApi.testConnection(r.id)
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
                    'Последние замеры за 30 минут. Откройте сервер для сбора новых данных.',
                    'Latest readings from the last 30 minutes. Open a server to collect new samples.',
                  )
                : tr('Подключения по SSH · ', 'SSH connections · ') + all.length}
          </p>
        </div>
        {!metrics && (
          <button className="primary" onClick={create}>
            <Plus />
            {spaces ? tr('Создать папку', 'Create folder') : tr('Создать сервер', 'Create server')}
          </button>
        )}
      </header>
      {(overview || mode === 'servers') && profile.data?.local_mode && (
        <section className="rental-summary">
          <Link className="rental-link row spread" to="/cloud">
            <span>{tr('Арендованные серверы · демо', 'Rented servers · demo')}</span>
            <ChevronRight />
          </Link>
          {demo.isError ? (
            <Failure retry={demo.refetch} />
          ) : demo.data?.servers.length ? (
            <RentalList d={demo.data} />
          ) : null}
        </section>
      )}
      {overview && (
        <div className="counts">
          {[
            [tr('Подключения', 'Connections'), all.length],
            [tr('Доступ включён', 'Access enabled'), all.filter((r) => r.is_active).length],
            [tr('Доступ отключён', 'Access disabled'), all.filter((r) => !r.is_active).length],
            [tr('Папки', 'Folders'), local.data?.length || 0],
          ].map(([l, n]) => (
            <div key={l}>
              <p>{l}</p>
              <strong>{n}</strong>
            </div>
          ))}
        </div>
      )}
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
            <option value="enabled">{tr('Доступ включён', 'Access enabled')}</option>
            <option value="disabled">{tr('Отключены', 'Disabled')}</option>
          </select>
          <button className="icon" title={tr('По названию', 'Sort by name')} onClick={() => sort(-order)}>
            <ArrowUpDown />
          </button>
          <button className="icon" title={tr('Изменить вид', 'Switch view')} onClick={() => view(!cards)}>
            {cards ? <Rows3 /> : <LayoutGrid />}
          </button>
          <button
            className="icon"
            title={tr('Обновить список', 'Refresh list')}
            onClick={() => {
              ;(spaces ? local : remote).refetch()
              cache.invalidateQueries({ queryKey: ['sample'] })
            }}
          >
            <RefreshCw />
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
          {rows.map((r, i) => {
            const m = r.is_active ? history[i].data : null
            return (
              <div key={r.id} className={'resource server-card ' + (spaces ? 'allocated' : '')}>
                <Link to={open(r)} className="row object-name">
                  {spaces ? <FolderOpen /> : <Server />}
                  <b>{r.name}</b>
                </Link>
                <span className="mono">{spaces ? date(r.created_at) : r.host + ':' + r.port}</span>
                <span
                  className={
                    'state ' + (!r.is_active ? '' : !spaces && statuses[r.id] === false ? 'bad' : 'good')
                  }
                >
                  {!r.is_active
                    ? tr('Отключён', 'Disabled')
                    : spaces
                      ? tr('Включён', 'Enabled')
                      : statuses[r.id] === true
                        ? tr('Доступен', 'Online')
                        : statuses[r.id] === false
                          ? tr('Нет связи', 'Unreachable')
                          : tr('Разрешён', 'Allowed')}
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
                      {history[i].isFetching
                        ? '…'
                        : history[i].isError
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
