"""Statistics (CN22). Handling times come from SOSHistory:
  time to "received" = first history row with to_status "received" or "moving" − SOS creation
                       (an admin may assign a team, or a team claim it, straight from "new");
  time to "arrived"  = first history row with event "arrived" − SOS creation.
Demo SOS and simulated alerts are excluded unless include_demo is set."""
import statistics
from datetime import datetime, time, timedelta

from django.db.models import Count
from django.db.models.functions import TruncDate
from django.utils import timezone

from alerts.models import Alert
from catalog.models import Ward
from reservoirs.models import AlertLevel
from rescue.models import SOS, SOSHistory

HANDLED = (SOS.Status.RECEIVED, SOS.Status.MOVING)


def period(date_from=None, date_to=None):
    """Aware [start, end] covering whole local days; default: the last 30 days."""
    today = timezone.localdate()
    date_to = date_to or today
    date_from = date_from or date_to - timedelta(days=29)
    start = timezone.make_aware(datetime.combine(date_from, time.min))
    end = timezone.make_aware(datetime.combine(date_to, time.max))
    return date_from, date_to, start, end


def _summary(minutes):
    if not minutes:
        return {"count": 0, "mean": None, "median": None}
    return {"count": len(minutes), "mean": round(statistics.fmean(minutes), 1),
            "median": round(statistics.median(minutes), 1)}


def compute(date_from=None, date_to=None, include_demo=False):
    date_from, date_to, start, end = period(date_from, date_to)
    sos = SOS.objects.filter(created_at__range=(start, end))
    alerts = Alert.objects.filter(starts_at__range=(start, end))
    if not include_demo:
        sos = sos.filter(is_demo=False)
        alerts = alerts.filter(is_simulation=False)

    by_day = {row["day"]: row["n"] for row in sos.annotate(day=TruncDate("created_at", tzinfo=timezone.get_current_timezone()))
              .values("day").annotate(n=Count("id"))}
    days = [{"date": date_from + timedelta(days=i), "count": by_day.get(date_from + timedelta(days=i), 0)}
            for i in range((date_to - date_from).days + 1)]
    kinds = dict(Ward.Kind.choices)
    by_ward = [{"ward": f"{kinds[r['ward__kind']]} {r['ward__name']}" if r["ward__name"] else "Chưa rõ phường/xã",
                "count": r["n"]}
               for r in sos.values("ward__kind", "ward__name").annotate(n=Count("id")).order_by("-n", "ward__name")]

    ids = list(sos.values_list("id", flat=True))
    total = len(ids)
    reached = set(SOSHistory.objects.filter(sos_id__in=ids, to_status=SOS.Status.RESCUED).values_list("sos_id", flat=True))
    duplicates = sos.filter(merged_into__isnull=False).count()
    cancelled = sos.filter(status=SOS.Status.CANCELLED).count()
    unreachable = sos.filter(status=SOS.Status.UNREACHABLE).count()
    open_now = sos.filter(status__in=[SOS.Status.NEW, SOS.Status.RECEIVED, SOS.Status.MOVING]).count()
    rate = (lambda n: round(100 * n / total, 1) if total else None)
    outcomes = {"total": total, "rescued": len(reached), "cancelled": cancelled, "duplicate": duplicates,
                "unreachable": unreachable, "open": open_now,
                "rescued_pct": rate(len(reached)), "cancelled_pct": rate(cancelled), "duplicate_pct": rate(duplicates)}

    created = dict(sos.values_list("id", "created_at"))
    first = {}
    for sid, to_status, event, at in (SOSHistory.objects.filter(sos_id__in=ids)
                                      .values_list("sos_id", "to_status", "event", "time").order_by("time", "id")):
        if to_status in HANDLED and ("received", sid) not in first:
            first[("received", sid)] = at
        if event == "arrived" and ("arrived", sid) not in first:
            first[("arrived", sid)] = at
    minutes = {"received": [], "arrived": []}
    for (kind, sid), at in first.items():
        minutes[kind].append(max(0.0, (at - created[sid]).total_seconds() / 60))

    level_labels = dict(AlertLevel.choices)
    by_level = [{"level": r["level"], "label": level_labels[r["level"]], "count": r["n"]}
                for r in alerts.values("level").annotate(n=Count("id")).order_by("level")]
    by_reservoir = [{"reservoir": r["reservoirs__name"] or "—", "level": r["level"],
                     "label": level_labels[r["level"]], "count": r["n"]}
                    for r in alerts.values("reservoirs__name", "level").annotate(n=Count("id", distinct=True))
                    .order_by("reservoirs__name", "level")]
    return {
        "from": date_from, "to": date_to, "include_demo": include_demo,
        "sos_by_day": days, "sos_by_ward": by_ward, "outcomes": outcomes,
        "time_to_received_min": _summary(minutes["received"]),
        "time_to_arrived_min": _summary(minutes["arrived"]),
        "alerts_by_level": by_level, "alerts_by_reservoir": by_reservoir,
    }


def sos_rows(date_from=None, date_to=None, include_demo=False):
    """One row per SOS for the export, without any personal data (no phone, no exact position)."""
    _, _, start, end = period(date_from, date_to)
    qs = SOS.objects.filter(created_at__range=(start, end)).select_related("ward", "team", "merged_into")
    if not include_demo:
        qs = qs.filter(is_demo=False)
    hist = {}
    for sid, to_status, event, at in (SOSHistory.objects.filter(sos__in=qs)
                                      .values_list("sos_id", "to_status", "event", "time").order_by("time", "id")):
        if to_status in HANDLED:
            hist.setdefault((sid, "received"), at)
        if event == "arrived":
            hist.setdefault((sid, "arrived"), at)
    rows = []
    for s in qs.order_by("created_at"):
        mins = (lambda k: round((hist[(s.id, k)] - s.created_at).total_seconds() / 60, 1) if (s.id, k) in hist else "")
        rows.append([s.code, timezone.localtime(s.created_at).strftime("%Y-%m-%d %H:%M"), str(s.ward or ""),
                     s.get_status_display(), s.priority_score, s.get_people_count_display() if s.people_count else "",
                     s.get_water_level_display() if s.water_level else "", str(s.team or ""),
                     s.merged_into.code if s.merged_into else "", mins("received"), mins("arrived"),
                     "có" if s.is_demo else ""])
    return ["Mã SOS", "Gửi lúc", "Phường/xã", "Trạng thái", "Điểm ưu tiên", "Số người", "Mức nước", "Đội",
            "Gộp vào", "Phút đến lúc tiếp nhận", "Phút đến lúc đội tới nơi", "Demo"], rows
