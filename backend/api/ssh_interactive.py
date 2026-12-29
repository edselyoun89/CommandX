"""One bounded SSH channel per command. Never repeat a dispatched command."""

import time

import paramiko

from .ssh_utils import SSHConnectionError, _connection_pool


def exec_command_interactive(server, command, timeout=30):
    client = _connection_pool.get_connection(server)
    try:
        stdin, stdout, stderr = client.exec_command(command, timeout=timeout, get_pty=False)
        channel = stdout.channel
        deadline = time.monotonic() + timeout
        out, err = bytearray(), bytearray()
        try:
            channel.shutdown_write()
            while True:
                if time.monotonic() >= deadline:
                    raise SSHConnectionError('Время ожидания истекло')
                if len(out) + len(err) > 2 * 1024**2:
                    raise SSHConnectionError('Вывод превышает 2 МБ')
                if channel.recv_ready():
                    out.extend(channel.recv(32768))
                if channel.recv_stderr_ready():
                    err.extend(channel.recv_stderr(32768))
                if not channel.recv_ready() and not channel.recv_stderr_ready():
                    if channel.exit_status_ready() and (channel.eof_received or channel.closed):
                        break
                    time.sleep(0.01)
            exit_code = channel.recv_exit_status()
            stdout_text = out.decode(errors='replace')
            stderr_text = err.decode(errors='replace')
        finally:
            channel.close()

        return exit_code, stdout_text, stderr_text
    except (OSError, paramiko.SSHException, EOFError) as exc:
        _connection_pool.close_connection(server)
        raise SSHConnectionError("Связь прервана. Проверьте результат перед повтором.") from exc
