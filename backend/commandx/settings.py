"""
Django settings for commandx project.
"""

import os
from datetime import timedelta
from pathlib import Path

import dj_database_url
from cryptography.fernet import Fernet
from dotenv import load_dotenv

# Build paths inside the project like this: BASE_DIR / 'subdir'.
BASE_DIR = Path(__file__).resolve().parent.parent

# Загружаем .env из корня проекта (на уровень выше backend/)
PROJECT_ROOT = BASE_DIR.parent
load_dotenv(PROJECT_ROOT / '.env')

# SECURITY WARNING: keep the secret key used in production secret!
SECRET_KEY = os.environ['SECRET_KEY']
SSH_ENCRYPTION_KEY = os.environ['SSH_ENCRYPTION_KEY']
Fernet(SSH_ENCRYPTION_KEY)  # fail on invalid keys before accepting requests
LOCAL_MODE = os.getenv('LOCAL_MODE') == 'true'
SESSION_COOKIE_SECURE = CSRF_COOKIE_SECURE = SECURE_SSL_REDIRECT = not LOCAL_MODE
SECURE_HSTS_SECONDS = 0 if LOCAL_MODE else 31536000
# Only enable this for an isolated application behind the bundled TLS proxy.
TRUST_EDGE = not LOCAL_MODE and os.getenv('COMMANDX_TRUST_EDGE') == 'true'
if TRUST_EDGE:
    SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
# The panel does not control every subdomain of the customer's domain.
SECURE_HSTS_INCLUDE_SUBDOMAINS = SECURE_HSTS_PRELOAD = False
DATA_UPLOAD_MAX_MEMORY_SIZE = 3 * 1024**2
DATA_UPLOAD_MAX_NUMBER_FILES = 1

# SECURITY WARNING: don't run with debug turned on in production!
DEBUG = LOCAL_MODE and os.getenv('DEBUG', 'False').lower() == 'true'

ALLOWED_HOSTS = [
    h.strip() for h in os.getenv('ALLOWED_HOSTS', 'localhost,127.0.0.1').split(',') if h.strip()
]

# Application definition
INSTALLED_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    'rest_framework',
    'rest_framework_simplejwt',
    'rest_framework_simplejwt.token_blacklist',
    'corsheaders',
    'api',
]

MIDDLEWARE = [
    'corsheaders.middleware.CorsMiddleware',
    'django.middleware.security.SecurityMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'commandx.middleware.RequestPolicy',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'commandx.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.debug',
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'commandx.wsgi.application'

# Database
DATABASES = {
    'default': dj_database_url.config(
        default=f'sqlite:///{BASE_DIR / "db.sqlite3"}',
        conn_max_age=600,
    )
}

# Password validation
AUTH_PASSWORD_VALIDATORS = [
    {
        'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator',
    },
]

# Internationalization
LANGUAGE_CODE = 'ru'
TIME_ZONE = 'UTC'
USE_I18N = True
USE_TZ = True

# Static files (CSS, JavaScript, Images)
STATIC_URL = 'static/'
STATIC_ROOT = BASE_DIR / 'staticfiles'

# Media files (User uploads)
MEDIA_URL = '/media/'
MEDIA_ROOT = BASE_DIR / 'media'

# Allocated servers files (Virtual file system)
ALLOCATED_SERVERS_ROOT = BASE_DIR / 'allocated_servers'
ALLOCATED_SERVERS_ROOT.mkdir(exist_ok=True)

# Default primary key field type
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

# CORS settings
CORS_ALLOWED_ORIGINS = [
    origin.strip() for origin in os.getenv('CORS_ALLOW_ORIGINS', '').split(',') if origin.strip()
]
CORS_ALLOW_CREDENTIALS = False

# REST Framework settings
REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': ('rest_framework_simplejwt.authentication.JWTAuthentication',),
    'DEFAULT_PERMISSION_CLASSES': ('rest_framework.permissions.IsAuthenticated',),
    'DEFAULT_PAGINATION_CLASS': 'rest_framework.pagination.PageNumberPagination',
    'PAGE_SIZE': 50,
    'DEFAULT_PARSER_CLASSES': [
        'api.parsers.ObjectParser',
        'rest_framework.parsers.FormParser',
        'rest_framework.parsers.MultiPartParser',
    ],
    'DEFAULT_RENDERER_CLASSES': ['rest_framework.renderers.JSONRenderer'],
    'DEFAULT_THROTTLE_CLASSES': ['rest_framework.throttling.ScopedRateThrottle'],
    'DEFAULT_THROTTLE_RATES': {
        'login': '15/min',
        'register': '10/hour',
        'email_verify': '30/hour',
        'email_resend': '10/hour',
        'ai': '10/min',
        'checkout': '12/min',
        'notice': '180/min',
        'ssh_check': '15/min',
        'host_identity': '6/min',
    },
    'NUM_PROXIES': 1 if TRUST_EDGE else 0,
}

# JWT Settings

SIMPLE_JWT = {
    'ACCESS_TOKEN_LIFETIME': timedelta(minutes=15),
    'ROTATE_REFRESH_TOKENS': True,
    'BLACKLIST_AFTER_ROTATION': True,
    'CHECK_REVOKE_TOKEN': True,
    'REFRESH_TOKEN_LIFETIME': timedelta(days=7),
}


(PROJECT_ROOT / 'logs').mkdir(exist_ok=True)
LOGGING = {
    'version': 1,
    'disable_existing_loggers': False,
    'formatters': {'audit': {'format': '%(asctime)s %(message)s'}},
    'handlers': {
        'events': {
            'class': 'logging.handlers.RotatingFileHandler',
            'filename': PROJECT_ROOT / 'logs' / 'events.log',
            'formatter': 'audit',
            'maxBytes': 2_000_000,
            'backupCount': 3,
            'encoding': 'utf-8',
        }
    },
    'loggers': {'commandx.events': {'handlers': ['events'], 'level': 'INFO', 'propagate': False}},
}

if os.environ.get('BROWSER_TEST') == '1' and DATABASES['default']['ENGINE'].endswith('sqlite3'):
    # LiveServerTestCase uses parallel HTTP connections. Do not share a single in-memory SQLite connection.
    DATABASES['default']['CONN_MAX_AGE'] = (
        0  # release transient HTTP connections before Windows teardown
    )
    DATABASES['default'].setdefault('OPTIONS', {})['cached_statements'] = 0
    DATABASES['default']['TEST'] = {'NAME': str(BASE_DIR / f'test-{os.getpid()}.sqlite3')}

YOOKASSA_MODE = os.getenv('YOOKASSA_MODE', 'off')
YOOKASSA_SHOP_ID = os.getenv('YOOKASSA_SHOP_ID', '')
YOOKASSA_SECRET = os.getenv('YOOKASSA_SECRET', '')
CHECKOUT_ORIGIN = os.getenv('CHECKOUT_ORIGIN', '').rstrip('/')

TIMEWEB_TOKEN = os.getenv('TIMEWEB_TOKEN', '')
VPS_CATALOG = os.getenv('VPS_CATALOG', '[]')
VPS_SALES = os.getenv('VPS_SALES') == 'true'
VPS_APPROVED_USERS = os.getenv('VPS_APPROVED_USERS', '').split(',')

# Only the hosted web service delivers verification mail.
EMAIL_BACKEND = 'django.core.mail.backends.smtp.EmailBackend'
EMAIL_HOST = os.getenv('EMAIL_HOST', '').strip()
EMAIL_PORT = int(os.getenv('EMAIL_PORT', '587'))
EMAIL_HOST_USER = os.getenv('EMAIL_HOST_USER', '')
EMAIL_HOST_PASSWORD = os.getenv('EMAIL_HOST_PASSWORD', '')
EMAIL_SECURITY = os.getenv('EMAIL_SECURITY', 'starttls').strip().lower()
EMAIL_USE_SSL = EMAIL_SECURITY == 'ssl'
EMAIL_USE_TLS = not EMAIL_USE_SSL
EMAIL_TIMEOUT = 10
DEFAULT_FROM_EMAIL = os.getenv('DEFAULT_FROM_EMAIL', '').strip()
