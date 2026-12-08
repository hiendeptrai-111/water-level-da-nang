from django.db.models import Count, Q
from django.utils import timezone
from rest_framework import mixins, viewsets
from rest_framework.decorators import action
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from django.shortcuts import get_object_or_404
from rest_framework import serializers, status

from accounts.permissions import IsAdminRole
from core.models import AuditLog
from core.services import audit

from . import emergency
from .models import AlertTemplate
from reservoirs.models import AlertLevel, Forecast
from reservoirs.services import forecast_table
from reservoirs.views import local, parse_time, view_mode

from .models import Alert, Notification
from .serializers import AdminAlertSerializer, NotificationSerializer, PublicAlertSerializer

# Section 4.3: "Theo dõi" goes to admins only; the public sees "Cảnh báo" and "Khẩn cấp".
PUBLIC_LEVELS = [AlertLevel.WARNING, AlertLevel.EMERGENCY]


def active_at(qs, at):
    return qs.filter(starts_at__lte=at, valid_until__gt=at).filter(
        Q(ended_at__isnull=True) | Q(ended_at__gt=at))


class PublicAlertListView(APIView):
    """CN09: alerts in force. A logged-in citizen sees the alerts of their commune first."""
    permission_classes = [AllowAny]

    def get(self, request):
        simulation, at = view_mode(request)
        now = at or timezone.now()
        qs = Alert.objects.filter(is_simulation=simulation, level__in=PUBLIC_LEVELS)
        if at is None:
            qs = active_at(qs, now)
        else:   # replay viewed at `at`: validity as it was then, not the final one
            qs = qs.filter(starts_at__lte=at).filter(Q(ended_at__isnull=True) | Q(ended_at__gt=at))
        alerts = [a for a in qs.prefetch_related("reservoirs", "wards")
                  if at is None or (a.valid_until_at(at) and a.valid_until_at(at) > at)]
        ward_id = getattr(request.user, "ward_id", None) if request.user.is_authenticated else None
        data = PublicAlertSerializer(alerts, many=True,
                                     context={"ward_id": ward_id, "at": at}).data
        data = sorted(data, key=lambda a: (not a["in_my_ward"],
                                           -PUBLIC_LEVELS.index(a["level"]), a["starts_at"]))
        return Response(local({"simulation": simulation, "at": at, "alerts": data}))


class NotificationPagination(PageNumberPagination):
    page_size = 30
    page_size_query_param = "page_size"
    max_page_size = 100


class NotificationViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    """GET /api/notifications/ (web notifications of the current user), POST <id>/seen/,
    POST seen-all/. Seeing a notification records when (CN10 "Đã xem")."""
    permission_classes = [IsAuthenticated]
    serializer_class = NotificationSerializer
    pagination_class = NotificationPagination

    def get_queryset(self):
        qs = (Notification.objects.filter(recipient=self.request.user,
                                          channel=Notification.Channel.WEB)
              .select_related("alert", "sos").prefetch_related("alert__reservoirs"))
        if self.request.query_params.get("unseen") in ("1", "true"):
            qs = qs.filter(seen_at__isnull=True)
        return qs

    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)
        response.data["unseen_count"] = Notification.objects.filter(
            recipient=request.user, channel=Notification.Channel.WEB, seen_at__isnull=True).count()
        return response

    def _mark(self, qs):
        return qs.filter(seen_at__isnull=True).update(seen_at=timezone.now())

    @action(detail=True, methods=["post"])
    def seen(self, request, pk=None):
        note = self.get_object()
        # the e-mail copy of the same alert counts as acknowledged too
        same = (Notification.objects.filter(recipient=request.user, alert=note.alert, is_reminder=note.is_reminder)
                if note.alert_id else Notification.objects.filter(pk=note.pk))
        self._mark(same)
        note.refresh_from_db()
        return Response(self.get_serializer(note).data)

    @action(detail=False, methods=["post"], url_path="seen-all")
    def seen_all(self, request):
        n = self._mark(Notification.objects.filter(recipient=request.user))
        return Response({"marked": n})


class AlertPagination(PageNumberPagination):
    page_size = 50
    page_size_query_param = "page_size"
    max_page_size = 200


class AdminAlertViewSet(viewsets.ReadOnlyModelViewSet):
    """CN12: every alert generated or issued, filtered by reservoir, level, source, period;
    ?active=1 for the alerts in force (all levels). Detail includes the forecast behind it."""
    permission_classes = [IsAdminRole]
    serializer_class = AdminAlertSerializer
    pagination_class = AlertPagination

    def get_queryset(self):
        p = self.request.query_params
        simulation = p.get("simulation") in ("1", "true")
        qs = (Alert.objects.filter(is_simulation=simulation)
              .select_related("issued_by", "forecast")
              .prefetch_related("reservoirs", "wards")
              .annotate(notification_count=Count("notifications",
                                                 filter=Q(notifications__channel="web")),
                        seen_count=Count("notifications", filter=Q(notifications__channel="web",
                                                                   notifications__seen_at__isnull=False)))
              .order_by("-starts_at", "-id"))
        if p.get("reservoir"):
            qs = qs.filter(reservoirs__code=p["reservoir"])
        if p.get("level"):
            qs = qs.filter(level=p["level"])
        if p.get("source"):
            qs = qs.filter(source=p["source"])
        if p.get("from"):
            qs = qs.filter(starts_at__gte=parse_time(p["from"], "from"))
        if p.get("to"):
            qs = qs.filter(starts_at__lte=parse_time(p["to"], "to", end_of_day=True))
        if p.get("active") in ("1", "true"):
            qs = active_at(qs, timezone.now())
        return qs

    def retrieve(self, request, *args, **kwargs):
        alert = self.get_object()
        data = self.get_serializer(alert).data
        data["forecast"] = None
        if alert.forecast_id:
            f = alert.forecast
            rows = list(Forecast.objects.filter(reservoir=f.reservoir, issued_at=f.issued_at,
                                                is_simulation=f.is_simulation).order_by("horizon"))
            data["forecast"] = {"reservoir": f.reservoir.code, "issued_at": f.issued_at,
                                "model_version": f.model_version,
                                "horizons": forecast_table(f.reservoir, rows, f.issued_at),
                                "details": f.details}
            data["forecast"] = local(data["forecast"])
        data["notifications"] = [
            {"recipient": str(n.recipient), "channel": n.channel, "is_reminder": n.is_reminder,
             "sent": n.sent, "created_at": n.created_at, "seen_at": n.seen_at}
            for n in alert.notifications.select_related("recipient").order_by("created_at")]
        return Response(data)


# ---------------------------------------------------------------- emergency alerts (CN11)
class EmergencyInput(serializers.Serializer):
    reservoirs = serializers.ListField(child=serializers.CharField(max_length=4), allow_empty=True)
    wards = serializers.ListField(child=serializers.IntegerField(), allow_empty=True)
    content = serializers.CharField(max_length=emergency.MAX_CONTENT, allow_blank=True, trim_whitespace=False)
    valid_until = serializers.DateTimeField()


def emergency_error(e):
    return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)


class EmergencySuggestView(APIView):
    """GET /api/admin/emergency/suggest/?reservoirs=av,st: communes, "hạ du gần" first."""
    permission_classes = [IsAdminRole]

    def get(self, request):
        codes = [c for c in request.query_params.get("reservoirs", "").split(",") if c]
        return Response({"wards": emergency.suggest_wards(codes)})


class EmergencyPreviewView(APIView):
    """POST: confirmation screen data (expected recipients + preview), nothing is sent."""
    permission_classes = [IsAdminRole]

    def post(self, request):
        s = EmergencyInput(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        try:
            data = emergency.preview(d["reservoirs"], d["wards"], d["content"], d["valid_until"])
        except emergency.EmergencyError as e:
            return emergency_error(e)
        return Response(local(data))


class EmergencyListView(APIView):
    """GET: emergency alerts (in force first); POST: issue one."""
    permission_classes = [IsAdminRole]

    def get(self, request):
        qs = (Alert.objects.filter(level=AlertLevel.EMERGENCY).prefetch_related("reservoirs", "wards")
              .select_related("issued_by").annotate(
                  notification_count=Count("notifications", filter=Q(notifications__channel="web")),
                  seen_count=Count("notifications", filter=Q(notifications__channel="web",
                                                             notifications__seen_at__isnull=False)))
              .order_by("-starts_at")[:50])
        data = AdminAlertSerializer(qs, many=True).data
        for row, alert in zip(data, qs):
            row["active"] = alert.ended_at is None and alert.valid_until > timezone.now()
            row["email_sent"] = alert.notifications.filter(channel="email", sent=True).count()
            row["email_pending"] = alert.notifications.filter(channel="email", sent=False).count()
        return Response(local(data))

    def post(self, request):
        s = EmergencyInput(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        try:
            alert, counts = emergency.issue(request.user, d["reservoirs"], d["wards"], d["content"],
                                            d["valid_until"], request=request)
        except emergency.EmergencyError as e:
            return emergency_error(e)
        return Response(local({**AdminAlertSerializer(alert).data, "recipients": counts}),
                        status=status.HTTP_201_CREATED)


class EmergencyDetailView(APIView):
    """PATCH {content, valid_until}; POST .../end/ ends it early."""
    permission_classes = [IsAdminRole]

    def patch(self, request, pk):
        alert = get_object_or_404(Alert, pk=pk, level=AlertLevel.EMERGENCY)
        content = request.data.get("content")
        until = request.data.get("valid_until")
        until = serializers.DateTimeField().to_internal_value(until) if until else None
        try:
            alert = emergency.update(request.user, alert, content, until, request=request)
        except emergency.EmergencyError as e:
            return emergency_error(e)
        return Response(local(AdminAlertSerializer(alert).data))


class EmergencyEndView(APIView):
    permission_classes = [IsAdminRole]

    def post(self, request, pk):
        alert = get_object_or_404(Alert, pk=pk, level=AlertLevel.EMERGENCY)
        try:
            alert = emergency.end(request.user, alert, request=request)
        except emergency.EmergencyError as e:
            return emergency_error(e)
        return Response(local(AdminAlertSerializer(alert).data))


class AlertTemplateSerializer(serializers.ModelSerializer):
    class Meta:
        model = AlertTemplate
        fields = ["id", "name", "content", "display_order", "updated_at"]
        read_only_fields = ["id", "updated_at"]
        extra_kwargs = {"content": {"max_length": emergency.MAX_CONTENT}}


class AlertTemplateViewSet(mixins.ListModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin,
                           mixins.DestroyModelMixin, viewsets.GenericViewSet):
    """Emergency text templates, edited by admins (every change logged)."""
    permission_classes = [IsAdminRole]
    serializer_class = AlertTemplateSerializer
    queryset = AlertTemplate.objects.all()
    pagination_class = None

    def _log(self, obj, what):
        audit(AuditLog.Action.TEMPLATE_CHANGED, actor=self.request.user, target=obj, request=self.request,
              details={"action": what, "name": obj.name})

    def perform_create(self, serializer):
        self._log(serializer.save(), "created")

    def perform_update(self, serializer):
        self._log(serializer.save(), "changed")

    def perform_destroy(self, instance):
        self._log(instance, "deleted")
        instance.delete()


class EmergencyBannerView(APIView):
    """GET /api/alerts/banner/: emergency alerts in force for the red banner on every page;
    a logged-in resident's commune comes first (in_my_ward).
    Emergency alerts are issued by hand, in real time: in demo mode the banner shows the ones
    issued during the demo (is_simulation) in force now, whatever hour the time slider shows."""
    permission_classes = [AllowAny]

    def get(self, request):
        simulation, _ = view_mode(request)
        qs = active_at(Alert.objects.filter(level=AlertLevel.EMERGENCY, is_simulation=simulation), timezone.now())
        alerts = list(qs.prefetch_related("reservoirs", "wards"))
        ward_id = getattr(request.user, "ward_id", None) if request.user.is_authenticated else None
        data = PublicAlertSerializer(alerts, many=True, context={"ward_id": ward_id}).data
        data = sorted(data, key=lambda a: not a["in_my_ward"])
        return Response(local({"alerts": data}))
