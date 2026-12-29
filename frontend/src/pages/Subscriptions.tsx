import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { paymentApi } from '../api/payment'
import { useProfile, Title, Loading, Failure, errorText, date } from '../ui'
export default function Subscriptions() {
  const { data: p, isLoading, refetch } = useProfile(),
    cache = useQueryClient()
  const task = useMutation({
    mutationFn: paymentApi.buySubscription,
    onSuccess: () => cache.invalidateQueries(),
  })
  if (isLoading) return <Loading />
  if (!p) return <Failure retry={refetch} />
  return (
    <div className="stack">
      <Title
        title="Подписки"
        hint={
          p.local_mode
            ? 'В локальном режиме SSH, мониторинг и работа с файлами доступны без подписки.'
            : 'Баланс · ' + p.balance + ' ₽'
        }
      />
      {!p.local_mode && (
        <>
          <div className="grid">
            {(['pro', 'plus'] as const).map((t, i) => {
              const price = i ? 1000 : 200
              return (
                <section className="box stack" key={t}>
                  <h2>
                    {t.toUpperCase()} · {price} ₽ / 30 дней
                  </h2>
                  <p>{i ? 'Более 5' : 'До 5'} SSH-подключений</p>
                  {p.subscription_type === t && p.has_active_subscription && (
                    <p>Активна до {date(p.subscription_expires_at)}</p>
                  )}
                  <button
                    disabled={task.isPending}
                    onClick={() => {
                      if (confirm('Списать ' + price + ' ₽ за 30 дней ' + t.toUpperCase() + '?'))
                        task.mutate(t)
                    }}
                  >
                    Оформить на 30 дней
                  </button>
                </section>
              )
            })}
          </div>
          {task.isError && <Failure text={errorText(task.error)} />}
          {task.isSuccess && <p role="status">{task.data.message}</p>}
          <Link to="/deposit">Пополнить баланс</Link>
        </>
      )}
      <Link to="/servers" className="orange">
        Мои серверы
      </Link>
    </div>
  )
}
