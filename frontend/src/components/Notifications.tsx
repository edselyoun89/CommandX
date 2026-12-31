import { watchLabels } from '../watchLabels'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowUpRight, Bell, BellOff, CheckCheck, Clock, CreditCard, ShieldAlert } from 'lucide-react'
import { markSeen, useWorkspace } from '../api/workspace'
import { tr as t } from '../locale'
import { Loading, Failure, Modal, date } from '../ui'

const headings: Record<string, string> = {
  ...Object.fromEntries(Object.entries(watchLabels).map(([k, v]) => ['watch_' + k, v])),
  ssh: t('Проверка SSH не прошла', 'SSH check failed'),
  expiring: t('Срок скоро истекает', 'Expires soon'),
  expired: t('Срок истёк', 'Expired'),
  review: t('Заказ на проверке', 'Order under review'),
  paid: t('Оплата получена', 'Payment received'),
  pending: t('Ожидает оплаты', 'Awaiting payment'),
  canceled: t('Оплата отменена', 'Payment canceled'),
}

export function Inbox({ close, compact = false }: { close?: () => void; compact?: boolean }) {
  const { data, isLoading, refetch } = useWorkspace()
  const cache = useQueryClient()
  const seen = useMutation({
    mutationFn: markSeen,
    onSuccess: () => cache.invalidateQueries({ queryKey: ['workspace'] }),
  })
  if (isLoading) return <Loading />
  if (!data) return <Failure retry={refetch} />
  const unread = data.events.filter((e) => !e.seen)
  const items = compact ? unread.slice(0, 3) : data.events
  return (
    <div className="inbox">
      {!compact && unread.length > 0 && (
        <button
          className="text"
          disabled={seen.isPending}
          onClick={() => seen.mutate(unread.map((e) => e.id))}
        >
          <CheckCheck />
          {t('Прочитать все', 'Mark all as read')}
        </button>
      )}
      {seen.isError && <Failure retry={() => seen.reset()} />}
      {items.length === 0 && (
        <div className="inbox-empty">
          <BellOff />
          <p>{t('Новых уведомлений нет', 'No new notifications')}</p>
          <small>
            {t(
              'Здесь появятся ошибки SSH и события мониторинга.',
              'SSH failures and monitoring events appear here.',
            )}
          </small>
        </div>
      )}
      {items.map((e) => {
        const Icon =
          e.kind === 'ssh' || e.kind.startsWith('watch_')
            ? ShieldAlert
            : e.kind.startsWith('expir')
              ? Clock
              : CreditCard
        return (
          <Link
            key={e.id}
            to={e.path}
            className={'inbox-item ' + e.severity + (e.seen ? ' seen' : '')}
            onClick={() => {
              if (!e.seen) seen.mutate([e.id])
              close?.()
            }}
          >
            <Icon />
            <div>
              <strong>{headings[e.kind]}</strong>
              <p>{e.title}</p>
              <small>{date(e.when)}</small>
            </div>
            <ArrowUpRight />
          </Link>
        )
      })}
    </div>
  )
}

export default function Notifications({ full = false }: { full?: boolean }) {
  const [open, set] = useState(false)
  const { data, isError } = useWorkspace()
  const n = data?.events.filter((x) => !x.seen).length || 0
  const title = t('Уведомления', 'Notifications')
  return (
    <>
      <button
        className={'notice-trigger ghost ' + (full ? '' : 'icon')}
        onClick={() => set(true)}
        aria-label={title + ' · ' + n}
      >
        <Bell />
        {full && title}
        {(n > 0 || isError) && <span>{isError ? '!' : n}</span>}
      </button>
      {open && (
        <Modal title={title} close={() => set(false)}>
          <Inbox close={() => set(false)} />
        </Modal>
      )}
    </>
  )
}
