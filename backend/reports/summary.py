"""GET /api/admin/summary/: what needs the admin now, for the /admin overview and the menu counters.

Only real data is counted: demo SOS / flood reports and simulated alerts never mix into the
numbers. While demo mode is on, their counts are returned apart, under "demo".
"""
from datetime import timedelta

from django.db.models import Max, Min
from django.utils import timezone

from alerts.models import Alert
from alerts.views import active_at
from core import scheduler
from core.models import AuditLog
from core.services import get_config
from reservoirs.models import AlertLevel, UpdateRun
from rescue.models import SOS, FloodPoint, SOSHistory
from rescue.services import claim_wait, ward_for_point

# Groups of the hourly update (UpdateRun steps) shown as "Tình trạng hệ thống".
HEALTH_GROUPS = [
    ("reservoir_data", "Dữ liệu hồ chứa", [UpdateRun.Step.RESERVOIR_DATA]),
    ("forecast", "Dự báo và cảnh báo", [UpdateRun.Step.FORECAST, UpdateRun.Step.ALERTS]),
    ("weather", "Thời tiết phường/xã", [UpdateRun.Step.WEATHER]),
]
# The feed leaves out logins (too many) and emergency issues (already there as an Alert).
FEED_SKIP_ACTIONS = [AuditLog.Action.LOGIN, AuditLog.Action.EMERGENCY_ISSUED]
FEED_SIZE = 5


def _minutes(delta):
    return max(0, int(delta.total_seconds() // 60))


def sos_counts(demo, now):
    """Waiting to be received (still inside the self-claim delay) and past that delay (unassigned).
    The two never overlap, so the menu counter is their sum."""
    base = SOS.objects.filter(is_demo=demo, merged_into__isnull=True)
    limit = now - claim_wait()
    pending = base.filter(status=SOS.Status.NEW, created_at__gt=limit)
    overdue = base.filter(status__in=[SOS.Status.NEW, SOS.Status.RECEIVED], team__isnull=True,
                          created_at__lte=limit)
    oldest = pending.aggregate(t=Min("created_at"))["t"]
    return {"count": pending.count(), "longest_wait_minutes": _minutes(now - oldest) if oldest else None}, \
        {"count": overdue.count(), "minutes": get_config("sos_self_claim_wait_minutes")}


def flood_counts(demo):
    pending = FloodPoint.objects.filter(status=FloodPoint.Status.PENDING, is_demo=demo)
    return {"count": pending.count(), "latest_at": pending.aggregate(t=Max("created_at"))["t"]}


def alerts_active(simulation, now):
    qs = active_at(Alert.objects.filter(is_simulation=simulation), now)
    return {"count": qs.count(), "emergency": qs.filter(level=AlertLevel.EMERGENCY).count()}


def health(now):
    """Last successful run of each group, overdue when older than 2 hourly periods (as the scheduler)."""
    every = scheduler.BY_NAME["update_forecasts"].every
    limit = every * 2 + timedelta(minutes=2)
    rows = []
    for key, label, steps in HEALTH_GROUPS:
        qs = UpdateRun.objects.filter(kind=UpdateRun.Kind.LIVE, step__in=steps)
        last_ok = qs.filter(success=True).order_by("-started_at").first()
        last = qs.order_by("-started_at").first()
        failed = bool(last and not last.success)
        overdue = last_ok is None or now - last_ok.started_at > limit
        rows.append({"key": key, "label": label, "last_at": last_ok.started_at if last_ok else None,
                     "overdue": overdue, "failed": failed, "ok": not (overdue or failed)})
    jobs = scheduler.status(now)
    overdue_jobs = [j for j in jobs if j["overdue"]]
    started = [j["last_started_at"] for j in jobs if j["last_started_at"]]
    rows.append({"key": "jobs", "label": "Việc định kỳ", "last_at": max(started) if started else None,
                 "overdue": bool(overdue_jobs), "failed": any(j["last_success"] is False for j in jobs),
                 "ok": not overdue_jobs and all(j["last_success"] is not False for j in jobs),
                 "overdue_count": len(overdue_jobs)})
    return rows, len(overdue_jobs)


# ---------------------------------------------------------------- recent activity, as short sentences
def _sos_sentence(h):
    s = h.sos
    team = s.team.name if s.team else "Đội cứu hộ"
    if h.event == "sent":
        return f"SOS mới · {s.ward or 'chưa rõ phường/xã'}", "warn"
    if h.event == "resent":
        return f"SOS {s.code} gửi lại", "warn"
    if h.event == "arrived":
        return f"{team} đến nơi · SOS {s.code}", "info"
    if h.event == "returned":
        return f"{team} trả lại SOS {s.code}", "warn"
    if h.event == "auto_closed":
        return f"Tự đóng SOS {s.code}", "muted"
    to = h.to_status
    if to == SOS.Status.RECEIVED:
        return f"Tiếp nhận SOS {s.code}", "info"
    if to == SOS.Status.MOVING:
        if h.note.startswith("Phân công "):          # "Phân công <team> (chuyển từ <team>)"
            team = h.note.removeprefix("Phân công ").split(" (chuyển từ")[0]
            verb = "Chuyển" if h.from_status == SOS.Status.MOVING else "Phân công"
            return f"{verb} SOS {s.code} cho {team}", "info"
        if h.note.endswith(" tự nhận"):
            return f"{h.note.removesuffix(' tự nhận')} nhận SOS {s.code}", "info"
        return f"SOS {s.code} đang di chuyển", "info"
    if to == SOS.Status.RESCUED:
        return f"SOS {s.code} đã cứu xong", "ok"
    if to == SOS.Status.UNREACHABLE:
        return f"SOS {s.code} không liên lạc được", "bad"
    if to == SOS.Status.CANCELLED:
        return f"SOS {s.code} đã huỷ", "muted"
    if to == SOS.Status.CLOSED:
        return f"Đóng SOS {s.code}", "muted"
    return f"SOS {s.code}: {SOS.Status(to).label}", "info"


def _alert_sentence(a):
    names = ", ".join(r.name for r in a.reservoirs.all()) or "các hồ"
    if a.level == AlertLevel.EMERGENCY:
        return f"Phát khẩn cấp · {names}", "bad"
    return f"{names}: {AlertLevel(a.level).label}", "warn" if a.level == AlertLevel.WARNING else "info"


def _audit_sentence(log):
    target = f" · {log.target_label}" if log.target_label else ""
    return f"{log.get_action_display()}{target}", "muted"


def activity(limit=FEED_SIZE):
    """The last `limit` events of SOSHistory, FloodPoint, Alert and AuditLog (real data only)."""
    items = []
    for h in (SOSHistory.objects.filter(sos__is_demo=False).select_related("sos", "sos__ward", "sos__team")
              .order_by("-time", "-id")[:limit]):
        items.append((h.time, "sos", *_sos_sentence(h)))
    for p in FloodPoint.objects.filter(is_demo=False).order_by("-created_at")[:limit]:
        ward = ward_for_point(p.latitude, p.longitude)
        where = f" · {ward}" if ward else ""
        if p.status == FloodPoint.Status.PENDING:
            items.append((p.created_at, "flood", f"Điểm ngập chờ duyệt{where}", "warn"))
        else:
            items.append((p.created_at, "flood", f"Báo điểm ngập{where}", "info"))
    for a in Alert.objects.filter(is_simulation=False).prefetch_related("reservoirs").order_by("-starts_at")[:limit]:
        items.append((a.starts_at, "alert", *_alert_sentence(a)))
    for log in AuditLog.objects.exclude(action__in=FEED_SKIP_ACTIONS).order_by("-created_at", "-id")[:limit]:
        items.append((log.created_at, "audit", *_audit_sentence(log)))
    items.sort(key=lambda x: x[0], reverse=True)
    return [{"time": t, "kind": kind, "text": text, "tone": tone} for t, kind, text, tone in items[:limit]]


def compute(demo_mode, now=None):
    now = now or timezone.now()
    pending, overdue = sos_counts(False, now)
    rows, overdue_jobs = health(now)
    data = {
        "generated_at": now,
        "refresh_seconds": get_config("dispatch_refresh_seconds"),
        "sos_pending": pending,
        "sos_overdue": overdue,
        "flood_pending": flood_counts(False),
        "alerts_active": alerts_active(False, now),
        "health": rows,
        "jobs_overdue": overdue_jobs,
        "activity": activity(),
        "demo_mode": demo_mode,
        "demo": None,
    }
    if demo_mode:
        d_pending, d_overdue = sos_counts(True, now)
        data["demo"] = {"sos_pending": d_pending["count"], "sos_overdue": d_overdue["count"],
                        "flood_pending": flood_counts(True)["count"],
                        "alerts_active": alerts_active(True, now)["count"]}
    return data
