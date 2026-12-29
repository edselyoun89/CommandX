import Cloud from './Cloud'
import { tr } from '../locale'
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
  if (p?.local_mode) return <Cloud mode="plans" />
  if (isLoading) return <Loading />
  if (!p) return <Failure retry={refetch} />
  return (
    <div className="stack">
      <Title
        title={tr('Подписки', 'Subscriptions')}
        hint={
          p.local_mode
            ? tr(
                'В локальном режиме SSH, мониторинг и работа с файлами доступны без подписки.',
                'SSH, monitoring and files are available without a subscription in local mode.',
              )
            : tr('Баланс · ', 'Balance · ') + p.balance + ' ₽'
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
                    {t.toUpperCase()} · {price} {tr('₽ / 30 дней', '₽ / 30 days')}{' '}
                  </h2>
                  <p>
                    {i ? tr('Более 5', 'Over 5') : tr('До 5', 'Up to 5')}{' '}
                    {tr('SSH-подключений', 'SSH connections')}
                  </p>
                  {p.subscription_type === t && p.has_active_subscription && (
                    <p>
                      {tr('Активна до', 'Active until')} {date(p.subscription_expires_at)}
                    </p>
                  )}
                  <button
                    disabled={task.isPending}
                    onClick={() => {
                      if (
                        confirm(
                          tr('Списать ', 'Charge ') +
                            price +
                            tr(' ₽ за 30 дней ', ' ₽ for 30 days of ') +
                            t.toUpperCase() +
                            '?',
                        )
                      )
                        task.mutate(t)
                    }}
                  >
                    {tr('Оформить на 30 дней', 'Subscribe for 30 days')}{' '}
                  </button>
                </section>
              )
            })}
          </div>
          {task.isError && <Failure text={errorText(task.error)} />}
          {task.isSuccess && <p role="status">{task.data.message}</p>}
          <Link to="/deposit">{tr('Пополнить баланс', 'Top up balance')}</Link>
        </>
      )}
      <Link to="/servers" className="orange">
        {tr('Мои серверы', 'My servers')}{' '}
      </Link>
    </div>
  )
}
