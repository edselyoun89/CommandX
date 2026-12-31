import { useState } from 'react'
import { tr } from '../locale'
import '../pages/Security.css'

export const recoveryHint = tr(
  'Если вы потеряли телефон, нужны два разных кода. Один для входа, второй для отключения двухфакторной аутентификации.',
  'If you lose your phone, you need two different codes. Use one to sign in and another to turn off two-factor authentication.',
)

type Props = {
  busy: boolean
  allowRecovery?: boolean
  signIn?: boolean
  autoFocus?: boolean
  clearError: () => void
}

export default function SecondFactor({ busy, allowRecovery, signIn, autoFocus, clearError }: Props) {
  const [recovery, setRecovery] = useState(false)
  const name = recovery ? 'recovery_code' : 'otp'
  return (
    <div className="second-factor">
      <label htmlFor={name}>
        {recovery ? tr('Резервный код', 'Recovery code') : tr('Код из приложения', 'Authenticator code')}
      </label>
      <input
        key={name}
        name={name}
        id={name}
        type="text"
        required
        autoComplete="one-time-code"
        autoFocus={autoFocus || recovery}
        inputMode={recovery ? 'text' : 'numeric'}
        maxLength={recovery ? 19 : 6}
        pattern={recovery ? '[a-fA-F0-9]{16}|[a-fA-F0-9]{4}(-[a-fA-F0-9]{4}){3}' : '[0-9]{6}'}
        placeholder={recovery ? 'XXXX-XXXX-XXXX-XXXX' : '000000'}
        aria-describedby={recovery ? 'recovery-hint' : undefined}
        spellCheck={false}
        readOnly={busy}
      />
      {recovery && (
        <small id="recovery-hint">
          {recoveryHint}{' '}
          {signIn &&
            tr(
              'Если потребуется подтвердить почту, первый код всё равно будет использован. После подтверждения понадобятся ещё два кода. Один для повторного входа, второй для отключения защиты.',
              'If you need to verify your email, the first code is still used. After verification, you will need two more codes, one to sign in again and another to disable two-factor authentication.',
            )}
        </small>
      )}
      {allowRecovery && (
        <button
          type="button"
          className="text orange"
          disabled={busy}
          onClick={() => {
            setRecovery(!recovery)
            clearError()
          }}
        >
          {recovery
            ? tr('Использовать код из приложения', 'Use an authenticator code')
            : tr('Использовать резервный код', 'Use a recovery code')}
        </button>
      )}
    </div>
  )
}
