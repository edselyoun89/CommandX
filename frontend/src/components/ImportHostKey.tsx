import { useRef, useState } from 'react'
import { FileKey } from 'lucide-react'
import { tr as t } from '../locale'

// Select just one trusted public key locally. Never upload the host list or comments.
function publicLine(text: string, endpoint: string) {
  const entries = text
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter((x) => x && !x.startsWith('#'))
  const alg = /^(ssh-ed25519|ecdsa-sha2-nistp(256|384|521)|ssh-rsa)$/
  const matches = new Map<string, Set<string>>()
  if (text.includes('PRIVATE KEY') || !endpoint) return
  for (const entry of entries) {
    const tokens = entry.split(/\s+/)
    if (entries.length !== 1 || !alg.test(tokens[0])) {
      const names = tokens.shift()!.toLowerCase().split(',')
      if (!names.includes(endpoint.toLowerCase())) continue
    }
    const [type, data] = tokens
    if (!alg.test(type) || !data || !/^[A-Za-z0-9+/]+=*$/.test(data) || type.length + data.length >= 2048)
      continue
    if (!matches.has(type)) matches.set(type, new Set())
    matches.get(type)!.add(data)
  }
  const type = matches.has('ssh-ed25519') ? 'ssh-ed25519' : matches.keys().next().value
  if (!type || matches.get(type)!.size !== 1) return
  return type + ' ' + [...matches.get(type)!][0]
}

export function ImportHostKey({ onKey }: { onKey: (key: string) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const [error, setError] = useState(false)
  const [pending, setPending] = useState(false)
  return (
    <div>
      <button type="button" className="text" disabled={pending} onClick={() => ref.current?.click()}>
        <FileKey />
        {t('Из файла .pub или known_hosts', 'From .pub or known_hosts')}
      </button>
      <input
        type="file"
        hidden
        ref={ref}
        aria-label={t('Файл с ключом хоста', 'Host key file')}
        onChange={async (e) => {
          const input = e.currentTarget
          const file = input.files?.[0]
          input.value = ''
          if (!file || !input.form) return
          setPending(true)
          setError(false)
          try {
            if (file.size > 2 * 1024 * 1024) throw Error()
            const text = await file.text()
            if (!input.form) return
            const form = new FormData(input.form)
            const name = String(form.get('host') || '').trim()
            const port = Number(form.get('port'))
            const line = publicLine(text, !name ? '' : port === 22 ? name : '[' + name + ']:' + port)
            if (!line) throw Error()
            onKey(line)
          } catch {
            setError(true)
          } finally {
            setPending(false)
          }
        }}
      />
      {error && (
        <p role="alert">
          {t(
            'Укажите хост и порт. Выберите открытый ключ или known_hosts до 2 МБ с однозначной записью для этого адреса. Для скрытых адресов вставьте проверенный открытый ключ вручную.',
            'Enter the host and port. Select a public key or known_hosts up to 2 MB with an unambiguous entry for this address. For hashed names, paste the verified public key manually.',
          )}
        </p>
      )}
    </div>
  )
}
