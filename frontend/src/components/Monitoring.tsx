import { tr, locale } from '../locale'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, ResponsiveContainer } from 'recharts'
import { Watch } from './Watch'
import { Download } from 'lucide-react'
import { serversApi, type MetricData } from '../api/servers'
import { Loading, Failure, Empty, errorText } from '../ui'
const fields = [
  ['cpu_percent', tr('Процессор', 'CPU'), '--accent'],
  ['memory_percent', tr('Оперативная память', 'Memory'), '--blue'],
  ['disk_percent', tr('Диск', 'Disk'), '--green'],
] as const
function download(rows: MetricData[], id: number) {
  const keys: (keyof MetricData)[] = [
    'timestamp',
    'cpu_percent',
    'memory_percent',
    'disk_percent',
    'memory_used_mb',
    'memory_total_mb',
    'disk_used_gb',
    'disk_total_gb',
  ]
  const lines = [
    keys.join(','),
    ...rows.map((row) =>
      keys.map((k) => (k === 'timestamp' ? new Date(row.timestamp).toISOString() : (row[k] ?? ''))).join(','),
    ),
  ]
  const link = document.createElement('a')
  link.download = 'commandx-' + id + '-' + new Date().toISOString().slice(0, 10) + '.csv'
  link.href = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }))
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
export default function Monitoring({ serverId: id, verified }: { serverId: number; verified: boolean }) {
  const [hours, set] = useState(1),
    [live, toggle] = useState(true)
  const stats = useQuery({
    queryKey: ['stats', id],
    queryFn: () => serversApi.getDetailedStats(id),
    enabled: verified && live,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchInterval: (q) => (live && !q.state.error ? 5000 : false),
    retry: false,
  })
  const history = useQuery({
    queryKey: ['history', id, hours],
    queryFn: () => serversApi.getMetricsHistory(id, hours),
    refetchInterval: live ? 30000 : false,
    enabled: live,
  })
  const points = (history.data || []).map((sample) => ({
    ...sample,
    time: new Date(sample.timestamp).toLocaleTimeString(locale, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }),
  }))
  return (
    <div className="stack">
      <div className="row spread wrap">
        <h2>{tr('Нагрузка', 'Utilization')}</h2>
        <div className="row wrap">
          <button
            type="button"
            disabled={!history.data?.length}
            onClick={() => download(history.data || [], id)}
          >
            <Download />
            CSV
          </button>
          <button aria-pressed={live} onClick={() => toggle(!live)}>
            {live ? tr('Приостановить', 'Pause') : tr('Возобновить', 'Resume')}
          </button>
          <select
            disabled={!live}
            value={hours}
            onChange={(e) => set(Number(e.target.value))}
            aria-label={tr('Интервал', 'Time range')}
          >
            {[0.5, 1, 3, 6, 12, 24].map((h) => (
              <option value={h} key={h}>
                {h === 0.5 ? tr('30 мин', '30 min') : h + tr(' ч', ' h')}
              </option>
            ))}
          </select>
        </div>
      </div>
      <Watch id={id} verified={verified} />
      {!verified ? null : stats.isError ? (
        <Failure text={errorText(stats.error)} retry={stats.refetch} />
      ) : stats.isLoading ? (
        <Loading />
      ) : (
        <div className="counts">
          {fields.map(([key, label, color]) => (
            <div key={key}>
              <span style={{ color: 'var(' + color + ')' }}>{label}</span>
              <b>{stats.data?.[key] == null ? '—' : stats.data[key].toFixed(1) + '%'}</b>
            </div>
          ))}
        </div>
      )}
      {history.isError ? (
        <Failure retry={history.refetch} />
      ) : history.isLoading ? (
        <Loading />
      ) : !points.length ? (
        <Empty
          title={tr('История пока пуста', 'No history yet')}
          hint={tr(
            'График появится после первых замеров.',
            'The chart will appear after the first readings.',
          )}
        />
      ) : (
        <div className="box chart">
          <ResponsiveContainer width="100%" height={280}>
            <LineChart data={points}>
              <CartesianGrid stroke="var(--line)" vertical={false} />
              <XAxis dataKey="time" minTickGap={45} />
              <YAxis width={42} domain={[0, 100]} unit="%" />
              <Tooltip contentStyle={{ background: 'var(--panel)', borderColor: 'var(--edge)' }} />
              {fields.map(([key, label, color]) => (
                <Line
                  key={key}
                  dataKey={key}
                  name={label}
                  stroke={'var(' + color + ')'}
                  strokeWidth={2}
                  dot={points.length === 1}
                  isAnimationActive={false}
                  unit="%"
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
      <p>
        {stats.isError && verified
          ? tr('Опрос остановлен из-за ошибки.', 'Polling stopped after an error.')
          : !verified
            ? null
            : live
              ? tr(
                  'Текущая нагрузка обновляется каждые 5 секунд, график — каждые 30 секунд.',
                  'Usage refreshes every 5 seconds and the chart every 30 seconds.',
                )
              : tr('Обновление вкладки приостановлено.', 'Tab refresh paused.')}
      </p>
    </div>
  )
}
