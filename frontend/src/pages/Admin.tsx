import { tr } from '../locale'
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
  if (!p?.is_staff) return <Failure text={tr('Раздел доступен администраторам', 'Administrators only')} />
  if (!list.data) return <Failure retry={list.refetch} />
  const u = selected,
    users = list.data.filter((x) => (x.username + ' ' + x.email).toLowerCase().includes(q.toLowerCase()))
  return (
    <div className="stack">
      <Title
        title={tr('Администрирование', 'Administration')}
        hint={tr('Пользователи · ', 'Users · ') + users.length}
      >
        <Filter label={tr('Имя или почта', 'Name or email')} value={q} change={search} />
      </Title>
      {task.isSuccess && (
        <span role="status" className="good">
          {tr('Изменения сохранены', 'Changes saved')}{' '}
        </span>
      )}
      {!users.length && <p role="status">{tr('Пользователи не найдены', 'No matching users')}</p>}
      <div className="table scroll">
        <table>
          <thead>
            <tr>
              {[
                tr('Пользователь', 'User'),
                tr('Статус', 'Status'),
                tr('Тариф', 'Plan'),
                tr('Баланс', 'Balance'),
                '',
              ].map((x) => (
                <th key={x}>{x}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {users.map((x) => (
              <tr key={x.id}>
                <td>
                  {x.username}
                  {x.is_staff ? tr(' · Администратор', ' · Admin') : ''}
                  <p>{x.email}</p>
                </td>
                <td>{x.is_active ? tr('Активен', 'Active') : tr('Заблокирован', 'Blocked')}</td>
                <td>{x.subscription_type.toUpperCase()}</td>
                <td>{x.balance} ₽</td>
                <td>
                  <button
                    onClick={() => {
                      set(x)
                      task.reset()
                    }}
                  >
                    {tr('Управление', 'Manage')}{' '}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {u && (
        <Modal title={u.username} close={() => set(null)}>
          <p>
            {tr('Регистрация ·', 'Joined ·')} {date(u.date_joined)}
          </p>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              const fn = f.get('mode') === 'add' ? adminApi.addBalance : adminApi.updateBalance
              if (confirm(tr('Изменить баланс пользователя ', 'Update user balance ') + u.username + '?'))
                task.mutate(() => fn(u.id, Number(f.get('amount'))))
            }}
          >
            <label>
              {tr('Баланс ·', 'Balance ·')} {u.balance} ₽
              <select name="mode">
                <option value="add">{tr('Добавить', 'Add')}</option>
                <option value="set">{tr('Установить', 'Install')}</option>
              </select>
            </label>
            <div className="row">
              <input
                aria-label={tr('Сумма', 'Amount')}
                name="amount"
                type="number"
                step=".01"
                min="0"
                required
              />
              <button disabled={task.isPending}>{tr('Применить', 'Apply')}</button>
            </div>
          </form>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              if (
                confirm(tr('Изменить подписку пользователя ', 'Change user subscription ') + u.username + '?')
              )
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
                {tr('Тариф', 'Plan')}{' '}
                <select name="plan">
                  <option value="pro">PRO</option>
                  <option value="plus">PLUS</option>
                  <option value="none">{tr('Снять подписку', 'Remove subscription')}</option>
                </select>
              </label>
              <label>
                {tr('Дней', 'Days')}{' '}
                <input type="number" name="days" min="1" max="3650" defaultValue="30" required />
              </label>
            </div>
            <button disabled={task.isPending}>{tr('Обновить подписку', 'Update subscription')}</button>
          </form>
          {!u.is_staff && (
            <div className="row wrap">
              <button
                disabled={task.isPending}
                onClick={() =>
                  confirm(tr('Изменить доступ ', 'Manage access ') + u.username + '?') &&
                  task.mutate(() => adminApi.toggleUserStatus(u.id))
                }
              >
                {u.is_active ? tr('Заблокировать', 'Block') : tr('Разблокировать', 'Unblock')}
              </button>
              <button
                disabled={task.isPending}
                className="danger"
                onClick={() =>
                  confirm(
                    tr('Удалить аккаунт ', 'Delete account ') +
                      u.username +
                      tr(' и его подключения без восстановления?', ' and all its connections permanently?'),
                  ) && task.mutate(() => adminApi.deleteUser(u.id))
                }
              >
                {tr('Удалить', 'Delete')}{' '}
              </button>
            </div>
          )}
          {task.isError && <Failure text={errorText(task.error)} />}
        </Modal>
      )}
    </div>
  )
}
