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
            'Онлайн-платежи пока не подключены. Баланс может изменить администратор.',
            'Online payments are unavailable. An administrator can adjust the balance.',
          )}
        </p>
        <Link className="orange" to="/transactions">
          {tr('История операций', 'Transaction history')}{' '}
        </Link>
      </div>
    </>
  )
}
