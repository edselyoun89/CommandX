import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Activity, Settings2 } from 'lucide-react'
import api from '../api/client'
import { tr as t } from '../locale'
import { date, errorText, Failure, Modal } from '../ui'
import { watchLabels } from '../watchLabels'

const thresholds = { cpu: 'CPU', memory: t('Память', 'Memory'), disk: t('Диск', 'Disk') }
type Field = keyof typeof thresholds
type Options = Record<Field | 'interval', number>
type State = {
  config: Options | null
  last: string | null
  next: string | null
  status: string
  alerts: Field[]
  events: { id: number; kind: string; value: number | null; created_at: string }[]
}

export function Watch({ id, verified }: { id: number; verified: boolean }) {
  const cache = useQueryClient()
  const [open, show] = useState(false)
  const path = '/servers/' + id + '/watch/'
  const key = ['watch', id]
  const info = useQuery({
    queryKey: key,
    queryFn: async () => (await api.get<State>(path)).data,
    refetchInterval: (q) => (q.state.data?.config ? 15000 : false),
    retry: false,
  })
  const save = useMutation({
    mutationFn: async (config: Options | null) =>
      (config ? await api.post<State>(path, config) : await api.delete<State>(path)).data,
    onSuccess: (data) => {
      cache.setQueryData(key, data)
      cache.invalidateQueries({ queryKey: ['workspace'] })
      show(false)
    },
  })
  if (info.isError) return <Failure text={errorText(info.error)} retry={info.refetch} />
  if (!info.data) return null
  const { config, last, next, status, events, alerts } = info.data
  const stale = next && Date.now() > Date.parse(next) + 120000
  const paused = config && !next
  const summary = !config
    ? t('Выключен', 'Off')
    : paused
      ? t('Остановлен. Проверьте SSH и доступность метрик.', 'Stopped. Check SSH and metrics.')
      : stale
        ? t('Нет новых замеров. Проверьте фоновый процесс.', 'Readings overdue. Check the monitoring worker.')
        : !last
          ? t('Ожидаем первый замер', 'Waiting for the first reading')
          : status !== 'ok'
            ? t('Последний замер не удался', 'Last reading failed')
            : t('Интервал', 'Interval') + ' · ' + config.interval + t(' мин', ' min')
  return (
    <section className="box watch-panel">
      <div className="row spread wrap">
        <div>
          <h3 className="row">
            <Activity />
            {t('Фоновый мониторинг', 'Background monitoring')}
          </h3>
          <small className={paused || stale || (status && status !== 'ok') ? 'orange' : ''}>
            {summary}
            {last && ' · ' + date(last)}
          </small>
        </div>
        <button
          className="watch-edit"
          onClick={() => {
            save.reset()
            show(true)
          }}
          disabled={!verified && !config}
        >
          <Settings2 />
          {config ? t('Настроить', 'Configure') : t('Включить', 'Enable')}
        </button>
      </div>
      {!verified && (
        <p>
          {t(
            'Для включения нажмите «Проверить SSH» и дождитесь успешного входа.',
            'Select Test SSH and wait for a successful login before enabling monitoring.',
          )}
        </p>
      )}
      {config && (
        <div className="row wrap watch-limits">
          {(Object.keys(thresholds) as Field[]).map((k) => (
            <span key={k} className={alerts.includes(k) ? 'orange' : ''}>
              {thresholds[k]} ≥ {config[k]}%
            </span>
          ))}
        </div>
      )}
      {!!events.length && (
        <details>
          <summary>
            {t('События за 7 дней', 'Events in the last 7 days')} · {events.length}
          </summary>
          {events.map((e) => (
            <div key={e.id} className="row spread wrap watch-event">
              <span>
                {watchLabels[e.kind]}
                {e.value != null ? ' · ' + e.value + '%' : ''}
              </span>
              <small>{date(e.created_at)}</small>
            </div>
          ))}
        </details>
      )}
      {open && (
        <Modal
          title={t('Фоновый мониторинг', 'Background monitoring')}
          close={() => {
            if (!save.isPending) show(false)
          }}
        >
          <form
            className="stack watch-form"
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              save.mutate({
                interval: Number(f.get('interval')),
                cpu: Number(f.get('cpu')),
                memory: Number(f.get('memory')),
                disk: Number(f.get('disk')),
              })
            }}
          >
            <p>
              {t(
                'Пока CommandX запущен, панель собирает показатели Linux через SSH даже при закрытой вкладке. При пересечении порога придёт уведомление в панели.',
                'While CommandX runs, it collects Linux metrics over SSH even with this tab closed. Crossing a threshold triggers an in-app notification.',
              )}
            </p>
            <label>
              {t('Период опроса', 'Check interval')}
              <select name="interval" defaultValue={config?.interval ?? 5}>
                {[1, 5, 15].map((m) => (
                  <option key={m} value={m}>
                    {m}
                    {t(' мин', ' min')}
                  </option>
                ))}
              </select>
            </label>
            <div className="watch-grid">
              {(Object.keys(thresholds) as Field[]).map((k) => (
                <label key={k}>
                  {thresholds[k]}, %
                  <input
                    type="number"
                    min="1"
                    max="100"
                    required
                    name={k}
                    defaultValue={config?.[k] ?? (k === 'disk' ? 85 : 90)}
                  />
                </label>
              ))}
            </div>
            <small>
              {t(
                'При ошибке входа или изменении ключа автоматические подключения прекращаются. Для возобновления проверьте SSH и сохраните настройки заново.',
                'Login or host key failures stop background checks. Test SSH and save your settings again to resume.',
              )}
            </small>
            {save.isError && <Failure text={errorText(save.error)} />}
            <div className="row wrap spread">
              {config ? (
                <button
                  type="button"
                  className="watch-stop"
                  disabled={save.isPending}
                  onClick={() => save.mutate(null)}
                >
                  {t('Отключить', 'Disable')}
                </button>
              ) : (
                <button type="button" disabled={save.isPending} onClick={() => show(false)}>
                  {t('Отмена', 'Cancel')}
                </button>
              )}
              <button type="submit" className="primary" disabled={!verified || save.isPending}>
                {config ? t('Сохранить', 'Save') : t('Включить сбор', 'Start monitoring')}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  )
}
