"""Emergency alerts issued by an admin (CN11) and the e-mail queue that delivers them.

Recipients: residents (role citizen) with a verified e-mail, active, whose commune is one of
the chosen communes. Website notification for all of them; e-mail for those who accept e-mail.
E-mails are queued (Notification rows, channel=email, sent=False) and sent in batches of
email_batch_size with email_send_pause_ms between messages; a failure is recorded and retried
later (up to email_max_attempts), it never blocks or undoes the alert itself.
In demo mode the alert is a simulation and no e-mail is queued.
"""
import logging
import threading
import time
from datetime import timedelta

from django.conf import settings
from django.core.mail import send_mail
from django.db import close_old_connections, transaction
from django.utils import timezone

from accounts.models import User
from catalog.models import Ward
from core.models import AuditLog, SiteState
from core.services import audit, get_config
from reservoirs.models import AlertLevel, Reservoir, ReservoirWard

from .models import Alert, Notification

logger = logging.getLogger(__name__)
MAX_CONTENT = 1000
MAX_EMAIL_AGE = timedelta(hours=24)
ZONE_ORDER = {ReservoirWard.Zone.NEAR_DOWNSTREAM: 0, ReservoirWard.Zone.DAM_AREA: 1,
              ReservoirWard.Zone.DELTA_DOWNSTREAM: 2}


class EmergencyError(Exception):
    pass


def suggest_wards(codes):
    """Communes linked to the chosen reservoirs (Appendix B), "hạ du gần" first."""
    best = {}
    for link in ReservoirWard.objects.filter(reservoir__code__in=codes).select_related("ward", "reservoir"):
        cur = best.setdefault(link.ward_id, {"id": link.ward_id, "label": str(link.ward), "zone": link.zone,
                                             "zone_label": link.get_zone_display(), "reservoirs": [],
                                             "needs_verification": False})
        cur["reservoirs"].append(link.reservoir.name)
        cur["needs_verification"] |= link.needs_verification
        if ZONE_ORDER[link.zone] < ZONE_ORDER[cur["zone"]]:
            cur["zone"], cur["zone_label"] = link.zone, link.get_zone_display()
    return sorted(best.values(), key=lambda w: (ZONE_ORDER[w["zone"]], w["label"]))


def recipients(ward_ids):
    return User.objects.filter(role=User.Role.CITIZEN, is_active=True, email_verified=True, ward_id__in=ward_ids)


def recipient_counts(ward_ids):
    qs = recipients(ward_ids)
    return {"web": qs.count(), "email": qs.filter(notify_email=True).count()}


def _validate(reservoirs, wards, content, valid_until):
    if not reservoirs:
        raise EmergencyError("Chọn ít nhất một hồ liên quan.")
    if not wards:
        raise EmergencyError("Chọn ít nhất một phường/xã.")
    content = (content or "").strip()
    if not content:
        raise EmergencyError("Nhập nội dung cảnh báo.")
    if len(content) > MAX_CONTENT:
        raise EmergencyError(f"Nội dung tối đa {MAX_CONTENT} ký tự.")
    if valid_until is None or valid_until <= timezone.now():
        raise EmergencyError("Thời điểm hiệu lực đến phải ở tương lai.")
    return content


def preview(codes, ward_ids, content, valid_until):
    content = _validate(codes, ward_ids, content, valid_until)
    wards = list(Ward.objects.filter(pk__in=ward_ids))
    return {"recipients": recipient_counts(ward_ids), "content": content,
            "reservoirs": list(Reservoir.objects.filter(code__in=codes).values_list("name", flat=True)),
            "wards": [str(w) for w in wards], "valid_until": valid_until,
            "demo_mode": SiteState.get().demo_mode}


@transaction.atomic
def issue(admin, codes, ward_ids, content, valid_until, request=None):
    content = _validate(codes, ward_ids, content, valid_until)
    demo = SiteState.get().demo_mode
    now = timezone.now()
    alert = Alert(level=AlertLevel.EMERGENCY, source=Alert.Source.MANUAL, content=content, starts_at=now,
                  issued_by=admin, is_simulation=demo, last_notified_at=now)
    alert.record_validity(now, valid_until)
    alert.save()
    alert.reservoirs.set(Reservoir.objects.filter(code__in=codes))
    alert.wards.set(Ward.objects.filter(pk__in=ward_ids))
    text = ("[MÔ PHỎNG] " if demo else "") + content
    people = list(recipients(ward_ids))
    Notification.objects.bulk_create([Notification(recipient=u, alert=alert, channel=Notification.Channel.WEB,
                                                   content=text, sent=True) for u in people])
    queued = 0
    if not demo:   # demo mode: never e-mail
        emails = [Notification(recipient=u, alert=alert, channel=Notification.Channel.EMAIL, content=text)
                  for u in people if u.notify_email]
        Notification.objects.bulk_create(emails)
        queued = len(emails)
    audit(AuditLog.Action.EMERGENCY_ISSUED, actor=admin, target=alert, request=request,
          details={"reservoirs": codes, "wards": ward_ids, "valid_until": valid_until.isoformat(),
                   "web": len(people), "email_queued": queued, "demo_mode": demo})
    if queued:
        transaction.on_commit(start_email_worker)
    return alert, {"web": len(people), "email_queued": queued}


@transaction.atomic
def update(admin, alert, content=None, valid_until=None, request=None):
    alert = Alert.objects.select_for_update().get(pk=alert.pk)
    if alert.ended_at:
        raise EmergencyError("Cảnh báo đã kết thúc.")
    changes = {}
    if content is not None:
        content = content.strip()
        if not content or len(content) > MAX_CONTENT:
            raise EmergencyError(f"Nội dung phải có từ 1 đến {MAX_CONTENT} ký tự.")
        changes["content"] = [alert.content, content]
        alert.content = content
    if valid_until is not None:
        if valid_until <= timezone.now():
            raise EmergencyError("Thời điểm hiệu lực đến phải ở tương lai.")
        changes["valid_until"] = [alert.valid_until.isoformat(), valid_until.isoformat()]
        alert.record_validity(timezone.now(), valid_until)
    alert.save()
    audit(AuditLog.Action.EMERGENCY_UPDATED, actor=admin, target=alert, request=request, details=changes)
    return alert


@transaction.atomic
def end(admin, alert, request=None):
    alert = Alert.objects.select_for_update().get(pk=alert.pk)
    if alert.ended_at:
        raise EmergencyError("Cảnh báo đã kết thúc.")
    alert.ended_at = timezone.now()
    alert.save(update_fields=["ended_at"])
    audit(AuditLog.Action.EMERGENCY_ENDED, actor=admin, target=alert, request=request,
          details={"ended_early": alert.ended_at < alert.valid_until})
    return alert


# ---------------------------------------------------------------- e-mail queue
def process_email_queue(limit=None, sleep=time.sleep):
    """Send up to `limit` queued e-mails (email_batch_size). Returns (sent, failed)."""
    limit = limit or get_config("email_batch_size")
    pause = get_config("email_send_pause_ms") / 1000
    max_attempts = get_config("email_max_attempts")
    now = timezone.now()
    sent = failed = 0
    # An alert e-mail older than MAX_EMAIL_AGE is no longer useful: give up instead of sending it late.
    Notification.objects.filter(channel=Notification.Channel.EMAIL, sent=False, attempts__lt=max_attempts,
                                created_at__lt=now - MAX_EMAIL_AGE).update(
        attempts=max_attempts, last_error="Bỏ: quá 24 giờ chưa gửi được, nội dung đã cũ")
    with transaction.atomic():
        batch = list(Notification.objects.select_for_update(skip_locked=True, of=("self",))
                     .filter(channel=Notification.Channel.EMAIL, sent=False, attempts__lt=max_attempts)
                     .exclude(next_attempt_at__gt=now).select_related("recipient", "alert")
                     .order_by("created_at", "id")[:limit])
        for i, note in enumerate(batch):
            if i and pause:
                sleep(pause)
            note.attempts += 1
            try:
                subject = "[KHẨN CẤP] Cảnh báo lũ Đà Nẵng" if note.alert and note.alert.level == AlertLevel.EMERGENCY \
                    else "[Cảnh báo lũ Đà Nẵng] Thông báo"
                send_mail(subject, note.content, settings.DEFAULT_FROM_EMAIL, [note.recipient.email])
                note.sent, note.last_error, note.next_attempt_at = True, "", None
                sent += 1
            except Exception as e:                       # recorded, retried later with a back-off
                note.last_error = f"{type(e).__name__}: {e}"[:300]
                note.next_attempt_at = now + timedelta(minutes=2 ** note.attempts)
                failed += 1
                logger.warning("Gửi email cho %s lỗi: %s", note.recipient.email, e)
            note.save(update_fields=["attempts", "sent", "last_error", "next_attempt_at"])
    return sent, failed


def pending_emails():
    return Notification.objects.filter(channel=Notification.Channel.EMAIL, sent=False,
                                       attempts__lt=get_config("email_max_attempts"),
                                       created_at__gte=timezone.now() - MAX_EMAIL_AGE).count()


_worker_lock = threading.Lock()


def start_email_worker():
    """Send the queue now in a background thread (the scheduler also sends it every minute)."""
    if getattr(settings, "EMAIL_SEND_INLINE", False):
        process_email_queue()
        return
    if not _worker_lock.acquire(blocking=False):
        return                                     # one worker per process is enough

    def run():
        try:
            for _ in range(20):                    # at most 20 batches, then the scheduler continues
                sent, failed = process_email_queue()
                if not sent and not failed:
                    break
        except Exception:
            logger.exception("Gửi hàng đợi email lỗi")
        finally:
            close_old_connections()
            _worker_lock.release()

    threading.Thread(target=run, daemon=True, name="email-queue").start()
