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
      <Title title="История транзакций" />
      {isLoading ? (
        <Loading />
      ) : !data ? (
        <Failure retry={refetch} />
      ) : !data.length ? (
        <Empty title="Операций пока нет" hint="Здесь появятся изменения баланса и подписки." />
      ) : (
        <div className="table scroll">
          <table>
            <thead>
              <tr>
                <th>Дата</th>
                <th>Операция</th>
                <th>Описание</th>
                <th>Сумма</th>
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
