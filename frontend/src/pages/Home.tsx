import { useQuery } from '@tanstack/react-query'
import api from '../api/client'
import { tr } from '../locale'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  ArrowDown,
  Terminal,
  Activity,
  Folder,
  ShieldCheck,
  LockKeyhole,
  Fingerprint,
} from 'lucide-react'
import { Brand, Language, Theme } from '../ui'
import { Guide } from '../components/Guide'
import Orbit from '../components/Orbit'
import { useAuth } from '../hooks/useAuth'
import './Home.css'

export default function Home() {
  const { data: plans } = useQuery({
    queryKey: ['publicPlans'],
    queryFn: async () =>
      (
        await api.get<{
          local: boolean
          limits: Record<string, number>
          prices: Record<string, string>
          days: number
        }>('/billing/plans/')
      ).data,
    staleTime: 60000,
  })
  const { token } = useAuth(),
    [guide, set] = useState(false)
  return (
    <div className="landing">
      <div className="frame">
        <header className="land-head row">
          <Brand />
          <nav className="row">
            <a href="#plans">{tr('Тарифы', 'Plans')}</a>
            <a href="#workspace">{tr('Возможности', 'Features')}</a>
            <a href="#protection">{tr('Безопасность', 'Security')}</a>
            <button className="text" onClick={() => set(true)}>
              {tr('Справка', 'Help')}{' '}
            </button>
          </nav>
          <div className="row switches">
            <Language />
            <Theme />
          </div>
          {!token && (
            <Link className="enter" to="/login">
              {tr('Войти', 'Sign in')}{' '}
            </Link>
          )}
          <Link className="btn" to={token ? '/overview' : '/register'}>
            {token ? tr('Панель', 'Dashboard') : tr('Регистрация', 'Sign up')}
            <ArrowRight />
          </Link>
        </header>
        <main>
          <section className="hero">
            <div>
              <div className="eyebrow">
                <i />
                {tr('Панель управления Linux', 'Linux workspace')}{' '}
              </div>
              <h1>
                {tr('Все серверы.', 'Your servers.')}
                <br />
                <span>{tr('Одна точка.', 'One place.')}</span>
              </h1>
              <p>
                {tr(
                  'Соберите серверы сайтов, ботов и API в одной панели. Работайте по SSH, меняйте файлы и следите за нагрузкой.',
                  'Group websites, bots and APIs by project. Open a terminal, edit files and check server load in your browser.',
                )}{' '}
              </p>
              <div className="row wrap">
                <Link to={token ? '/overview' : '/register'} className="btn primary">
                  {token ? tr('Открыть панель', 'Open dashboard') : tr('Начать работу', 'Get started')}
                  <ArrowRight />
                </Link>
                <a className="btn ghost" href="#workspace">
                  {tr('Что внутри', 'Features')} <ArrowDown />
                </a>
              </div>
            </div>
            <Orbit />
          </section>
          <section className="home-tools" id="workspace">
            {(
              [
                [
                  Terminal,
                  tr('Терминал', 'Terminal'),
                  tr(
                    'Выполняйте команды по SSH. Проверяйте ключ хоста и разбирайте ошибки входа.',
                    'Run commands over SSH, verify host keys and diagnose sign-in errors.',
                  ),
                ],
                [
                  Folder,
                  tr('Файлы', 'Files'),
                  tr(
                    'Загружайте файлы и редактируйте конфигурацию проекта на сервере.',
                    'Upload files and edit your project configuration on the server.',
                  ),
                ],
                [
                  Activity,
                  tr('Мониторинг', 'Monitoring'),
                  tr(
                    'Следите за загрузкой процессора, памяти и диска по последним замерам.',
                    'Track CPU, memory and disk usage from the latest measurements.',
                  ),
                ],
              ] as const
            ).map(([Icon, title, body]) => (
              <article key={title}>
                <Icon />
                <h2>{title}</h2>
                <p>{body}</p>
              </article>
            ))}
          </section>
          {plans ? (
            <section id="plans" className="try-cloud">
              <div className="stack">
                <div className="eyebrow">
                  <i />
                  {tr('Тарифы CommandX', 'CommandX plans')}
                </div>
                <h2>
                  {plans.local
                    ? tr('Локально — без лимита серверов', 'Unlimited servers locally')
                    : tr('Два своих сервера бесплатно', 'Connect two servers for free')}
                </h2>
                <p>
                  {plans.local && tr('В облачной версии · ', 'Hosted plans · ')}
                  {['pro', 'plus']
                    .map(
                      (k) =>
                        k.toUpperCase() +
                        ' · ' +
                        plans.limits[k] +
                        tr(' серверов за ', ' servers for ') +
                        Number(plans.prices[k]) +
                        ' ₽',
                    )
                    .join(' / ')}{' '}
                  {tr(
                    'за 30 дней. Аренда VPS оплачивается отдельно после проверки аккаунта.',
                    'per 30 days. VPS rental is billed separately after account verification.',
                  )}
                </p>
              </div>
              <Link className="btn" to={token ? '/billing' : '/register'}>
                {token ? tr('Все тарифы', 'View plans') : tr('Начать бесплатно', 'Start free')}
                <ArrowRight />
              </Link>
            </section>
          ) : null}
          <section id="protection" className="protection">
            <div>
              <div className="eyebrow">
                <i />
                {tr('Безопасность', 'Security')}{' '}
              </div>
              <h2>{tr('Контроль доступа', 'Access control')}</h2>
            </div>
            <div>
              {(
                [
                  [
                    ShieldCheck,
                    tr('Проверка хоста', 'Host verification'),
                    tr(
                      'Перед входом CommandX сверяет ключ сервера с сохранённым открытым ключом хоста.',
                      'CommandX verifies the server against its saved host public key before signing in.',
                    ),
                  ],
                  [
                    LockKeyhole,
                    tr('Шифрование данных', 'Data encryption'),
                    tr(
                      'Пароли и приватные ключи SSH сохраняются в базе в зашифрованном виде.',
                      'SSH passwords and private keys are encrypted in the database.',
                    ),
                  ],
                  [
                    Fingerprint,
                    tr('Второй фактор', 'Second factor'),
                    tr(
                      'Включите одноразовые коды в профиле. При необходимости завершите все сеансы.',
                      'Enable one-time codes in your profile. End all sessions whenever needed.',
                    ),
                  ],
                ] as const
              ).map(([Icon, t, p]) => (
                <article key={String(t)}>
                  <Icon />
                  <div>
                    <h3>{String(t)}</h3>
                    <p>{String(p)}</p>
                  </div>
                </article>
              ))}
            </div>
          </section>
        </main>
        <footer className="row spread">
          <Brand />
          <button className="text" onClick={() => set(true)}>
            {tr('Начало работы', 'Getting started')} <ArrowRight />
          </button>
        </footer>
      </div>
      {guide && <Guide close={() => set(false)} />}
    </div>
  )
}
