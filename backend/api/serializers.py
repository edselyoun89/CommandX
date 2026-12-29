from rest_framework import serializers

from .models import Server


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
            'password',
            'private_key',
            'passphrase',
            'is_active',
            'created_by',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'is_active', 'created_by', 'created_at', 'updated_at']
        extra_kwargs = {
            'password': {'trim_whitespace': False, 'write_only': True, 'required': False},
            'private_key': {'trim_whitespace': False, 'write_only': True, 'required': False},
            'passphrase': {'trim_whitespace': False, 'write_only': True, 'required': False},
        }

    port = serializers.IntegerField(min_value=1, max_value=65535, required=False)

    def validate_host(self, host):
        from django.core.exceptions import ValidationError
        from django.core.validators import DomainNameValidator, validate_ipv46_address

        try:
            validate_ipv46_address(host)
        except ValidationError:
            if host != "localhost":
                DomainNameValidator()(host)
        return host

    def validate(self, data):
        old = self.instance
        auth = data.get('auth_type', old.auth_type if old else Server.AUTH_PASSWORD)
        required = 'password' if auth == Server.AUTH_PASSWORD else 'private_key'
        changed = not old or any(
            data.get(k, getattr(old, k)) != getattr(old, k)
            for k in ('host', 'port', 'username', 'auth_type')
        )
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
