import { tr } from '../locale'
import { useState, useCallback, useRef, useEffect } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { paymentApi } from '../api/payment'
import { serversApi } from '../api/servers'
import { sanitizeError } from '../utils/sanitizeError'
import { Maximize, Minimize, Plus, Minus, Trash2, CornerDownLeft, Terminal } from 'lucide-react'
import { Filter, CopyText } from '../ui'

interface ConsoleProps {
  serverId: number
  serverType?: 'ssh' | 'allocated'
}

interface ConsoleHistoryItem {
  command: string
  output: string
  error?: string
  directory?: string // Путь, в котором была выполнена команда
}

const CONSOLE_STORAGE_PREFIX = 'console_history_'
const CONSOLE_ACTIVITY_PREFIX = 'console_activity_'
const INACTIVITY_TIMEOUT = 60 * 60 * 1000 // 1 час в миллисекундах

export default function Console({ serverId, serverType = 'ssh' }: ConsoleProps) {
  const demo = serverType === 'allocated'
  const sample = useQuery({
    queryKey: ['demo-example', serverId],
    enabled: demo,
    retry: false,
    queryFn: async () => {
      const result = await paymentApi.allocatedServerListDirectory(serverId, '~')
      return (
        result.code === 0 &&
        result.stdout.split('\n').some((line) => line.startsWith('-') && line.endsWith(' hello.txt'))
      )
    },
  })
  const [command, setCommand] = useState('')
  const [history, setHistory] = useState<Array<ConsoleHistoryItem>>([])
  const [commandHistory, setCommandHistory] = useState<string[]>([]) // История только команд для навигации
  const [historyIndex, setHistoryIndex] = useState<number>(-1) // Индекс текущей позиции в истории (-1 = новая команда)
  const [tempCommand, setTempCommand] = useState<string>('') // Временное сохранение команды при навигации
  const [currentDirectory, setCurrentDirectory] = useState<string>('~') // Текущая рабочая директория
  const outputRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const activityCheckIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null)

  // Функция для сохранения истории в sessionStorage
  const saveHistory = (newHistory: Array<ConsoleHistoryItem>) => {
    const storageKey = `${CONSOLE_STORAGE_PREFIX}${serverId}_${serverType}`
    try {
      // File content belongs in the open console only, never in the browser's saved history.
      const saved = demo ? newHistory.filter((row) => /^\s*(pwd|ls)(?:\s|$)/.test(row.command)) : newHistory
      sessionStorage.setItem(storageKey, JSON.stringify(saved))
      // Обновляем время последней активности
      const activityKey = `${CONSOLE_ACTIVITY_PREFIX}${serverId}_${serverType}`
      sessionStorage.setItem(activityKey, Date.now().toString())
    } catch (error) {
      console.error(tr('Ошибка сохранения истории консоли:', 'Failed to save console history'), error)
    }
  }

  // Функция для сохранения истории команд
  const saveCommandHistory = (newCommandHistory: string[]) => {
    const storageKey = `command_history_${serverId}_${serverType}`
    try {
      // Сохраняем только уникальные команды, ограничиваем до 100 последних
      const uniqueCommands = Array.from(new Set(newCommandHistory)).slice(-100)
      sessionStorage.setItem(storageKey, JSON.stringify(uniqueCommands))
    } catch (error) {
      console.error(tr('Ошибка сохранения истории команд:', 'Failed to save command history'), error)
    }
  }

  // Функция для загрузки истории команд
  const loadCommandHistory = useCallback((): string[] => {
    const storageKey = `command_history_${serverId}_${serverType}`
    try {
      const saved = sessionStorage.getItem(storageKey)
      if (saved) {
        return JSON.parse(saved)
      }
    } catch (error) {
      console.error(tr('Ошибка загрузки истории команд:', 'Failed to load command history'), error)
    }
    return []
  }, [serverId, serverType])

  // Функция для загрузки истории из sessionStorage
  const loadHistory = useCallback((): Array<ConsoleHistoryItem> => {
    const storageKey = `${CONSOLE_STORAGE_PREFIX}${serverId}_${serverType}`
    const activityKey = `${CONSOLE_ACTIVITY_PREFIX}${serverId}_${serverType}`

    try {
      const savedHistory = sessionStorage.getItem(storageKey)
      const lastActivity = sessionStorage.getItem(activityKey)

      // Проверяем, не прошло ли больше часа с последней активности
      if (lastActivity) {
        const lastActivityTime = parseInt(lastActivity, 10)
        const now = Date.now()
        const timeSinceActivity = now - lastActivityTime

        if (timeSinceActivity > INACTIVITY_TIMEOUT) {
          // Прошло больше часа - очищаем историю
          sessionStorage.removeItem(storageKey)
          sessionStorage.removeItem(activityKey)
          return []
        }
      }

      if (savedHistory) {
        return JSON.parse(savedHistory)
      }
    } catch (error) {
      console.error(tr('Ошибка загрузки истории консоли:', 'Failed to load console history'), error)
    }

    return []
  }, [serverId, serverType])

  // Загружаем историю при монтировании компонента
  useEffect(() => {
    const loadedHistory = loadHistory()
    if (loadedHistory.length > 0) {
      setHistory(loadedHistory)
    }

    // Загружаем историю команд
    const loadedCommandHistory = loadCommandHistory()
    if (loadedCommandHistory.length > 0) {
      setCommandHistory(loadedCommandHistory)
    }

    // Проверяем активность каждые 5 минут
    activityCheckIntervalRef.current = setInterval(
      () => {
        const activityKey = `${CONSOLE_ACTIVITY_PREFIX}${serverId}_${serverType}`
        const lastActivity = sessionStorage.getItem(activityKey)

        if (lastActivity) {
          const lastActivityTime = parseInt(lastActivity, 10)
          const now = Date.now()
          const timeSinceActivity = now - lastActivityTime

          if (timeSinceActivity > INACTIVITY_TIMEOUT) {
            // Прошло больше часа - очищаем историю
            const storageKey = `${CONSOLE_STORAGE_PREFIX}${serverId}_${serverType}`
            const commandHistoryKey = `command_history_${serverId}_${serverType}`
            sessionStorage.removeItem(storageKey)
            sessionStorage.removeItem(activityKey)
            sessionStorage.removeItem(commandHistoryKey)
            setHistory([])
            setCommandHistory([])
          }
        }
      },
      5 * 60 * 1000,
    ) // Проверяем каждые 5 минут

    return () => {
      if (activityCheckIntervalRef.current) {
        clearInterval(activityCheckIntervalRef.current)
      }
    }
  }, [serverId, serverType, loadHistory, loadCommandHistory])

  // Отслеживаем активность пользователя (ввод команды, клики и т.д.)
  useEffect(() => {
    const updateActivity = () => {
      const activityKey = `${CONSOLE_ACTIVITY_PREFIX}${serverId}_${serverType}`
      sessionStorage.setItem(activityKey, Date.now().toString())
    }

    // Обновляем активность при различных действиях
    const handleActivity = () => {
      updateActivity()
    }

    // Слушаем события активности
    window.addEventListener('focus', handleActivity)
    window.addEventListener('mousedown', handleActivity)
    window.addEventListener('keydown', handleActivity)

    return () => {
      window.removeEventListener('focus', handleActivity)
      window.removeEventListener('mousedown', handleActivity)
      window.removeEventListener('keydown', handleActivity)
    }
  }, [serverId, serverType])

  // Обработчик навигации по истории команд
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (commandHistory.length === 0) return

      let newIndex = historyIndex

      // Если мы в режиме новой команды, сохраняем текущий ввод
      if (historyIndex === -1) {
        setTempCommand(command)
        newIndex = commandHistory.length - 1
      } else if (newIndex > 0) {
        newIndex = newIndex - 1
      } else {
        // Уже на первой команде, остаемся на ней
        return
      }

      setHistoryIndex(newIndex)
      setCommand(commandHistory[newIndex])
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()

      if (historyIndex === -1) return // Уже в режиме новой команды

      if (historyIndex < commandHistory.length - 1) {
        const newIndex = historyIndex + 1
        setHistoryIndex(newIndex)
        setCommand(commandHistory[newIndex])
      } else {
        // Достигли конца истории, возвращаемся к новой команде
        setHistoryIndex(-1)
        setCommand(tempCommand)
        setTempCommand('')
      }
    }
  }

  // Обработчик изменения команды (сбрасываем индекс при ручном вводе)
  const handleCommandChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newCommand = e.target.value
    setCommand(newCommand)
    // Если пользователь начал вводить команду вручную, сбрасываем индекс истории
    if (historyIndex !== -1) {
      setHistoryIndex(-1)
      setTempCommand('')
    }
  }

  const execMutation = useMutation({
    mutationFn: async (cmd: string) => {
      // Сохраняем текущую директорию ДО выполнения команды для истории
      const directory = currentDirectory
      if (serverType === 'allocated')
        return { ...(await paymentApi.allocatedServerExec(serverId, cmd)), directory }
      const quote = (path: string) => "'" + path.replace(/'/g, "'\\''") + "'"
      const cwd = directory === '~' ? '"$HOME"' : quote(directory)
      const cd = /^cd(?:\s+([^;&|<>]+))?$/.exec(cmd.trim())
      let action = cmd
      if (cd) {
        const path = (cd[1] || '~').trim().replace(/^(['"])(.*)\1$/, '$2')
        const target =
          path === '~' ? '"$HOME"' : path.startsWith('~/') ? '"$HOME"/' + quote(path.slice(2)) : quote(path)
        action = 'cd -- ' + target + ' && pwd'
      }
      const result = await serversApi.exec(serverId, 'cd -- ' + cwd + ' && ' + action)
      if (cd && result.success) setCurrentDirectory(result.stdout.trim().split('\n').pop() || '~')
      return { ...result, directory }
    },
    onSuccess: (data, command) => {
      // Для команды cd не показываем вывод, только обновляем директорию
      const isCdCommand = command.trim().startsWith('cd ')
      // Используем путь из результата (был сохранен в mutationFn)
      const commandDirectory = data.directory || currentDirectory
      const newHistoryItem: ConsoleHistoryItem = {
        command,
        output: isCdCommand || !data.stdout ? '' : demo ? data.stdout : sanitizeError(data.stdout),
        error: data.stderr
          ? sanitizeError(data.stderr)
          : data.success
            ? undefined
            : tr('Команда завершилась с ошибкой', 'Command failed'),
        directory: commandDirectory,
      }

      const newHistory = [...history, newHistoryItem].slice(-100)
      setHistory(newHistory)
      saveHistory(newHistory) // Сохраняем в sessionStorage

      // Добавляем команду в историю команд (если её еще нет или она отличается от последней)
      const trimmedCommand = command.trim()
      if (
        trimmedCommand &&
        (commandHistory.length === 0 || commandHistory[commandHistory.length - 1] !== trimmedCommand)
      ) {
        const newCommandHistory = [...commandHistory, trimmedCommand]
        setCommandHistory(newCommandHistory)
        saveCommandHistory(newCommandHistory)
      }

      // Сбрасываем индекс истории и команду
      setHistoryIndex(-1)
      setTempCommand('')
      setCommand('')
      // Автоматически возвращаем фокус на поле ввода
      setTimeout(() => {
        inputRef.current?.focus()
      }, 0)
    },
    onError: (error: any, command) => {
      const errorMessage = sanitizeError(
        error?.response?.data?.error ||
          error?.message ||
          tr('Ошибка выполнения команды', 'Could not run command'),
      )
      // Сохраняем путь, в котором была выполнена команда
      const commandDirectory = currentDirectory
      const newHistoryItem: ConsoleHistoryItem = {
        command,
        output: '',
        error: errorMessage,
        directory: commandDirectory,
      }

      const newHistory = [...history, newHistoryItem].slice(-100)
      setHistory(newHistory)
      saveHistory(newHistory)

      // Добавляем команду в историю команд даже при ошибке
      const trimmedCommand = command.trim()
      if (
        trimmedCommand &&
        (commandHistory.length === 0 || commandHistory[commandHistory.length - 1] !== trimmedCommand)
      ) {
        const newCommandHistory = [...commandHistory, trimmedCommand]
        setCommandHistory(newCommandHistory)
        saveCommandHistory(newCommandHistory)
      }

      // Сбрасываем индекс истории и команду
      setHistoryIndex(-1)
      setTempCommand('')
      setCommand('')
      setTimeout(() => {
        inputRef.current?.focus()
      }, 0)
    },
  })

  // Инициализируем текущую директорию при монтировании
  // Не выполняем pwd сразу - это замедляет загрузку, просто устанавливаем ~
  useEffect(() => {
    if (outputRef.current) {
      outputRef.current.scrollTop = outputRef.current.scrollHeight
    }
  }, [history])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (command.trim() && !execMutation.isPending) {
      if (
        /\b(rm|rmdir|shutdown|reboot|mkfs|truncate|poweroff)\b/i.test(command) &&
        !window.confirm(
          tr(
            'Команда может удалить данные или остановить сервер. Продолжить?',
            'This command may erase data or stop your server. Continue?',
          ),
        )
      )
        return
      execMutation.mutate(command)
    }
  }

  const [query, filter] = useState(''),
    [font, size] = useState(14),
    [full, expand] = useState(false)
  const rows = history.filter((h) =>
    (h.command + ' ' + h.output + ' ' + (h.error || '')).toLowerCase().includes(query.toLowerCase()),
  )
  function clear() {
    if (
      !confirm(
        tr(
          'Очистить историю команд и вывод в этой вкладке?',
          'Clear command history and output in this tab?',
        ),
      )
    )
      return
    setHistory([])
    setCommandHistory([])
    saveHistory([])
    saveCommandHistory([])
    setHistoryIndex(-1)
    filter('')
  }
  return (
    <div
      className={'console ' + (full ? 'full' : '')}
      onKeyDown={(e) => {
        if (e.key === 'Escape') expand(false)
      }}
    >
      <div className="terminal-tools row wrap">
        <Filter value={query} change={filter} label={tr('Поиск по выводу', 'Search output')} />
        <div className="row">
          <button
            className="icon ghost"
            aria-label={tr('Уменьшить шрифт', 'Decrease font size')}
            disabled={font <= 12}
            onClick={() => size(font - 1)}
          >
            <Minus />
          </button>
          <small>{font}</small>
          <button
            className="icon ghost"
            aria-label={tr('Увеличить шрифт', 'Increase font size')}
            disabled={font >= 24}
            onClick={() => size(font + 1)}
          >
            <Plus />
          </button>
          <button
            className="icon ghost"
            aria-label={tr('Очистить историю', 'Clear history')}
            onClick={clear}
            disabled={!history.length || execMutation.isPending}
          >
            <Trash2 />
          </button>
          <button
            className="icon ghost"
            aria-label={full ? tr('Свернуть', 'Exit full screen') : tr('На весь экран', 'Full screen')}
            onClick={() => expand(!full)}
          >
            {full ? <Minimize /> : <Maximize />}
          </button>
        </div>
      </div>
      {demo && (
        <div className="demo-commands row wrap">
          {[
            ['pwd', tr('Путь', 'Path')],
            ['ls', tr('Файлы', 'List files')],
            ...(sample.data ? [['cat hello.txt', tr('Прочитать пример', 'Read example')]] : []),
          ].map(([cmd, label]) => (
            <button
              type="button"
              key={cmd}
              disabled={execMutation.isPending || !!command.trim()}
              onClick={() => {
                filter('')
                execMutation.mutate(cmd)
              }}
            >
              <code>{cmd}</code>
              <span>{label}</span>
            </button>
          ))}
        </div>
      )}
      <div ref={outputRef} className="console-output" style={{ fontSize: font }} role="log">
        {!history.length ? (
          <div className="stack">
            <Terminal />
            {demo ? (
              <p>
                {tr(
                  'Нажмите команду выше или введите свою. Доступны pwd, ls и cat. Команды работают только с файлами этой аренды.',
                  'Try a command above or type your own. Only pwd, ls and cat are available, scoped to this rental.',
                )}
              </p>
            ) : (
              <p>
                {tr(
                  'Введите команду и нажмите Enter. Стрелки ↑ и ↓ открывают историю.',
                  'Type a command and press Enter. Use ↑ and ↓ for history.',
                )}
              </p>
            )}
            <small>
              {tr(
                'Команды выполняются по отдельности. История сохраняется в этой вкладке. Не вводите секреты.',
                'Each command runs separately. History is kept in this tab. Never enter secrets.',
              )}{' '}
            </small>
          </div>
        ) : !rows.length ? (
          <p>{tr('Совпадений нет', 'No matches')}</p>
        ) : (
          rows.map((h, i) => (
            <div key={i} className="entry">
              <CopyText text={[h.command, h.output, h.error].filter(Boolean).join('\n')} />
              <div>
                <span className="orange">{h.directory || '~'} $ </span>
                {h.command}
              </div>
              {h.output}
              <div className="bad">{h.error}</div>
            </div>
          ))
        )}
        {execMutation.isPending && <p>{tr('Выполняется…', 'Running…')}</p>}
      </div>
      <form
        className="row console-input-form"
        onSubmit={(e) => {
          filter('')
          handleSubmit(e)
        }}
      >
        <span className="orange">{currentDirectory} $</span>
        <input
          aria-label={
            serverType === 'allocated' ? tr('Демо-команда', 'Demo command') : tr('Команда SSH', 'SSH command')
          }
          style={{ fontSize: font }}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          ref={inputRef}
          value={command}
          onChange={handleCommandChange}
          onKeyDown={handleKeyDown}
          placeholder={tr('Введите команду', 'Enter a command')}
          readOnly={execMutation.isPending}
        />
        <button
          type="submit"
          className="primary icon"
          aria-label={tr('Выполнить', 'Run')}
          disabled={!command.trim() || execMutation.isPending}
        >
          <CornerDownLeft />
        </button>
      </form>
    </div>
  )
}
