import uuid

from django.contrib.auth import get_user_model
from django.db import models
from django.db.models.signals import post_save
from django.dispatch import receiver

from .fields import EncryptedTextField

User = get_user_model()


class UserProfile(models.Model):
    """Расширенный профиль пользователя"""

    user = models.OneToOneField(
        User, on_delete=models.CASCADE, related_name='profile', verbose_name='Пользователь'
    )
    avatar = models.FileField(upload_to='avatars/', null=True, blank=True, verbose_name='Аватар')
    otp_secret = EncryptedTextField(blank=True, default='')
    otp_pending = EncryptedTextField(blank=True, default='')
    otp_expires_at = models.DateTimeField(null=True, blank=True)
    otp_last_step = models.BigIntegerField(default=-1)
    seen_notices = models.JSONField(default=list, blank=True)
    email_verified = models.BooleanField(default=False, verbose_name='Email подтвержден')
    email_verification_token = models.CharField(
        max_length=100, null=True, blank=True, verbose_name='Токен подтверждения email'
    )
    balance = models.DecimalField(max_digits=10, decimal_places=2, default=0.00, verbose_name='Баланс')
    subscription_type = models.CharField(
        max_length=20,
        choices=[('none', 'Без подписки'), ('pro', 'PRO'), ('plus', 'PLUS')],
        default='none',
        verbose_name='Тип подписки',
    )
    subscription_expires_at = models.DateTimeField(
        null=True, blank=True, verbose_name='Подписка истекает'
    )
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='Создан')
    updated_at = models.DateTimeField(auto_now=True, verbose_name='Обновлен')

    @property
    def has_active_subscription(self):
        """Проверяет, активна ли подписка"""
        if self.subscription_type == 'none':
            return False
        if self.subscription_expires_at is None:
            return False
        from django.utils import timezone

        return self.subscription_expires_at > timezone.now()

    class Meta:
        verbose_name = 'Профиль пользователя'
        verbose_name_plural = 'Профили пользователей'

    def __str__(self):
        return f"Профиль {self.user.username}"


@receiver(post_save, sender=User)
def create_user_profile(sender, instance, created, **kwargs):
    """Автоматически создает профиль при создании пользователя"""
    if created:
        UserProfile.objects.create(user=instance)


class RecoveryCode(models.Model):
    """Only unused, account-bound digests are retained."""

    user = models.ForeignKey(User, on_delete=models.CASCADE)
    digest = models.CharField(max_length=64, unique=True)


class LoginEvent(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    created_at = models.DateTimeField(auto_now_add=True)
    device = models.CharField(max_length=64)
    method = models.CharField(max_length=8)


class EmailVerification(models.Model):
    """One current challenge and one send budget per normalized address."""

    email = models.EmailField(unique=True)
    challenge = models.UUIDField(unique=True, default=uuid.uuid4)
    user = models.ForeignKey(User, null=True, on_delete=models.CASCADE)
    username = models.CharField(max_length=150)
    password_hash = models.CharField(max_length=128, blank=True)
    browser_hash = models.CharField(max_length=64)
    code_hash = models.CharField(max_length=64)
    token_hash = models.CharField(max_length=64)
    attempts = models.PositiveSmallIntegerField(default=0)
    expires_at = models.DateTimeField()
    sent_at = models.DateTimeField(db_index=True)
    window_start = models.DateTimeField()
    send_count = models.PositiveSmallIntegerField(default=0)


class Server(models.Model):
    """Модель сервера для подключения по SSH"""

    project = models.CharField(max_length=48, blank=True, default='')
    favorite = models.BooleanField(default=False)
    host_key = models.CharField(max_length=2048, blank=True, default='')
    checked_at = models.DateTimeField(null=True, blank=True)
    check_code = models.CharField(max_length=24, blank=True, default='')
    check_ms = models.PositiveIntegerField(null=True, blank=True)

    AUTH_PASSWORD = 'password'
    AUTH_PRIVATE_KEY = 'private_key'

    AUTH_CHOICES = [
        (AUTH_PASSWORD, 'Password'),
        (AUTH_PRIVATE_KEY, 'Private Key'),
    ]

    name = models.CharField(max_length=120, verbose_name='Название')
    host = models.CharField(max_length=255, verbose_name='Хост')
    port = models.PositiveIntegerField(default=22, verbose_name='Порт')
    username = models.CharField(max_length=120, verbose_name='Имя пользователя')
    auth_type = models.CharField(
        max_length=20, choices=AUTH_CHOICES, default=AUTH_PASSWORD, verbose_name='Тип аутентификации'
    )
    password = EncryptedTextField(blank=True, default='', verbose_name='Пароль')
    private_key = EncryptedTextField(blank=True, default='', verbose_name='Приватный ключ')
    passphrase = EncryptedTextField(blank=True, default='', verbose_name='Пароль для ключа')

    created_by = models.ForeignKey(
        User,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='servers',
        verbose_name='Создатель',
    )
    is_active = models.BooleanField(default=True, verbose_name='Активен')
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='Создан')
    updated_at = models.DateTimeField(auto_now=True, verbose_name='Обновлен')

    class Meta:
        verbose_name = 'Сервер'
        verbose_name_plural = 'Серверы'
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.name} ({self.host}:{self.port})"


class Transaction(models.Model):
    """Модель транзакции"""

    TRANSACTION_TYPES = [
        ('deposit', 'Пополнение'),
        ('vps', 'Аренда VPS'),
        ('subscription_pro', 'Покупка PRO'),
        ('subscription_plus', 'Покупка PLUS'),
        ('admin_grant', 'Выдача админом'),
    ]

    user = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name='transactions', verbose_name='Пользователь'
    )
    transaction_type = models.CharField(
        max_length=20, choices=TRANSACTION_TYPES, verbose_name='Тип транзакции'
    )
    amount = models.DecimalField(max_digits=10, decimal_places=2, verbose_name='Сумма')
    description = models.TextField(blank=True, verbose_name='Описание')
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='Создана')

    class Meta:
        verbose_name = 'Транзакция'
        verbose_name_plural = 'Транзакции'
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.user.username} - {self.get_transaction_type_display()} - {self.amount}₽"


class AllocatedServer(models.Model):
    """Выданный сервер пользователю"""

    user = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name='allocated_servers', verbose_name='Пользователь'
    )
    name = models.CharField(max_length=120, verbose_name='Название')
    host = models.CharField(max_length=255, verbose_name='Хост')
    port = models.PositiveIntegerField(default=22, verbose_name='Порт')
    username = models.CharField(max_length=120, verbose_name='Имя пользователя')
    password = EncryptedTextField(blank=True, default='', verbose_name='Пароль')
    demo_image = models.CharField(max_length=32, blank=True, default='')
    demo_region = models.CharField(max_length=32, blank=True, default='')
    cpu_cores = models.PositiveIntegerField(default=1, verbose_name='Ядра CPU')
    memory_gb = models.PositiveIntegerField(default=1, verbose_name='Память (GB)')
    disk_gb = models.PositiveIntegerField(default=10, verbose_name='Диск (GB)')
    is_active = models.BooleanField(default=True, verbose_name='Активен')
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='Создан')
    expires_at = models.DateTimeField(null=True, blank=True, verbose_name='Истекает')

    class Meta:
        verbose_name = 'Выданный сервер'
        verbose_name_plural = 'Выданные серверы'
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.name} ({self.user.username})"


class ServerMetric(models.Model):
    """Метрики сервера для графиков мониторинга"""

    server = models.ForeignKey(
        Server,
        on_delete=models.CASCADE,
        related_name='metrics',
        null=True,
        blank=True,
        verbose_name='SSH Сервер',
    )
    allocated_server = models.ForeignKey(
        AllocatedServer,
        on_delete=models.CASCADE,
        related_name='metrics',
        null=True,
        blank=True,
        verbose_name='Выданный сервер',
    )
    cpu_percent = models.FloatField(null=True, blank=True, verbose_name='CPU %')
    memory_percent = models.FloatField(null=True, blank=True, verbose_name='Память %')
    memory_used_mb = models.FloatField(null=True, blank=True, verbose_name='Память использовано (MB)')
    memory_total_mb = models.FloatField(null=True, blank=True, verbose_name='Память всего (MB)')
    disk_percent = models.FloatField(null=True, blank=True, verbose_name='Диск %')
    disk_used_gb = models.FloatField(null=True, blank=True, verbose_name='Диск использовано (GB)')
    disk_total_gb = models.FloatField(null=True, blank=True, verbose_name='Диск всего (GB)')
    network_in_mb = models.FloatField(null=True, blank=True, verbose_name='Сеть входящий (MB)')
    network_out_mb = models.FloatField(null=True, blank=True, verbose_name='Сеть исходящий (MB)')
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='Создана', db_index=True)

    class Meta:
        verbose_name = 'Метрика сервера'
        verbose_name_plural = 'Метрики серверов'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['-created_at']),
            models.Index(fields=['server', '-created_at']),
            models.Index(fields=['allocated_server', '-created_at']),
        ]

    def __str__(self):
        server_name = (
            self.server.name
            if self.server
            else (self.allocated_server.name if self.allocated_server else 'Unknown')
        )
        return f"{server_name} - {self.created_at.strftime('%Y-%m-%d %H:%M:%S')}"


@receiver(models.signals.post_delete, sender=Server)
@receiver(post_save, sender=Server)
def invalidate_connection(sender, instance, **kwargs):
    from .ssh_utils import _connection_pool

    _connection_pool.close_connection(instance)


class DemoAccount(models.Model):
    # No conversion to UserProfile.balance, even if LOCAL_MODE is changed later.
    user = models.OneToOneField(User, on_delete=models.CASCADE)
    credits = models.PositiveIntegerField(default=1500)
    version = models.PositiveIntegerField(default=0)
    plan = models.CharField(max_length=8, default='free')
    until = models.DateTimeField(null=True, blank=True)


class DemoEntry(models.Model):
    account = models.ForeignKey(DemoAccount, on_delete=models.CASCADE, related_name='entries')
    action = models.CharField(max_length=20)
    target = models.CharField(max_length=120, blank=True)
    delta = models.IntegerField()
    balance = models.PositiveIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)


class CheckoutOrder(models.Model):
    """Provider reference and an immutable quote. No payment credentials or card data."""

    class State(models.TextChoices):
        PENDING = 'pending'
        PAID = 'paid'
        CANCELED = 'canceled'
        REVIEW = 'review'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(User, on_delete=models.PROTECT, related_name='checkout_orders')
    plan = models.CharField(max_length=8)
    source = models.CharField(max_length=8, default='gateway')
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=3, default='RUB')
    # VPS orders hold one reserved public IP from the operator's pool until explicitly released.
    slot = models.CharField(max_length=80, unique=True, null=True)
    spec = models.JSONField(default=dict)
    renewal_of = models.ForeignKey('self', on_delete=models.PROTECT, null=True)
    server_id = models.PositiveBigIntegerField(unique=True, null=True)
    machine = models.CharField(max_length=18, blank=True, default='')
    address = models.GenericIPAddressField(null=True)
    expires_at = models.DateTimeField(null=True)
    merchant = models.CharField(max_length=100)
    sandbox = models.BooleanField()
    refund_review = models.BooleanField(default=False)
    payment_id = models.CharField(max_length=100, unique=True, null=True)
    state = models.CharField(max_length=12, choices=State.choices, default=State.PENDING)
    entry = models.OneToOneField(Transaction, on_delete=models.PROTECT, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=['user'],
                condition=models.Q(state__in=['pending', 'review']),
                name='one_open_checkout_per_user',
            ),
            models.CheckConstraint(condition=models.Q(amount__gt=0), name='positive_checkout_amount'),
        ]


class ServerWatch(models.Model):
    server = models.OneToOneField(Server, on_delete=models.CASCADE, related_name='watch')
    interval = models.PositiveSmallIntegerField(default=5)
    cpu = models.PositiveSmallIntegerField(default=90)
    memory = models.PositiveSmallIntegerField(default=90)
    disk = models.PositiveSmallIntegerField(default=85)
    next_run = models.DateTimeField(db_index=True, null=True)
    sampled_at = models.DateTimeField(null=True)
    status = models.CharField(max_length=32, default='', blank=True)
    alerts = models.JSONField(default=list)


class WatchEvent(models.Model):
    server = models.ForeignKey(Server, on_delete=models.CASCADE, related_name='watch_events')
    kind = models.CharField(max_length=24)
    value = models.FloatField(null=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ['-created_at', '-pk']
        indexes = [models.Index(fields=['server', '-created_at'])]


class LocalPurchase(models.Model):
    """Append-only local ledger. Never joined to merchant orders or service entitlements."""

    user = models.ForeignKey(User, on_delete=models.CASCADE)
    request_id = models.UUIDField()
    revision = models.PositiveIntegerField()
    plan = models.CharField(max_length=8)
    source = models.CharField(max_length=8)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    balance = models.DecimalField(max_digits=10, decimal_places=2)
    active_plan = models.CharField(max_length=8)
    expires = models.DateTimeField(null=True)
    created = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-revision']
        constraints = [
            models.UniqueConstraint(fields=['user', 'request_id'], name='local_purchase_once'),
            models.UniqueConstraint(fields=['user', 'revision'], name='local_purchase_sequence'),
            models.CheckConstraint(
                condition=models.Q(balance__gte=0, amount__gt=0), name='local_purchase_funds'
            ),
        ]
