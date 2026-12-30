import Cloud from './Cloud'
import { useProfile, Loading } from '../ui'
import { tr } from '../locale'
import { Link } from 'react-router-dom'
import { Title } from '../ui'
export default function Deposit() {
  const p = useProfile()
  if (p.isLoading) return <Loading />
  if (p.data?.local_mode) return <Cloud mode="balance" />
  return (
    <>
      <Title title={tr('Пополнение баланса', 'Top up balance')} />
      <div className="box stack">
        <p>
          {tr(
            'Подписки и аренда оплачиваются напрямую, без пополнения баланса.',
            'Pay directly for your plan or VPS without topping up a balance.',
          )}
        </p>
        <Link to="/subscriptions">{tr('Подписки', 'Plans')}</Link>
        <Link className="orange" to="/transactions">
          {tr('История операций', 'Transaction history')}{' '}
        </Link>
      </div>
    </>
  )
}
