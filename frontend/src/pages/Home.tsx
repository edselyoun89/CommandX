import { useQuery } from '@tanstack/react-query'
import api from '../api/client'
import { tr } from '../locale'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  ArrowDown,
  Server,
  Terminal,
  Folder,
  Activity,
  ShieldCheck,
  FileText,
  LockKeyhole,
  Fingerprint,
} from 'lucide-react'
import { Brand, Language, Theme, Meter } from '../ui'
import { Guide } from '../components/Guide'
import Rack from '../components/Rack'
import { useAuth } from '../hooks/useAuth'
import './Home.css'

const sample = [
  ['web-prod-01', '192.0.2.10', 32, 58, 43],
  ['api-prod-02', '192.0.2.14', 64, 72, 29],
  ['db-main-01', '192.0.2.23', 18, 46, 61],
] as const
const tabs = [
  [tr('Серверы', 'Servers'), Server],
  [tr('Терминал', 'Terminal'), Terminal],
  [tr('Файлы', 'Files'), Folder],
  [tr('Мониторинг', 'Monitoring'), Activity],
] as const
function Demo() {
  const [tab, set] = useState(0),
    [host, choose] = useState(0)
  const [name, ip, ...stats] = sample[host]
  return (
    <section className="demo" id="workspace">
      <div className="demo-top row spread wrap">
        <div className="tabs">
          {tabs.map(([label, Icon], i) => (
            <button key={label} aria-pressed={i === tab} onClick={() => set(i)}>
              <Icon />
              {label}
            </button>
          ))}
        </div>
        <span className="caption">{tr('Демо-данные', 'Demo data')}</span>
      </div>
      {tab === 0 ? (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {[
                  tr('Сервер', 'Server'),
                  tr('Статус', 'Status'),
                  tr('IP-адрес', 'IP address'),
                  'CPU',
                  'RAM',
                  tr('Диск', 'Disk'),
                  '',
                ].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sample.map(([n, h, ...data], i) => (
                <tr key={n}>
                  <td>
                    <button
                      className="text mono"
                      onClick={() => {
                        choose(i)
                        set(1)
                      }}
                    >
                      <Server />
                      {n}
                    </button>
                  </td>
                  <td>
                    <span className="state good">{tr('Доступен', 'Online')}</span>
                  </td>
                  <td className="mono">{h}</td>
                  {data.map((v, j) => (
                    <td key={j}>
                      <Meter n={v} />
                    </td>
                  ))}
                  <td>
                    <button
                      className="ghost icon"
                      aria-label={tr('Терминал ', 'Terminal ') + n}
                      onClick={() => {
                        choose(i)
                        set(1)
                      }}
                    >
                      <ArrowRight />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="demo-content" key={tab}>
          <select
            aria-label={tr('Демонстрационный сервер', 'Demo server')}
            value={host}
            onChange={(e) => choose(+e.target.value)}
          >
            {sample.map(([n], i) => (
              <option key={n} value={i}>
                {n}
              </option>
            ))}
          </select>
          {tab === 1 ? (
            <pre>
              <span>ops@{name}:~ $ </span>hostname -I
              <br />
              {ip}
              <br />
              <span>ops@{name}:~ $ </span>pwd
              <br />
              /home/ops
              <br />
              <span>ops@{name}:~ $ ▋</span>
            </pre>
          ) : tab === 2 ? (
            <div className="row wrap">
              {['deploy', 'logs', 'config', 'README.md'].map((n, i) => (
                <div className="row mono" key={n}>
                  {i === 3 ? <FileText /> : <Folder />}
                  {n}
                </div>
              ))}
            </div>
          ) : (
            <div className="row wrap">
              {stats.map((v, i) => (
                <div key={i}>
                  <p>{['CPU', 'RAM', tr('Диск', 'Disk')][i]}</p>
                  <Meter n={v} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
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
            <a href="#workspace">{tr('Интерфейс', 'Workspace')}</a>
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
          <Link className="btn" to={token ? '/servers' : '/register'}>
            {token ? tr('Панель', 'Dashboard') : tr('Регистрация', 'Sign up')}
            <ArrowRight />
          </Link>
        </header>
        <main>
          <section className="hero">
            <div>
              <div className="eyebrow">
                <i />
                {tr('Панель для Linux', 'Linux control panel')}{' '}
              </div>
              <h1>
                {tr('Управление', 'Manage')} <br />
                {tr('серверами', 'servers')}
                <span>_</span>
              </h1>
              <p>
                {tr(
                  'Подключайтесь по SSH, редактируйте файлы и следите за нагрузкой на серверы прямо в браузере.',
                  'Connect over SSH, edit files and track server load from your browser.',
                )}{' '}
              </p>
              <div className="row wrap">
                <Link to={token ? '/servers' : '/register'} className="btn primary">
                  {token ? tr('Открыть панель', 'Open dashboard') : tr('Начать работу', 'Get started')}
                  <ArrowRight />
                </Link>
                <a className="btn ghost" href="#workspace">
                  {tr('Смотреть демо', 'Explore demo')} <ArrowDown />
                </a>
              </div>
            </div>
            <Rack />
          </section>
          <Demo />
          {plans?.local === false ? (
            <section className="try-cloud">
              <div className="stack">
                <div className="eyebrow">
                  <i />
                  {tr('Тарифы CommandX', 'CommandX plans')}
                </div>
                <h2>{tr('Два своих сервера бесплатно', 'Connect two servers for free')}</h2>
                <p>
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
              <Link className="btn" to={token ? '/subscriptions' : '/register'}>
                {tr('Начать бесплатно', 'Start free')}
                <ArrowRight />
              </Link>
            </section>
          ) : plans?.local ? (
            <section className="try-cloud">
              <div className="stack">
                <div className="eyebrow">
                  <i />
                  {tr('Тестовая аренда', 'Rental sandbox')}
                </div>
                <h2>{tr('Пока нет своего сервера?', 'No server yet?')}</h2>
                <p>
                  {tr(
                    'Выберите конфигурацию, откройте консоль и загрузите файлы. На старте дадим 1 500 тестовых кредитов. Реальный VPS не создаётся.',
                    'Choose a configuration, open the console and upload files with 1,500 starter credits. This demo does not provision a real VPS.',
                  )}
                </p>
              </div>
              <Link className="btn" to={token ? '/cloud/new' : '/register?next=cloud'}>
                {tr('Собрать демо-сервер', 'Configure demo server')}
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
                      'Подключение устанавливается только с сервером, чей ключ вы добавили в known_hosts.',
                      'CommandX connects only when the server key matches your known_hosts file.',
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
