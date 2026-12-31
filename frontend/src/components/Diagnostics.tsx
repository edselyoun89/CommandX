import { CircleCheck, ShieldAlert, Pencil } from 'lucide-react'
import { tr as t } from '../locale'
import { date } from '../ui'
const advice: Record<string, string> = {
  untrusted: t(
    'Сверьте открытый ключ хоста в доверенной консоли провайдера и добавьте его в настройках подключения.',
    'Verify the host public key through your provider console and add it in connection settings.',
  ),
  host_key: t('Проверьте формат открытого ключа хоста.', 'Check the host public key format.'),
  mismatch: t(
    'Остановитесь. Полученный ключ отличается от сохранённого. Сверьте его с провайдером до следующего подключения.',
    'Stop. The key differs from the trusted key. Verify it independently with your provider before reconnecting.',
  ),
  banner: t(
    'Служба не ответила на запрос SSH. Проверьте порт, работу sshd и сетевые ограничения в консоли провайдера. До проверки пароля соединение не дошло.',
    'No SSH greeting. Check the port, sshd and firewall in the provider console. The connection did not reach login.',
  ),
  metrics: t(
    'Вход работает, но Linux не отдал показатели. Проверьте /proc, awk и df.',
    'Login worked, but no Linux readings were available. Check /proc, awk and df.',
  ),
  dns: t('Проверьте доменное имя и DNS-записи сервера.', 'Check the host name and DNS records.'),
  restricted: t(
    'Для размещённой панели укажите публичный адрес сервера.',
    'Enter a public server address in the hosted panel.',
  ),
  refused: t(
    'Сверьте порт в настройках и убедитесь в консоли провайдера, что служба SSH запущена.',
    'Verify the port and use the provider console to check that SSH is running.',
  ),
  timeout: t(
    'Проверьте питание машины, настройки сети и правила доступа у провайдера.',
    'Check server power, network settings and access rules at your provider.',
  ),
  credential: t(
    'Проверьте формат приватного ключа и его пароль.',
    'Check the private key format and passphrase.',
  ),
  auth: t(
    'Сверьте пользователя и способ входа. Для входа по ключу проверьте, что его открытая часть добавлена нужному пользователю.',
    'Check your username and authentication method. Confirm the public key belongs to the correct account.',
  ),
  transport: t(
    'Сверьте адрес, порт и настройки SSH в консоли провайдера.',
    'Check the server address, port and SSH service in the provider console.',
  ),
  ok: t('Ключ хоста проверен. Вход по SSH выполнен.', 'Host key verified. SSH login succeeded.'),
}
export default function Diagnostics({
  code,
  stamp,
  ms,
  message,
  edit,
}: {
  code: string
  stamp: string | null
  ms: number | null
  message?: string
  edit: () => void
}) {
  const ok = code === 'ok'
  return (
    <section className={'diagnosis ' + (ok ? 'good' : 'bad')} role={ok ? 'status' : 'alert'}>
      {ok ? <CircleCheck /> : <ShieldAlert />}
      <div>
        <strong>
          {message ||
            (ok
              ? t('Последняя проверка прошла', 'Last check passed')
              : t('Ошибка подключения', 'Connection failed'))}
        </strong>
        <p>{advice[code] || advice.transport}</p>
        <small>
          {date(stamp)} {ms != null && ' · ' + ms + ' ' + t('мс', 'ms')}
        </small>
      </div>
      {!ok && (
        <button onClick={edit}>
          <Pencil />
          {t('Настроить', 'Edit connection')}
        </button>
      )}
    </section>
  )
}
