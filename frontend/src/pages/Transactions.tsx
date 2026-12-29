import Cloud from './Cloud'
import { useProfile } from '../ui'
import { tr } from '../locale'
import { useQuery } from '@tanstack/react-query'
import { paymentApi } from '../api/payment'
import { Title, date, Loading, Failure, Empty } from '../ui'
export default function Transactions() {
  const p = useProfile()
  const { data, isLoading, refetch } = useQuery({
    queryKey: ['transactions'],
    queryFn: paymentApi.getTransactions,
  })
  return (
    <>
      <Title title={tr('История транзакций', 'Transaction history')} />
      {p.data?.local_mode && <Cloud mode="history" />}
      {p.data?.local_mode && <h2 className="account-title">{tr('Основной счёт', 'Main account')}</h2>}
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
                  <td>{t.type_display}</td>
                  <td>{t.description}</td>
                  <td className="mono">
                    {t.type.startsWith('subscription') ? '−' : ''}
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
