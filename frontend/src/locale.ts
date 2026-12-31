export const english = localStorage.getItem('cx-lang') === 'en'
export const locale = english ? 'en-GB' : 'ru-RU'
document.documentElement.lang = english ? 'en' : 'ru'
document.title = english ? 'CommandX · Server management' : 'CommandX · Управление серверами'
export function tr<A extends string, B extends string>(ru: A, en: B): A | B {
  return english ? en : ru
}

// Translate API notices only. User input, command output and file contents stay intact.
const notices: Record<string, string> = {
  'Проверьте имя и адрес электронной почты': 'Check your username and email address.',
  'Имя пользователя должно содержать минимум 3 символа': 'Use at least three characters for your username.',
  'Имя пользователя не должно превышать 150 символов': 'Usernames can have up to 150 characters.',
  'Пользователь с таким именем уже существует': 'This username is already taken.',
  'Имя уже занято': 'This username is already taken.',
  'Пользователь с таким email уже существует': 'This email is already in use.',
  'Введите корректный email адрес': 'Enter a valid email address.',
  'Введите новый шестизначный код из приложения.': 'Enter a new six-digit code from your authenticator.',
  'Проверьте текущий пароль': 'Check your current password.',
  'Срок настройки истёк. Запросите новый QR-код.': 'Setup timed out. Request a new QR code.',
  'Проверьте код и время устройства': 'Check your code and device time.',
  'Нужен новый код из приложения': 'Enter a fresh code from your authenticator.',
  'Добавьте проверенный ключ сервера в настройках подключения':
    'Add the verified host key in connection settings.',
  'Нужен публичный адрес сервера': 'Enter a public server address.',
  'Сначала выполните успешную проверку SSH': 'Run a successful SSH check first.',
  'Нет данных мониторинга. Проверьте /proc, awk и df.': 'No readings. Check /proc, awk and df.',
  'Ключ хоста изменился': 'The host key has changed.',
  'Не получен ответ службы SSH': 'No greeting from the SSH service.',
  'Сервер отклонил данные входа': 'The server rejected the credentials.',
  'Не удалось определить адрес сервера': 'Could not resolve the host address.',
  'Сервер не ответил вовремя': 'The server timed out.',
  'Порт SSH недоступен': 'The SSH port is unavailable.',
  'Проверьте открытый ключ хоста': 'Check the host public key.',
  'Проверьте доступность, ключ хоста и данные входа': 'Check connectivity, host key and credentials.',
  'Введённые данные неверны': 'Invalid credentials.',
  'Подключение отключено': 'The connection is disabled.',
  'Подключение успешно': 'Connection successful.',
  'Сервер не найден': 'Server not found.',
  'Достигнут лимит открытых соединений': 'Too many open connections.',
  'Проверьте формат known_hosts': 'Check the format of known_hosts.',
  'Не удалось загрузить приватный ключ. Проверьте формат ключа.':
    'Could not load the private key. Check its format.',
  'Проверьте открытый ключ хоста и адрес сервера': 'Check the host public key and server address.',
  'Подключение изменилось. Повторите проверку.': 'The connection changed. Please test again.',
  'Введите данные подключения заново': 'Re-enter the connection details.',
  'Проверьте название': 'Check the name.',
  'Доступно до пяти пространств': 'You can create up to five workspaces.',
  'Недостаточно средств на балансе': 'Insufficient balance.',
  'Недоступный способ оплаты': 'This payment method is unavailable.',
  'Сначала завершите предыдущий заказ': 'Please finish your previous order first.',
  'Превышен лимит баланса': 'Balance limit exceeded.',
  'Цена изменилась. Обновите страницу.': 'The price has changed. Refresh the page.',
  'Дождитесь окончания действующего тарифа': 'Your current plan must expire first.',
  'Платёж временно недоступен. Проверьте статус заказа позже.':
    'Payment is temporarily unavailable. Check your order later.',
  'Операции с балансом приостановлены до проверки возврата':
    'Balance payments are on hold pending refund review.',
  'Для новой аренды нужны подписка и проверка аккаунта':
    'New rentals require a subscription and a verified account.',
  'Заказ или конфигурация уже заняты. Обновите страницу.':
    'This order or configuration is already in use. Refresh the page.',
  'Услуга сейчас недоступна': 'This service is currently unavailable.',
  'Данные заказа изменились. Откройте заказ заново.': 'The order changed. Please reopen it.',
  'Операция недоступна': 'Operation unavailable.',
  'Каталог недоступен': 'Folder unavailable.',
  'Недопустимый путь': 'Invalid path.',
  'Недопустимое имя файла': 'Invalid file name.',
  'Некорректная команда': 'Invalid command.',
  'Файловое пространство поддерживает только pwd, ls и cat. Для оболочки подключите SSH.':
    'Only pwd, ls and cat are available. Use SSH for a shell.',
}
export function localizeNotice(data: unknown, failed = false) {
  if (!english || !data || typeof data !== 'object' || Array.isArray(data)) return
  const values = data as Record<string, unknown>
  function translate(item: unknown): unknown {
    if (Array.isArray(item)) return item.map(translate)
    return typeof item === 'string' && Object.hasOwnProperty.call(notices, item) ? notices[item] : item
  }
  for (const key of Object.keys(values)) {
    if (failed || key === 'message' || key === 'error') values[key] = translate(values[key])
  }
}
