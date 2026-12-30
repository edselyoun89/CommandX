import { tr } from '../locale'
import { Modal } from '../ui'
export function Guide({ close }: { close: () => void }) {
  return (
    <Modal title={tr('Начало работы', 'Getting started')} close={close}>
      <div className="stack guide">
        <h3>{tr('01 / Подключение по SSH', '01 / Connect via SSH')}</h3>
        <p>
          {tr('В консоли провайдера Linux выполните', 'In the Linux provider console, run')}{' '}
          <code>cat /etc/ssh/ssh_host_ed25519_key.pub</code>.{' '}
          {tr(
            'Скопируйте строку целиком в поле «Открытый ключ хоста». Сверьте отпечаток с результатом команды',
            'Paste the whole line in Host public key. Compare the fingerprint with the output of',
          )}{' '}
          <code>ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub</code>.
        </p>
        <h3>{tr('02 / Первый сеанс', '02 / First session')}</h3>
        <p>
          {tr(
            'В разделе «Мои серверы» нажмите «Создать сервер». Введите адрес, порт и данные пользователя. Откройте сервер и нажмите «Проверить подключение». Терминал выполняет команды по одной.',
            'In My servers, click Create server. Enter the address, port and credentials. Open the server and click Test SSH. The terminal runs one command at a time.',
          )}{' '}
        </p>
        <h3>{tr('03 / Локальные файлы', '03 / Local files')}</h3>
        <p>
          {tr(
            'В локальном режиме можно создать папку без SSH. Загрузка ограничена 10 МБ, редактор поддерживает текст UTF-8 до 1 МБ.',
            'In local mode, create a folder without SSH. Upload files up to 10 MB and edit UTF-8 text up to 1 MB.',
          )}{' '}
        </p>
        <h3>{tr('04 / Защита аккаунта', '04 / Protect your account')}</h3>
        <p>
          {tr(
            'Включите второй фактор в настройках безопасности. Сохраните ключ настройки отдельно. Не передавайте пароли помощнику.',
            'Enable two-factor authentication in Security. Keep your recovery key separate. Never share passwords with the assistant.',
          )}{' '}
        </p>
      </div>
    </Modal>
  )
}
