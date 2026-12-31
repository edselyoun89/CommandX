import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ChevronDown, Minus, Plus, Server, Terminal, Activity, Folder } from 'lucide-react'
import { tr as t } from '../locale'
import { rub } from './money'

const steps = [
  {
    icon: Server,
    name: t('Подключите сервер', 'Connect a server'),
    detail: t(
      'Введите адрес, порт и пользователя. Сверьте ключ хоста в консоли провайдера и сохраните подключение в проекте.',
      'Enter the address, port and username. Verify the host key in your provider console and save the connection to a project.',
    ),
    code: 'SSH',
  },
  {
    icon: Terminal,
    name: t('Откройте терминал', 'Open a terminal'),
    detail: t(
      'Запускайте команды для выбранного сервера. Поиск по выводу поможет найти ошибку, а полноэкранный режим оставит больше места для логов.',
      'Run commands on the selected server. Search the output for errors or switch to full screen to inspect logs.',
    ),
    code: 'CLI',
  },
  {
    icon: Folder,
    name: t('Измените конфигурацию', 'Edit configuration'),
    detail: t(
      'Найдите файл по имени, скачайте копию перед изменением и откройте редактор с подсветкой кода.',
      'Find a file by name, download a copy before making changes and open the editor with syntax highlighting.',
    ),
    code: 'SFTP',
  },
  {
    icon: Activity,
    name: t('Настройте наблюдение', 'Set up monitoring'),
    detail: t(
      'Выберите интервал и пороги нагрузки для процессора, памяти и диска. При превышении порога откройте график прямо из уведомления.',
      'Choose an interval and thresholds for CPU, memory and disk usage. Open the chart from a threshold notification.',
    ),
    code: 'CPU',
  },
]
export function Workflow({ signed }: { signed: boolean }) {
  const [active, set] = useState(0)
  const Icon = steps[active].icon
  return (
    <section className="journey" id="workspace">
      <div className="journey-text">
        <div className="eyebrow">
          <i />
          {t('Возможности', 'Features')}
        </div>
        <h2>{t('От первого входа до поиска сбоя', 'From first login to troubleshooting')}</h2>
        {steps.map(({ name, detail }, i) => (
          <div className="journey-step" key={name}>
            <button className="ghost" aria-expanded={active === i} onClick={() => set(i)}>
              <span>0{i + 1}</span>
              {name}
              {i === active ? <Minus /> : <Plus />}
            </button>
            {active === i && <p>{detail}</p>}
          </div>
        ))}
        <Link className="btn primary" to={signed ? '/servers/create' : '/register'}>
          {signed ? t('Добавить сервер', 'Add server') : t('Создать аккаунт', 'Create account')}
          <ArrowRight />
        </Link>
      </div>
      <div className="blueprint" aria-hidden="true">
        <svg viewBox="0 0 540 472" fill="none" stroke="currentColor">
          <defs>
            <pattern id="grid" width="18" height="18" patternUnits="userSpaceOnUse">
              <circle cx="1" cy="1" r=".7" stroke="none" fill="currentColor" />
            </pattern>
          </defs>
          <rect width="540" height="472" fill="url(#grid)" opacity=".36" stroke="none" />
          <g strokeDasharray="3 7" opacity=".58">
            <path d="M56 126v215m428-215v215M270 25v420M16 236h508" />
          </g>
          <ellipse cx="270" cy="245" rx="253" ry="107" transform="rotate(-27 270 245)" opacity=".36" />
          {[3, 2, 1, 0].map((i) => (
            <g
              key={i}
              className={i === active ? 'deck lit' : 'deck'}
              transform={'translate(0 ' + i * 59 + ')'}
            >
              <path d="M90 140v24l180 90 180-90v-24l-180 88Z" fill="var(--high)" />
              <path d="m90 140 180-90 180 90-180 90Z" fill="var(--panel)" />
              <path d="m109 140 161-80 161 80-161 80Z" opacity=".5" />
              <path d="M270 230v23m-161-94 72 36" strokeWidth="2" />
              {[0, 1, 2].map((n) => (
                <circle key={n} cx={413 + n * 10} cy={169 - n * 5} r="2" fill="currentColor" />
              ))}
            </g>
          ))}
          <path className="orbit-trace" d="M44 360Q110 441 360 262T495 130" strokeDasharray="5 6" />
          <g key={active} className="deck-icon">
            <Icon x="239" y="106" width="62" height="62" strokeWidth="1.25" />
          </g>
          <text x="23" y="32" fill="currentColor" stroke="none" fontSize="13">
            0{active + 1} / {steps[active].code}
          </text>
        </svg>
      </div>
    </section>
  )
}
type Plans = { limits: Record<string, number>; prices: Record<string, string>; local: boolean; days: number }
export function PlanFinder({ plans, signed }: { plans: Plans; signed: boolean }) {
  const [qty, count] = useState(2),
    [rent, want] = useState(false)
  const tiers = ['free', 'pro', 'plus']
  const best = tiers.find((p) => qty <= plans.limits[p] && (!rent || p !== 'free'))
  return (
    <section className="plan-finder" id="plans">
      <div>
        <div className="eyebrow">
          <i />
          {t('Тарифы облачной панели', 'Hosted plans')}
        </div>
        <h2>{t('Сколько у вас серверов?', 'How many servers do you have?')}</h2>
        <label className="qty">
          <span>
            {t('Свои SSH-серверы', 'Your SSH servers')} <b>{qty}</b>
          </span>
          <input
            aria-label={t('Число своих серверов', 'Personal server count')}
            type="range"
            min="0"
            max={plans.limits.plus}
            value={qty}
            onChange={(e) => count(Number(e.target.value))}
          />
        </label>
        <label className="row rent-check">
          <input type="checkbox" checked={rent} onChange={(e) => want(e.target.checked)} />
          {t('Хочу арендовать VPS', 'I want to rent a VPS')}
        </label>
        <p>
          {t(
            'Аренда оплачивается отдельно после проверки аккаунта. Локально свои серверы можно подключать без ограничений.',
            'Rentals are billed separately after account verification. Local connections are unlimited.',
          )}
        </p>
      </div>
      <div className="pick-price" aria-live="polite">
        {tiers.map((p) => (
          <div key={p} className={'row ' + (p === best ? 'chosen' : '')}>
            <b>{p.toUpperCase()}</b>
            <span>
              {t('до ', 'up to ')}
              {plans.limits[p]} SSH
            </span>
            <strong>{rub(plans.prices[p] || '0')}</strong>
          </div>
        ))}
        <small>
          {t('Цена за ', 'Price for ')}
          {plans.days}
          {t(' дней. Продление вручную.', ' days. Manual renewal.')}
        </small>
        <Link className="btn primary" to={signed ? '/billing' : '/register?next=/billing'}>
          {t('Посмотреть условия', 'Review terms')} · {best?.toUpperCase()}
          <ArrowRight />
        </Link>
      </div>
    </section>
  )
}
const faq = [
  [
    t('Можно подключить уже работающий сервер?', 'Can I use a server I already own?'),
    t(
      'Да. Нужны доступ по SSH и данные для входа. На сервере не требуется устанавливать агент CommandX.',
      'Yes. You need SSH access and login details. No CommandX agent is required on the server.',
    ),
  ],
  [
    t('Где взять открытый ключ хоста?', 'Where do I find the host public key?'),
    t(
      'В консоли провайдера откройте /etc/ssh/ssh_host_ed25519_key.pub. Это ключ сервера. Для входа по ключу понадобится ещё ваш личный приватный ключ.',
      'Open /etc/ssh/ssh_host_ed25519_key.pub in your provider console. This identifies the server. Key-based login also requires your personal private key.',
    ),
  ],
  [
    t('Будут ли приходить уведомления при закрытой вкладке?', 'What happens when I close the tab?'),
    t(
      'При включённом наблюдении замеры продолжатся, пока работает серверная часть CommandX. Уведомления можно прочитать при следующем входе.',
      'Monitoring continues while the CommandX backend is running. Read the notifications when you next sign in.',
    ),
  ],
  [
    t('Что будет после окончания подписки?', 'What happens when my plan ends?'),
    t(
      'В облачной панели останутся доступны первые два подключения. Остальные сохранятся. Оплаченные VPS продолжат работать до конца срока аренды.',
      'The first two hosted connections remain available. Others stay saved. Paid VPS instances continue until their rentals expire.',
    ),
  ],
]
export function Questions({ signed }: { signed: boolean }) {
  return (
    <>
      <section className="questions" id="faq">
        <h2>{t('Частые вопросы', 'Common questions')}</h2>
        <div>
          {faq.map(([q, a]) => (
            <details key={q}>
              <summary>
                {q}
                <ChevronDown />
              </summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>
      <div className="join row spread wrap">
        <h2>
          {signed
            ? t('Вернуться к серверам', 'Back to your servers')
            : t('Подключите первый сервер', 'Connect your first server')}
        </h2>
        <Link className="btn primary" to={signed ? '/overview' : '/register'}>
          {signed ? t('Открыть панель', 'Open dashboard') : t('Начать бесплатно', 'Start free')}
          <ArrowRight />
        </Link>
      </div>
    </>
  )
}
