import { Eye, EyeOff } from 'lucide-react'
import HostIdentity from './HostIdentity'
import apiClient from '../api/client'
import { tr } from '../locale'
import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { serversApi, type Server, type ServerCreate } from '../api/servers'
import { Modal, errorText, Failure, useProfile, useServers } from '../ui'
export default function ServerForm({
  server: s,
  onClose,
  onSuccess,
}: {
  server?: Server
  onClose: () => void
  onSuccess: () => void
}) {
  const profile = useProfile().data
  const servers = useServers().data || []
  const [auth, change] = useState(s?.auth_type || 'password'),
    cache = useQueryClient()
  const [reveal, showPassword] = useState(false)
  const [host, setHost] = useState(s?.host || '')
  const [port, setPort] = useState(String(s?.port ?? 22))
  const [checking, setChecking] = useState(false)
  const [blocked, setBlocked] = useState(true)
  const endpoint = JSON.stringify([host.trim(), port])
  const sameDestination = s && s.host === host.trim() && s.port === Number(port)
  function changeHost(host: string, port: string) {
    if (JSON.stringify([host.trim(), port]) !== endpoint) setChecking(false)
    setHost(host)
    setPort(port)
    showPassword(false)
  }
  const task = useMutation({
    gcTime: 0,
    mutationFn: async (data: ServerCreate) => {
      const current = await apiClient.get('/ready/').then((res) => res.data?.host_keys)
      if (!current)
        throw new Error(
          tr(
            'Обновите серверную часть CommandX для сохранения ключей хоста.',
            'Update the CommandX backend to save host keys.',
          ),
        )
      return s ? serversApi.update(s.id, data) : serversApi.create(data)
    },
    onSuccess: (data) => {
      cache.setQueryData(['server', String(data.id)], data)
      cache.invalidateQueries({ queryKey: ['servers'] })
      cache.invalidateQueries({ queryKey: ['workspace'] })
      for (const type of ['watch', 'history', 'stats'])
        cache.removeQueries({ queryKey: [type, data.id], type: 'inactive' })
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
          if (checking || blocked || task.isPending) return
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
          <input required name="name" maxLength={120} defaultValue={s?.name} />
        </label>
        <label>
          {tr('Проект', 'Project')}
          <input
            name="project"
            maxLength={48}
            defaultValue={s?.project}
            list="known-projects"
            placeholder={tr('Необязательно', 'Optional')}
          />
        </label>
        <datalist id="known-projects">
          {[...new Set(servers.map((x) => x.project).filter(Boolean))].map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
        <div className="grid host-row">
          <label>
            {tr('Хост', 'Host')}{' '}
            <input
              name="host"
              required
              placeholder={tr('IP-адрес или домен', 'IP address or domain')}
              value={host}
              onChange={(e) => changeHost(e.target.value, port)}
            />
          </label>
          <label>
            {tr('Порт', 'Port')}{' '}
            <input
              type="number"
              name="port"
              required
              min={1}
              max={65535}
              value={port}
              onChange={(e) => changeHost(host, e.target.value)}
            />
          </label>
        </div>
        <HostIdentity
          key={endpoint}
          host={host.trim()}
          port={Number(port)}
          local={!!profile?.local_mode}
          initial={sameDestination ? s.host_key || '' : ''}
          busy={checking}
          setBlocked={setBlocked}
          setBusy={setChecking}
        />
        <label>
          {tr('Пользователь', 'User')}{' '}
          <input required name="username" defaultValue={s?.username} autoComplete="off" />
        </label>
        <label>
          {tr('Способ входа', 'Authentication')}{' '}
          <select
            value={auth}
            onChange={(e) => {
              showPassword(false)
              change(e.target.value as Server['auth_type'])
            }}
          >
            <option value="password">{tr('Пароль', 'Password')}</option>
            <option value="private_key">{tr('SSH-ключ', 'SSH key')}</option>
          </select>
        </label>
        <div className="stack" key={'credentials' + endpoint}>
          {auth === 'password' ? (
            <label>
              {tr('Пароль', 'Password')}{' '}
              <span className="ssh-password">
                <input
                  required={!sameDestination || auth !== s.auth_type}
                  name="password"
                  type={reveal ? 'text' : 'password'}
                  placeholder={
                    s?.auth_type === 'password'
                      ? tr('Оставьте пустым, чтобы сохранить пароль', 'Leave empty to keep password')
                      : undefined
                  }
                  autoComplete="new-password"
                />
                <button
                  type="button"
                  className="icon ghost"
                  aria-pressed={reveal}
                  aria-label={
                    reveal ? tr('Скрыть пароль', 'Hide password') : tr('Показать пароль', 'Show password')
                  }
                  onClick={() => showPassword(!reveal)}
                >
                  {reveal ? <EyeOff /> : <Eye />}
                </button>
              </span>
            </label>
          ) : (
            <>
              <label>
                {tr('Приватный ключ', 'Private key')}{' '}
                <textarea
                  className="mono"
                  name="private_key"
                  required={!sameDestination || auth !== s.auth_type}
                />
              </label>
              <label>
                {tr('Пароль ключа, если есть', 'Key passphrase, if set')}{' '}
                <input name="passphrase" type="password" autoComplete="new-password" />
              </label>
            </>
          )}
        </div>
        {s && (
          <small>
            {tr(
              'При смене адреса, порта, пользователя или ключа хоста введите данные входа заново. Изменение данных входа остановит фоновый сбор. Смена адреса или порта очистит историю замеров.',
              'Re-enter credentials after changing the host, host key, port or user. Credential changes stop background monitoring. Changing host or port clears the metric history.',
            )}
          </small>
        )}
        {task.isError && <Failure text={errorText(task.error)} />}
        <div className="actions">
          <button type="button" onClick={cancel}>
            {tr('Отмена', 'Cancel')}{' '}
          </button>
          <button type="submit" className="primary" disabled={task.isPending || checking || blocked}>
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
