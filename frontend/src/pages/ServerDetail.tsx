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
  ['packages', tr('Пакеты', 'Packages'), Boxes],
] as const
export default function Detail({ serverType = 'ssh' }: { serverType?: 'allocated' | 'ssh' }) {
  const id = Number(useParams().id)
  const [params, set] = useSearchParams()
  const local = serverType === 'allocated'
  const tab = local ? 'files' : tabs.find(([name]) => name === params.get('tab'))?.[0] || 'console'
  const [assistant, show] = useState(false)
  const [testing, start] = useState(false),
    [result, save] = useState<{ success: boolean; message: string }>()
  const ssh = useQuery({
    queryKey: ['server', String(id)],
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
      save(await serversApi.testConnection(id))
    } catch (e) {
      save({ success: false, message: errorText(e) })
    } finally {
      start(false)
    }
  }
  return (
    <div className="stack" key={serverType + id}>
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
                <button className="test-btn" onClick={test} disabled={testing || !host.is_active}>
                  <Plug />
                  {testing ? tr('Проверяем…', 'Checking…') : tr('Проверить SSH', 'Test SSH')}
                </button>
              )}
              <button onClick={() => show(true)}>
                <MessageSquare />
                {tr('Помощник', 'Assistant')}{' '}
              </button>
            </div>
          </Title>
          <div className="row wrap host-info">
            <span className={'state ' + (host.is_active ? 'good' : '')}>
              {host.is_active ? tr('Включён', 'Enabled') : tr('Отключён', 'Disabled')}
            </span>
            {local ? (
              <span>{tr('Локальное хранилище', 'Local storage')}</span>
            ) : (
              <span className="mono row">
                {host.username}@{host.host}:{host.port}
                <CopyText text={host.username + '@' + host.host + ':' + host.port} />
              </span>
            )}
          </div>
          {result && <p role={result.success ? 'status' : 'alert'}>{result.message}</p>}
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
            {!host.is_active ? (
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
              <Monitoring serverId={id} />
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
