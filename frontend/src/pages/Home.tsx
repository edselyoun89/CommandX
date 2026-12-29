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
import { Brand, Theme, Meter } from '../ui'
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
  ['Серверы', Server],
  ['Терминал', Terminal],
  ['Файлы', Folder],
  ['Мониторинг', Activity],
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
        <span className="caption">Демо-данные</span>
      </div>
      {tab === 0 ? (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {['Сервер', 'Статус', 'IP-адрес', 'CPU', 'RAM', 'Диск', ''].map((x) => (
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
                    <span className="state good">Доступен</span>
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
                      aria-label={'Терминал ' + n}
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
        <div className="demo-content">
          <select aria-label="Демонстрационный сервер" value={host} onChange={(e) => choose(+e.target.value)}>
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
                  <p>{['CPU', 'RAM', 'Диск'][i]}</p>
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
  const { token } = useAuth(),
    [guide, set] = useState(false)
  return (
    <div className="landing">
      <div className="frame">
        <header className="land-head row">
          <Brand />
          <nav className="row">
            <a href="#workspace">Интерфейс</a>
            <a href="#protection">Безопасность</a>
            <button className="text" onClick={() => set(true)}>
              Справка
            </button>
          </nav>
          <Theme />
          {!token && (
            <Link className="enter" to="/login">
              Войти
            </Link>
          )}
          <Link className="btn" to={token ? '/servers' : '/register'}>
            {token ? 'Панель' : 'Регистрация'}
            <ArrowRight />
          </Link>
        </header>
        <main>
          <section className="hero">
            <div>
              <div className="eyebrow">
                <i />
                Панель для Linux
              </div>
              <h1>
                Управление
                <br />
                серверами<span>_</span>
              </h1>
              <p>
                Подключайтесь по SSH, редактируйте файлы и следите за нагрузкой на серверы прямо в браузере.
              </p>
              <div className="row wrap">
                <Link to={token ? '/servers' : '/register'} className="btn primary">
                  {token ? 'Открыть панель' : 'Начать работу'}
                  <ArrowRight />
                </Link>
                <a className="btn ghost" href="#workspace">
                  Смотреть демо
                  <ArrowDown />
                </a>
              </div>
            </div>
            <Rack />
          </section>
          <Demo />
          <section id="protection" className="protection">
            <div>
              <div className="eyebrow">
                <i />
                Безопасность
              </div>
              <h2>Контроль доступа</h2>
            </div>
            <div>
              {[
                [
                  ShieldCheck,
                  'Проверка хоста',
                  'Подключение устанавливается только с сервером, чей ключ вы добавили в known_hosts.',
                ],
                [
                  LockKeyhole,
                  'Шифрование данных',
                  'Пароли и приватные ключи SSH сохраняются в базе в зашифрованном виде.',
                ],
                [
                  Fingerprint,
                  'Второй фактор',
                  'Включите одноразовые коды в профиле. При необходимости завершите все сеансы.',
                ],
              ].map(([Icon, t, p]) => (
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
            Начало работы <ArrowRight />
          </button>
        </footer>
      </div>
      {guide && <Guide close={() => set(false)} />}
    </div>
  )
}
