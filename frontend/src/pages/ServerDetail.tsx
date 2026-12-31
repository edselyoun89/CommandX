import HostFingerprint from '../components/HostFingerprint'
import { useQueryClient } from '@tanstack/react-query'
import Diagnostics from '../components/Diagnostics'
import ServerForm from '../components/ServerForm'
import { useWorkspace } from '../api/workspace'
import { tr } from '../locale'
import { lazy, Suspense, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Terminal, Folder, ChartLine, Boxes, Plug, MessageSquare } from 'lucide-react'
import { serversApi } from '../api/servers'
import { useSpaces, Loading, Failure, Title, CopyText, errorText } from '../ui'
const Console = lazy(() => import('../components/Console'))
const Files = lazy(() => import('../components/FileManager'))
const Monitoring = lazy(() => import('../components/Monitoring'))
const Packages = lazy(() => import('../components/PackagesManager'))
const Assistant = lazy(() => import('../components/AIAssistant'))
const tabs = [
  ['console', tr('Консоль', 'Console'), Terminal],
  ['files', tr('Файлы', 'Files'), Folder],
  ['monitoring', tr('Мониторинг', 'Monitoring'), ChartLine],
  ['diagnostics', tr('Диагностика', 'Diagnostics'), Plug],
  ['packages', tr('Пакеты', 'Packages'), Boxes],
] as const
export default function Detail({ serverType = 'ssh' }: { serverType?: 'allocated' | 'ssh' }) {
  const id = Number(useParams().id)
  const [params, set] = useSearchParams()
  const local = serverType === 'allocated'
  const tab = local ? 'files' : tabs.find(([name]) => name === params.get('tab'))?.[0] || 'console'
  const [assistant, show] = useState(false)
  const cache = useQueryClient()
  const workspace = useWorkspace()
  const locked = !local && workspace.data?.locked.includes(id)
  const [editing, edit] = useState(false)
  const [testing, start] = useState(false),
    [result, save] = useState<{ success: boolean; message: string }>()
  const ssh = useQuery({
    queryKey: ['server', String(id)],
    refetchInterval: tab === 'monitoring' ? 30000 : false,
    queryFn: () => serversApi.get(id),
    enabled: !local,
  })
  const spaces = useSpaces(local)
  const query = local ? spaces : ssh
  const host = local ? spaces.data?.find((s) => s.id === id) : ssh.data
  async function test() {
    start(true)
    save(undefined)
    try {
      const result = await serversApi.testConnection(id)
      await Promise.all([
        ssh.refetch(),
        cache.invalidateQueries({ queryKey: ['watch', id] }),
        cache.invalidateQueries({ queryKey: ['stats', id] }),
        cache.invalidateQueries({ queryKey: ['servers'] }),
        cache.invalidateQueries({ queryKey: ['workspace'] }),
      ])
      save(result)
    } catch (e) {
      save({ success: false, message: errorText(e) })
    } finally {
      start(false)
    }
  }
  return (
    <div className="stack server-detail" key={serverType + id}>
      <Link className="row muted" to={local ? '/spaces' : '/servers'}>
        <ArrowLeft />
        {local ? tr('Файловые пространства', 'File workspaces') : tr('Мои серверы', 'My servers')}
      </Link>
      {query.isLoading ? (
        <Loading />
      ) : !host ? (
        <Failure text={tr('Ресурс недоступен', 'Resource unavailable')} retry={query.refetch} />
      ) : (
        <>
          <Title title={host.name}>
            <div className="row wrap">
              {!local && (
                <button className="test-btn" onClick={test} disabled={testing || !host.is_active || locked}>
                  <Plug />
                  {testing ? tr('Проверяем…', 'Checking…') : tr('Проверить SSH', 'Test SSH')}
                </button>
              )}
              {workspace.data?.assistant && (
                <button onClick={() => show(true)}>
                  <MessageSquare />
                  {tr('Помощник', 'Assistant')}{' '}
                </button>
              )}
            </div>
          </Title>
          <div className="row wrap host-info">
            {(!local || !host.is_active) && (
              <span
                className={
                  'state ' +
                  (host.is_active && ssh.data?.check_code === 'ok'
                    ? 'good'
                    : ssh.data?.checked_at && host.is_active
                      ? 'bad'
                      : '')
                }
              >
                {!host.is_active
                  ? tr('Доступ отключён', 'Access disabled')
                  : !ssh.data?.checked_at
                    ? tr('SSH не проверен', 'SSH not checked')
                    : ssh.data.check_code === 'ok'
                      ? tr('Последняя проверка SSH успешна', 'Last SSH check passed')
                      : tr('Ошибка SSH', 'SSH check failed')}
              </span>
            )}
            {local ? (
              <span>{tr('Локальное хранилище', 'Local storage')}</span>
            ) : (
              <span className="mono row">
                {host.username}@{host.host}:{host.port}
                <CopyText text={host.username + '@' + host.host + ':' + host.port} />
              </span>
            )}
          </div>
          {editing && ssh.data && (
            <ServerForm
              server={ssh.data}
              onClose={() => edit(false)}
              onSuccess={() => {
                edit(false)
                save(undefined)
              }}
            />
          )}
          {!local &&
            ssh.data &&
            !locked &&
            (result || tab === 'diagnostics') &&
            (ssh.data.checked_at || result) && (
              <Diagnostics
                code={
                  result && !result.success && ssh.data.check_code === 'ok'
                    ? 'transport'
                    : ssh.data.check_code
                }
                stamp={ssh.data.checked_at}
                ms={ssh.data.check_ms}
                message={result?.message}
                edit={() => edit(true)}
              />
            )}
          {!local && (
            <div className="tabs">
              {tabs.map(([v, label, Icon]) => (
                <button key={v} aria-pressed={tab === v} onClick={() => set({ tab: v })}>
                  <Icon />
                  {label}
                </button>
              ))}
            </div>
          )}
          <Suspense fallback={<Loading />}>
            {locked ? (
              <Link className="orange" to="/subscriptions">
                {tr(
                  'Подключение сохранено. Выберите тариф, чтобы восстановить доступ.',
                  'Connection saved. Choose a plan to restore access.',
                )}
              </Link>
            ) : tab === 'diagnostics' ? (
              <section className="box stack">
                <HostFingerprint value={ssh.data?.host_key || ''} />
                <h2>{tr('Как проверить подключение', 'Check your connection')}</h2>
                <p>
                  {tr(
                    'Сверьте адрес, порт и открытый ключ хоста. Затем нажмите «Проверить SSH». Проверка выполняет вход без запуска команд.',
                    'Verify the address, port and host public key. Select Test SSH to check login without running commands.',
                  )}
                </p>
                <button onClick={() => edit(true)}>{tr('Изменить подключение', 'Edit connection')}</button>
              </section>
            ) : !host.is_active ? (
              <p>
                {tr(
                  'Чтобы начать работу, включите ресурс в списке.',
                  'Enable this resource in the list to get started.',
                )}
              </p>
            ) : tab === 'console' ? (
              <Console serverId={id} />
            ) : tab === 'files' ? (
              <Files serverId={id} serverType={serverType} />
            ) : tab === 'monitoring' ? (
              <Monitoring key={id} serverId={id} verified={ssh.data?.check_code === 'ok'} />
            ) : (
              <Packages serverId={id} />
            )}
          </Suspense>
          <Suspense fallback={null}>
            {assistant && <Assistant serverType={serverType} serverId={id} close={() => show(false)} />}
          </Suspense>
        </>
      )}
    </div>
  )
}
