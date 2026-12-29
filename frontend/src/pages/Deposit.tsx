import { Link } from 'react-router-dom'
import { Title } from '../ui'
export default function Deposit() {
  return (
    <>
      <Title title="Пополнение баланса" />
      <div className="box stack">
        <p>Онлайн-платежи пока не подключены. Баланс может изменить администратор.</p>
        <Link className="orange" to="/transactions">
          История операций
        </Link>
      </div>
    </>
  )
}
