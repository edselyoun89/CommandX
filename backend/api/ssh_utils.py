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


def get_detailed_stats(server: Server | AllocatedServer) -> dict[str, Any]:
    """
    Получает детальную статистику системы с процентами использования

    Args:
        server: Объект сервера

    Returns:
        Dict с метриками: {cpu_percent, memory_percent, memory_used_mb, memory_total_mb,
                          disk_percent, disk_used_gb, disk_total_gb, ...}
    """
    stats = {
        'cpu_percent': None,
        'memory_percent': None,
        'memory_used_mb': None,
        'memory_total_mb': None,
        'disk_percent': None,
        'disk_used_gb': None,
        'disk_total_gb': None,
    }

    # Проверяем, что это не AllocatedServer (для них используется другая функция)
    from .models import AllocatedServer as AllocatedServerModel

    if isinstance(server, AllocatedServerModel):
        # Для allocated серверов не используем SSH
        return stats

    # Оптимизированная команда - получаем все метрики за один запрос
    # Используем более быстрые команды и объединяем их
    combined_command = r"""
    (
        export LC_ALL=C
        # CPU - используем более быструю команду
        cpu=$(top -bn1 2>/dev/null | grep 'Cpu(s)' | sed 's/.*, *\\([0-9.]*\\)%* id.*/\\1/' | awk '{print 100 - $1}' 2>/dev/null || echo '')
        echo "CPU:$cpu"
        
        # Memory - используем free
        mem=$(free -m 2>/dev/null | grep Mem | awk '{print $3, $2}' || echo '')
        echo "MEM:$mem"
        
        # Disk - используем df
        disk=$(df -BG / 2>/dev/null | tail -1 | awk '{print $3, $2, $5}' | sed 's/G//g' | sed 's/%//' || echo '')
        echo "DISK:$disk"
    ) 2>/dev/null
    """

    try:
        code, out, err = exec_command(server, combined_command, timeout=8)

        if code == 0 and out:
            lines = out.strip().split('\n')
            for line in lines:
                if line.startswith('CPU:'):
                    cpu_str = line.replace('CPU:', '').strip()
                    if cpu_str:
                        try:
                            cpu_val = float(cpu_str)
                            if 0 <= cpu_val <= 100:
                                stats['cpu_percent'] = round(cpu_val, 2)
                        except (ValueError, TypeError):
                            pass

                elif line.startswith('MEM:'):
                    mem_str = line.replace('MEM:', '').strip()
                    if mem_str:
                        parts = mem_str.split()
                        if len(parts) >= 2:
                            try:
                                memory_used = float(parts[0])
                                memory_total = float(parts[1])
                                if memory_total > 0:
                                    stats['memory_used_mb'] = round(memory_used, 2)
                                    stats['memory_total_mb'] = round(memory_total, 2)
                                    stats['memory_percent'] = round(
                                        (memory_used / memory_total) * 100, 2
                                    )
                            except (ValueError, TypeError, ZeroDivisionError):
                                pass

                elif line.startswith('DISK:'):
                    disk_str = line.replace('DISK:', '').strip()
                    if disk_str:
                        parts = disk_str.split()
                        if len(parts) >= 3:
                            try:
                                disk_used = float(parts[0])
                                disk_total = float(parts[1])
                                disk_percent = float(parts[2])
                                if disk_total > 0 and 0 <= disk_percent <= 100:
                                    stats['disk_used_gb'] = round(disk_used, 2)
                                    stats['disk_total_gb'] = round(disk_total, 2)
                                    stats['disk_percent'] = round(disk_percent, 2)
                            except (ValueError, TypeError):
                                pass

    except Exception as e:
        # В случае критической ошибки логируем, но возвращаем пустые значения
        import logging

        logger = logging.getLogger(__name__)
        logger.warning(f"Ошибка получения метрик для сервера {server.id}: {str(e)}")

    return stats


def test_connection(server: Server) -> tuple[str, str]:
    try:
        client = SSHClientFactory.connect(server, timeout=5)
        client.close()
        return 'ok', "Подключение успешно"
    except SSHConnectionError as e:
        return e.code, str(e)
    except Exception:
        return 'transport', 'Не удалось установить соединение'
