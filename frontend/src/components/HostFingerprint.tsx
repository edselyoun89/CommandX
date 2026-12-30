import { useState, useEffect } from 'react'
import { tr } from '../locale'

async function fingerprint(value: string) {
  const tokens = value.trim().split(/\s+/)
  const algorithm = tokens.findIndex((part) =>
    /^(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp(256|384|521))$/.test(part),
  )
  if (algorithm < 0 || algorithm > 1 || !tokens[algorithm + 1]) throw Error()
  const bytes = Uint8Array.from(atob(tokens[algorithm + 1]), (c) => c.charCodeAt(0))
  const length = new DataView(bytes.buffer).getUint32(0)
  if (
    length !== tokens[algorithm].length ||
    new TextDecoder().decode(bytes.slice(4, 4 + length)) !== tokens[algorithm]
  )
    throw Error()
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return 'SHA256:' + btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/=+$/, '')
}

export default function HostFingerprint({ value }: { value: string }) {
  const [preview, set] = useState<{ value: string; hash: string }>()
  useEffect(() => {
    if (!value.trim()) return
    let current = true
    fingerprint(value)
      .catch(() =>
        tr(
          'Проверьте формат ключа. Нужна полная строка открытого ключа.',
          'Check the format. Paste the complete public key line.',
        ),
      )
      .then((hash) => {
        if (current) set({ value, hash })
      })
    return () => {
      current = false
    }
  }, [value])
  if (!value.trim() || preview?.value !== value) return null
  return (
    <code className="host-digest" aria-live="polite" dir="ltr">
      {preview.hash}
    </code>
  )
}
