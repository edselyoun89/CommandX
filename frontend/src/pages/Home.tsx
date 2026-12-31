import { useQuery } from '@tanstack/react-query'
import api from '../api/client'
import { tr } from '../locale'
import { Suspense, useLayoutEffect, useState } from 'react'
import { Link, Outlet, useLocation } from 'react-router-dom'
import { ArrowRight, ArrowDown, Menu, ShieldCheck, LockKeyhole, Fingerprint } from 'lucide-react'
import { Workflow, PlanFinder, Questions } from './Discover'
import { Brand, Language, Theme, Loading, Modal } from '../ui'
import { Guide } from '../components/Guide'
import Orbit from '../components/Orbit'
import { useAuth } from '../hooks/useAuth'
import './Home.css'

export default function PublicLayout() {
  const { pathname } = useLocation()
  const landing = pathname === '/'
  useLayoutEffect(() => {
    if (pathname !== '/') window.scrollTo({ top: 0, behavior: 'instant' })
  }, [pathname])
  const { data: plans } = useQuery({
    queryKey: ['publicPlans'],
    enabled: landing,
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
  const [menu, toggle] = useState(false)
  const sections = (
    <>
      <a href="#workspace">{tr('Возможности', 'Features')}</a>
      <a href="#protection">{tr('Безопасность', 'Security')}</a>
      {plans && <a href="#plans">{tr('Тарифы', 'Plans')}</a>}
      <a href="#faq">{tr('Вопросы', 'FAQ')}</a>
    </>
  )
  return (
    <div className={landing ? 'landing' : 'auth-page'}>
      <div className="frame">
        <header className={landing ? 'land-head row' : 'row spread'}>
          <Brand />
          {landing && <nav className="row">{sections}</nav>}
          <div className="row switches">
            <Language />
            <Theme />
          </div>
          {landing && (
            <>
              {!token && (
                <Link className="enter" to="/login">
                  {tr('Войти', 'Sign in')}{' '}
                </Link>
              )}
              <Link className="btn" to={token ? '/overview' : '/register'}>
                {token ? tr('Панель', 'Dashboard') : tr('Регистрация', 'Sign up')}
                <ArrowRight />
              </Link>
              <button
                className="icon ghost land-menu"
                aria-label={tr('Открыть меню', 'Open menu')}
                onClick={() => toggle(true)}
              >
                <Menu />
              </button>
              {menu && (
                <Modal title="CommandX" drawer close={() => toggle(false)}>
                  <div className="stack mobile-index" onClick={() => toggle(false)}>
                    {sections}
                    <button onClick={() => set(true)}>{tr('Справка', 'Help')}</button>
                    <Link className="btn primary" to={token ? '/overview' : '/register'}>
                      {token ? tr('Панель', 'Dashboard') : tr('Регистрация', 'Sign up')}
                    </Link>
                  </div>
                </Modal>
              )}
            </>
          )}
        </header>
        <main>
          <section className={landing ? 'public-hero hero' : 'public-hero'}>
            {landing ? (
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
            ) : (
              <Suspense fallback={<Loading />}>
                <Outlet />
              </Suspense>
            )}
            <Orbit />
          </section>
          {landing && (
            <>
              <Workflow signed={!!token} />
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
              {plans && <PlanFinder plans={plans} signed={!!token} />}
              <Questions signed={!!token} />
            </>
          )}
        </main>
        {landing && (
          <footer className="row spread">
            <Brand />
            <button className="text" onClick={() => set(true)}>
              {tr('Начало работы', 'Getting started')} <ArrowRight />
            </button>
          </footer>
        )}
      </div>
      {landing && guide && <Guide close={() => set(false)} />}
    </div>
  )
}
