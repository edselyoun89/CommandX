import { useState } from 'react'
import { ArrowRight, Check, CircleCheck, Monitor, Wallet } from 'lucide-react'
import { Link } from 'react-router-dom'
import { tr as t } from '../locale'
import { date, Failure, Modal } from '../ui'
import { rub } from './money'

type Method = 'local' | 'balance'
type Props = {
  name: string
  amount: string
  balance: string
  days: number
  deposit: boolean
  busy: boolean
  error?: string
  confirm: (method: Method) => void
  close: () => void
}
export function LocalPayment({ name, amount, balance, days, deposit, busy, error, confirm, close }: Props) {
  const [method, choose] = useState<Method>('local')
  const [review, setReview] = useState(false)
  const funded = Number(balance) >= Number(amount)
  const after =
    Math.round(Number(balance) * 100) +
    (deposit ? 1 : method === 'balance' ? -1 : 0) * Math.round(Number(amount) * 100)
  return (
    <Modal
      title={review ? t('Подтверждение', 'Confirmation') : t('Оформление заказа', 'Checkout')}
      close={() => {
        if (!busy) close()
      }}
    >
      <div className="checkout-flow stack" aria-busy={busy}>
        <div className="flow-steps" aria-hidden="true">
          <i />
          <i className={review ? 'on' : ''} />
          <i />
        </div>
        <div className="flow-cost">
          <span>
            {name}
            {!deposit && ' · ' + days + t(' дней', ' days')}
          </span>
          <strong>{rub(amount)}</strong>
        </div>
        {!review ? (
          <>
            <h3>{t('Способ оплаты', 'Payment method')}</h3>
            {(['local', 'balance'] as const)
              .filter((m) => !deposit || m === 'local')
              .map((m) => (
                <button
                  key={m}
                  className="flow-method"
                  aria-pressed={method === m}
                  disabled={m === 'balance' && !funded}
                  onClick={() => choose(m)}
                >
                  {m === 'local' ? <Monitor /> : <Wallet />}
                  <span>
                    {m === 'local'
                      ? t('На этом устройстве', 'On this device')
                      : t('С баланса', 'From balance') + ' · ' + rub(balance)}
                    {m === 'balance' && !funded && (
                      <small>{t('Недостаточно средств', 'Insufficient balance')}</small>
                    )}
                  </span>
                  {method === m && <Check />}
                </button>
              ))}
          </>
        ) : (
          <div className="stack flow-summary">
            <div className="row spread wrap">
              <span>{t('Способ оплаты', 'Payment method')}</span>
              <b>{method === 'local' ? t('На этом устройстве', 'On this device') : t('Баланс', 'Balance')}</b>
            </div>
            <div className="row spread wrap">
              <span>{t('Баланс после операции', 'Balance after checkout')}</span>
              <b>{rub(String(after / 100))}</b>
            </div>
            {!deposit && (
              <small>{t('Разовый платёж. Продление вручную.', 'One-time payment. Renew manually.')}</small>
            )}
          </div>
        )}
        <small>
          {t(
            'Только в локальной панели. Деньги с карты не списываются.',
            'Local panel only. Your card will not be charged.',
          )}
        </small>
        {error && <Failure text={error} />}
        {review ? (
          <>
            <button
              className="primary"
              disabled={busy || !!error || (method === 'balance' && !funded)}
              onClick={() => confirm(method)}
            >
              {busy ? t('Обработка…', 'Processing…') : t('Подтвердить', 'Confirm') + ' · ' + rub(amount)}
            </button>
            <button className="ghost" disabled={busy} onClick={() => (error ? close() : setReview(false))}>
              {error ? t('Закрыть', 'Close') : t('Назад', 'Back')}
            </button>
          </>
        ) : (
          <button className="primary" onClick={() => setReview(true)}>
            {t('Оплатить', 'Pay')} <ArrowRight />
          </button>
        )}
      </div>
    </Modal>
  )
}

export function LocalReceipt({
  order,
  close,
}: {
  order: { id: string; amount: string; plan: string; expires: string | null; balance_after?: string }
  close: () => void
}) {
  const topUp = order.plan === 'deposit'
  return (
    <Modal title={t('Операция завершена', 'Completed')} close={close}>
      <div className="stack checkout-flow receipt" role="status">
        <div className="flow-steps" aria-hidden="true">
          <i />
          <i className="on" />
          <i className="on" />
        </div>
        <CircleCheck className="good" />
        <h2>
          {topUp
            ? t('Баланс пополнен', 'Balance credited')
            : order.plan.toUpperCase() + t(' активен', ' is active')}
        </h2>
        <strong>{rub(order.amount)}</strong>
        <p>
          {topUp
            ? t('Доступно', 'Available') + ' · ' + rub(order.balance_after!)
            : t('До', 'Until') + ' ' + date(order.expires)}
        </p>
        <small>№ {order.id}</small>
        <Link
          onClick={close}
          className="btn primary"
          to={topUp ? '/subscriptions' : '/payments?order=' + order.id}
        >
          {topUp ? t('Выбрать подписку', 'Choose subscription') : t('Открыть заказ', 'View order')}
          <ArrowRight />
        </Link>
        <button onClick={close}>{t('Готово', 'Done')}</button>
      </div>
    </Modal>
  )
}
