import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, ArrowRight, HardDrive } from 'lucide-react'
import api from '../api/client'
import { tr as t } from '../locale'
import { Title, Loading, Failure, Modal, date, errorText, useProfile } from '../ui'
import './Cloud.css'

type Plan = 'free' | 'pro' | 'plus'
type Offer = { sku: string; name: string; amount: string; available: boolean }
type Order = {
  id: string
  amount: string
  name: string
  plan: string
  sku: string
  test: boolean
  state: 'pending' | 'paid' | 'review' | 'canceled'
  expires: string | null
  address: string | null
  machine: string
  redirect?: string
}
type Catalog = {
  plan: Plan
  days: number
  limits: Record<Plan, number>
  prices: Record<'pro' | 'plus', string>
  next_id: string
  approved: boolean
  mode: 'off' | 'test' | 'live'
  connections: number
  offers: Offer[]
  rentals: Order[]
  pending: Order | null
  recent: Order[]
}
type Purchase = {
  id: string
  plan: string
  expected_amount: string
  sku?: string
  public_key?: string
  renewal_of?: string
}
const state: Record<string, string> = {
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
const rub = (price: string) => Number(price) + ' ₽'
const label = (o: Order) => o.name || o.plan.toUpperCase()

export default function Billing({ cloud = false }: { cloud?: boolean }) {
  const profile = useProfile().data
  const [query] = useSearchParams()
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
          typeof input === 'string' ? '/billing/orders/' + input + '/' : '/billing/orders/',
          typeof input === 'string' ? {} : input,
        )
      ).data,
    onSuccess: (result, input) => {
      select(undefined)
      if (result.redirect && typeof input !== 'string') window.location.assign(result.redirect)
    },
    onSettled: () => {
      for (const key of ['billing', 'transactions', 'userProfile', 'servers'])
        cache.invalidateQueries({ queryKey: [key] })
    },
  })
  if (!catalog.data) return catalog.isLoading ? <Loading /> : <Failure retry={catalog.refetch} />
  if (!profile) return <Loading />
  if (profile.local_mode)
    return (
      <div className="stack billing-page">
        <Title title={t('Локальная установка', 'Local installation')} />
        <p>
          {t(
            'Свои SSH-серверы доступны без подписки. Приём платежей и аренда VPS здесь отключены.',
            'Use your own SSH servers without a subscription. Checkout and VPS rentals are disabled here.',
          )}
        </p>
        <div className="row wrap">
          <Link className="btn primary" to="/servers/create">
            {t('Добавить сервер', 'Add server')}
          </Link>
          <Link className="btn" to="/servers">
            {t('Мои серверы', 'My servers')}
          </Link>
        </div>
      </div>
    )
  const d = catalog.data
  const blocked = !!d.pending || pay.isPending || d.mode === 'off'
  const pending = d.pending
  const result = pending || d.recent.find((o) => o.id === (pay.data?.id || query.get('order')))
  const offer = d.offers.find((o) => o.sku === sku) || d.offers.find((o) => o.available)
  const plans = '/subscriptions'
  const rentals = '/cloud'
  function ask(plan: string, amount: string, config?: Offer, renewal?: string) {
    accept(false)
    pay.reset()
    select({
      id: d.next_id,
      plan,
      expected_amount: amount,
      sku: config?.sku,
      renewal_of: renewal,
      public_key: plan === 'vps' ? ssh.trim() : undefined,
    })
  }
  return (
    <div className="stack cloud billing-page">
      <Title title={cloud ? t('Аренда VPS', 'VPS rentals') : t('Тарифы CommandX', 'CommandX plans')}>
        <Link className="btn" to={cloud ? plans : rentals}>
          {cloud ? t('Все тарифы', 'All plans') : t('Аренда VPS', 'VPS rentals')} <ArrowRight />
        </Link>
      </Title>
      <div className="credit-strip row wrap">
        <div>
          <b className="orange">{d.plan.toUpperCase()}</b>
          {t('Свои серверы', 'Own servers')} · {d.connections}
          {' / ' + d.limits[d.plan]}
          {d.plan !== 'free' && (
            <>
              {' '}
              · {t('до', 'until')} {date(profile?.subscription_expires_at)}
            </>
          )}
        </div>
        <Link to="/servers/create">
          {t('Добавить сервер', 'Add server')} <ArrowRight />
        </Link>
      </div>
      {d.mode !== 'live' && (
        <p>
          {d.mode === 'test'
            ? t(
                'Тестовый магазин. Оплата не активирует услуги.',
                'Test shop. Payments do not grant services.',
              )
            : t(
                'Приём платежей пока закрыт. Бесплатные подключения доступны.',
                'Checkout is closed. Free connections are available.',
              )}
        </p>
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
              <button disabled={pay.isPending} onClick={() => pay.mutate(result.id)}>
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
      {!cloud ? (
        <>
          <div className="plan-list">
            {(['free', 'pro', 'plus'] as const).map((plan) => (
              <section key={plan} className={'box stack ' + (plan === d.plan ? 'active-plan' : '')}>
                <div className="row spread">
                  <h2>{plan.toUpperCase()}</h2>
                  {plan === d.plan && <Check className="orange" />}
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
      ) : (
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
              {d.mode !== 'off' && d.offers.length > 0 && d.plan === 'free' && (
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
                <p>{t('Доступных конфигураций пока нет.', 'No configurations available yet.')}</p>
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
              {offer && (
                <>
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
                  <button
                    className="primary"
                    disabled={
                      blocked || !ssh.trim().startsWith('ssh-ed25519 ') || d.plan === 'free' || !d.approved
                    }
                    onClick={() => ask('vps', offer.amount, offer)}
                  >
                    {t('Арендовать', 'Rent')} · {rub(offer.amount)}
                  </button>
                </>
              )}
            </section>
          </div>
        </>
      )}
      {selection && (
        <Modal
          title={t('Подтверждение заказа', 'Confirm order')}
          close={() => {
            if (!pay.isPending) select(undefined)
          }}
        >
          <div className="stack">
            <h2>
              {d.offers.find((o) => o.sku === selection.sku)?.name || selection.plan.toUpperCase()} ·{' '}
              {rub(selection.expected_amount)}
            </h2>
            <p>
              {t(
                'Разовый платёж за 30 дней через ЮKassa. Автопродления нет.',
                'One payment for 30 days via YooKassa. No automatic renewal.',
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
            <label className="row">
              <input type="checkbox" checked={accepted} onChange={(e) => accept(e.target.checked)} />
              {t('Подтверждаю сумму и срок', 'I confirm the price and term')}
            </label>
            {pay.isError && <Failure text={errorText(pay.error)} />}
            <button className="primary" disabled={!accepted || blocked} onClick={() => pay.mutate(selection)}>
              {t('Перейти к оплате', 'Continue to payment')}
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}
