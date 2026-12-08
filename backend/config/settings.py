"""Django settings. Every secret and environment-specific value is read from backend/.env
(see .env.example). Nothing secret is written in this file."""
import os
from datetime import timedelta
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
PROJECT_DIR = BASE_DIR.parent
load_dotenv(BASE_DIR / ".env")


def env(name, default=None, required=False):
    value = os.environ.get(name, default)
    if required and not value:
        raise ImproperlyConfigured(f"Thiếu biến môi trường {name} (xem backend/.env.example)")
    return value


def env_bool(name, default=False):
    return str(env(name, str(default))).strip().lower() in ("1", "true", "yes", "on")


def env_list(name, default=""):
    return [x.strip() for x in str(env(name, default)).split(",") if x.strip()]


SECRET_KEY = env("DJANGO_SECRET_KEY", required=True)
DEBUG = env_bool("DJANGO_DEBUG", False)
ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1")

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "django.contrib.postgres",
    "rest_framework",
    "rest_framework_simplejwt.token_blacklist",
    "drf_spectacular",
    "corsheaders",
    "catalog",
    "accounts",
    "core",
    "reservoirs",
    "alerts",
    "weather",
    "rescue",
    "reports",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.locale.LocaleMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"

# PostgreSQL only (no SQLite). Connection details come from .env.
# DATABASE_URL (e.g. Supabase: postgresql://user:pass@host:5432/postgres?sslmode=require) wins
# over the DB_* variables. DB_SSL_REQUIRE=true forces sslmode=require.
if env("DATABASE_URL"):
    import dj_database_url
    DATABASES = {"default": dj_database_url.parse(
        env("DATABASE_URL"), conn_max_age=int(env("DB_CONN_MAX_AGE", "60")), conn_health_checks=True,
        ssl_require=env_bool("DB_SSL_REQUIRE", False))}
else:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": env("DB_NAME", "water_level"),
            "USER": env("DB_USER", "water"),
            "PASSWORD": env("DB_PASSWORD", ""),
            "HOST": env("DB_HOST", "localhost"),
            "PORT": env("DB_PORT", "5432"),
            **({"OPTIONS": {"sslmode": "require"}} if env_bool("DB_SSL_REQUIRE", False) else {}),
        }
    }

AUTH_USER_MODEL = "accounts.User"

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
     "OPTIONS": {"min_length": 8}},
    {"NAME": "accounts.validators.LetterAndDigitValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
]

LANGUAGE_CODE = "vi"
TIME_ZONE = "Asia/Ho_Chi_Minh"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
if not DEBUG:     # serve collected static files (Django admin, API docs) without a separate server
    MIDDLEWARE.insert(1, "whitenoise.middleware.WhiteNoiseMiddleware")
STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage" if DEBUG
                    else "whitenoise.storage.CompressedManifestStaticFilesStorage"},
}
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# ---------------------------------------------------------------- DRF / JWT
REST_FRAMEWORK = {
    "DEFAULT_SCHEMA_CLASS": "core.openapi.AutoSchema",
    "DEFAULT_AUTHENTICATION_CLASSES": ["accounts.authentication.JWTAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_THROTTLE_RATES": {
        "register": env("THROTTLE_REGISTER", "10/hour"),
        "login": env("THROTTLE_LOGIN", "30/minute"),
        "password_forgot": env("THROTTLE_PASSWORD_FORGOT", "5/hour"),
        "resend_verification": env("THROTTLE_RESEND_VERIFICATION", "5/hour"),
    },
    "NUM_PROXIES": 0,
}

# Lifetimes here are only fallbacks: the real values are read from SystemConfig
# (jwt_access_minutes, jwt_refresh_days) every time a token is issued.
SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=30),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=7),
    "ROTATE_REFRESH_TOKENS": False,
    "UPDATE_LAST_LOGIN": False,
    "AUTH_HEADER_TYPES": ("Bearer",),
    "TOKEN_REFRESH_SERIALIZER": "accounts.serializers.TokenRefreshSerializer",
}

CORS_ALLOWED_ORIGINS = env_list("CORS_ALLOWED_ORIGINS", "http://localhost:5173")
CSRF_TRUSTED_ORIGINS = env_list("CSRF_TRUSTED_ORIGINS", ",".join(CORS_ALLOWED_ORIGINS))

# API documentation (drf-spectacular): /api/docs/ open when DEBUG, admin only otherwise.
SPECTACULAR_SETTINGS = {
    "TITLE": "API Hệ thống cảnh báo lũ và cứu hộ khẩn cấp Đà Nẵng",
    "DESCRIPTION": "Tài liệu API sinh tự động từ mã nguồn (drf-spectacular). Xác thực: JWT Bearer "
                   "(POST /api/auth/login/).",
    "VERSION": "5.0",
    "SERVE_INCLUDE_SCHEMA": False,
    "COMPONENT_SPLIT_REQUEST": True,
}

# Django admin site: mounted at DJANGO_ADMIN_PATH; when DEBUG=false only if DJANGO_ADMIN_ENABLED=true
# (keep it off on a public server, or put it behind a non-obvious path / VPN).
DJANGO_ADMIN_PATH = env("DJANGO_ADMIN_PATH", "django-admin/").strip("/") + "/"
DJANGO_ADMIN_ENABLED = env_bool("DJANGO_ADMIN_ENABLED", DEBUG)

# ---------------------------------------------------------------- Email
# Development: console backend (emails are printed in the terminal).
# Production: set EMAIL_BACKEND=django.core.mail.backends.smtp.EmailBackend and the SMTP vars.
EMAIL_BACKEND = env("EMAIL_BACKEND", "django.core.mail.backends.console.EmailBackend")
EMAIL_HOST = env("EMAIL_HOST", "")
EMAIL_PORT = int(env("EMAIL_PORT", "587"))
EMAIL_HOST_USER = env("EMAIL_HOST_USER", "")
EMAIL_HOST_PASSWORD = env("EMAIL_HOST_PASSWORD", "")
EMAIL_USE_TLS = env_bool("EMAIL_USE_TLS", True)
EMAIL_TIMEOUT = int(env("EMAIL_TIMEOUT", "20"))      # seconds; a stuck SMTP server must not hang the queue
DEFAULT_FROM_EMAIL = env("DEFAULT_FROM_EMAIL", "Canh bao lu Da Nang <no-reply@localhost>")

# Used to build links in emails (verify email, reset password).
FRONTEND_URL = env("FRONTEND_URL", "http://localhost:5173").rstrip("/")

# Uploaded photos (SOS, flood points). Served only through permission-checked views,
# never as public static files.
MEDIA_ROOT = Path(env("MEDIA_ROOT", str(BASE_DIR / "media")))
DATA_UPLOAD_MAX_MEMORY_SIZE = 6 * 1024 * 1024

# Forecast modules copied from the research folder (du_bao/, never edited).
FORECAST_DIR = Path(env("FORECAST_DIR", str(PROJECT_DIR / "du_bao")))
# Data store copied from the research folder (git-ignored): van_hanh/, mua_data/,
# ngoai_le_thu_cong.csv, plus raw Open-Meteo downloads in mua_tai_them/.
DATA_STORE_DIR = Path(env("DATA_STORE_DIR", str(PROJECT_DIR / "kho_du_lieu")))
# Sent with every request to the PCTT portal and Open-Meteo.
HTTP_USER_AGENT = env("HTTP_USER_AGENT",
                      "water-level-da-nang/2.0 (do an canh bao lu Da Nang; 1 lan/gio)")

if not DEBUG:
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
    SECURE_SSL_REDIRECT = env_bool("SECURE_SSL_REDIRECT", True)
    SECURE_HSTS_SECONDS = int(env("SECURE_HSTS_SECONDS", "3600"))
    SECURE_CONTENT_TYPE_NOSNIFF = True
    X_FRAME_OPTIONS = "DENY"

# Errors go to the console (gunicorn / systemd journal); never shown to visitors when DEBUG=false.
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "handlers": {"console": {"class": "logging.StreamHandler"}},
    "root": {"handlers": ["console"], "level": env("LOG_LEVEL", "INFO" if not DEBUG else "WARNING")},
}
