import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, ArrowRight, HardDrive } from 'lucide-react'
import api from '../api/client'
import { tr as t } from '../locale'
import { Title, Loading, Failure, Modal, date, errorText, useProfile } from '../ui'
import HostFingerprint from '../components/HostFingerprint'
import { LocalPayment, LocalReceipt } from './LocalPayment'
import { rub } from './money'
import './Cloud.css'

type Plan = 'free' | 'pro' | 'plus'
type Offer = { sku: string; name: string; amount: string; available: boolean }
type Source = 'gateway' | 'balance' | 'local'
type Order = {
  source: Source
  balance_after?: string
  created: string
  id: string
  amount: string
  name: string
  plan: string
  sku: string
  test: boolean
  state: 'completed' | 'pending' | 'paid' | 'review' | 'canceled'
  expires: string | null
  address: string | null
  machine: string
  redirect?: string
}
type Catalog = {
  balance: string
  wallet_hold: boolean
  plan: Plan
  days: number
  limits: Record<Plan, number>
  prices: Record<'pro' | 'plus', string>
  next_id: string
  approved: boolean
  local_expires?: string
  revision?: number
  mode: 'local' | 'off' | 'test' | 'live'
  connections: number
  offers: Offer[]
  rentals: Order[]
  pending: Order | null
  recent: Order[]
}
type Purchase = {
  revision?: number
  source: Source
  id: string
  plan: string
  expected_amount: string
  sku?: string
  public_key?: string
  renewal_of?: string
}
const state: Record<string, string> = {
  completed: t('Завершён', 'Completed'),
  queued: t('В очереди', 'Queued'),
  creating: t('Создание', 'Creating'),
  booting: t('Установка ОС', 'Installing OS'),
  ready: t('Выдан', 'Provisioned'),
  stopping: t('Останавливается', 'Stopping'),
  expired: t('Срок истёк', 'Expired'),
  review: t('Нужна проверка', 'Under review'),
  canceled: t('Отменён', 'Canceled'),
  paid: t('Оплачен', 'Paid'),
  pending: t('Ожидает оплаты', 'Awaiting payment'),
}
const depositName = t('Пополнение баланса', 'Balance top-up')
const label = (o: Order) => (o.plan === 'deposit' ? depositName : o.name || o.plan.toUpperCase())
const titles = {
  plans: t('Тарифы CommandX', 'CommandX plans'),
  subscription: t('Моя подписка', 'My subscription'),
  cloud: t('Аренда VPS', 'VPS rentals'),
  balance: t('Баланс и пополнение', 'Balance and top-up'),
  payments: t('Платежи', 'Payments'),
}
export default function Billing({ page = 'plans' }: { page?: keyof typeof titles }) {
  const [receipt, showReceipt] = useState<Order>()
  const [amount, setAmount] = useState('')
  const value = amount.trim().replace(',', '.')
  const valid = /^\d{1,8}(?:\.\d{1,2})?$/.test(value) && Number(value) >= 1
  const profile = useProfile().data
  const [query, setQuery] = useSearchParams()
  const cache = useQueryClient()
  const [selection, select] = useState<Purchase>()
  const [ssh, setSSH] = useState('')
  const [sku, setSku] = useState('')
  const [accepted, accept] = useState(false)
  const catalog = useQuery({
    queryKey: ['billing'],
    queryFn: async () => (await api.get<Catalog>('/billing/')).data,
    refetchInterval: ({ state }) =>
      state.data?.pending ||
      state.data?.rentals.some((r) => ['queued', 'creating', 'booting'].includes(r.machine))
        ? 10000
        : false,
  })
  const pay = useMutation({
    mutationFn: async (input: Purchase | string) =>
      (
        await api.post<Order>(
          typeof input === 'string'
            ? '/billing/orders/' + input + '/'
            : input.revision !== undefined
              ? '/billing/local/'
              : '/billing/orders/',
          typeof input === 'string' ? {} : input,
        )
      ).data,
    onSuccess: (result, input) => {
      select(undefined)
      if (result.state === 'completed') {
        showReceipt(result)
        if (page === 'payments') setQuery({ order: result.id })
      }
      if (result.plan === 'deposit') setAmount('')
      if (result.redirect?.startsWith('https://') && typeof input !== 'string')
        window.location.assign(result.redirect)
    },
    onSettled: () => {
      for (const key of ['billing', 'transactions', 'userProfile', 'servers', 'workspace'])
        cache.invalidateQueries({ queryKey: [key] })
    },
  })
  if (!catalog.data) return catalog.isLoading ? <Loading /> : <Failure retry={catalog.refetch} />
  if (!profile) return <Loading />
  const d = catalog.data
  const local = d.mode === 'local'
  const blocked = !!d.pending || pay.isPending
  const balance = d.balance ?? String(profile.balance)
  const canFund = valid && Math.round(Number(value) * 100) + Math.round(Number(balance) * 100) <= 9999999999
  const wallet =
    d.mode === 'live' && !d.wallet_hold && Number(d.balance) >= Number(selection?.expected_amount)
  const unavailable = profile.local_mode
    ? t(
        'Локальная версия. Для приёма платежей нужна размещённая панель с подключённой ЮKassa.',
        'Local installation. Checkout requires a hosted panel connected to YooKassa.',
      )
    : t('Приём платежей пока не подключён.', 'Payments are not connected yet.')
  const pending = d.pending
  const selectedOrder = query.get('order')
  const result =
    d.recent.find((o) => o.id === selectedOrder) || pending || d.recent.find((o) => o.id === pay.data?.id)
  const offer = d.offers.find((o) => o.sku === sku && o.available) || d.offers.find((o) => o.available)
  const plans = '/billing'
  const rentals = '/cloud'
  function ask(plan: string, amount: string, config?: Offer, renewal?: string) {
    accept(false)
    pay.reset()
    select({
      id: d.next_id,
      revision: d.revision,
      source: 'gateway',
      plan,
      expected_amount: amount,
      sku: config?.sku,
      renewal_of: renewal,
      public_key: plan === 'vps' ? ssh.trim() : undefined,
    })
  }
  return (
    <div className="stack cloud billing-page">
      <Title title={titles[page]}>
        {page === 'balance' ? (
          <Link className="btn" to="/transactions">
            {t('История операций', 'Transactions')} <ArrowRight />
          </Link>
        ) : (
          <Link className="btn" to="/deposit">
            {t('Баланс', 'Balance')} · {rub(balance)} <ArrowRight />
          </Link>
        )}
      </Title>
      {(page === 'subscription' || page === 'plans') && (
        <div className="credit-strip row wrap">
          <div>
            <b className="orange">
              {profile.local_mode && d.plan === 'free' ? t('Локально', 'Local') : d.plan.toUpperCase()}
            </b>
            {t('Свои серверы', 'Own servers')} · {d.connections}
            {profile.local_mode ? t(' · без ограничений', ' · unlimited') : ' / ' + d.limits[d.plan]}
            {d.plan !== 'free' && (
              <>
                {' '}
                · {t('до', 'until')} {date(d.local_expires || profile.subscription_expires_at)}
              </>
            )}
          </div>
          <Link to="/servers/create">
            {t('Добавить сервер', 'Add server')} <ArrowRight />
          </Link>
        </div>
      )}
      {page === 'subscription' && (
        <section className="box stack">
          <h2>
            {profile.local_mode && d.plan === 'free'
              ? t('Свои серверы без подписки', 'Connect your own servers without a plan')
              : d.plan.toUpperCase()}
          </h2>
          <p>
            {profile.local_mode
              ? t(
                  'В локальной установке терминал, файлы и мониторинг доступны без оплаты. Тарифы ниже действуют в облачной версии CommandX.',
                  'The local terminal, files and monitoring are free. The plans below apply to hosted CommandX.',
                )
              : t(
                  'Продление вручную. Стоимость VPS оплачивается отдельно.',
                  'Renew manually. VPS rentals are billed separately.',
                )}
          </p>
          <div className="row wrap">
            <Link className="btn" to={plans}>
              {t('Сравнить тарифы', 'Compare plans')}
            </Link>
            <Link className="btn" to={rentals}>
              {titles.cloud}
            </Link>
            <Link className="btn" to="/payments">
              {titles.payments}
            </Link>
          </div>
        </section>
      )}
      {d.mode === 'test' && (
        <p>
          {t('Тестовый магазин. Оплата не активирует услуги.', 'Test shop. Payments do not grant services.')}
        </p>
      )}
      {d.wallet_hold && (
        <p role="status">
          {t(
            'Оплата с баланса приостановлена до проверки возврата.',
            'Balance payments are on hold pending refund review.',
          )}
        </p>
      )}
      {pending && result?.id !== pending.id && (
        <Link className="btn" to={'/payments?order=' + pending.id}>
          {t('Открыть незавершённый заказ', 'View open order')}
        </Link>
      )}
      {result && (
        <div className="box stack" role="status">
          <div className="row spread wrap">
            <strong>
              {label(result)} · {rub(result.amount)}
            </strong>
            <span>
              {result.test ? 'TEST · ' : ''}
              {state[result.state]}
            </span>
          </div>
          <small>№ {result.id}</small>
          {result.state === 'pending' && (
            <div className="row wrap">
              <button disabled={pay.isPending || d.mode === 'off'} onClick={() => pay.mutate(result.id)}>
                {t('Проверить оплату', 'Check payment')}
              </button>
              {pay.data?.id === result.id && pay.data.redirect && (
                <a className="btn primary" href={pay.data.redirect}>
                  {t('Продолжить оплату', 'Resume payment')}
                </a>
              )}
            </div>
          )}
          {result.state === 'review' && (
            <p>
              {t(
                'Сохрани номер заказа и обратись в поддержку. Повторно платить не нужно.',
                'Contact support with this order number. Do not pay again.',
              )}
            </p>
          )}
        </div>
      )}
      {pay.isError && !selection && <Failure text={errorText(pay.error)} />}
      {page === 'balance' && (
        <div className="build-grid">
          <section className="stack">
            <h2>{t('Доступно на балансе', 'Available balance')}</h2>
            <strong className="bill-price">{rub(balance)}</strong>
            <p>
              {local
                ? t(
                    'Пополните баланс, чтобы оплатить подписку на этом устройстве.',
                    'Top up your balance to pay for a subscription on this device.',
                  )
                : t(
                    'С баланса можно оплатить подписку, аренду и продление VPS. Зачисляем деньги после подтверждения ЮKassa.',
                    'Use your balance for subscriptions, VPS rentals and renewals. Funds are credited after confirmation by YooKassa.',
                  )}
            </p>
            <div className="row wrap">
              <Link className="btn" to="/payments">
                {titles.payments}
              </Link>
              <Link className="btn" to={plans}>
                {t('Тарифы', 'Plans')}
              </Link>
            </div>
          </section>
          <form
            className="box stack"
            onSubmit={(e) => {
              e.preventDefault()
              if (canFund && !blocked) ask('deposit', Number(value).toFixed(2))
            }}
          >
            <h2>{depositName}</h2>
            <label>
              {t('Сумма, ₽', 'Amount, ₽')}
              <input
                name="amount"
                inputMode="decimal"
                autoComplete="off"
                maxLength={11}
                value={amount}
                aria-invalid={!!amount && !canFund}
                onChange={(e) => setAmount(e.target.value)}
              />
            </label>
            <div className="row wrap quick-amounts">
              {[200, 500, 1000].map((n) => (
                <button
                  type="button"
                  key={n}
                  aria-pressed={Number(value) === n}
                  onClick={() => setAmount(String(n))}
                >
                  {rub(String(n))}
                </button>
              ))}
            </div>
            {amount && !canFund && (
              <small role="alert">
                {valid
                  ? t('Превышен лимит баланса', 'Balance limit exceeded')
                  : t(
                      'Введите сумму от 1 ₽ с точностью до копеек.',
                      'Enter at least 1 ₽ with up to two decimal places.',
                    )}
              </small>
            )}
            <button type="submit" className="primary" disabled={!canFund || blocked}>
              {t('Пополнить баланс', 'Top up balance')}
            </button>
            {d.mode === 'off' && <small>{unavailable}</small>}
          </form>
        </div>
      )}
      {page === 'payments' && (
        <>
          <div className="row wrap">
            <Link className="btn" to="/deposit">
              {depositName}
            </Link>
            <Link className="btn" to={plans}>
              {titles.plans}
            </Link>
            <Link className="btn" to={rentals}>
              {titles.cloud}
            </Link>
          </div>
          <section className="box stack">
            <h2>{t('Последние заказы', 'Recent orders')}</h2>
            {d.recent.length === 0 ? (
              <p>
                {t(
                  'Платежей пока нет. Здесь появятся заказы и их статус.',
                  'No payments yet. Your orders and their status will appear here.',
                )}
              </p>
            ) : (
              <div className="ledger">
                {d.recent.map((o) => (
                  <Link className="row spread wrap payment-entry" key={o.id} to={'/payments?order=' + o.id}>
                    <div>
                      <strong>{label(o)}</strong>
                      <small>
                        {date(o.created)} ·{' '}
                        {o.source === 'balance'
                          ? t('С баланса', 'Balance')
                          : local
                            ? t('На устройстве', 'On device')
                            : 'ЮKassa'}
                      </small>
                    </div>
                    <div>
                      <strong>{rub(o.amount)}</strong>
                      <small>
                        {o.test && 'TEST · '}
                        {state[o.state]}
                      </small>
                    </div>
                  </Link>
                ))}
              </div>
            )}
            <Link to="/transactions">
              {t('История операций', 'Transaction history')} <ArrowRight />
            </Link>
          </section>
          {d.mode === 'off' && <small>{unavailable}</small>}
        </>
      )}
      {(page === 'subscription' || page === 'plans') && (
        <>
          {page === 'plans' && profile.local_mode && (
            <p>
              {t(
                'Тарифы облачной панели. В локальной версии количество своих серверов не ограничено.',
                'Hosted plans. Your local installation supports unlimited personal servers.',
              )}
            </p>
          )}

          <div className="plan-list">
            {(['free', 'pro', 'plus'] as const).map((plan) => (
              <section
                key={plan}
                className={
                  'box stack ' +
                  ((!profile.local_mode || plan !== 'free') && plan === d.plan ? 'active-plan' : '')
                }
              >
                <div className="row spread">
                  <h2>{plan.toUpperCase()}</h2>
                  {(!profile.local_mode || plan !== 'free') && plan === d.plan && (
                    <Check className="orange" />
                  )}
                </div>
                <div>
                  <strong className="bill-price">{plan === 'free' ? '0 ₽' : rub(d.prices[plan])}</strong>{' '}
                  {plan !== 'free' && (
                    <small>
                      / {d.days} {t('дней', 'days')}
                    </small>
                  )}
                </div>
                <p>
                  {t('Своих серверов', 'Own servers')} · {d.limits[plan]}
                  <br />
                  {t('Терминал, файлы и мониторинг', 'Terminal, files and monitoring')}
                </p>
                <p>
                  {plan === 'free'
                    ? t('Без аренды VPS', 'No VPS rentals')
                    : t('Аренда VPS за отдельную плату', 'VPS rental billed separately')}
                </p>
                {plan === 'free' ? (
                  <Link className="btn" to="/servers">
                    {t('Мои серверы', 'My servers')}
                  </Link>
                ) : (
                  <button
                    className={plan === 'pro' ? 'primary' : ''}
                    disabled={blocked || (d.plan !== 'free' && d.plan !== plan)}
                    onClick={() => ask(plan, d.prices[plan])}
                  >
                    {d.plan === plan
                      ? t('Продлить', 'Renew')
                      : d.plan !== 'free'
                        ? t('После окончания тарифа', 'After current term')
                        : local
                          ? t('Оплатить', 'Pay')
                          : d.mode === 'off'
                            ? t('Условия заказа', 'Review order')
                            : t('Подключить', 'Subscribe')}
                  </button>
                )}
              </section>
            ))}
          </div>
          <p>
            {t(
              'Продление вручную. После окончания подписки останутся доступны первые два подключения. Остальные сохранятся. Оплаченные VPS продолжат работать до конца аренды.',
              'Manual renewals. When your plan ends, your first two connections remain available and the others stay saved. Paid VPS instances continue until their rentals expire.',
            )}
          </p>
        </>
      )}
      {page === 'cloud' && (
        <>
          {d.rentals.length > 0 && (
            <div className="ledger">
              {d.rentals.map((r) => {
                const renewal = d.offers.find((o) => o.sku === r.sku)
                return (
                  <div key={r.id} className="rental-row row wrap">
                    <HardDrive />
                    <div>
                      <strong>{r.name}</strong>
                      <small>
                        {state[r.machine]} {r.expires && ' · ' + date(r.expires)}
                      </small>
                      {r.address && <code>ssh commandx@{r.address}</code>}
                      {r.machine === 'review' && <small>№ {r.id}</small>}
                    </div>
                    {r.machine === 'ready' && renewal && (
                      <button
                        disabled={blocked || !d.approved}
                        onClick={() => ask('renew', renewal.amount, renewal, r.id)}
                      >
                        {t('Продлить', 'Renew')} · {rub(renewal.amount)}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          )}
          <div className="build-grid">
            <section className="stack">
              <h2>{t('Новый сервер', 'New server')}</h2>
              <p>
                {t(
                  'Аренда на 30 дней оплачивается отдельно от подписки. Срок начинается с выдачи сервера.',
                  'A 30-day rental is billed separately from your plan. The term starts at provisioning.',
                )}
              </p>
              {d.plan === 'free' && (
                <Link className="btn primary" to={plans}>
                  {t('Выбрать PRO или PLUS', 'Choose PRO or PLUS')}
                </Link>
              )}
              {d.offers.length > 0 && !d.approved && (
                <p>
                  {t(
                    'Перед первой арендой потребуется проверка аккаунта.',
                    'Account verification is required before your first rental.',
                  )}
                </p>
              )}
              {!d.offers.length ? (
                <div className="stack">
                  <p>
                    {profile.local_mode
                      ? t(
                          'Конфигурации появятся после подключения провайдера VPS и приёма платежей в размещённой панели.',
                          'Configurations will appear once the hosted panel has a VPS provider and payment processing.',
                        )
                      : t('Доступных конфигураций пока нет.', 'No configurations available yet.')}
                  </p>
                  <Link className="btn" to="/servers/create">
                    {t('Подключить свой сервер', 'Connect your own server')}
                  </Link>
                </div>
              ) : (
                d.offers.map((o) => (
                  <button
                    key={o.sku}
                    className="size-choice row wrap"
                    aria-pressed={o.sku === offer?.sku}
                    disabled={!o.available}
                    onClick={() => setSku(o.sku)}
                  >
                    <i />
                    {o.name} · {o.available ? rub(o.amount) : t('Занято', 'Sold out')}
                  </button>
                ))
              )}
            </section>
            <section className="box stack">
              <h2>{t('Доступ по SSH', 'SSH access')}</h2>
              <p>
                {t(
                  'Понадобится открытый ключ Ed25519 из файла .pub. Приватный ключ храните у себя.',
                  'Use your public Ed25519 key from the .pub file. Keep your private key on your device.',
                )}
              </p>
              <label>
                {t('Открытый ключ', 'Public key')}
                <input
                  value={ssh}
                  autoComplete="off"
                  maxLength={1024}
                  onChange={(e) => setSSH(e.target.value)}
                  placeholder={t('Открытый ключ ED25519', 'ED25519 public key')}
                />
              </label>
              <HostFingerprint value={ssh} />
              {offer && (
                <button
                  className="primary"
                  disabled={
                    blocked || !ssh.trim().startsWith('ssh-ed25519 ') || d.plan === 'free' || !d.approved
                  }
                  onClick={() => ask('vps', offer.amount, offer)}
                >
                  {t('Арендовать', 'Rent')} · {rub(offer.amount)}
                </button>
              )}
            </section>
          </div>
        </>
      )}
      {receipt && <LocalReceipt order={receipt} close={() => showReceipt(undefined)} />}
      {selection && local && (
        <LocalPayment
          name={selection.plan === 'deposit' ? depositName : selection.plan.toUpperCase()}
          days={d.days}
          deposit={selection.plan === 'deposit'}
          amount={selection.expected_amount}
          balance={balance}
          busy={pay.isPending}
          error={pay.isError ? errorText(pay.error) : undefined}
          confirm={(source) => pay.mutate({ ...selection, source })}
          close={() => {
            pay.reset()
            select(undefined)
          }}
        />
      )}
      {selection && !local && (
        <Modal
          title={t('Подтверждение заказа', 'Confirm order')}
          close={() => {
            if (!pay.isPending) select(undefined)
          }}
        >
          <div className="stack">
            <h2>
              {selection.plan === 'deposit'
                ? depositName
                : d.offers.find((o) => o.sku === selection.sku)?.name || selection.plan.toUpperCase()}{' '}
              · {rub(selection.expected_amount)}
            </h2>
            {selection.plan === 'deposit' ? (
              <p>
                {t(
                  'Разовое пополнение через ЮKassa. Деньги поступят на баланс после подтверждения платежа.',
                  'One-time top-up via YooKassa. Funds will be credited once the payment is confirmed.',
                )}
              </p>
            ) : (
              <>
                <p>
                  {t(
                    'Разовый платёж за 30 дней. Автопродления нет.',
                    'One payment for 30 days. No automatic renewal.',
                  )}
                </p>
                {selection.sku ? (
                  <p>
                    {t(
                      'В конце срока сервер будет остановлен. Сохраните копию данных заранее.',
                      'The server will stop at expiry. Back up your data in advance.',
                    )}
                  </p>
                ) : (
                  <p>
                    {t(
                      'Аренда VPS оплачивается отдельно и требует проверки аккаунта.',
                      'VPS rental is charged separately and requires account verification.',
                    )}
                  </p>
                )}
                <label>
                  {t('Способ оплаты', 'Payment method')}
                  <select
                    value={selection.source}
                    onChange={(e) => {
                      accept(false)
                      select({ ...selection, source: e.target.value as Source })
                    }}
                  >
                    <option value="gateway">ЮKassa</option>
                    <option value="balance" disabled={!wallet}>
                      {t('С баланса', 'Balance')} · {rub(balance)}
                    </option>
                  </select>
                </label>
              </>
            )}
            {d.mode === 'off' && <p role="status">{unavailable}</p>}
            <label className="row">
              <input type="checkbox" checked={accepted} onChange={(e) => accept(e.target.checked)} />
              {selection.plan === 'deposit'
                ? t('Подтверждаю сумму', 'I confirm the amount')
                : t('Подтверждаю сумму и срок', 'I confirm the price and term')}
            </label>
            {pay.isError && <Failure text={errorText(pay.error)} />}
            <button
              className="primary"
              disabled={
                !accepted || blocked || d.mode === 'off' || (selection.source === 'balance' && !wallet)
              }
              onClick={() => pay.mutate(selection)}
            >
              {selection.source === 'balance'
                ? t('Оплатить с баланса', 'Pay from balance')
                : t('Перейти к оплате', 'Continue to payment')}
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}
