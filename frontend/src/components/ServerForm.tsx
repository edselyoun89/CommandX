import { Eye, EyeOff } from 'lucide-react'
import { ImportHostKey } from './ImportHostKey'
import HostFingerprint from './HostFingerprint'
import apiClient from '../api/client'
import { CopyText } from '../ui'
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
  const [key, setKey] = useState(s?.host_key || '')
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
              defaultValue={s?.host}
            />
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
        {auth === 'password' ? (
          <label>
            {tr('Пароль', 'Password')}{' '}
            <span className="ssh-password">
              <input
                required={!s || auth !== s.auth_type}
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
              <textarea className="mono" name="private_key" required={!s || auth !== s.auth_type} />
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
              'При смене адреса, порта, пользователя или ключа хоста введите данные входа заново. Изменение данных входа остановит фоновый сбор. Смена адреса или порта очистит историю замеров.',
              'Re-enter credentials after changing the host, host key, port or user. Credential changes stop background monitoring. Changing host or port clears the metric history.',
            )}
          </small>
        )}
        <label>
          <span>
            {tr('Открытый ключ хоста', 'Host public key')}{' '}
            <small>
              {profile?.local_mode
                ? tr('· для проверки SSH', '· for SSH verification')
                : tr('· обязательно', '· required')}
            </small>
          </span>
          <input
            name="host_key"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            required={profile?.local_mode === false}
            maxLength={2048}
            spellCheck={false}
            autoComplete="off"
          />
        </label>
        <ImportHostKey onKey={setKey} />
        <HostFingerprint value={key} />
        <small>
          {tr(
            'В консоли провайдера на Linux выполните команду и вставьте всю строку из результата.',
            'Run this in your provider’s Linux console and paste the full output line.',
          )}
          <span className="row host-guide">
            <code>cat /etc/ssh/ssh_host_ed25519_key.pub</code>
            <CopyText text="cat /etc/ssh/ssh_host_ed25519_key.pub" />
          </span>
          {tr(
            'Перед сохранением сверьте отпечаток SHA256 с результатом второй команды.',
            'Before saving, compare the SHA256 fingerprint with the output of this command.',
          )}
          <span className="row host-guide">
            <code>ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub</code>
            <CopyText text="ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub" />
          </span>
          {profile?.local_mode &&
            !key &&
            tr(
              'Без ключа здесь вход возможен только при наличии записи в known_hosts панели.',
              'Leave blank only if the key is already in the panel’s known_hosts file.',
            )}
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
