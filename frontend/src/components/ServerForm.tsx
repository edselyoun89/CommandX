import { tr } from '../locale'
import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { serversApi, type Server, type ServerCreate } from '../api/servers'
import { Modal, errorText, Failure } from '../ui'
export default function ServerForm({
  server: s,
  onClose,
  onSuccess,
}: {
  server?: Server
  onClose: () => void
  onSuccess: () => void
}) {
  const [auth, change] = useState(s?.auth_type || 'password'),
    cache = useQueryClient()
  const task = useMutation({
    mutationFn: (data: ServerCreate) => (s ? serversApi.update(s.id, data) : serversApi.create(data)),
    onSuccess: (data) => {
      cache.setQueryData(['server', String(data.id)], data)
      cache.invalidateQueries({ queryKey: ['servers'] })
      cache.invalidateQueries({ queryKey: ['sample', data.id] })
      onSuccess()
    },
  })
  function cancel() {
    if (!task.isPending) onClose()
  }
  return (
    <Modal
      title={s ? tr('Изменить подключение', 'Edit connection') : tr('Добавить сервер', 'Add server')}
      close={cancel}
    >
      <form
        className="server-form stack"
        onSubmit={(e) => {
          e.preventDefault()
          const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
          task.mutate({
            ...f,
            name: f.name.trim(),
            host: f.host.trim(),
            username: f.username.trim(),
            port: Number(f.port),
            auth_type: auth,
          })
        }}
      >
        <label>
          {tr('Название сервера', 'Server name')}{' '}
          <input required name="name" maxLength={120} defaultValue={s?.name} placeholder="web-prod-01" />
        </label>
        <div className="grid host-row">
          <label>
            {tr('Хост', 'Host')}{' '}
            <input name="host" required placeholder="server.example.org" defaultValue={s?.host} />
          </label>
          <label>
            {tr('Порт', 'Port')}{' '}
            <input type="number" name="port" required min={1} max={65535} defaultValue={s?.port || 22} />
          </label>
        </div>
        <label>
          {tr('Пользователь', 'User')}{' '}
          <input required name="username" defaultValue={s?.username} autoComplete="off" />
        </label>
        <label>
          {tr('Способ входа', 'Authentication')}{' '}
          <select value={auth} onChange={(e) => change(e.target.value as Server['auth_type'])}>
            <option value="password">{tr('Пароль', 'Password')}</option>
            <option value="private_key">{tr('SSH-ключ', 'SSH key')}</option>
          </select>
        </label>
        {auth === 'password' ? (
          <label>
            {tr('Пароль', 'Password')}{' '}
            <input required={!s} name="password" type="password" autoComplete="new-password" />
          </label>
        ) : (
          <>
            <label>
              {tr('Приватный ключ', 'Private key')}{' '}
              <textarea className="mono" name="private_key" required={!s} />
            </label>
            <label>
              {tr('Пароль ключа, если есть', 'Key passphrase, if set')}{' '}
              <input name="passphrase" type="password" autoComplete="new-password" />
            </label>
          </>
        )}
        {s && (
          <small>
            {tr(
              'При смене адреса, порта или пользователя введите данные входа заново.',
              'Re-enter credentials after changing the host, port or user.',
            )}
          </small>
        )}
        <small>
          {tr(
            'Перед подключением добавьте проверенный ключ хоста в',
            'Before connecting, add the verified host key to',
          )}{' '}
          <code>known_hosts</code> {tr('в папке CommandX.', 'in the CommandX folder.')}{' '}
        </small>
        {task.isError && <Failure text={errorText(task.error)} />}
        <div className="actions">
          <button type="button" onClick={cancel}>
            {tr('Отмена', 'Cancel')}{' '}
          </button>
          <button type="submit" className="primary" disabled={task.isPending}>
            {task.isPending
              ? tr('Сохранение…', 'Saving…')
              : s
                ? tr('Сохранить', 'Save')
                : tr('Создать', 'Create')}
          </button>
        </div>
      </form>
    </Modal>
  )
}
