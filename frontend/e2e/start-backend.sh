#!/bin/sh
# E2E backend: a fresh database water_level_e2e (never the real water_level), demo accounts,
# Django on port 8001 with the console e-mail backend; its output (e-mails included) goes to
# e2e/.out/backend.log, which the tests read to find verification links and alert e-mails.
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
BACKEND="$HERE/../../backend"
OUT="$HERE/.out"
mkdir -p "$OUT"
: > "$OUT/backend.log"

export DB_NAME=water_level_e2e DB_USER="${E2E_DB_USER:-$(whoami)}" DB_PASSWORD="${E2E_DB_PASSWORD:-}"
export DATABASE_URL= DJANGO_DEBUG=true PYTHONUNBUFFERED=1
export EMAIL_BACKEND=django.core.mail.backends.console.EmailBackend
export FRONTEND_URL=http://localhost:5174 CORS_ALLOWED_ORIGINS=http://localhost:5174
export THROTTLE_REGISTER=1000/hour THROTTLE_LOGIN=1000/minute THROTTLE_RESEND_VERIFICATION=1000/hour
export THROTTLE_PASSWORD_FORGOT=1000/hour THROTTLE_SOS=1000/hour

cd "$BACKEND"
dropdb --if-exists "$DB_NAME"
createdb "$DB_NAME"
PY=.venv/bin/python
$PY manage.py migrate --noinput -v 0
$PY manage.py load_wards -v 0
$PY manage.py load_ward_centroids -v 0
$PY manage.py load_reservoirs -v 0
$PY manage.py seed_demo_data > /dev/null
exec $PY manage.py runserver 8001 --noreload >> "$OUT/backend.log" 2>&1
