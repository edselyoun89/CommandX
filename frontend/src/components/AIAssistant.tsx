import { tr } from '../locale'
import { useRef, useState, useEffect } from 'react'
import { Send } from 'lucide-react'
import { aiApi, type AIMessage } from '../api/ai'
import { Modal, CopyText, errorText } from '../ui'
export default function Assistant({
  serverId,
  serverType,
  close,
}: {
  serverId: number
  serverType: 'ssh' | 'allocated'
  close: () => void
}) {
  const [messages, save] = useState<AIMessage[]>([]),
    [draft, set] = useState(''),
    [busy, wait] = useState(false),
    [error, fail] = useState('')
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => end.current?.scrollIntoView(), [messages, error])
  async function ask(e: React.FormEvent) {
    e.preventDefault()
    if (!draft.trim() || busy) return
    const next: AIMessage[] = [...messages, { role: 'user', content: draft.trim() }]
    wait(true)
    fail('')
    try {
      const r = await aiApi.chat({ messages: next.slice(-4), serverId, serverType })
      if (!r.success) throw new Error(r.error || tr('Помощник недоступен', 'Assistant unavailable'))
      save([...next, { role: 'assistant', content: r.response }])
      set('')
    } catch (e) {
      fail(errorText(e))
    } finally {
      wait(false)
    }
  }
  return (
    <Modal drawer title={tr('Помощник', 'Assistant')} close={close}>
      <p>
        {tr(
          'Сообщения могут обрабатываться внешней моделью. Не отправляйте пароли и ключи. Проверяйте команды перед запуском. При закрытии история исчезнет.',
          'Messages may be processed by an external model. Never share passwords or keys. Review commands before running them. Closing this panel clears the conversation.',
        )}{' '}
      </p>
      <div className="chat stack" aria-live="polite">
        {messages.map((m, i) => (
          <div key={i}>
            <strong>{m.role === 'user' ? tr('Вы', 'You') : tr('Помощник', 'Assistant')}</strong>
            {m.content.split(String.fromCharCode(96).repeat(3)).map((s, j) => {
              const code = s.replace(/^[\w+-]*\n/, '')
              return j % 2 ? (
                <pre key={j}>
                  <CopyText text={code} />
                  {code}
                </pre>
              ) : (
                <p key={j}>{s}</p>
              )
            })}
          </div>
        ))}
        {error && <p role="alert">{error}</p>}
        <div ref={end} />
      </div>
      <form onSubmit={ask} className="stack">
        <textarea
          required
          placeholder={tr('Задайте вопрос', 'Ask a question')}
          aria-label={tr('Вопрос', 'Question')}
          value={draft}
          disabled={busy}
          onChange={(e) => set(e.target.value)}
          rows={4}
        />
        <button className="primary" disabled={!draft.trim() || busy}>
          <Send />
          {busy ? tr('Ожидаем ответ…', 'Waiting for a reply…') : tr('Отправить', 'Send')}
        </button>
      </form>
    </Modal>
  )
}
