from django.conf import settings
from django.db import transaction
from rest_framework import serializers

from .models import Server, ServerMetric, ServerWatch, WatchEvent


class HostEndpointSerializer(serializers.Serializer):
    host = serializers.CharField(max_length=255)
    port = serializers.IntegerField(min_value=1, max_value=65535, default=22)

    def validate_host(self, host):
        return validate_host_name(host)


def validate_host_name(host):
    from django.core.exceptions import ValidationError
    from django.core.validators import DomainNameValidator, validate_ipv46_address

    try:
        validate_ipv46_address(host)
    except ValidationError:
        if host != "localhost":
            DomainNameValidator()(host)
    return host


class ServerSerializer(serializers.ModelSerializer):
    """Сериализатор для модели Server"""

    class Meta:
        model = Server
        fields = [
            'id',
            'name',
            'host',
            'port',
            'username',
            'auth_type',
            'project',
            'favorite',
            'host_key',
            'checked_at',
            'check_code',
            'check_ms',
            'password',
            'private_key',
            'passphrase',
            'is_active',
            'created_by',
            'created_at',
            'updated_at',
        ]
        read_only_fields = [
            'id',
            'is_active',
            'created_by',
            'created_at',
            'updated_at',
            'checked_at',
            'check_code',
            'check_ms',
        ]
        extra_kwargs = {
            'password': {'trim_whitespace': False, 'write_only': True, 'required': False},
            'private_key': {'trim_whitespace': False, 'write_only': True, 'required': False},
            'passphrase': {'trim_whitespace': False, 'write_only': True, 'required': False},
        }

    port = serializers.IntegerField(min_value=1, max_value=65535, required=False)

    def validate_host(self, host):
        return validate_host_name(host)

    def validate(self, data):
        old = self.instance
        if data.get('host_key'):
            from .host_trust import parse_key

            try:
                key = parse_key(
                    data['host_key'],
                    data.get('host', getattr(old, 'host', '')),
                    data.get('port', getattr(old, 'port', 22)),
                )
            except ValueError as exc:
                raise serializers.ValidationError(
                    {'host_key': 'Проверьте открытый ключ хоста и адрес сервера'}
                ) from exc
            data['host_key'] = key.get_name() + ' ' + key.get_base64()
        auth = data.get('auth_type', old.auth_type if old else Server.AUTH_PASSWORD)
        required = 'password' if auth == Server.AUTH_PASSWORD else 'private_key'
        changed = not old or any(
            data.get(k, getattr(old, k)) != getattr(old, k)
            for k in ('host', 'port', 'username', 'auth_type')
        )
        # A credential must never be reused after changing the trusted destination.
        if old and (data.get('host_key', old.host_key) != old.host_key or changed):
            changed = True
            if (
                data.get('host', old.host) != old.host or data.get('port', old.port) != old.port
            ) and 'host_key' not in data:
                data['host_key'] = ''
        if (
            not settings.LOCAL_MODE
            and (changed or 'host_key' in data or data.get(required) or data.get('passphrase'))
            and not data.get('host_key', getattr(old, 'host_key', ''))
        ):
            raise serializers.ValidationError({'host_key': 'Подтвердите открытый ключ сервера'})
        if changed or data.get(required) or data.get('passphrase'):
            data.update(checked_at=None, check_ms=None, check_code='')
        if not data.get(required):
            if changed or not getattr(old, required):
                raise serializers.ValidationError({required: 'Введите данные подключения заново'})
            data.pop(required, None)
        if auth == Server.AUTH_PASSWORD:
            data.update(private_key='', passphrase='')
        else:
            data['password'] = ''
            if 'private_key' in data:
                data.setdefault('passphrase', '')
            elif not data.get('passphrase'):
                data.pop('passphrase', None)
        return data

    @transaction.atomic
    def update(self, instance, validated_data):
        current = (
            Server.objects.select_for_update()
            .filter(pk=instance.pk, updated_at=instance.updated_at)
            .first()
        )
        if current is None:
            raise serializers.ValidationError('Подключение изменилось. Повторите проверку.')
        if 'checked_at' in validated_data:
            ServerWatch.objects.filter(server=current).delete()
            if any(
                validated_data.get(k, getattr(current, k)) != getattr(current, k)
                for k in ('host', 'port')
            ):
                ServerMetric.objects.filter(server=current).delete()
                WatchEvent.objects.filter(server=current).delete()
        return super().update(current, validated_data)


class ServerListSerializer(serializers.ModelSerializer):
    """Упрощенный сериализатор для списка серверов (без чувствительных данных)"""

    class Meta:
        model = Server
        fields = [
            'id',
            'name',
            'host',
            'port',
            'username',
            'auth_type',
            'project',
            'favorite',
            'host_key',
            'checked_at',
            'check_code',
            'check_ms',
            'is_active',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']


class CommandSerializer(serializers.Serializer):
    """Сериализатор для выполнения команды"""

    command = serializers.CharField(max_length=1000, help_text='Команда для выполнения')


class DirectorySerializer(serializers.Serializer):
    """Сериализатор для получения списка файлов"""

    path = serializers.CharField(
        max_length=500, default='~', required=False, help_text='Путь к директории'
    )
