import { tr } from '../locale'
import { Modal } from '../ui'
export function Guide({ close }: { close: () => void }) {
  return (
    <Modal title={tr('Начало работы', 'Getting started')} close={close}>
      <div className="stack guide">
        <h3>{tr('01 / Подключение по SSH', '01 / Connect via SSH')}</h3>
        <p>
          {tr(
            'Сверьте отпечаток ключа хоста с администратором. Добавьте подтверждённую строку OpenSSH в файл',
            'Verify the host key fingerprint with your administrator. Paste the verified OpenSSH entry into',
          )}{' '}
          <code>known_hosts</code>{' '}
          {tr(
            'в папке CommandX. Для нестандартного порта адрес записывается как',
            'in the CommandX folder. For a custom port, use',
          )}{' '}
          <code>[host]:2222</code>.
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
