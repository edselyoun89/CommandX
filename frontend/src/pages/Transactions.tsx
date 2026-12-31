import { Link } from 'react-router-dom'
import { tr } from '../locale'
import { useQuery } from '@tanstack/react-query'
import { paymentApi } from '../api/payment'
import { Title, date, Loading, Failure, Empty } from '../ui'
export default function Transactions() {
  const { data, isLoading, refetch } = useQuery({
    queryKey: ['transactions'],
    queryFn: paymentApi.getTransactions,
  })
  return (
    <>
      <Title title={tr('История транзакций', 'Transaction history')}>
        <Link className="btn" to="/payments">
          {tr('Платежи', 'Payments')}
        </Link>
      </Title>
      {isLoading ? (
        <Loading />
      ) : !data ? (
        <Failure retry={refetch} />
      ) : !data.length ? (
        <Empty
          title={tr('Операций пока нет', 'No transactions yet')}
          hint={tr(
            'Здесь появятся изменения баланса и подписки.',
            'Balance and subscription changes will appear here.',
          )}
        />
      ) : (
        <div className="table scroll">
          <table>
            <thead>
              <tr>
                <th>{tr('Дата', 'Date')}</th>
                <th>{tr('Операция', 'Transaction')}</th>
                <th>{tr('Описание', 'Description')}</th>
                <th>{tr('Сумма', 'Amount')}</th>
              </tr>
            </thead>
            <tbody>
              {data.map((t) => (
                <tr key={t.id}>
                  <td className="mono">{date(t.created_at)}</td>
                  <td>
                    {tr(
                      t.type_display,
                      {
                        deposit: 'Top-up',
                        subscription_pro: 'PRO subscription',
                        subscription_plus: 'PLUS subscription',
                        vps: 'VPS rental',
                        admin_grant: 'Adjustment',
                      }[t.type] || t.type_display,
                    )}
                  </td>
                  <td>
                    {t.local
                      ? t.source === 'balance'
                        ? tr('С баланса', 'From balance')
                        : tr('На устройстве', 'On device')
                      : t.description}
                  </td>
                  <td className="mono">
                    {t.type.startsWith('subscription') || t.type === 'vps' ? '−' : ''}
                    {t.amount.toFixed(2)} ₽
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
