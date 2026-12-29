import { lazy, Suspense, useState, useEffect } from 'react'
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { Link, useParams, useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowRight,
  Plus,
  Layers,
  Terminal,
  Folder,
  Power,
  RotateCw,
  Archive,
  Check,
  HardDrive,
  Wallet,
} from 'lucide-react'
import axios from 'axios'
import api from '../api/client'
import { tr as t, locale } from '../locale'
import { Title, Loading, Failure, Empty, Modal, useProfile, date, errorText } from '../ui'
import './Cloud.css'
const Console = lazy(() => import('../components/Console'))
const Files = lazy(() => import('../components/FileManager'))
type Size = { cpu: number; ram: number; disk: number; price: number; cost: number }
type Rental = {
  id: number
  name: string
  status: 'running' | 'stopped' | 'expired'
  image: string
  region: string
  expires: string
  size: string
}
type Account = {
  version: number
  balance: number
  plan: string
  until: string | null
  plans: Record<string, { limit: number; price: number; discount: number }>
  sizes: Record<string, Size>
  images: string[]
  regions: string[]
  servers: Rental[]
  focus?: number
  entries: {
    id: number
    action: string
    target: string
    delta: number
    balance: number
    created_at: string
  }[]
}
type Request = {
  action: string
  server?: number
  name?: string
  size?: string
  plan?: string
  image?: string
  region?: string
}
type Ask = (req: Request, cost: number, title: string) => void
const amount = (n: number) => n.toLocaleString(locale) + ' CR'
const cities: Record<string, string> = {
  msk: t('Москва', 'Moscow'),
  spb: t('Санкт-Петербург', 'Saint Petersburg'),
  ams: t('Амстердам', 'Amsterdam'),
}
const states = {
  running: t('Работает', 'Running'),
  stopped: t('Остановлен', 'Stopped'),
  expired: t('Срок истёк', 'Expired'),
}
const actions: Record<string, string> = {
  welcome: t('Стартовый баланс', 'Starter credits'),
  rent: t('Аренда', 'Rental'),
  credit: t('Пополнение', 'Top up'),
  plan: t('Подписка', 'Subscription'),
  renew: t('Продление', 'Renewal'),
  start: t('Запуск', 'Start'),
  stop: t('Остановка', 'Stop'),
  archive: t('Перенос в файлы', 'Moved to files'),
}
const errors: Record<string, string> = {
  stale: t(
    'Баланс или заказ изменился. Проверьте сумму и повторите.',
    'The order or balance changed. Review the price and try again.',
  ),
  duplicate: t('Выберите другое имя сервера.', 'Choose a different server name.'),
  limit: t('Достигнут лимит тарифа.', 'Plan limit reached.'),
  full: t('Сначала освободите место в разделе «Файлы».', 'Free up a workspace in Files first.'),
  cap: t('Максимальный баланс — 10 000 CR.', 'Maximum balance is 10,000 CR.'),
  funds: t('Недостаточно кредитов.', 'Not enough credits.'),
  active_plan: t('Дождитесь окончания действующего тарифа.', 'Wait for the current plan to expire.'),
  state: t('Статус сервера изменился.', 'Server status changed.'),
}
const spec = (s: Size) => s.cpu + ' vCPU · ' + s.ram + ' GB RAM · ' + s.disk + ' GB SSD'
const interval = t('30 дней', '30 days')
function Indicator({ item }: { item: Rental }) {
  return (
    <span
      className={'state ' + (item.status === 'running' ? 'good' : item.status === 'expired' ? 'bad' : '')}
    >
      {states[item.status]}
    </span>
  )
}
function Setup({ d, ask }: { d: Account; ask: Ask }) {
  const [draft] = useState(() => new URLSearchParams(sessionStorage.getItem('cx-draft') || ''))
  const [size, pick] = useState(Object.keys(d.sizes).find((k) => k === draft.get('size')) || 'app'),
    [image, os] = useState(d.images.find((k) => k === draft.get('image')) || d.images[0]),
    [region, place] = useState(d.regions.find((k) => k === draft.get('region')) || d.regions[0]),
    [name, type] = useState(draft.get('name') || '')
  useEffect(() => {
    sessionStorage.setItem('cx-draft', new URLSearchParams({ size, image, region, name }).toString())
  }, [size, image, region, name])
  const plan = d.plans[d.plan],
    s = d.sizes[size],
    full = d.servers.length >= plan.limit
  return (
    <form
      className="build-grid"
      onSubmit={(e) => {
        e.preventDefault()
        ask({ action: 'rent', name, size, image, region }, s.cost, name)
      }}
    >
      <div className="stack">
        <label>
          {t('Имя сервера', 'Server name')}
          <input
            name="hostname"
            value={name}
            onChange={(e) => type(e.target.value.toLowerCase())}
            placeholder="web-01"
            autoComplete="off"
            maxLength={48}
            required
            pattern="[a-z0-9][a-z0-9\-]{0,46}[a-z0-9]"
          />
          <small>
            {t(
              '2–48 латинских букв и цифр. Можно ставить дефисы внутри имени.',
              'Use 2–48 letters or digits. Hyphens are allowed between characters.',
            )}
          </small>
        </label>
        <div className="grid">
          <label>
            {t('Регион', 'Region')}
            <select value={region} onChange={(e) => place(e.target.value)}>
              {d.regions.map((r) => (
                <option key={r} value={r}>
                  {cities[r]}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('Система', 'System')}
            <select value={image} onChange={(e) => os(e.target.value)}>
              {d.images.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
        </div>
        <h2>{t('Конфигурация', 'Configuration')}</h2>
        <div className="size-list">
          {Object.entries(d.sizes).map(([k, v]) => (
            <button
              type="button"
              className="size-choice"
              key={k}
              aria-pressed={k === size}
              onClick={() => pick(k)}
            >
              <i>{k === size && <Check />}</i>
              <span>
                <b>{k.toUpperCase()}</b>
                <small>{spec(v)}</small>
              </span>
              <strong>{amount(v.cost)}</strong>
            </button>
          ))}
        </div>
        <p>
          {t(
            'Выбор ресурсов и региона имитируется. Файлы сохраняются на этом компьютере. Консоль поддерживает pwd, ls и cat.',
            'Resource and region selection is simulated. Files are stored on this computer. The console supports pwd, ls and cat.',
          )}
        </p>
      </div>
      <aside className="bill box stack">
        <div className="row spread">
          <h2>{t('Заказ', 'Order')}</h2>
          <span className="caption">{interval}</span>
        </div>
        <div className="chipart" aria-hidden="true">
          {Array.from({ length: 4 }, (_, i) => (
            <i key={i} className={i < s.cpu ? 'on' : ''} />
          ))}
        </div>
        <b>{name || 'web-01'}</b>
        <p>
          {cities[region]} · {image}
          <br />
          {spec(s)}
        </p>
        <div className="row spread">
          <span>{t('Аренда', 'Rental')}</span>
          {amount(s.price)}
        </div>
        <div className="row spread">
          <span>
            {d.plan.toUpperCase()} · {plan.discount}%
          </span>
          −{amount(s.price - s.cost)}
        </div>
        <div className="total row spread">
          <span>{t('Итого', 'Total')}</span>
          <b>{amount(s.cost)}</b>
        </div>
        {full ? (
          <Link className="orange" to="/subscriptions">
            {t('Лимит тарифа исчерпан. Посмотреть тарифы', 'Plan limit reached. View plans')}
          </Link>
        ) : s.cost > d.balance ? (
          <Link className="btn" to="/deposit">
            {t('Пополнить баланс', 'Top up credits')}
          </Link>
        ) : (
          <button className="primary" type="submit">
            {t('Проверить заказ', 'Review order')}
            <ArrowRight />
          </button>
        )}
        <small>
          {t(
            'Без автопродления. Срок начинается сразу после подтверждения.',
            'No automatic renewal. The rental starts on confirmation.',
          )}
        </small>
      </aside>
    </form>
  )
}
function Plans({ d, ask }: { d: Account; ask: Ask }) {
  return (
    <div className="stack">
      <div className="plan-list">
        {Object.entries(d.plans).map(([key, v]) => (
          <div key={key} className={'box stack ' + (key === d.plan ? 'active-plan' : '')}>
            <div className="row spread">
              <h2>{key.toUpperCase()}</h2>
              {key === d.plan && <span className="state good">{t('Активен', 'Active')}</span>}
            </div>
            <div>
              <strong className="price">{amount(v.price)}</strong> / {interval}
            </div>
            <p>
              {t('Демо-серверы', 'Demo servers')} · {v.limit}
              <br />
              {t('Скидка на аренду', 'Rental discount')} · {v.discount}%
            </p>
            {key !== 'free' && (
              <button
                className={d.plan === key ? 'primary' : ''}
                disabled={d.plan !== 'free' && key !== d.plan}
                onClick={() => ask({ action: 'plan', plan: key }, v.price, key.toUpperCase())}
              >
                {d.plan === key ? t('Продлить', 'Renew') : t('Выбрать', 'Choose')} {key.toUpperCase()}
              </button>
            )}
          </div>
        ))}
      </div>
      <p>
        {d.until && (
          <>
            {t('Подписка действует до', 'Plan active until')} {date(d.until)}.{' '}
          </>
        )}
        {t(
          'Менять тариф можно после окончания текущего. Продление добавляет 30 дней. Аренда оплачивается отдельно. Подключение своего сервера по SSH в локальном режиме бесплатно.',
          'Switch plans when your current subscription expires. Renewing adds 30 days. Rentals are billed separately. Connecting your own host via SSH is free in local mode.',
        )}
      </p>
      <Link className="orange" to="/cloud/new">
        {t('Перейти к аренде', 'Configure a rental')} →
      </Link>
    </div>
  )
}
function Server({ s, d, ask }: { s: Rental; d: Account; ask: Ask }) {
  const [files, change] = useState(false)
  const on = s.status === 'running'
  return (
    <div className="stack">
      <div className="row spread wrap">
        <div>
          <Indicator item={s} />
          <p>
            {cities[s.region]} · {s.image} · {spec(d.sizes[s.size])}
          </p>
          <small>
            {t('Аренда до', 'Rented until')} {date(s.expires)}
          </small>
        </div>
        <div className="row wrap">
          {s.status !== 'expired' && (
            <button onClick={() => ask({ action: on ? 'stop' : 'start', server: s.id }, 0, s.name)}>
              <Power />
              {on ? t('Остановить', 'Stop') : t('Запустить', 'Start')}
            </button>
          )}
          <button onClick={() => ask({ action: 'renew', server: s.id }, d.sizes[s.size].cost, s.name)}>
            <RotateCw />
            {t('Продлить', 'Renew')}
          </button>
          <button onClick={() => ask({ action: 'archive', server: s.id }, 0, s.name)}>
            <Archive />
            {t('Завершить аренду', 'End rental')}
          </button>
        </div>
      </div>
      {on ? (
        <>
          <div className="tabs">
            <button aria-pressed={!files} onClick={() => change(false)}>
              <Terminal />
              {t('Консоль', 'Console')}
            </button>
            <button aria-pressed={files} onClick={() => change(true)}>
              <Folder />
              {t('Файлы', 'Files')}
            </button>
          </div>
          {!files && (
            <p>
              {t(
                'Демо-консоль · pwd показывает путь, ls — список файлов, cat имя_файла — содержимое.',
                'Demo console · pwd shows the path, ls lists files, cat filename displays text.',
              )}
            </p>
          )}
          <Suspense fallback={<Loading />}>
            {files ? (
              <Files serverId={s.id} serverType="allocated" />
            ) : (
              <Console serverId={s.id} serverType="allocated" />
            )}
          </Suspense>
        </>
      ) : (
        <Empty
          title={states[s.status]}
          hint={t(
            'Данные сохранены. Можно завершить аренду и перенести файлы в локальную папку.',
            'Your files are safe. End the rental to move them into a local workspace.',
          )}
        />
      )}
    </div>
  )
}
function Ledger({ d }: { d: Account }) {
  return (
    <div className="stack">
      <h2>{t('Последние операции · демо', 'Recent activity · demo')}</h2>
      <div className="ledger">
        {d.entries.map((r) => (
          <div key={r.id} className="row spread">
            <div>
              <strong>
                {actions[r.action]} {r.target}
              </strong>
              <small>{date(r.created_at)}</small>
            </div>
            <div>
              <span className={r.delta > 0 ? 'good' : ''}>
                {r.delta > 0 ? '+' : ''}
                {amount(r.delta)}
              </span>
              <small>
                {t('Остаток', 'Balance')} · {amount(r.balance)}
              </small>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
export default function Cloud({ mode = 'servers' }: { mode?: 'servers' | 'plans' | 'balance' | 'history' }) {
  const { id } = useParams(),
    cache = useQueryClient(),
    go = useNavigate()
  const p = useProfile()
  const {
    data: d,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['demo'],
    queryFn: async () => (await api.get<Account>('/demo/')).data,
    enabled: !!p.data?.local_mode,
    refetchInterval: 60000,
  })
  const [pending, confirm] = useState<{ req: Request; cost: number; title: string; version: number }>()
  const task = useMutation({
    mutationFn: async (order: NonNullable<typeof pending>) =>
      (await api.post<Account>('/demo/', { version: order.version, expected_cost: order.cost, ...order.req }))
        .data,
    onSuccess: (next, order) => {
      cache.setQueryData(['demo'], next)
      confirm(undefined)
      if (next.focus) {
        sessionStorage.removeItem('cx-draft')
        go('/cloud/' + next.focus, { replace: true })
      } else if (order.req.action === 'archive') {
        cache.invalidateQueries({ queryKey: ['allocatedServers'] })
        go('/spaces')
      }
    },
    onError: () => refetch(),
  })
  if (p.isError || isError)
    return (
      <Failure
        retry={() => {
          refetch()
          p.refetch()
        }}
      />
    )
  if (p.data && !p.data.local_mode) return <Empty title={t('Демо доступно локально', 'Demo is local only')} />
  if (!d) return <Loading />
  const ask: Ask = (req, cost, title) => {
    task.reset()
    confirm({ req, cost, title, version: d.version })
  }
  const s = d.servers.find((x) => x.id === Number(id))
  const title =
    mode === 'plans'
      ? t('Тарифы', 'Plans')
      : mode === 'balance'
        ? t('Тестовый баланс', 'Demo balance')
        : id === 'new'
          ? t('Аренда сервера', 'Rent a server')
          : s?.name || t('Арендованные серверы', 'Rented servers')
  const err = axios.isAxiosError(task.error) ? task.error.response?.data?.detail : ''
  const action = pending?.req.action
  return (
    <div className="stack cloud">
      {mode !== 'history' && (
        <>
          {id && (
            <Link className="row muted" to="/cloud">
              <ArrowLeft />
              {t('Все аренды', 'All rentals')}
            </Link>
          )}
          <Title title={title}>
            {!id && mode === 'servers' && (
              <Link className="btn primary" to="/cloud/new">
                <Plus />
                {t('Арендовать', 'Rent server')}
              </Link>
            )}
          </Title>
          <div className="credit-strip row wrap">
            <div>
              <b className="orange">{t('ДЕМО', 'DEMO')}</b>{' '}
              {t('Без реальных платежей и выдачи VPS', 'No real payments or VPS provisioning')}
            </div>
            <Link to="/subscriptions">
              <Layers />
              {d.plan.toUpperCase()} · {d.servers.length}/{d.plans[d.plan].limit}
            </Link>
            <Link to="/deposit">
              <Wallet />
              {amount(d.balance)}
              <Plus />
            </Link>
          </div>
        </>
      )}
      {mode === 'history' ? (
        <Ledger d={d} />
      ) : mode === 'plans' ? (
        <Plans d={d} ask={ask} />
      ) : mode === 'balance' ? (
        <>
          <div className="row spread wrap">
            <h2>{amount(d.balance)}</h2>
            <button
              className="primary"
              disabled={d.balance > 9000}
              onClick={() => ask({ action: 'credit' }, -1000, t('Тестовый баланс', 'Demo balance'))}
            >
              <Plus />1 000 CR
            </button>
          </div>
          <p>
            {t(
              'Лимит 10 000 CR. Кредиты используются только в демо. Вывод и обмен недоступны.',
              'Limit 10,000 CR. Credits are for the demo only and cannot be withdrawn or exchanged.',
            )}
          </p>
          {sessionStorage.getItem('cx-draft') && (
            <Link className="orange" to="/cloud/new">
              {t('Вернуться к настройке', 'Return to configuration')} →
            </Link>
          )}
          <Ledger d={d} />
        </>
      ) : id === 'new' ? (
        <Setup d={d} ask={ask} />
      ) : s ? (
        <Server key={s.id} d={d} s={s} ask={ask} />
      ) : id ? (
        <Failure text={t('Сервер не найден', 'Server not found')} />
      ) : !d.servers.length ? (
        <Empty
          title={t('Пока нет аренды', 'No rentals yet')}
          hint={t(
            'Выберите сервер на 30 дней. Подписка для первой аренды не нужна.',
            'Choose a server for 30 days. No subscription required for your first rental.',
          )}
        >
          <Link className="btn" to="/cloud/new">
            {t('Выбрать конфигурацию', 'Choose configuration')}
          </Link>
        </Empty>
      ) : (
        <div className="ledger">
          {d.servers.map((item) => (
            <Link className="rental-row row wrap" key={item.id} to={'/cloud/' + item.id}>
              <HardDrive />
              <div>
                <strong>{item.name}</strong>
                <small>
                  {item.image} · {cities[item.region]} · {spec(d.sizes[item.size])}
                </small>
              </div>
              <Indicator item={item} />
              <small>{date(item.expires)}</small>
              <ArrowRight />
            </Link>
          ))}
        </div>
      )}
      {task.isSuccess && !pending && (
        <p className="good" role="status">
          {t('Готово', 'Done')} · {actions[task.variables.req.action]}
        </p>
      )}
      {pending && action && (
        <Modal
          title={actions[action] + ' · ' + pending.title}
          close={() => {
            if (!task.isPending) confirm(undefined)
          }}
        >
          {pending.req.size && (
            <p>
              {pending.req.image} · {cities[pending.req.region!]}
              <br />
              {spec(d.sizes[pending.req.size])}
            </p>
          )}
          {action === 'archive' ? (
            <p>
              {t(
                'Файлы останутся в разделе «Файлы». Аренда прекратится сразу, без возврата кредитов.',
                'Files will move to Files. The rental ends immediately with no credit refund.',
              )}
            </p>
          ) : action === 'stop' ? (
            <p>
              {t(
                'Остановка закроет консоль и файлы. Срок аренды продолжит идти.',
                'Stopping disables the console and files. The rental period continues.',
              )}
            </p>
          ) : (
            <p>{t('Демо · реальные деньги не используются.', 'Demo · no real money involved.')}</p>
          )}
          {!!pending.cost && (
            <div className="stack">
              <b>{pending.cost > 0 ? amount(pending.cost) + ' / ' + interval : '+1 000 CR'}</b>
              <p>
                {amount(d.balance)} → {amount(d.balance - pending.cost)}
              </p>
            </div>
          )}
          {task.isError && <Failure text={errors[err] || errorText(task.error)} />}
          <div className="actions">
            <button disabled={task.isPending} onClick={() => confirm(undefined)}>
              {t('Отмена', 'Cancel')}
            </button>
            {pending.cost > d.balance ? (
              <Link to="/deposit" className="btn primary">
                {t('Пополнить', 'Top up')}
              </Link>
            ) : (
              <button
                className="primary"
                disabled={task.isPending || pending.version !== d.version}
                onClick={() => task.mutate(pending)}
              >
                {task.isPending ? t('Обработка…', 'Processing…') : t('Подтвердить', 'Confirm')}
              </button>
            )}
          </div>
          {pending.version !== d.version && !task.isError && <p>{errors.stale}</p>}
        </Modal>
      )}
    </div>
  )
}
