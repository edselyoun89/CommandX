"""
Утилиты для работы с выданными серверами (виртуальная файловая система)
"""

import shlex
import shutil
import stat
import time
from pathlib import Path, PureWindowsPath
from typing import Any

from django.conf import settings

from .models import AllocatedServer


def get_server_root(server: AllocatedServer) -> Path:
    """
    Получает корневую директорию для сервера пользователя
    """
    server_root = settings.ALLOCATED_SERVERS_ROOT.resolve()
    for component in (f"user_{server.user_id}", f"server_{server.pk}"):
        server_root = server_root / component
        if server_root.is_symlink() or getattr(server_root, "is_junction", lambda: False)():
            raise ValueError("Ссылки не поддерживаются")
        server_root.mkdir(parents=True, exist_ok=True)
    return server_root


def normalize_path(server, path):
    root = get_server_root(server).resolve()
    if not isinstance(path, str) or len(path) > 500 or '\\' in path or ':' in path:
        raise ValueError("Недопустимый путь")
    if path == '~':
        return root
    result = root
    for part in path.removeprefix('~/').split('/'):
        if part in ('', '.'):
            continue
        if (
            part == '..'
            or part.endswith((' ', '.'))
            or PureWindowsPath(part).is_reserved()
            or any(ord(char) < 32 or char in '<>"|?*' for char in part)
        ):
            raise ValueError("Недопустимое имя файла")
        result = result / part
        if result.is_symlink() or getattr(result, 'is_junction', lambda: False)():
            raise ValueError("Ссылки не поддерживаются")
    result.resolve().relative_to(root)
    return result


def exec_command_local(server, command, timeout=30):
    """Interpret a small read-only vocabulary. Never invoke the host shell."""
    try:
        args = shlex.split(command)
        if args == ['pwd']:
            return 0, '/\n', ''
        if args and args[0] == 'ls':
            paths = [arg for arg in args[1:] if not arg.startswith('-')]
            if len(paths) <= 1:
                result = list_directory_local(server, paths[0] if paths else '~')
                return result['code'], result['stdout'], result['stderr']
        if len(args) == 2 and args[0] == 'cat':
            result = read_file_local(server, args[1])
            if result['success']:
                return 0, result['content'], ''
            return 1, '', result['message']
    except (ValueError, TypeError):
        return 2, '', 'Некорректная команда'
    return (
        126,
        '',
        'Файловое пространство поддерживает только pwd, ls и cat. Для оболочки подключите SSH.',
    )


def list_directory_local(server, path='~'):
    try:
        folder = normalize_path(server, path)
        lines = []
        for entry in sorted(folder.iterdir(), key=lambda p: p.name.casefold()):
            info = entry.lstat()
            stamp = time.strftime('%b %d %H:%M', time.gmtime(info.st_mtime))
            lines.append(
                f'{stat.filemode(info.st_mode)} 1 user user {info.st_size} {stamp} {entry.name}'
            )
        return {'code': 0, 'stdout': '\n'.join(lines), 'stderr': ''}
    except (ValueError, OSError):
        return {'code': 1, 'stdout': '', 'stderr': 'Каталог недоступен'}


def upload_file_local(
    server: AllocatedServer, local_file_path: str, remote_file_path: str
) -> dict[str, Any]:
    """
    Загружает файл в директорию сервера (локально)
    """
    try:
        target_path = normalize_path(server, remote_file_path)

        # Если путь указывает на директорию, используем имя исходного файла
        if target_path.is_dir():
            source_name = Path(local_file_path).name
            target_path = target_path / source_name

        # Создаем родительские директории если нужно
        target_path.parent.mkdir(parents=True, exist_ok=True)

        # Копируем файл
        shutil.copy2(local_file_path, target_path)

        return {"success": True, "message": f"Файл успешно загружен в {remote_file_path}"}
    except Exception:
        return {"success": False, "message": "Не удалось выполнить файловую операцию"}


def create_file_local(server: AllocatedServer, file_path: str) -> dict[str, Any]:
    """
    Создает пустой файл (локально)
    """
    try:
        target_path = normalize_path(server, file_path)

        # Проверяем, что путь находится внутри корневой директории
        server_root = get_server_root(server)
        try:
            target_path.resolve().relative_to(server_root.resolve())
        except ValueError:
            return {"success": False, "message": "Доступ запрещен: выход за пределы директории сервера"}

        # Проверяем, что файл еще не существует
        if target_path.exists():
            return {"success": False, "message": f"Файл уже существует: {file_path}"}

        # Создаем родительские директории если нужно
        target_path.parent.mkdir(parents=True, exist_ok=True)

        # Создаем пустой файл
        target_path.touch()

        return {"success": True, "message": f"Файл {file_path} успешно создан"}
    except Exception:
        return {"success": False, "message": "Не удалось выполнить файловую операцию"}


def create_directory_local(server: AllocatedServer, dir_path: str) -> dict[str, Any]:
    """
    Создает директорию (локально)
    """
    try:
        target_path = normalize_path(server, dir_path)

        # Проверяем, что путь находится внутри корневой директории
        server_root = get_server_root(server)
        try:
            target_path.resolve().relative_to(server_root.resolve())
        except ValueError:
            return {"success": False, "message": "Доступ запрещен: выход за пределы директории сервера"}

        # Проверяем, что директория еще не существует
        if target_path.exists():
            return {"success": False, "message": f"Директория уже существует: {dir_path}"}

        # Создаем директорию
        target_path.mkdir(parents=True, exist_ok=True)

        return {"success": True, "message": f"Директория {dir_path} успешно создана"}
    except Exception:
        return {"success": False, "message": "Не удалось выполнить файловую операцию"}


def rename_file_local(server: AllocatedServer, old_path: str, new_path: str) -> dict[str, Any]:
    """
    Переименовывает файл или директорию (локально)
    """
    try:
        old_target = normalize_path(server, old_path)
        new_target = normalize_path(server, new_path)

        # Проверяем, что оба пути находятся внутри корневой директории
        server_root = get_server_root(server)
        try:
            if old_target == server_root.resolve():
                raise ValueError("Корень защищён")
            old_target.resolve().relative_to(server_root.resolve())
            new_target.resolve().relative_to(server_root.resolve())
        except ValueError:
            return {"success": False, "message": "Доступ запрещен: выход за пределы директории сервера"}

        if not old_target.exists():
            return {"success": False, "message": f"Файл или директория не найдены: {old_path}"}

        if new_target.exists():
            return {"success": False, "message": f"Файл или директория уже существует: {new_path}"}

        # Переименовываем
        old_target.rename(new_target)

        return {
            "success": True,
            "message": f"Файл/директория {old_path} успешно переименован(а) в {new_path}",
        }
    except Exception:
        return {"success": False, "message": "Не удалось выполнить файловую операцию"}


def read_file_local(server: AllocatedServer, file_path: str) -> dict[str, Any]:
    """
    Читает содержимое файла (локально)
    """
    try:
        target_path = normalize_path(server, file_path)

        # Проверяем, что путь находится внутри корневой директории
        server_root = get_server_root(server)
        try:
            target_path.resolve().relative_to(server_root.resolve())
        except ValueError:
            return {"success": False, "message": "Доступ запрещен: выход за пределы директории сервера"}

        if not target_path.exists():
            return {"success": False, "message": f"Файл не найден: {file_path}"}

        if target_path.is_dir():
            return {"success": False, "message": f"Это директория, а не файл: {file_path}"}

        # Читаем файл
        try:
            if target_path.stat().st_size > 1024**2:
                raise ValueError("Слишком большой файл")
            content = target_path.read_text(encoding='utf-8')
            return {"success": True, "content": content, "message": "Файл успешно прочитан"}
        except UnicodeDecodeError:
            # Если файл не текстовый, возвращаем ошибку
            return {
                "success": False,
                "message": "Файл не является текстовым и не может быть отредактирован",
            }
        except Exception:
            return {"success": False, "message": "Не удалось выполнить файловую операцию"}
    except Exception:
        return {"success": False, "message": "Не удалось выполнить файловую операцию"}


def write_file_local(server: AllocatedServer, file_path: str, content: str) -> dict[str, Any]:
    """
    Записывает содержимое в файл (локально)
    """
    try:
        target_path = normalize_path(server, file_path)

        # Проверяем, что путь находится внутри корневой директории
        server_root = get_server_root(server)
        try:
            target_path.resolve().relative_to(server_root.resolve())
        except ValueError:
            return {"success": False, "message": "Доступ запрещен: выход за пределы директории сервера"}

        if target_path.is_dir():
            return {"success": False, "message": f"Это директория, а не файл: {file_path}"}

        # Создаем родительские директории если нужно
        target_path.parent.mkdir(parents=True, exist_ok=True)

        # Записываем файл
        if not isinstance(content, str) or len(content.encode()) > 1024**2:
            return {'success': False, 'message': 'Редактор поддерживает файлы до 1 МБ'}
        target_path.write_text(content, encoding='utf-8', newline='')

        return {"success": True, "message": f"Файл {file_path} успешно сохранен"}
    except Exception:
        return {"success": False, "message": "Не удалось выполнить файловую операцию"}


def search_files_local(
    server: AllocatedServer, search_path: str, pattern: str, max_results: int = 100
) -> dict[str, Any]:
    """
    Ищет файлы по имени в локальной файловой системе сервера

    Args:
        server: Объект сервера
        search_path: Путь для поиска (директория, где искать)
        pattern: Паттерн для поиска (имя файла или часть имени)
        max_results: Максимальное количество результатов

    Returns:
        Dict с результатами: {success, files: [список путей], message}
    """
    try:
        # Нормализуем путь поиска
        search_root = normalize_path(server, search_path)

        if not search_root.exists() or not search_root.is_dir():
            return {
                "success": False,
                "files": [],
                "count": 0,
                "message": f"Директория не найдена: {search_path}",
            }

        # Ищем файлы с помощью Path.rglob
        files = []
        server_root = get_server_root(server)
        server_root_resolved = server_root.resolve()

        try:
            # Используем rglob для рекурсивного поиска
            for file_path in search_root.rglob('*'):
                if pattern.casefold() not in file_path.name.casefold():
                    continue
                # Проверяем, что файл находится внутри корневой директории сервера
                try:
                    file_path.resolve().relative_to(server_root_resolved)
                    if file_path.is_file():
                        # Возвращаем относительный путь от корня сервера
                        relative_path = file_path.relative_to(server_root_resolved)
                        # Форматируем как ~/path/to/file
                        if str(relative_path) == '.':
                            files.append('~')
                        else:
                            files.append(f"~/{relative_path.as_posix()}")
                        if len(files) >= max_results:
                            break
                except ValueError:
                    # Файл вне корневой директории - пропускаем
                    continue
        except Exception:
            return {
                "success": False,
                "files": [],
                "count": 0,
                "message": "Не удалось выполнить файловую операцию",
            }

        return {
            "success": True,
            "files": files,
            "count": len(files),
            "message": f"Найдено {len(files)} файл(ов)",
        }
    except Exception:
        return {
            "success": False,
            "files": [],
            "count": 0,
            "message": "Не удалось выполнить файловую операцию",
        }


def delete_file_local(server: AllocatedServer, file_path: str) -> dict[str, Any]:
    """
    Удаляет файл или директорию (локально)
    """
    try:
        target_path = normalize_path(server, file_path)

        # Проверяем, что путь находится внутри корневой директории
        server_root = get_server_root(server)
        try:
            target_path.resolve().relative_to(server_root.resolve())
        except ValueError:
            return {"success": False, "message": "Доступ запрещен: выход за пределы директории сервера"}

        if not target_path.exists():
            return {"success": False, "message": f"Файл или директория не найдены: {file_path}"}

        if target_path == server_root.resolve():
            raise ValueError("Корень защищён")
        if target_path.is_dir():
            shutil.rmtree(target_path)
        else:
            target_path.unlink()

        return {"success": True, "message": f"Файл/директория {file_path} успешно удален(а)"}
    except Exception:
        return {"success": False, "message": "Не удалось выполнить файловую операцию"}


def get_detailed_stats_local(server):
    # A local folder has no dedicated CPU or RAM.
    keys = (
        'cpu_percent',
        'memory_percent',
        'memory_used_mb',
        'memory_total_mb',
        'disk_percent',
        'disk_used_gb',
        'disk_total_gb',
    )
    return dict.fromkeys(keys)
