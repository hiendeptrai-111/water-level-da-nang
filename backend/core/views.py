from rest_framework import mixins, viewsets
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.exceptions import PermissionDenied
from rest_framework.pagination import PageNumberPagination

from accounts.permissions import IsAdminRole

from . import scheduler
from .config_defaults import READ_ONLY_KEYS
from .models import AuditLog, SiteState, SystemConfig
from .serializers import AuditLogSerializer, SystemConfigSerializer
from .services import audit, get_config


class SystemConfigViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin,
                          mixins.UpdateModelMixin, viewsets.GenericViewSet):
    """GET /api/admin/config/, PATCH /api/admin/config/<key>/ {"value": ...}"""
    queryset = SystemConfig.objects.all()
    serializer_class = SystemConfigSerializer
    permission_classes = [IsAdminRole]
    lookup_field = "key"
    pagination_class = None
    http_method_names = ["get", "patch", "head", "options"]

    def perform_update(self, serializer):
        if serializer.instance.key in READ_ONLY_KEYS:
            raise PermissionDenied("Giá trị gắn với mô hình đã huấn luyện, muốn đổi phải huấn luyện lại.")
        old = serializer.instance.value
        obj = serializer.save(updated_by=self.request.user)
        if old != obj.value:
            audit(AuditLog.Action.CONFIG_CHANGED, actor=self.request.user, target=obj,
                  request=self.request,
                  details={"key": obj.key, "old": str(old), "new": str(obj.value), "via": "api"})


class AuditLogPagination(PageNumberPagination):
    page_size = 50
    page_size_query_param = "page_size"
    max_page_size = 200


class AuditLogViewSet(viewsets.ReadOnlyModelViewSet):
    """Read-only: the API offers no create/update/delete for the system log."""
    serializer_class = AuditLogSerializer
    permission_classes = [IsAdminRole]
    pagination_class = AuditLogPagination

    def get_queryset(self):
        qs = AuditLog.objects.all()
        action = self.request.query_params.get("action")
        if action:
            qs = qs.filter(action=action)
        return qs


# ---------------------------------------------------------------- site state, demo mode
class SiteView(APIView):
    """GET /api/site/ (public): demo mode and the replayed period, read by every page."""
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        from reservoirs.pipeline import simulation_range
        state = SiteState.get()
        first, last = simulation_range()
        return Response({"demo_mode": state.demo_mode, "demo_at": state.demo_at,
                         "simulation": {"available": last is not None, "from": first, "to": last}})


class DemoModeView(APIView):
    """POST /api/admin/demo-mode/ {enabled, at?}: admin switches demo mode (logged)."""
    permission_classes = [IsAdminRole]

    def post(self, request):
        from reservoirs.pipeline import simulation_range
        from reservoirs.views import parse_time
        enabled = bool(request.data.get("enabled"))
        first, last = simulation_range()
        if enabled and last is None:
            return Response({"detail": "Chưa có dữ liệu mô phỏng: chạy replay_forecasts trước."}, status=400)
        state = SiteState.get()
        state.demo_mode = enabled
        if request.data.get("at"):
            state.demo_at = parse_time(request.data["at"], "at")
        elif enabled and state.demo_at is None:
            state.demo_at = busiest_hour() or last
        state.updated_by = request.user
        state.save()
        audit(AuditLog.Action.DEMO_MODE_CHANGED, actor=request.user, target=state, request=request,
              details={"enabled": enabled, "at": state.demo_at.isoformat() if state.demo_at else None})
        return Response({"demo_mode": state.demo_mode, "demo_at": state.demo_at})


def busiest_hour():
    """Replayed hour with the most reservoirs at 'warning' (a telling moment to start the demo)."""
    from django.db.models import Count

    from reservoirs.models import Forecast
    row = (Forecast.objects.filter(is_simulation=True, horizon=1, details__muc_canh_bao_chung="canh_bao")
           .values("issued_at").annotate(n=Count("id")).order_by("-n", "issued_at").first())
    return row["issued_at"] if row else None


# ---------------------------------------------------------------- scheduled jobs, "Cập nhật ngay"
class JobsView(APIView):
    """GET /api/admin/jobs/: last run of each periodic job, overdue flag, e-mail queue."""
    permission_classes = [IsAdminRole]

    def get(self, request):
        from alerts.emergency import pending_emails
        from reservoirs.views import local
        return Response(local({"jobs": scheduler.status(), "email_pending": pending_emails(),
                               "cooldown_minutes": get_config("manual_update_cooldown_minutes")}))


class RunUpdateView(APIView):
    """POST /api/admin/jobs/update_forecasts/run/: run update_forecasts now (admin).
    Refused while it is running, and within manual_update_cooldown_minutes of the last manual run."""
    permission_classes = [IsAdminRole]

    def post(self, request):
        from datetime import timedelta

        from django.conf import settings
        from django.utils import timezone

        from reservoirs.models import UpdateRun
        job = scheduler.BY_NAME["update_forecasts"]
        last = scheduler.last_run(job)
        if last and last.finished_at is None and timezone.now() - last.started_at < timedelta(minutes=30):
            return Response({"detail": "Đang cập nhật, vui lòng chờ lượt hiện tại xong."}, status=409)
        cooldown = timedelta(minutes=get_config("manual_update_cooldown_minutes"))
        manual = (UpdateRun.objects.filter(step=job.step, details__has_key="manual_by")
                  .order_by("-started_at").first())
        if manual and timezone.now() - manual.started_at < cooldown:
            wait = int((cooldown - (timezone.now() - manual.started_at)).total_seconds() // 60) + 1
            return Response({"detail": f"Vừa cập nhật thủ công. Thử lại sau khoảng {wait} phút."}, status=429)
        audit(AuditLog.Action.MANUAL_UPDATE, actor=request.user, request=request, details={"job": job.name})
        if getattr(settings, "JOBS_INLINE", False):
            rec = scheduler.run_job(job.name, manual_by=request.user)
            return Response({"started": True, "success": rec.success, "error": rec.error})
        user = str(request.user)

        def work():
            from django.db import close_old_connections
            try:
                scheduler.run_job(job.name, manual_by=user)
            except scheduler.JobBusy:
                pass
            finally:
                close_old_connections()
        import threading
        threading.Thread(target=work, daemon=True, name="manual-update").start()
        return Response({"started": True}, status=202)
