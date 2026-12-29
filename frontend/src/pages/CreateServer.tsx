import { tr } from '../locale'
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Server, FolderOpen, ArrowRight } from 'lucide-react'
import { Title, Failure, Loading, useProfile, errorText } from '../ui'
import { paymentApi } from '../api/payment'
import ServerForm from '../components/ServerForm'
export default function CreateServer() {
  const [params] = useSearchParams(),
    [space, choose] = useState(params.get('type') === 'space'),
    [open, set] = useState(false),
    go = useNavigate(),
    cache = useQueryClient()
  const { data: p, isLoading, refetch } = useProfile()
  const task = useMutation({
    mutationFn: (name: string) => paymentApi.createAllocatedServer(name, 1, 1, 10),
    onSuccess: () => cache.invalidateQueries({ queryKey: ['allocatedServers'] }),
  })
  if (isLoading) return <Loading />
  if (!p) return <Failure retry={refetch} />
  return (
    <>
      <Title
        title={tr('Новое подключение', 'New connection')}
        hint={tr('Выберите, с чем будете работать.', 'Choose how to get started.')}
      />
      <div className="stack narrow">
        {p.local_mode && (
          <button className="rental-link row spread" onClick={() => go('/cloud/new')}>
            <span>{tr('Нужен сервер? Попробуйте демо-аренду', 'Need a server? Try a demo rental')}</span>
            <ArrowRight />
          </button>
        )}
        <div className="tabs">
          <button className="type-btn" aria-pressed={!space} onClick={() => choose(false)}>
            <Server />
            {tr('SSH-сервер', 'SSH server')}{' '}
          </button>
          {p.local_mode && (
            <button className="type-btn" aria-pressed={space} onClick={() => choose(true)}>
              <FolderOpen />
              {tr('Файловое пространство', 'File workspace')}{' '}
            </button>
          )}
        </div>
        {space && p.local_mode ? (
          task.isSuccess ? (
            <section className="box stack">
              <h2>{tr('Файловое пространство создано', 'File workspace created')}</h2>
              <p>{task.data.server.name}</p>
              <button className="primary" onClick={() => go('/spaces/' + task.data.server.id)}>
                {tr('Открыть папку', 'Open folder')}{' '}
              </button>
            </section>
          ) : (
            <form
              className="allocated-server-form box stack"
              onSubmit={(e) => {
                e.preventDefault()
                task.mutate(String(new FormData(e.currentTarget).get('name')).trim())
              }}
            >
              <p>
                {tr(
                  'Локальная папка на компьютере с CommandX. Можно загружать и редактировать файлы. Системная оболочка недоступна.',
                  'A local folder on the computer running CommandX. You can upload and edit files. Shell access is disabled.',
                )}{' '}
              </p>
              <label>
                {tr('Название пространства', 'Workspace name')}{' '}
                <input
                  required
                  name="name"
                  maxLength={120}
                  placeholder={tr('Рабочие файлы', 'Project files')}
                />
              </label>
              {task.isError && <Failure text={errorText(task.error)} />}
              <div className="actions">
                <button type="button" onClick={() => go('/spaces')}>
                  {tr('Отмена', 'Cancel')}{' '}
                </button>
                <button type="submit" className="primary" disabled={task.isPending}>
                  {tr('Создать', 'Create')}{' '}
                </button>
              </div>
            </form>
          )
        ) : (
          <section className="box stack">
            <h2>{tr('Подключение по SSH', 'Connect via SSH')}</h2>
            <p>
              {tr(
                'Понадобятся адрес сервера, имя пользователя и пароль или приватный ключ. Для проверки хоста сохраните его публичный ключ в файле',
                'You need a host address, username and password or private key. Save the verified public host key in',
              )}{' '}
              <code>known_hosts</code>.
            </p>
            {p.local_mode || p.has_active_subscription ? (
              <button className="primary open-form-btn" onClick={() => set(true)}>
                {tr('Ввести данные подключения', 'Enter connection details')} <ArrowRight />
              </button>
            ) : (
              <button onClick={() => go('/subscriptions')}>{tr('Выбрать подписку', 'Choose plan')}</button>
            )}
          </section>
        )}
      </div>
      {open && <ServerForm onClose={() => set(false)} onSuccess={() => go('/servers')} />}
    </>
  )
}
