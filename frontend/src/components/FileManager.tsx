import { tr } from '../locale'
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Upload,
  FolderPlus,
  FilePlus,
  RefreshCw,
  FileText,
  Folder,
  Ellipsis,
  Trash2,
  Pencil,
  Play,
  Square,
  FolderOpen,
  ChevronRight,
} from 'lucide-react'
import { serversApi } from '../api/servers'
import { paymentApi as spaces } from '../api/payment'
import { Loading, Failure, Empty, Modal, CopyText, Filter, errorText } from '../ui'
import CodeEditor, { detectLanguage } from './CodeEditor'
const local = {
  listDirectory: spaces.allocatedServerListDirectory,
  createFile: spaces.allocatedServerCreateFile,
  createDirectory: spaces.allocatedServerCreateDirectory,
  readFile: spaces.allocatedServerReadFile,
  writeFile: spaces.allocatedServerWriteFile,
  deleteFile: spaces.allocatedServerDeleteFile,
  renameFile: spaces.allocatedServerRenameFile,
  uploadFile: spaces.allocatedServerUploadFile,
  searchFiles: spaces.allocatedServerSearchFiles,
}
type Item = { path: string; name: string; dir: boolean; size: string; stamp: string; mode: string }
function parse(out: string, path: string) {
  const rows: Item[] = []
  for (const line of out.split('\n')) {
    const m = /^([d\-l]\S*)\s+\d+\s+\S+\s+\S+\s+(\S+)\s+(\S+\s+\S+\s+\S+)\s(.+)$/.exec(line)
    if (!m) continue
    const name = m[1][0] === 'l' ? m[4].split(' -> ')[0] : m[4]
    if (!name || name === '.' || name === '..' || name.includes('/')) continue
    rows.push({ path: path + '/' + name, name, dir: m[1][0] === 'd', size: m[2], stamp: m[3], mode: m[1] })
  }
  return rows.sort(
    (a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name, 'ru', { numeric: true }),
  )
}
function check<T extends { success: boolean; message: string }>(result: T) {
  if (!result.success) throw new Error(result.message || tr('Операция недоступна', 'Operation unavailable'))
  return result
}
type Task = 'Файл' | 'Папка' | 'Переименовать' | 'File' | 'Folder' | 'Rename'
export default function Files({
  serverId: id,
  serverType,
}: {
  serverId: number
  serverType: 'allocated' | 'ssh'
}) {
  const api = serverType === 'ssh' ? serversApi : local
  const [path, go] = useState('~'),
    [filter, set] = useState(''),
    [deep, search] = useState('')
  const [selected, select] = useState<string[]>([]),
    [item, choose] = useState<Item>(),
    [task, open] = useState<Task>()
  const [busy, wait] = useState(false),
    [error, fail] = useState(''),
    [status, say] = useState(''),
    [drag, hover] = useState(false)
  const [file, edit] = useState<{ path: string; text: string }>(),
    [text, write] = useState('')
  const [running, save] = useState<Record<string, number>>({})
  const dirty = !!file && text !== file.text
  useEffect(() => {
    if (!dirty) return
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  const list = useQuery({
    queryKey: ['files', id, serverType, path, deep],
    retry: false,
    queryFn: async () => {
      if (deep)
        return check(await api.searchFiles(id, path, deep, 100)).files.map((p) => ({
          name: p.split('/').pop()!,
          path: p,
          dir: false,
          size: '',
          stamp: '',
          mode: '',
        }))
      const res = await api.listDirectory(id, path)
      if (res.code !== 0)
        throw new Error(res.stderr || tr('Нет доступа к каталогу', 'Cannot access this folder'))
      return parse(res.stdout, path)
    },
  })
  const all = list.data || []
  const rows = deep ? all : all.filter((f) => f.name.toLowerCase().includes(filter.trim().toLowerCase()))
  const crumbs = path.split('/')
  function change(q: string) {
    set(q)
    search('')
    select([])
    fail('')
    say('')
  }
  function navigate(p: string) {
    go(p)
    change('')
  }
  function close() {
    if (busy) return
    if (dirty && !confirm(tr('Закрыть файл без сохранения изменений?', 'Close without saving changes?')))
      return
    edit(undefined)
    choose(undefined)
    open(undefined)
    fail('')
  }
  async function run(fn: () => Promise<void>, reload = true) {
    if (busy) return
    wait(true)
    say('')
    fail('')
    try {
      await fn()
      if (reload) {
        select([])
        choose(undefined)
        open(undefined)
      }
    } catch (e) {
      fail(errorText(e))
    } finally {
      if (reload) await list.refetch()
      wait(false)
    }
  }
  function read(f: Item) {
    if (f.dir) {
      navigate(f.path)
      return
    }
    run(async () => {
      const value = check(await api.readFile(id, f.path)).content || ''
      if (value.includes('\0'))
        throw new Error(tr('Для просмотра доступны только текстовые файлы', 'Only text files can be opened'))
      edit({ path: f.path, text: value })
      write(value)
    }, false)
  }
  function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const name = String(new FormData(e.currentTarget).get('name')).trim()
    if (!name || name === '.' || name === '..' || /[/\\\x00-\x1f]/.test(name)) {
      fail(tr('Укажите имя без разделителей пути', 'Enter a name without path separators'))
      return
    }
    const target =
      (task === tr('Переименовать', 'Rename') && item
        ? item.path.slice(0, item.path.lastIndexOf('/'))
        : path) +
      '/' +
      name
    if (all.some((f) => f.path === target)) {
      fail(tr('Такое имя уже существует', 'This name is already in use'))
      return
    }
    run(async () => {
      check(
        await (task === tr('Папка', 'Folder')
          ? api.createDirectory(id, target)
          : task === tr('Переименовать', 'Rename') && item
            ? api.renameFile(id, item.path, target)
            : api.createFile(id, target)),
      )
      say(tr('Готово · ', 'Done · ') + name)
    })
  }
  function remove(paths: string[]) {
    if (
      !confirm(
        tr(
          'Удалить без восстановления, включая содержимое папок?\n',
          'Permanently delete these items and all folder contents?\n',
        ) + paths.join('\n'),
      )
    )
      return
    run(async () => {
      for (const p of paths) {
        check(await api.deleteFile(id, p))
        select((old) => old.filter((v) => v !== p))
      }
      say(tr('Удалено объектов · ', 'Items deleted · ') + paths.length)
    })
  }
  function upload(files: File[]) {
    hover(false)
    if (!files.length || deep || list.isError || list.isFetching) return
    const names = new Set(all.map((f) => f.name))
    for (const f of files) {
      if (names.has(f.name) && !confirm(tr('Заменить ', 'Replace ') + f.name + '?')) return
      names.add(f.name)
    }
    run(async () => {
      for (const f of files) check(await api.uploadFile(id, f, path + '/' + f.name))
      say(tr('Загружено файлов · ', 'Files uploaded · ') + files.length)
    })
  }
  function execute(f: Item) {
    const pid = running[f.path]
    if (
      serverType !== 'ssh' ||
      !confirm(
        pid
          ? tr('Остановить процесс ', 'Stop process ') +
              pid +
              tr('? Проверьте PID перед остановкой.', '? Check the PID before stopping.')
          : tr('Запустить на сервере ', 'Run on server ') +
              f.name +
              tr('? Вывод будет записан в ', '? Output will be written to ') +
              f.name +
              '.log.',
      )
    )
      return
    const quote = (s: string) => "'" + s.replace(/'/g, "'\\''") + "'"
    const folder = path === '~' ? '"$HOME"' : '"$HOME"/' + quote(path.slice(2))
    const file = quote('./' + f.name)
    const runner = /\.py$/i.test(f.name) ? '"$HOME/venv/bin/python"' : /\.js$/i.test(f.name) ? 'node' : 'sh'
    const command = pid
      ? 'kill ' + pid
      : 'cd -- ' +
        folder +
        ' && { nohup ' +
        runner +
        ' ' +
        file +
        ' > ' +
        file +
        '.log 2>&1 < /dev/null & echo $!; }'
    run(async () => {
      const res = await serversApi.exec(id, command)
      if (!res.success)
        throw new Error(res.error || res.stderr || tr('Команда завершилась с ошибкой', 'Command failed'))
      const next = pid ? 0 : Number(res.stdout.trim())
      if (!pid && (!Number.isSafeInteger(next) || next < 2))
        throw new Error(tr('Не получен номер процесса', 'No process ID returned'))
      save({ ...running, [f.path]: next })
      say(pid ? tr('Сигнал отправлен', 'Signal sent') : tr('Запущен процесс · ', 'Process started · ') + next)
    })
  }
  const alert = error && <Failure text={error} />
  const blocked = busy || list.isFetching || list.isError || !!deep
  return (
    <section
      className={'files stack ' + (drag ? 'drag' : '')}
      onDragOver={(e) => {
        e.preventDefault()
        if (!blocked) hover(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) hover(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        upload(Array.from(e.dataTransfer.files))
      }}
    >
      <div className="row spread wrap">
        <div className="row wrap crumbs">
          <FolderOpen />
          {crumbs.map((v, i) => (
            <span className="row" key={i}>
              <button
                disabled={busy}
                className="text mono"
                onClick={() => navigate(crumbs.slice(0, i + 1).join('/'))}
              >
                {v}
              </button>
              {i < crumbs.length - 1 && <ChevronRight />}
            </span>
          ))}
          <CopyText text={path} />
        </div>
        <div className="row wrap file-buttons">
          <button disabled={blocked} onClick={() => open(tr('Файл', 'File'))}>
            <FilePlus />
            {tr('Файл', 'File')}{' '}
          </button>
          <button disabled={blocked} onClick={() => open(tr('Папка', 'Folder'))}>
            <FolderPlus />
            {tr('Папка', 'Folder')}{' '}
          </button>
          <label className="btn file-pick primary">
            <Upload />
            {tr('Загрузить', 'Upload')}{' '}
            <input
              type="file"
              multiple
              disabled={blocked}
              onChange={(e) => {
                upload(Array.from(e.target.files || []))
                e.target.value = ''
              }}
            />
          </label>
        </div>
      </div>
      <form
        className="row wrap tools"
        onSubmit={(e) => {
          e.preventDefault()
          if (filter.trim() && !busy) {
            select([])
            search(filter.trim())
          }
        }}
      >
        <Filter label={tr('Имя файла', 'File name')} value={filter} change={change} />
        <button disabled={!filter.trim() || busy}>{tr('Искать во вложенных', 'Include subfolders')}</button>
        <button
          type="button"
          className="icon"
          aria-label={tr('Обновить', 'Refresh')}
          disabled={busy}
          onClick={() => list.refetch()}
        >
          <RefreshCw />
        </button>
        {!!selected.length && (
          <button type="button" className="danger" disabled={busy} onClick={() => remove(selected)}>
            <Trash2 />
            {tr('Удалить ·', 'Delete ·')} {selected.length}
          </button>
        )}
      </form>
      {deep && (
        <div className="row">
          <p>{tr('До 100 совпадений во вложенных папках', 'Up to 100 matches in subfolders')}</p>
          <button disabled={busy} onClick={() => change('')}>
            {tr('Сбросить', 'Reset')}{' '}
          </button>
        </div>
      )}
      {!task && !file && !item && alert}
      {busy ? <p role="status">{tr('Выполняется…', 'Running…')}</p> : status && <p role="status">{status}</p>}
      {list.isLoading ? (
        <Loading />
      ) : list.isError ? (
        <Failure text={errorText(list.error)} retry={list.refetch} />
      ) : !rows.length ? (
        <Empty
          title={filter ? tr('Совпадений нет', 'No matches') : tr('В папке пусто', 'This folder is empty')}
          hint={tr('Перетащите файлы сюда или выберите «Загрузить».', 'Drop files here or choose Upload.')}
        />
      ) : (
        <div className="table scroll">
          <table>
            <thead>
              <tr>
                <th>
                  <input
                    type="checkbox"
                    aria-label={tr('Выбрать все', 'Select all')}
                    checked={rows.every((f) => selected.includes(f.path))}
                    onChange={(e) => select(e.target.checked ? rows.map((f) => f.path) : [])}
                  />
                </th>
                <th>{tr('Название', 'Name')}</th>
                <th>{tr('Размер', 'Size')}</th>
                <th>{tr('Изменён', 'Modified')}</th>
                <th>{tr('Права', 'Permissions')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((f) => (
                <tr
                  key={f.path}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    if (!busy) choose(f)
                  }}
                >
                  <td>
                    <input
                      aria-label={tr('Выбрать ', 'Select ') + f.name}
                      type="checkbox"
                      checked={selected.includes(f.path)}
                      onChange={(e) =>
                        select(
                          e.target.checked ? [...selected, f.path] : selected.filter((p) => p !== f.path),
                        )
                      }
                    />
                  </td>
                  <td>
                    <button className="text file-name" disabled={busy} onClick={() => read(f)}>
                      {f.dir ? <Folder className="orange" /> : <FileText />}
                      {deep ? f.path : f.name}
                    </button>
                  </td>
                  <td>{f.dir || !f.size ? '—' : f.size + (/^\d+$/.test(f.size) ? tr(' Б', ' B') : '')}</td>
                  <td>{f.stamp || '—'}</td>
                  <td className="mono">{f.mode || '—'}</td>
                  <td>
                    <button
                      className="icon ghost"
                      aria-label={tr('Действия · ', 'Actions · ') + f.name}
                      disabled={busy}
                      onClick={() => {
                        fail('')
                        choose(f)
                      }}
                    >
                      <Ellipsis />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!deep && (
        <small>
          {tr(
            'Перетащите файлы для загрузки. Дополнительные действия доступны по правой кнопке мыши.',
            'Drop files to upload them. Right-click for more actions.',
          )}
        </small>
      )}
      {task ? (
        <Modal title={task} close={close}>
          <form className="stack" onSubmit={create}>
            <label>
              {tr('Имя', 'Name')}{' '}
              <input name="name" autoFocus required maxLength={255} defaultValue={item?.name} />
            </label>
            {alert}
            <button className="primary" disabled={busy}>
              {task === tr('Переименовать', 'Rename') ? task : tr('Создать', 'Create')}
            </button>
          </form>
        </Modal>
      ) : item ? (
        <Modal title={item.name} close={close}>
          <div className="row">
            <code>{item.path}</code>
            <CopyText text={item.path} />
          </div>
          {alert}
          {!deep && (
            <button disabled={busy} onClick={() => open(tr('Переименовать', 'Rename'))}>
              <Pencil />
              {tr('Переименовать', 'Rename')}{' '}
            </button>
          )}
          {!deep && serverType === 'ssh' && !item.dir && /\.(py|sh|js)$/i.test(item.name) && (
            <button disabled={busy} onClick={() => execute(item)}>
              {running[item.path] ? (
                <>
                  <Square />
                  {tr('Остановить ·', 'Stop ·')} {running[item.path]}
                </>
              ) : (
                <>
                  <Play />
                  {tr('Запустить', 'Run')}{' '}
                </>
              )}
            </button>
          )}
          <button className="danger" disabled={busy} onClick={() => remove([item.path])}>
            <Trash2 />
            {tr('Удалить', 'Delete')}{' '}
          </button>
        </Modal>
      ) : null}
      {file && (
        <Modal wide title={file.path} close={close}>
          <CodeEditor value={text} onChange={write} readOnly={busy} language={detectLanguage(file.path)} />
          {alert}
          <div className="row spread wrap">
            <small>
              {dirty
                ? tr('Есть несохранённые изменения', 'Unsaved changes')
                : tr('Без изменений', 'No changes')}{' '}
              · {text.split('\n').length} {tr('стр.', 'lines')}{' '}
            </small>
            <button
              className="primary"
              disabled={!dirty || busy}
              onClick={() =>
                run(async () => {
                  check(await api.writeFile(id, file.path, text))
                  edit(undefined)
                  say(tr('Файл сохранён', 'File saved'))
                })
              }
            >
              {tr('Сохранить', 'Save')}{' '}
            </button>
          </div>
        </Modal>
      )}
    </section>
  )
}
