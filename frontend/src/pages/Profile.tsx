import { tr } from '../locale'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ImagePlus, Trash2, ArrowUpRight, ShieldCheck, Server, Wallet, Plus } from 'lucide-react'
import { useProfile, Title, Loading, Failure, errorText, date } from '../ui'
import { userApi } from '../api/user'
import AvatarCropper from '../components/AvatarCropper'
export default function Profile() {
  const { data: p, isLoading, refetch } = useProfile(),
    cache = useQueryClient()
  const [crop, set] = useState<File | null>(null),
    [avatar, change] = useState<File | null | undefined>(),
    [preview, url] = useState(''),
    [edit, toggle] = useState(false)
  const task = useMutation({
    mutationFn: userApi.updateProfile,
    onSuccess: (data) => {
      cache.setQueryData(['userProfile'], data)
      reset()
    },
  })
  function reset() {
    if (preview) URL.revokeObjectURL(preview)
    url('')
    change(undefined)
    toggle(false)
  }
  if (isLoading) return <Loading />
  if (!p) return <Failure retry={refetch} />
  const src = avatar === undefined ? p.avatar : preview
  return (
    <>
      <Title
        title={tr('Профиль', 'Profile')}
        hint={tr('Личные данные и параметры аккаунта', 'Personal details and account settings')}
      />
      <div className="account-grid">
        <form
          className="box stack"
          onSubmit={(e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            task.mutate({
              username: String(f.get('username')),
              email: p.local_mode ? String(f.get('email')) : undefined,
              avatar,
            })
          }}
        >
          <div className="row wrap">
            <div className="avatar">
              {src ? (
                <img alt={tr('Аватар', 'Profile picture')} src={src} />
              ) : (
                p.username.slice(0, 2).toUpperCase()
              )}
            </div>
            <div>
              <h2>{p.username}</h2>
              <p>
                {p.is_staff ? tr('Администратор', 'Administrator') : tr('Пользователь', 'User')} · ID {p.id}
              </p>
            </div>
          </div>
          {edit && (
            <div className="row wrap">
              <label className="btn file-pick">
                <ImagePlus />
                {tr('Выбрать фото', 'Choose photo')}{' '}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) set(file)
                    e.target.value = ''
                  }}
                />
              </label>
              {src && (
                <button
                  type="button"
                  onClick={() => {
                    url('')
                    change(null)
                  }}
                >
                  <Trash2 />
                  {tr('Убрать фото', 'Remove photo')}{' '}
                </button>
              )}
            </div>
          )}
          <label>
            {tr('Имя пользователя', 'Username')}{' '}
            <input
              name="username"
              required
              minLength={3}
              readOnly={!edit}
              defaultValue={p.username}
              key={String(edit) + p.username}
            />
          </label>
          <label>
            {tr('Электронная почта', 'Email address')}{' '}
            <input
              type="email"
              name="email"
              required
              readOnly={!edit || !p.local_mode}
              key={String(edit) + p.email}
              defaultValue={p.email}
            />
            {!p.local_mode && (
              <small>
                {p.email_verified
                  ? tr('Почта подтверждена', 'Email verified')
                  : tr('Подтвердите почту при следующем входе', 'Verify your email at next sign-in')}
              </small>
            )}
          </label>
          <p>
            {tr('Дата регистрации ·', 'Joined ·')} {date(p.date_joined)}
          </p>
          {task.isError && <Failure text={errorText(task.error)} />}
          {task.isSuccess && !edit && (
            <span role="status" className="good">
              {tr('Профиль сохранён', 'Profile saved')}{' '}
            </span>
          )}
          {edit ? (
            <div className="row wrap">
              <button type="submit" disabled={task.isPending} className="primary">
                {tr('Сохранить', 'Save')}{' '}
              </button>
              <button type="button" onClick={reset}>
                {tr('Отмена', 'Cancel')}{' '}
              </button>
            </div>
          ) : (
            <button
              type="button"
              key="edit"
              onClick={() => {
                toggle(true)
                task.reset()
              }}
            >
              {tr('Редактировать профиль', 'Edit profile')}{' '}
            </button>
          )}
        </form>
        <div className="stack">
          <div className="box stack">
            <span className="eyebrow">
              <i />
              {p.local_mode
                ? tr('Локальный режим', 'Local mode')
                : tr('Тариф ', 'Plan ') +
                  (p.has_active_subscription ? p.subscription_type.toUpperCase() : 'FREE')}
            </span>
            <Link className="btn primary" to="/servers/create">
              <Plus />
              {tr('Создать подключение', 'New connection')}{' '}
            </Link>
            <Link to="/servers" className="list-link">
              <Server />
              {tr('Мои серверы', 'My servers')} <ArrowUpRight />
            </Link>
            <Link to="/security" className="list-link">
              <ShieldCheck />
              {tr('Безопасность и вход', 'Sign-in & security')} <ArrowUpRight />
            </Link>
            <Link to="/transactions" className="list-link">
              <Wallet />
              {tr('История транзакций', 'Transaction history')} <ArrowUpRight />
            </Link>
          </div>
          <div className="box stack">
            <Link to="/cloud">{tr('Аренда VPS', 'VPS rentals')}</Link>
            <Link to="/billing">{tr('Тарифы', 'Plans')}</Link>
            <Link to="/subscriptions">{tr('Моя подписка', 'My subscription')}</Link>
            <Link to="/deposit">{tr('Пополнить баланс', 'Top up balance')}</Link>
            <Link to="/payments">{tr('Платежи', 'Payments')}</Link>
          </div>
        </div>
      </div>
      {crop && (
        <AvatarCropper
          image={crop}
          onCancel={() => set(null)}
          onCrop={(file) => {
            change(file)
            url(URL.createObjectURL(file))
            set(null)
          }}
        />
      )}
    </>
  )
}
