"""Periodic jobs of the whole system (run_scheduler command, "Cập nhật ngay" button).

Each job runs in its own try/except and writes one UpdateRun row (step job_*); a failing job
never stops the others. A PostgreSQL advisory lock per job prevents two runs of the same job
at once (scheduler + button, or two schedulers). "Due" is computed from the last UpdateRun row
of the job, so restarting the scheduler never runs a job twice in the same period.
"""
import logging
import threading
import traceback
import uuid
import zlib
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import timedelta

from django.db import connection
from django.utils import timezone

logger = logging.getLogger(__name__)


def _update_forecasts():
    from reservoirs.pipeline import run_live
    run = run_live()
    return {"run_id": str(run.id), "failed_steps": run.failures}


def _check_sos_claims():
    from rescue import services
    from rescue.models import SOS
    notified = services.notify_claimable()
    for sos in SOS.objects.filter(status__in=SOS.OPEN):
        services.refresh_priority(sos)
    return {"notified": notified}


def _expire_floods():
    from rescue.services import expire_floods
    return {"expired": expire_floods()}


def _email_queue():
    from alerts.emergency import pending_emails, process_email_queue
    sent, failed = process_email_queue()
    return {"sent": sent, "failed": failed, "pending": pending_emails()}


def _autoclose_sos():
    from rescue.services import autoclose_rescued
    return {"closed": autoclose_rescued()}


def _anonymize_sos():
    from rescue.services import anonymize
    return {"anonymized": anonymize()}


@dataclass(frozen=True)
class Job:
    name: str
    step: str
    every: timedelta
    func: object
    label: str
    slow: bool = False          # minutes long: the continuous scheduler runs it in its own thread


JOBS = [
    Job("update_forecasts", "job_update_forecasts", timedelta(hours=1), _update_forecasts,
        "Cập nhật dữ liệu hồ, mưa, dự báo, cảnh báo, thời tiết", slow=True),
    Job("check_sos_claims", "job_check_sos_claims", timedelta(minutes=1), _check_sos_claims,
        "SOS quá 15 phút chưa phân công: báo các đội; cập nhật điểm ưu tiên"),
    Job("expire_floods", "job_expire_floods", timedelta(minutes=1), _expire_floods, "Điểm ngập hết hạn"),
    Job("email_queue", "job_email_queue", timedelta(minutes=1), _email_queue, "Gửi hàng đợi email"),
    Job("autoclose_sos", "job_autoclose_sos", timedelta(days=1), _autoclose_sos, "Tự đóng SOS Đã cứu"),
    Job("anonymize_sos", "job_anonymize_sos", timedelta(days=1), _anonymize_sos, "Ẩn danh hoá SOS"),
]
BY_NAME = {j.name: j for j in JOBS}


class JobBusy(Exception):
    pass


@contextmanager
def advisory_lock(name):
    """Session-level PostgreSQL advisory lock; raises JobBusy if another run holds it."""
    key = zlib.crc32(f"water-level-job:{name}".encode())
    with connection.cursor() as c:
        c.execute("SELECT pg_try_advisory_lock(%s)", [key])
        if not c.fetchone()[0]:
            raise JobBusy(f"Việc {name} đang chạy")
    try:
        yield
    finally:
        with connection.cursor() as c:
            c.execute("SELECT pg_advisory_unlock(%s)", [key])


def last_run(job):
    from reservoirs.models import UpdateRun
    return UpdateRun.objects.filter(step=job.step).order_by("-started_at").first()


def is_due(job, now=None):
    now = now or timezone.now()
    last = last_run(job)
    # a minute-job is due again once the clock reached the next minute (tolerates small drift)
    return last is None or now - last.started_at >= job.every - timedelta(seconds=5)


def run_job(name, manual_by=None):
    """Run one job now; returns the UpdateRun row. Raises JobBusy if it is already running."""
    from reservoirs.models import UpdateRun
    job = BY_NAME[name]
    with advisory_lock(name):
        rec = UpdateRun.objects.create(run_id=uuid.uuid4(), step=job.step, started_at=timezone.now(),
                                       details={"manual_by": str(manual_by)} if manual_by else {})
        try:
            rec.details.update(job.func() or {})
            rec.success = True
        except Exception as e:
            rec.success = False
            rec.error = f"{type(e).__name__}: {e}"[:2000]
            rec.details["traceback"] = traceback.format_exc()[-4000:]
            logger.exception("Việc %s lỗi", name)
        finally:
            rec.finished_at = timezone.now()
            rec.save()
        return rec


_threads = {}


def _run_in_thread(job, out):
    def work():
        from django.db import close_old_connections
        try:
            rec = run_job(job.name)
            if out:
                out(f"  {'✓' if rec.success else '✗'} {job.label}" + (f": {rec.error}" if rec.error else ""))
        except JobBusy:
            pass
        finally:
            close_old_connections()
    t = threading.Thread(target=work, daemon=True, name=f"job-{job.name}")
    _threads[job.name] = t
    t.start()


def run_due(now=None, out=None, threaded=False):
    """Run every job that is due; one failing (or busy) job never stops the others.
    threaded=True (continuous scheduler): slow jobs run in their own thread, so the minute
    jobs (SOS waiting for a team, e-mail queue) are never held up by an hour-long update."""
    done = []
    for job in JOBS:
        if not is_due(job, now):
            continue
        if threaded and job.slow:
            if not (_threads.get(job.name) and _threads[job.name].is_alive()):
                _run_in_thread(job, out)
                done.append((job.name, None, "started"))
            continue
        try:
            rec = run_job(job.name)
            done.append((job.name, rec.success, rec.error))
            if out:
                out(f"  {'✓' if rec.success else '✗'} {job.label}" + (f": {rec.error}" if rec.error else ""))
        except JobBusy as e:
            done.append((job.name, None, str(e)))
            if out:
                out(f"  … {job.label}: đang chạy ở nơi khác, bỏ qua lượt này")
    return done


def status(now=None):
    """For /admin: last run of each job, and whether it is overdue (no run for 2 periods + 2 min)."""
    now = now or timezone.now()
    rows = []
    for job in JOBS:
        last = last_run(job)
        last_ok = None
        if last is not None:
            from reservoirs.models import UpdateRun
            last_ok = UpdateRun.objects.filter(step=job.step, success=True).order_by("-started_at").first()
        overdue = last is None or now - last.started_at > job.every * 2 + timedelta(minutes=2)
        rows.append({"name": job.name, "label": job.label, "every_minutes": int(job.every.total_seconds() // 60),
                     "last_started_at": last.started_at if last else None,
                     "last_finished_at": last.finished_at if last else None,
                     "last_success": last.success if last else None,
                     "last_error": last.error if last else "",
                     "last_success_at": last_ok.started_at if last_ok else None,
                     "running": bool(last and last.finished_at is None),
                     "details": {k: v for k, v in (last.details if last else {}).items() if k != "traceback"},
                     "overdue": overdue})
    return rows
