import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { adminApi, type AdminUser } from '../api/admin'
import { Title, useProfile, Loading, Failure, errorText, Filter, Modal, date } from '../ui'
export default function Admin() {
  const { data: p, isLoading } = useProfile(),
    cache = useQueryClient(),
    [q, search] = useState(''),
    [selected, set] = useState<AdminUser | null>(null)
  const list = useQuery({ queryKey: ['adminUsers'], queryFn: adminApi.getUsers, enabled: p?.is_staff })
  const task = useMutation({
    mutationFn: (fn: () => Promise<unknown>) => fn(),
    onSuccess: () => {
      set(null)
      cache.invalidateQueries()
    },
  })
  if (isLoading || list.isLoading) return <Loading />
  if (!p?.is_staff) return <Failure text="Раздел доступен администраторам" />
  if (!list.data) return <Failure retry={list.refetch} />
  const u = selected,
    users = list.data.filter((x) => (x.username + ' ' + x.email).toLowerCase().includes(q.toLowerCase()))
  return (
    <div className="stack">
      <Title title="Администрирование" hint={'Пользователи · ' + users.length}>
        <Filter label="Имя или почта" value={q} change={search} />
      </Title>
      {task.isSuccess && (
        <span role="status" className="good">
          Изменения сохранены
        </span>
      )}
      <div className="table scroll">
        <table>
          <thead>
            <tr>
              {['Пользователь', 'Статус', 'Тариф', 'Баланс', ''].map((x) => (
                <th key={x}>{x}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {users.map((x) => (
              <tr key={x.id}>
                <td>
                  {x.username}
                  {x.is_staff ? ' · Администратор' : ''}
                  <p>{x.email}</p>
                </td>
                <td>{x.is_active ? 'Активен' : 'Заблокирован'}</td>
                <td>{x.subscription_type.toUpperCase()}</td>
                <td>{x.balance} ₽</td>
                <td>
                  <button
                    onClick={() => {
                      set(x)
                      task.reset()
                    }}
                  >
                    Управление
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {u && (
        <Modal title={u.username} close={() => set(null)}>
          <p>Регистрация · {date(u.date_joined)}</p>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              const fn = f.get('mode') === 'add' ? adminApi.addBalance : adminApi.updateBalance
              if (confirm('Изменить баланс пользователя ' + u.username + '?'))
                task.mutate(() => fn(u.id, Number(f.get('amount'))))
            }}
          >
            <label>
              Баланс · {u.balance} ₽
              <select name="mode">
                <option value="add">Добавить</option>
                <option value="set">Установить</option>
              </select>
            </label>
            <div className="row">
              <input aria-label="Сумма" name="amount" type="number" step=".01" min="0" required />
              <button disabled={task.isPending}>Применить</button>
            </div>
          </form>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              if (confirm('Изменить подписку пользователя ' + u.username + '?'))
                task.mutate(() =>
                  adminApi.grantSubscription(
                    u.id,
                    f.get('plan') as 'pro' | 'plus' | 'none',
                    Number(f.get('days')),
                  ),
                )
            }}
          >
            <div className="grid">
              <label>
                Тариф
                <select name="plan">
                  <option value="pro">PRO</option>
                  <option value="plus">PLUS</option>
                  <option value="none">Снять подписку</option>
                </select>
              </label>
              <label>
                Дней
                <input type="number" name="days" min="1" max="3650" defaultValue="30" required />
              </label>
            </div>
            <button disabled={task.isPending}>Обновить подписку</button>
          </form>
          {!u.is_staff && (
            <div className="row wrap">
              <button
                disabled={task.isPending}
                onClick={() =>
                  confirm('Изменить доступ ' + u.username + '?') &&
                  task.mutate(() => adminApi.toggleUserStatus(u.id))
                }
              >
                {u.is_active ? 'Заблокировать' : 'Разблокировать'}
              </button>
              <button
                disabled={task.isPending}
                className="danger"
                onClick={() =>
                  confirm('Удалить аккаунт ' + u.username + ' и его подключения без восстановления?') &&
                  task.mutate(() => adminApi.deleteUser(u.id))
                }
              >
                Удалить
              </button>
            </div>
          )}
          {task.isError && <Failure text={errorText(task.error)} />}
        </Modal>
      )}
    </div>
  )
}
