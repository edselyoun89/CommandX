"""
Утилиты для работы с SSH подключениями
"""

import io
import posixpath
import shlex
import socket
import threading
import time
from typing import Any

import paramiko
from django.conf import settings

from .host_trust import RestrictedDestination, parse_key, public_socket
from .models import AllocatedServer, Server


class SSHConnectionError(Exception):
    """Ошибка подключения к серверу"""

    def __init__(self, message, code='transport'):
        super().__init__(message)
        self.code = code


class SSHConnectionPool:
    """Share transports, never channels. No global lock during network I/O."""

    def __init__(self):
        self.items = {}
        self.lock = threading.RLock()
        self.guards = [threading.Lock() for _ in range(64)]

    def get_connection(self, server, timeout=5):
        if not server.is_active:
            raise SSHConnectionError("Подключение отключено")
        known = settings.PROJECT_ROOT / "known_hosts"
        version = (
            server.created_by_id,
            server.updated_at,
            known.stat().st_mtime_ns if known.exists() else None,
        )
        with self.guards[server.pk % len(self.guards)]:
            now = time.monotonic()
            with self.lock:
                for key, (client, _, last) in list(self.items.items()):
                    if now - last > 600:
                        self.items.pop(key)
                        client.close()
                item = self.items.get(server.pk)
                if item:
                    client, saved, _ = item
                    transport = client.get_transport()
                    if saved == version and transport and transport.is_authenticated():
                        self.items[server.pk] = (client, version, now)
                        return client
                    self.close_connection(server)
                if len(self.items) >= 128:
                    raise SSHConnectionError("Достигнут лимит открытых соединений")
            client = SSHClientFactory.connect(server, timeout)
            with self.lock:
                self.items[server.pk] = (client, version, time.monotonic())
            return client

    def close_connection(self, server):
        with self.lock:
            item = self.items.pop(server.pk, None)
        if item:
            item[0].close()


_connection_pool = SSHConnectionPool()


class SSHClientFactory:
    """Фабрика для создания SSH подключений"""

    @staticmethod
    def connect(server: Server, timeout: int = 5) -> paramiko.SSHClient:
        """
        Создает SSH подключение к серверу

        Args:
            server: Объект сервера
            timeout: Таймаут подключения в секундах

        Returns:
            SSHClient объект

        Raises:
            SSHConnectionError: При ошибке подключения
        """
        client = paramiko.SSHClient()
        client.set_missing_host_key_policy(paramiko.RejectPolicy())
        lookup = server.host if server.port == 22 else f'[{server.host}]:{server.port}'
        known = settings.PROJECT_ROOT / 'known_hosts'
        if server.host_key:
            try:
                key = parse_key(server.host_key)
                client.get_host_keys().add(lookup, key.get_name(), key)
            except ValueError as exc:
                raise SSHConnectionError('Проверьте открытый ключ хоста', 'host_key') from exc
        elif settings.LOCAL_MODE and known.exists():
            try:
                client.load_host_keys(str(known))
            except Exception as exc:
                raise SSHConnectionError("Проверьте формат known_hosts", 'host_key') from exc
        if not client.get_host_keys().lookup(lookup):
            raise SSHConnectionError(
                "Добавьте проверенный ключ сервера в настройках подключения",
                "untrusted",
            )

        sock = None

        def connect(**auth):
            nonlocal sock
            if not settings.LOCAL_MODE:
                sock = public_socket(server.host, server.port, timeout)
            client.connect(
                hostname=server.host,
                port=server.port,
                username=server.username,
                sock=sock,
                timeout=timeout,
                auth_timeout=timeout,
                banner_timeout=timeout,
                channel_timeout=timeout,
                look_for_keys=False,
                allow_agent=False,
                **auth,
            )

        try:
            # Для AllocatedServer не используем SSH - это локальные серверы
            # Эта функция не должна вызываться для AllocatedServer
            if isinstance(server, AllocatedServer):
                raise SSHConnectionError(
                    "Выданные серверы используют локальную файловую систему, SSH не требуется"
                )

            if server.auth_type == Server.AUTH_PASSWORD:
                connect(password=server.password or None)
            else:
                # Аутентификация по приватному ключу
                key_file = io.StringIO(server.private_key)
                pkey = None

                # Пробуем разные типы ключей
                key_types = [
                    (paramiko.RSAKey, 'RSA'),
                    (paramiko.Ed25519Key, 'Ed25519'),
                    (paramiko.ECDSAKey, 'ECDSA'),
                ]

                # DSSKey может быть недоступен в некоторых версиях
                try:
                    key_types.append((paramiko.DSSKey, 'DSS'))
                except AttributeError:
                    pass

                for key_class, key_name in key_types:
                    try:
                        key_file.seek(0)
                        pkey = key_class.from_private_key(key_file, password=server.passphrase or None)
                        break
                    except (paramiko.ssh_exception.SSHException, ValueError):
                        continue

                if pkey is None:
                    raise SSHConnectionError(
                        "Не удалось загрузить приватный ключ. Проверьте формат ключа.", "credential"
                    )

                connect(pkey=pkey)
            return client

        except Exception as e:
            client.close()
            if sock is not None:
                sock.close()
            if isinstance(e, SSHConnectionError):
                raise
            if isinstance(e, RestrictedDestination):
                raise SSHConnectionError('Нужен публичный адрес сервера', 'restricted') from e
            if isinstance(e, paramiko.BadHostKeyException):
                raise SSHConnectionError('Ключ хоста изменился', 'mismatch') from e
            if isinstance(e, paramiko.AuthenticationException):
                raise SSHConnectionError('Сервер отклонил данные входа', 'auth') from e
            if isinstance(e, paramiko.SSHException) and 'protocol banner' in str(e):
                raise SSHConnectionError('Не получен ответ службы SSH', 'banner') from e
            if isinstance(e, socket.gaierror):
                raise SSHConnectionError('Не удалось определить адрес сервера', 'dns') from e
            if isinstance(e, TimeoutError):
                raise SSHConnectionError('Сервер не ответил вовремя', 'timeout') from e
            if isinstance(e, (ConnectionRefusedError, paramiko.ssh_exception.NoValidConnectionsError)):
                raise SSHConnectionError('Порт SSH недоступен', 'refused') from e
            raise SSHConnectionError("Проверьте доступность, ключ хоста и данные входа") from e


def exec_command(
    server: Server | AllocatedServer, command: str, timeout: int = 30
) -> tuple[int, str, str]:
    """
    Выполняет команду на удаленном сервере
    Для SSH серверов использует интерактивную сессию для быстрого выполнения

    Args:
        server: Объект сервера
        command: Команда для выполнения
        timeout: Таймаут выполнения команды

    Returns:
        Tuple (exit_code, stdout, stderr)
    """
    # Для AllocatedServer не используем SSH
    if isinstance(server, AllocatedServer):
        raise SSHConnectionError("Выданные серверы используют локальную файловую систему")

    # Используем интерактивную сессию для быстрого выполнения команд
    from .ssh_interactive import exec_command_interactive

    return exec_command_interactive(server, command, timeout)


def remote_path_arg(path):
    if path == '~':
        return '"$HOME"'
    if path.startswith('~/'):
        return '"$HOME"/' + shlex.quote(path[2:])
    if not path.startswith('/'):
        path = './' + path
    return shlex.quote(path)


def list_directory(server: Server | AllocatedServer, path: str = '~') -> dict[str, Any]:
    """
    Получает список файлов в директории

    Args:
        server: Объект сервера
        path: Путь к директории

    Returns:
        Dict с результатами: {code, stdout, stderr}
    """
    command = f"LC_ALL=C ls -lah -- {remote_path_arg(path or '~')}"
    code, out, err = exec_command(server, command)
    return {"code": code, "stdout": out, "stderr": err}


def upload_file(
    server: Server | AllocatedServer, local_file_path: str, remote_file_path: str
) -> dict[str, Any]:
    """
    Загружает файл на удаленный сервер

    Args:
        server: Объект сервера
        local_file_path: Путь к локальному файлу (временный файл)
        remote_file_path: Путь на удаленном сервере

    Returns:
        Dict с результатами: {success, message}
    """
    if isinstance(server, AllocatedServer):
        raise SSHConnectionError("Выданные серверы используют локальную файловую систему")

    # Используем пул соединений
    client = _connection_pool.get_connection(server)

    try:
        with client.open_sftp() as sftp:
            sftp.get_channel().settimeout(30)
            sftp.put(local_file_path, remote_file_path.removeprefix('~/'))
        return {"success": True, "message": "Файл загружен"}
    except (paramiko.SSHException, OSError):
        _connection_pool.close_connection(server)
        return {"success": False, "message": "Не удалось загрузить файл"}


def create_file(server: Server | AllocatedServer, file_path: str) -> dict[str, Any]:
    """
    Создает пустой файл на удаленном сервере

    Args:
        server: Объект сервера
        file_path: Путь к файлу

    Returns:
        Dict с результатами: {success, message}
    """
    try:
        # Экранируем путь для безопасности
        safe_path = remote_path_arg(file_path)
        # Создаем родительские директории если нужно, затем создаем файл
        command = f"mkdir -p -- \"$(dirname -- {safe_path})\" && touch -- {safe_path}"
        exit_code, stdout, stderr = exec_command(server, command)

        if exit_code == 0:
            return {"success": True, "message": f"Файл {file_path} успешно создан"}
        else:
            return {"success": False, "message": f"Ошибка создания файла: {stderr or stdout}"}
    except Exception as e:
        return {"success": False, "message": f"Ошибка создания файла: {str(e)}"}


def create_directory(server: Server | AllocatedServer, dir_path: str) -> dict[str, Any]:
    """
    Создает директорию на удаленном сервере

    Args:
        server: Объект сервера
        dir_path: Путь к директории

    Returns:
        Dict с результатами: {success, message}
    """
    try:
        # Экранируем путь для безопасности
        safe_path = remote_path_arg(dir_path)
        # Создаем директорию с родительскими директориями
        command = f"mkdir -p {safe_path}"
        exit_code, stdout, stderr = exec_command(server, command)

        if exit_code == 0:
            return {"success": True, "message": f"Директория {dir_path} успешно создана"}
        else:
            return {"success": False, "message": f"Ошибка создания директории: {stderr or stdout}"}
    except Exception as e:
        return {"success": False, "message": f"Ошибка создания директории: {str(e)}"}


def rename_file(server: Server | AllocatedServer, old_path: str, new_path: str) -> dict[str, Any]:
    """
    Переименовывает файл или директорию на удаленном сервере

    Args:
        server: Объект сервера
        old_path: Старый путь
        new_path: Новый путь

    Returns:
        Dict с результатами: {success, message}
    """
    try:
        safe_old = remote_path_arg(old_path)
        safe_new = remote_path_arg(new_path)
        command = f"mv -- {safe_old} {safe_new}"
        exit_code, stdout, stderr = exec_command(server, command)

        if exit_code == 0:
            return {
                "success": True,
                "message": f"Файл/директория {old_path} успешно переименован(а) в {new_path}",
            }
        else:
            return {"success": False, "message": f"Ошибка переименования: {stderr or stdout}"}
    except Exception as e:
        return {"success": False, "message": f"Ошибка переименования: {str(e)}"}


def read_file(server: Server | AllocatedServer, file_path: str) -> dict[str, Any]:
    """
    Читает содержимое текстового файла на удаленном сервере

    Args:
        server: Объект сервера
        file_path: Путь к файлу

    Returns:
        Dict с результатами: {success, content, message}
    """
    try:
        client = _connection_pool.get_connection(server)
        with client.open_sftp() as sftp:
            sftp.get_channel().settimeout(30)
            with sftp.open(file_path.removeprefix('~/'), 'rb') as remote:
                content = remote.read(1024**2 + 1)
        if len(content) > 1024**2 or bytes([0]) in content:
            return {'success': False, 'message': 'Редактор поддерживает только текстовые файлы до 1 МБ'}
        return {'success': True, 'content': content.decode('utf-8'), 'message': 'Файл открыт'}
    except UnicodeDecodeError:
        return {'success': False, 'message': 'Для редактирования нужен файл в UTF-8'}
    except (OSError, paramiko.SSHException, SSHConnectionError):
        return {'success': False, 'message': 'Не удалось прочитать файл по SFTP'}


def write_file(server: Server | AllocatedServer, file_path: str, content: str) -> dict[str, Any]:
    """
    Записывает содержимое в файл на удаленном сервере

    Args:
        server: Объект сервера
        file_path: Путь к файлу
        content: Содержимое файла

    Returns:
        Dict с результатами: {success, message}
    """
    if not isinstance(content, str):
        return {'success': False, 'message': 'Ожидается текст'}
    payload = content.encode('utf-8')
    if len(payload) > 1024**2:
        return {'success': False, 'message': 'Редактор поддерживает файлы до 1 МБ'}
    try:
        client = _connection_pool.get_connection(server)
        with client.open_sftp() as sftp:
            sftp.get_channel().settimeout(30)
            sftp.putfo(io.BytesIO(payload), file_path.removeprefix('~/'), file_size=len(payload))
        return {'success': True, 'message': 'Файл сохранён'}
    except (OSError, paramiko.SSHException, SSHConnectionError):
        return {'success': False, 'message': 'Не удалось сохранить файл по SFTP'}


def search_files(
    server: Server | AllocatedServer, search_path: str, pattern: str, max_results: int = 100
) -> dict[str, Any]:
    """
    Ищет файлы по имени на удаленном сервере

    Args:
        server: Объект сервера
        search_path: Путь для поиска (директория, где искать)
        pattern: Паттерн для поиска (имя файла или часть имени)
        max_results: Максимальное количество результатов

    Returns:
        Dict с результатами: {success, files: [список путей], message}
    """
    try:
        safe_path = remote_path_arg(search_path)
        safe_pattern = shlex.quote('*' + pattern + '*')

        # Используем find для поиска файлов
        # -type f - только файлы (не директории)
        # -name "*pattern*" - поиск по имени с подстановочными знаками
        # 2>/dev/null - скрываем ошибки доступа
        command = f"find {safe_path} -type f -name {safe_pattern} 2>/dev/null | head -n {max_results}"
        exit_code, stdout, stderr = exec_command(server, command, timeout=60)

        if exit_code == 0:
            files = [line.strip() for line in stdout.strip().split('\n') if line.strip()]
            return {
                "success": True,
                "files": files,
                "count": len(files),
                "message": f"Найдено {len(files)} файл(ов)",
            }
        else:
            return {
                "success": False,
                "files": [],
                "count": 0,
                "message": f"Ошибка поиска: {stderr or 'Неизвестная ошибка'}",
            }
    except Exception as e:
        return {"success": False, "files": [], "count": 0, "message": f"Ошибка поиска файлов: {str(e)}"}


def delete_file(server: Server | AllocatedServer, file_path: str) -> dict[str, Any]:
    """
    Удаляет файл или директорию на удаленном сервере

    Args:
        server: Объект сервера
        file_path: Путь к файлу или директории

    Returns:
        Dict с результатами: {success, message}
    """
    try:
        # Экранируем путь для безопасности
        safe_path = remote_path_arg(file_path)
        # Используем rm -rf для удаления файлов и директорий
        if posixpath.normpath(file_path) in ('.', '/', '~', '..', '//'):
            return {'success': False, 'message': 'Удаление корня запрещено'}
        command = f"rm -rf -- {safe_path}"
        exit_code, stdout, stderr = exec_command(server, command)

        if exit_code == 0:
            return {"success": True, "message": f"Файл/директория {file_path} успешно удален(а)"}
        else:
            return {"success": False, "message": f"Ошибка удаления: {stderr or stdout}"}
    except Exception as e:
        return {"success": False, "message": f"Ошибка удаления: {str(e)}"}


def get_system_stats(server: Server | AllocatedServer) -> dict[str, Any]:
    """
    Получает базовую статистику системы

    Args:
        server: Объект сервера

    Returns:
        Dict с результатами: {code, stdout, stderr}
    """
    # Универсальная команда для получения статистики
    # Работает на Linux и macOS
    command = """
    echo "=== CPU ===" && \
    (grep -c ^processor /proc/cpuinfo 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null || echo "N/A") && \
    echo "=== Memory ===" && \
    (free -h 2>/dev/null | grep Mem || vm_stat 2>/dev/null | head -5 || echo "N/A") && \
    echo "=== Uptime ===" && \
    (uptime 2>/dev/null || echo "N/A") && \
    echo "=== Disk ===" && \
    (df -h / 2>/dev/null | tail -1 || echo "N/A")
    """

    code, out, err = exec_command(server, command)
    return {"code": code, "stdout": out, "stderr": err}


METRICS_COMMAND = r"""
export LC_ALL=C
awk '/^cpu /{printf "TICKS %.0f %.0f\n",$2+$3+$4+$5+$6+$7+$8+$9,$5+$6;exit}' /proc/stat
awk '/^MemTotal:/ {total=$2} /^MemAvailable:/ {available=$2; found=1}
     /^MemFree:/ {free=$2} /^Buffers:/ {buffers=$2} /^Cached:/ {cache=$2}
     END {if(total>0 && (found || free>0)) print "MEM",total,(found?available:free+buffers+cache)}' /proc/meminfo
df -Pk / | awk 'END {if(NF>=6) print "DISK",$(NF-4),$(NF-3),$(NF-1)}'
sleep 1
awk '/^cpu /{printf "TICKS %.0f %.0f\n",$2+$3+$4+$5+$6+$7+$8+$9,$5+$6;exit}' /proc/stat
""".strip()


def parse_metrics(output):
    stats = dict.fromkeys(
        (
            'cpu_percent',
            'memory_percent',
            'memory_used_mb',
            'memory_total_mb',
            'disk_percent',
            'disk_used_gb',
            'disk_total_gb',
        )
    )
    ticks = []
    for line in output.splitlines():
        parts = line.split()
        if not parts or parts[0] not in ('TICKS', 'DISK', 'MEM'):
            continue
        try:
            values = [int(x.rstrip('%')) for x in parts[1:]]
            if not all(0 <= x < 2**63 for x in values):
                continue
            if parts[0] == 'DISK':
                total, used, percent = values
                if total and used <= total and percent <= 100:
                    stats.update(
                        disk_total_gb=round(total / 1048576, 2),
                        disk_used_gb=round(used / 1048576, 2),
                        disk_percent=percent,
                    )
            else:
                total, spare = values
                if not total or spare > total:
                    continue
                if parts[0] == 'TICKS':
                    ticks.append((total, spare))
                else:
                    stats.update(
                        memory_total_mb=round(total / 1024, 2),
                        memory_used_mb=round((total - spare) / 1024, 2),
                        memory_percent=round(100 * (total - spare) / total, 2),
                    )
        except ValueError:
            continue
    if len(ticks) == 2:
        elapsed = ticks[1][0] - ticks[0][0]
        idle = ticks[1][1] - ticks[0][1]
        if elapsed > 0 and 0 <= idle <= elapsed:
            stats['cpu_percent'] = round(100 * (elapsed - idle) / elapsed, 2)
    if not any(v is not None for v in stats.values()):
        raise SSHConnectionError('Нет данных мониторинга. Проверьте /proc, awk и df.', 'metrics')
    return stats


def get_detailed_stats(server: Server) -> dict[str, Any]:
    _, out, _ = exec_command(server, METRICS_COMMAND, timeout=8)
    return parse_metrics(out)


def test_connection(server: Server) -> tuple[str, str]:
    try:
        client = SSHClientFactory.connect(server, timeout=5)
        client.close()
        return 'ok', "Подключение успешно"
    except SSHConnectionError as e:
        return e.code, str(e)
    except Exception:
        return 'transport', 'Не удалось установить соединение'
