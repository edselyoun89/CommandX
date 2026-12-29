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
      <Title title="Новое подключение" hint="Выберите, с чем будете работать." />
      <div className="stack narrow">
        <div className="tabs">
          <button className="type-btn" aria-pressed={!space} onClick={() => choose(false)}>
            <Server />
            SSH-сервер
          </button>
          {p.local_mode && (
            <button className="type-btn" aria-pressed={space} onClick={() => choose(true)}>
              <FolderOpen />
              Файловое пространство
            </button>
          )}
        </div>
        {space && p.local_mode ? (
          task.isSuccess ? (
            <section className="box stack">
              <h2>Файловое пространство создано</h2>
              <p>{task.data.server.name}</p>
              <button className="primary" onClick={() => go('/spaces/' + task.data.server.id)}>
                Открыть папку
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
                Локальная папка на компьютере с CommandX. Можно загружать и редактировать файлы. Системная
                оболочка недоступна.
              </p>
              <label>
                Название пространства
                <input required name="name" maxLength={120} placeholder="Рабочие файлы" />
              </label>
              {task.isError && <Failure text={errorText(task.error)} />}
              <div className="actions">
                <button type="button" onClick={() => go('/spaces')}>
                  Отмена
                </button>
                <button type="submit" className="primary" disabled={task.isPending}>
                  Создать
                </button>
              </div>
            </form>
          )
        ) : (
          <section className="box stack">
            <h2>Подключение по SSH</h2>
            <p>
              Понадобятся адрес сервера, имя пользователя и пароль или приватный ключ. Для проверки хоста
              сохраните его публичный ключ в файле <code>known_hosts</code>.
            </p>
            {p.local_mode || p.has_active_subscription ? (
              <button className="primary open-form-btn" onClick={() => set(true)}>
                Ввести данные подключения <ArrowRight />
              </button>
            ) : (
              <button onClick={() => go('/subscriptions')}>Выбрать подписку</button>
            )}
          </section>
        )}
      </div>
      {open && <ServerForm onClose={() => set(false)} onSuccess={() => go('/servers')} />}
    </>
  )
}
