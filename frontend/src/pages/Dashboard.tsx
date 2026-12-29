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
  servers: 'Мои серверы',
  metrics: 'Мониторинг',
  overview: 'Обзор',
  spaces: 'Файловые пространства',
  activity: 'Журнал действий',
}
type Log = { time: string; action: string; code: number; target: string }
function Journal() {
  const [q, filter] = useState(''),
    [events, update] = useState<Log[]>(() => JSON.parse(sessionStorage.getItem('cx-log') || '[]'))
  const rows = events.filter((x) => (x.action + x.target).toLowerCase().includes(q.toLowerCase()))
  return (
    <div className="stack">
      <Title
        title="Журнал действий"
        hint="Последние 100 операций в этой вкладке. Журнал очищается при выходе."
      >
        <button
          onClick={() => {
            sessionStorage.removeItem('cx-log')
            update([])
          }}
          disabled={!events.length}
        >
          Очистить
        </button>
      </Title>
      <Filter label="Поиск по действию" value={q} change={filter} />
      {rows.length ? (
        <div className="table scroll">
          <table>
            <thead>
              <tr>
                <th>Время</th>
                <th>Действие</th>
                <th>Объект</th>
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
                    {event.code || 'Сеть'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty title={q ? 'Совпадений нет' : 'Пока нет событий'} />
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
      return action === 'toggle' ? 'Статус изменён' : 'Удалено'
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
              ? 'Папки на компьютере с CommandX'
              : metrics
                ? 'Последние замеры за 30 минут. Откройте сервер для сбора новых данных.'
                : 'Подключения по SSH · ' + all.length}
          </p>
        </div>
        {!metrics && (
          <button className="primary" onClick={create}>
            <Plus />
            {spaces ? 'Создать папку' : 'Создать сервер'}
          </button>
        )}
      </header>
      {overview && (
        <div className="counts">
          {[
            ['Подключения', all.length],
            ['Доступ включён', all.filter((r) => r.is_active).length],
            ['Доступ отключён', all.filter((r) => !r.is_active).length],
            ['Папки', local.data?.length || 0],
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
            label={spaces ? 'Поиск по названию' : 'Название, хост или пользователь'}
            value={q}
            change={(v) => {
              search(v)
              jump(0)
            }}
          />
          <select
            value={kind}
            aria-label="Доступ"
            onChange={(e) => {
              filter(e.target.value)
              jump(0)
            }}
          >
            <option value="all">Все статусы</option>
            <option value="enabled">Доступ включён</option>
            <option value="disabled">Отключены</option>
          </select>
          <button className="icon" title="По названию" onClick={() => sort(-order)}>
            <ArrowUpDown />
          </button>
          <button className="icon" title="Изменить вид" onClick={() => view(!cards)}>
            {cards ? <Rows3 /> : <LayoutGrid />}
          </button>
          <button
            className="icon"
            title="Обновить список"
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
            <span>Название</span>
            <span>{spaces ? 'Создано' : 'Хост'}</span>
            <span>Доступ</span>
            {!spaces && (
              <>
                <span>CPU</span>
                <span>RAM</span>
                <span>Диск</span>
                <span>Замер</span>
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
                    ? 'Отключён'
                    : spaces
                      ? 'Включён'
                      : statuses[r.id] === true
                        ? 'Доступен'
                        : statuses[r.id] === false
                          ? 'Нет связи'
                          : 'Разрешён'}
                </span>
                {!spaces && (
                  <>
                    {[m?.cpu_percent, m?.memory_percent, m?.disk_percent].map((n, j) => (
                      <div className="measurement" key={j}>
                        <small>{['CPU', 'RAM', 'Диск'][j]}</small>
                        <Meter n={n} />
                      </div>
                    ))}
                    <small title={date(m?.timestamp)}>
                      {history[i].isFetching
                        ? '…'
                        : history[i].isError
                          ? 'Ошибка'
                          : m
                            ? new Date(m.timestamp).toLocaleTimeString('ru-RU')
                            : '—'}
                    </small>
                  </>
                )}
                <div className="row controls">
                  <button
                    className="ghost icon"
                    aria-label={'Действия · ' + r.name}
                    onClick={() => {
                      op.reset()
                      set(r)
                    }}
                  >
                    <Ellipsis />
                  </button>
                  <button
                    className="btn-secondary ghost icon"
                    aria-label="Открыть"
                    title="Открыть"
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
          title={all.length ? 'Совпадений нет' : spaces ? 'Нет файловых пространств' : 'Пока нет серверов'}
          hint={
            all.length
              ? 'Измените запрос или фильтр.'
              : spaces
                ? 'Создайте локальную папку для документов и кода.'
                : 'Добавьте адрес сервера и данные входа для работы по SSH.'
          }
        >
          {!all.length && (
            <button onClick={create}>{spaces ? 'Создать папку' : 'Добавить подключение'}</button>
          )}
        </Empty>
      )}
      {last > 0 && (
        <div className="actions">
          <button disabled={!num} onClick={() => jump(num - 1)}>
            Назад
          </button>
          {num + 1} / {last + 1}
          <button disabled={num === last} onClick={() => jump(num + 1)}>
            Далее
          </button>
        </div>
      )}
      {mode === 'servers' && !!local.data?.length && (
        <div className="stack spaces-below">
          <Link to="/spaces">
            <h2>Файловые пространства</h2>
          </Link>
          {local.data.map((s) => (
            <div key={s.id} className="server-card allocated row spread">
              <span className="row">
                <FolderOpen />
                {s.name}
              </span>
              <button className="btn-secondary" onClick={() => go('/spaces/' + s.id)}>
                Открыть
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
                  Проверить подключение
                </button>
                <button onClick={() => go('/servers/' + chosen.id + '?tab=monitoring')}>
                  <Activity />
                  Мониторинг
                </button>
                <button
                  onClick={() => {
                    editing(chosen as SSH)
                    set(undefined)
                  }}
                >
                  <Pencil />
                  Редактировать
                </button>
              </>
            )}
            <button disabled={op.isPending} onClick={() => op.mutate({ r: chosen, action: 'toggle' })}>
              <Power />
              {chosen.is_active ? 'Отключить' : 'Включить'} доступ из панели
            </button>
            <button
              disabled={op.isPending}
              className="danger"
              onClick={() =>
                confirm(
                  spaces
                    ? 'Удалить папку и всё её содержимое без восстановления?'
                    : 'Удалить подключение и его историю?',
                ) && op.mutate({ r: chosen, action: 'remove' })
              }
            >
              <Trash2 />
              Удалить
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
