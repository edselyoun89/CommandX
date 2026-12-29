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
    <Modal title={s ? 'Изменить подключение' : 'Добавить сервер'} close={cancel}>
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
          Название сервера
          <input required name="name" maxLength={120} defaultValue={s?.name} placeholder="web-prod-01" />
        </label>
        <div className="grid host-row">
          <label>
            Хост
            <input name="host" required placeholder="server.example.org" defaultValue={s?.host} />
          </label>
          <label>
            Порт
            <input type="number" name="port" required min={1} max={65535} defaultValue={s?.port || 22} />
          </label>
        </div>
        <label>
          Пользователь
          <input required name="username" defaultValue={s?.username} autoComplete="off" />
        </label>
        <label>
          Способ входа
          <select value={auth} onChange={(e) => change(e.target.value as Server['auth_type'])}>
            <option value="password">Пароль</option>
            <option value="private_key">SSH-ключ</option>
          </select>
        </label>
        {auth === 'password' ? (
          <label>
            Пароль
            <input required={!s} name="password" type="password" autoComplete="new-password" />
          </label>
        ) : (
          <>
            <label>
              Приватный ключ
              <textarea className="mono" name="private_key" required={!s} />
            </label>
            <label>
              Пароль ключа, если есть
              <input name="passphrase" type="password" autoComplete="new-password" />
            </label>
          </>
        )}
        {s && <small>При смене адреса, порта или пользователя введите данные входа заново.</small>}
        <small>
          Перед подключением добавьте проверенный ключ хоста в <code>known_hosts</code> в папке CommandX.
        </small>
        {task.isError && <Failure text={errorText(task.error)} />}
        <div className="actions">
          <button type="button" onClick={cancel}>
            Отмена
          </button>
          <button type="submit" className="primary" disabled={task.isPending}>
            {task.isPending ? 'Сохранение…' : s ? 'Сохранить' : 'Создать'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
