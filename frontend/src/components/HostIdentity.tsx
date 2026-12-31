import { useEffect, useRef, useState } from 'react'
import { ShieldCheck, KeyRound } from 'lucide-react'
import axios from 'axios'
import apiClient from '../api/client'
import { tr } from '../locale'
import { CopyText } from '../ui'
import { ImportHostKey } from './ImportHostKey'
import HostFingerprint from './HostFingerprint'
import './HostIdentity.css'

type Props = {
  host: string
  port: number
  local: boolean
  initial: string
  busy: boolean
  setBlocked: (blocked: boolean) => void
  setBusy: (busy: boolean) => void
}

type Candidate = { host_key: string; fingerprint: string }

// The parent remounts this component on a change of destination.
export default function HostIdentity({ host, port, local, initial, busy, setBusy, setBlocked }: Props) {
  const [key, setKey] = useState(initial)
  const [candidate, setCandidate] = useState<Candidate>()
  const [error, setError] = useState('')
  const [manual, setManual] = useState(false)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  useEffect(() => setBlocked(!!error || (!local && !key.trim())), [error, key, local, setBlocked])
  const automatic = local || port === 22
  const algorithm = key.split(' ')[0]
  const keyName = algorithm === 'ssh-rsa' ? 'rsa' : algorithm.startsWith('ecdsa-') ? 'ecdsa' : 'ed25519'
  const file = '/etc/ssh/ssh_host_' + keyName + '_key.pub'
  const command = 'ssh-keygen -lf ' + file
  function enter(value: string) {
    setCandidate(undefined)
    setKey(value)
    setError('')
  }

  async function fetchKey() {
    if (busy) return
    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    setBusy(true)
    setError('')
    setCandidate(undefined)
    setKey(initial)
    try {
      const { data } = await apiClient.post<Candidate>(
        '/servers/identity/',
        { host, port },
        { signal: controller.signal, timeout: 15000 },
      )
      if (controller.signal.aborted) return
      if (!data.host_key || !data.fingerprint?.startsWith('SHA256:')) throw new Error()
      setKey(data.host_key)
      if (data.host_key !== initial) setCandidate(data)
    } catch (e) {
      if (controller.signal.aborted) return
      const response = axios.isAxiosError(e) ? e.response : undefined
      setError(
        response?.status === 409
          ? tr(
              'Ключ отличается от сохранённого. Не вводите пароль. Проверьте адрес и причину замены ключа у провайдера.',
              'The key has changed. Do not enter a password. Check the address and confirm the key change with your provider.',
            )
          : response?.status === 429
            ? tr(
                'Слишком много запросов. Повторите через минуту.',
                'Too many requests. Try again in a minute.',
              )
            : response?.data?.code === 'restricted'
              ? tr('Нужен публичный адрес сервера.', 'A public server address is required.')
              : tr(
                  'Ключ не получен. Проверьте адрес и порт SSH или добавьте открытый ключ вручную.',
                  'Could not retrieve the key. Check the SSH address and port or add a public key manually.',
                ),
      )
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return (
    <section className="host-identity">
      <strong>
        <ShieldCheck size={17} />
        {tr('Проверка сервера', 'Server identity')}
      </strong>
      {automatic && !manual && (
        <>
          <small>
            {tr(
              'Запросим открытый ключ без логина и пароля. Сверьте отпечаток в консоли провайдера.',
              'Fetch the public key without sending credentials. Compare its fingerprint in the provider console.',
            )}
          </small>
          <button
            className="ghost fetch-host-key"
            type="button"
            disabled={busy || !host || port < 1 || port > 65535 || !Number.isInteger(port)}
            onClick={fetchKey}
          >
            <KeyRound size={16} />{' '}
            {busy
              ? tr('Получаем ключ…', 'Fetching key…')
              : key
                ? tr('Проверить ключ снова', 'Check key again')
                : tr('Получить ключ', 'Fetch host key')}
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {candidate ? (
        <>
          <small>
            {algorithm} · {host}:{port}
          </small>
          <code className="host-digest" dir="ltr" aria-live="polite">
            {candidate.fingerprint}
          </code>
          <label className="confirm-key">
            <input key={candidate.host_key} type="checkbox" required />
            {tr(
              'Я сверил отпечаток с данными провайдера. Он совпадает.',
              'I compared this fingerprint with my provider’s records. It matches.',
            )}
          </label>
        </>
      ) : (
        <HostFingerprint value={key} />
      )}
      {local && !key && (
        <small>
          {tr(
            'Без ключа можно подключиться только к знакомому серверу из known_hosts панели.',
            'A blank key requires a trusted entry in the panel’s known_hosts file.',
          )}
        </small>
      )}
      {automatic && (
        <details
          className="manual-key"
          open={manual}
          onToggle={(e) => {
            const open = e.currentTarget.open
            setManual(open)
            if (open && candidate) enter(initial)
            if (open && busy) {
              abort.current?.abort()
              setBusy(false)
            }
          }}
        >
          <summary>{tr('Вставить ключ или выбрать файл', 'Paste a key or select a file')}</summary>
        </details>
      )}
      {manual || !automatic ? (
        <>
          {!automatic && (
            <small>
              {tr(
                'Для нестандартного порта добавьте проверенный открытый ключ.',
                'Provide a verified public key for a custom port.',
              )}
            </small>
          )}
          <label>
            {tr('Открытый ключ хоста', 'Host public key')}
            <input
              name="host_key"
              value={key}
              onChange={(e) => enter(e.target.value)}
              required={!local}
              maxLength={2048}
              spellCheck={false}
              autoComplete="off"
            />
          </label>
          <ImportHostKey onKey={enter} />
        </>
      ) : (
        <input type="hidden" name="host_key" value={key} />
      )}
      {!local && !key && <small>{tr('Перед сохранением добавьте ключ.', 'Add a key before saving.')}</small>}
      <details>
        <summary>{tr('Как сверить отпечаток в Linux', 'How to verify on Linux')}</summary>
        <small>
          {tr(
            'Выполните в консоли провайдера и сравните всю строку SHA256. При несовпадении остановитесь.',
            'Run in your provider console and compare the entire SHA256 fingerprint. Stop if it differs.',
          )}
        </small>
        <span className="row host-guide">
          <code>{command}</code>
          <CopyText text={command} />
        </span>
        <small>
          {tr(
            'Для ручного ввода скопируйте открытый ключ сервера, а не личный ключ пользователя.',
            'For manual setup, copy the server’s public host key, never your private login key.',
          )}
        </small>
        <span className="row host-guide">
          <code>cat {file}</code>
          <CopyText text={'cat ' + file} />
        </span>
      </details>
    </section>
  )
}
