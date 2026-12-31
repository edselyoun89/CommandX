import { tr } from '../locale'
import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { serversApi } from '../api/servers'
import ConfirmDialog from './ConfirmDialog'
import { sanitizeError } from '../utils/sanitizeError'

interface PackagesManagerProps {
  serverId: number
  serverType?: 'ssh' | 'allocated'
}

interface PackagePreset {
  id: string
  name: string
  description: string
  packages: string[]
}

const PACKAGE_PRESETS: PackagePreset[] = [
  {
    id: 'web',
    name: tr('Веб-разработка', 'Web development'),
    description: 'Flask, Django, FastAPI, requests, aiohttp',
    packages: ['flask', 'django', 'fastapi', 'requests', 'aiohttp', 'uvicorn', 'gunicorn'],
  },
  {
    id: 'data',
    name: 'Data Science',
    description: 'Pandas, NumPy, Matplotlib, Jupyter',
    packages: ['pandas', 'numpy', 'matplotlib', 'seaborn', 'jupyter', 'scipy', 'scikit-learn'],
  },
  {
    id: 'ml',
    name: 'Machine Learning',
    description: 'TensorFlow, PyTorch, scikit-learn',
    packages: ['tensorflow', 'torch', 'scikit-learn', 'keras', 'xgboost', 'lightgbm'],
  },
  {
    id: 'devops',
    name: 'DevOps',
    description: 'Docker, Kubernetes, Ansible, Boto3',
    packages: ['docker', 'kubernetes', 'ansible', 'boto3', 'paramiko', 'fabric'],
  },
  {
    id: 'api',
    name: 'API & REST',
    description: tr('REST клиенты и серверы', 'REST clients and servers'),
    packages: ['requests', 'httpx', 'flask-restful', 'djangorestframework', 'fastapi'],
  },
  {
    id: 'database',
    name: tr('Базы данных', 'Databases'),
    description: 'SQLAlchemy, psycopg2, pymongo',
    packages: ['sqlalchemy', 'psycopg2-binary', 'pymongo', 'redis'],
  },
]

const python = '"$HOME/venv/bin/python"'
const pip = python + ' -m pip --disable-pip-version-check --no-input '
const packageName = /^[A-Za-z0-9][A-Za-z0-9._-]*(?:==[A-Za-z0-9._+-]+)?$/

export default function PackagesManager({ serverId }: PackagesManagerProps) {
  const [custom, setCustom] = useState('')
  const [pending, setPending] = useState<{ label: string; command: string } | null>(null)
  const [validation, setValidation] = useState('')
  const packages = useQuery({
    queryKey: ['packages', serverId],
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const result = await serversApi.exec(
        serverId,
        'if test -x ' + python + '; then ' + pip + 'list --format=json; else echo null; fi',
      )
      if (!result.success)
        throw new Error(result.stderr || tr('Не удалось прочитать список', 'Could not load list'))
      return JSON.parse(result.stdout) as { name: string; version: string }[] | null
    },
  })
  const change = useMutation({
    mutationFn: async (command: string) => {
      const result = await serversApi.exec(serverId, command)
      if (!result.success)
        throw new Error(
          result.stderr ||
            tr('Проверьте доступ и состояние окружения', 'Check access and environment status'),
        )
    },
    onSettled: () => {
      void packages.refetch()
    },
  })
  function choose(names: string[], remove = false) {
    if (!names.length || !names.every((name) => packageName.test(name)) || names.join(' ').length > 700) {
      setValidation(
        tr(
          'Введите имена через пробел. Версию можно указать в формате requests==2.32.5.',
          'Separate names with spaces. Pin versions like requests==2.32.5.',
        ),
      )
      return
    }
    setValidation('')
    setPending({
      label: (remove ? tr('Удалить ', 'Delete ') : tr('Установить ', 'Install ')) + names.join(', '),
      command: pip + (remove ? 'uninstall -y ' : 'install ') + names.join(' '),
    })
  }
  const busy = change.isPending || packages.isFetching
  return (
    <div className="packages-manager">
      <div className="packages-header">
        <div>
          <h3>{tr('Библиотеки Python', 'Python packages')}</h3>
          <p className="venv-info">
            {tr('Окружение ~/venv на удалённом сервере', 'Remote environment in ~/venv')}
          </p>
        </div>
        <button className="btn-refresh" disabled={busy} onClick={() => packages.refetch()}>
          {tr('Обновить', 'Refresh')}{' '}
        </button>
      </div>
      <div className="packages-content">
        {packages.isLoading && <p role="status">{tr('Загрузка пакетов…', 'Loading packages…')}</p>}
        {packages.isError && (
          <p role="alert">
            {tr(
              'Проверьте SSH-подключение и наличие pip в ~/venv.',
              'Check your SSH connection and pip in ~/venv.',
            )}
          </p>
        )}
        {packages.data === null && (
          <section className="packages-section">
            <p>
              {tr(
                'Окружение ~/venv отсутствует. Для создания требуется Python 3 с модулем venv.',
                'No environment found in ~/venv. Python 3 and venv are required.',
              )}
            </p>
            <button
              className="btn-install"
              disabled={busy}
              onClick={() =>
                setPending({
                  label: tr('Создать окружение', 'Create environment'),
                  command: 'python3 -m venv "$HOME/venv"',
                })
              }
            >
              {tr('Создать окружение', 'Create environment')}{' '}
            </button>
          </section>
        )}
        {packages.data && (
          <>
            <section className="packages-section">
              <h4>{tr('Установка', 'Installation')}</h4>
              <div className="custom-install">
                <input
                  aria-label={tr('Имена пакетов', 'Package names')}
                  className="custom-packages-input"
                  value={custom}
                  placeholder={tr('Названия пакетов через пробел', 'Space-separated package names')}
                  onChange={(e) => setCustom(e.target.value)}
                />
                <button
                  disabled={busy || !custom.trim()}
                  className="btn-install"
                  onClick={() => choose(custom.trim().split(/[,\s]+/))}
                >
                  {tr('Установить', 'Install')}{' '}
                </button>
              </div>
              {validation && <p role="alert">{validation}</p>}
              <button
                disabled={busy}
                className="btn-install"
                onClick={() =>
                  setPending({
                    label: tr(
                      'Установить зависимости из ~/requirements.txt',
                      'Install dependencies from ~/requirements.txt',
                    ),
                    command: pip + 'install -r "$HOME/requirements.txt"',
                  })
                }
              >
                {tr('Из ~/requirements.txt', 'From ~/requirements.txt')}{' '}
              </button>
            </section>
            <section className="packages-section">
              <h4>{tr('Наборы пакетов', 'Package bundles')}</h4>
              <div className="presets-grid">
                {PACKAGE_PRESETS.map((group) => (
                  <div key={group.id} className="preset-card">
                    <h4>{group.name}</h4>
                    <p className="preset-description">{group.packages.join(', ')}</p>
                    <button disabled={busy} className="btn-install" onClick={() => choose(group.packages)}>
                      {tr('Установить набор', 'Install bundle')}{' '}
                    </button>
                  </div>
                ))}
              </div>
            </section>
            <section className="packages-section">
              <h4>
                {tr('Установлено ·', 'Installed ·')} {packages.data.length}
              </h4>
              <div className="installed-packages">
                {packages.data.map((item) => (
                  <div key={item.name} className="installed-package-item">
                    <span className="package-name">
                      {item.name} {item.version}
                    </span>
                    <button
                      disabled={busy}
                      className="btn-uninstall"
                      onClick={() => choose([item.name], true)}
                    >
                      {tr('Удалить', 'Delete')}{' '}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
        {change.isPending && <p role="status">{tr('Выполняется операция…', 'Working…')}</p>}
        {change.isError && (
          <p role="alert">
            {sanitizeError(change.error.message)}
            {tr('. Проверьте список до повторной попытки.', '. Check the list before trying again.')}
          </p>
        )}
        {change.isSuccess && <p role="status">{tr('Операция завершена', 'Operation complete')}</p>}
      </div>
      <ConfirmDialog
        isOpen={!!pending}
        title={tr('Изменить окружение на сервере?', 'Change the environment on this server?')}
        message={
          (pending?.label || '') +
          tr(' в ~/venv? Используйте только проверенные источники.', ' in ~/venv? Only use trusted sources.')
        }
        onCancel={() => setPending(null)}
        onConfirm={() => {
          if (pending) change.mutate(pending.command)
          setPending(null)
        }}
      />
    </div>
  )
}
