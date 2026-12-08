from datetime import datetime

from django.conf import settings
from django.db import models
from django.utils.timezone import localtime

from reservoirs.models import AlertLevel


class Alert(models.Model):
    """An alert episode. Automatic alerts (CN10) are opened when a reservoir's level rises,
    extended while it lasts and ended when it falls. Emergency alerts (manual) are phase 5."""

    class Source(models.TextChoices):
        AUTO = "auto", "Tự động"
        MANUAL = "manual", "Thủ công"

    level = models.CharField("mức", max_length=10,
                             choices=[c for c in AlertLevel.choices if c[0] != AlertLevel.NORMAL])
    source = models.CharField("nguồn", max_length=10, choices=Source.choices, default=Source.AUTO)
    content = models.TextField("nội dung")
    reservoirs = models.ManyToManyField("reservoirs.Reservoir", verbose_name="hồ liên quan",
                                        related_name="alerts")
    wards = models.ManyToManyField("catalog.Ward", verbose_name="phường/xã ảnh hưởng",
                                   related_name="alerts", blank=True)
    starts_at = models.DateTimeField("bắt đầu", db_index=True)
    valid_until = models.DateTimeField("hiệu lực đến")
    ended_at = models.DateTimeField("kết thúc lúc", null=True, blank=True)
    issued_by = models.ForeignKey(settings.AUTH_USER_MODEL, verbose_name="người phát",
                                  on_delete=models.PROTECT, null=True, blank=True, related_name="+")
    forecast = models.ForeignKey("reservoirs.Forecast", verbose_name="kết quả dự báo",
                                 on_delete=models.SET_NULL, null=True, blank=True,
                                 related_name="alerts")
    is_simulation = models.BooleanField("mô phỏng", default=False, db_index=True)
    # Data time (not wall-clock) of the last notification sent for this episode: the
    # 3-hour reminder of a lasting "warning" counts in forecast hours, so replays behave
    # exactly like live runs.
    last_notified_at = models.DateTimeField("thông báo gần nhất (giờ số liệu)",
                                            null=True, blank=True)
    # [[forecast hour, valid_until], ...] appended at creation and at every extension, so a
    # replay viewed at time T shows the validity the alert had at T (not the final one).
    validity_history = models.JSONField("lịch sử gia hạn", default=list, blank=True)

    class Meta:
        verbose_name = "cảnh báo"
        verbose_name_plural = "cảnh báo"
        ordering = ["-starts_at", "-id"]

    def record_validity(self, t, valid_until):
        self.valid_until = valid_until
        self.validity_history = [*self.validity_history, [t.isoformat(), valid_until.isoformat()]]

    def valid_until_at(self, at):
        """valid_until as it was at time `at` (falls back to the current value)."""
        if at is None or not self.validity_history:
            return self.valid_until
        current = None
        for t, until in self.validity_history:
            if datetime.fromisoformat(t) <= at:
                current = datetime.fromisoformat(until)
        return current

    def ended_at_view(self, at):
        return self.ended_at if at is None or (self.ended_at and self.ended_at <= at) else None

    def __str__(self):
        names = ", ".join(r.name for r in self.reservoirs.all()) if self.pk else ""
        sim = " [mô phỏng]" if self.is_simulation else ""
        return f"{self.get_level_display()} {names} {localtime(self.starts_at):%d/%m/%Y %H:%M}{sim}"


class AlertState(models.Model):
    """Last automatic level of each reservoir and the forecast hour it was evaluated at.
    Kept separately for live runs and replays so a replay never touches live alerts."""
    reservoir = models.ForeignKey("reservoirs.Reservoir", verbose_name="hồ",
                                  on_delete=models.CASCADE, related_name="+")
    is_simulation = models.BooleanField("mô phỏng", default=False)
    level = models.CharField("mức", max_length=10, choices=AlertLevel.choices,
                             default=AlertLevel.NORMAL)
    evaluated_at = models.DateTimeField("xét đến giờ", null=True, blank=True)

    class Meta:
        verbose_name = "trạng thái cảnh báo tự động"
        verbose_name_plural = "trạng thái cảnh báo tự động"
        constraints = [models.UniqueConstraint(fields=["reservoir", "is_simulation"],
                                               name="uniq_alert_state")]

    def __str__(self):
        return f"{self.reservoir}: {self.get_level_display()}"


class Notification(models.Model):
    class Channel(models.TextChoices):
        WEB = "web", "Website"
        EMAIL = "email", "Email"

    recipient = models.ForeignKey(settings.AUTH_USER_MODEL, verbose_name="người nhận",
                                  on_delete=models.CASCADE, related_name="notifications")
    alert = models.ForeignKey(Alert, verbose_name="cảnh báo", on_delete=models.CASCADE,
                              related_name="notifications", null=True, blank=True)
    # Phase 4: a notification can also be about an SOS (task assigned, SOS waiting to be claimed).
    sos = models.ForeignKey("rescue.SOS", verbose_name="SOS", on_delete=models.CASCADE,
                            related_name="notifications", null=True, blank=True)
    channel = models.CharField("kênh", max_length=10, choices=Channel.choices)
    content = models.TextField("nội dung")
    is_reminder = models.BooleanField("nhắc lại", default=False)
    sent = models.BooleanField("đã gửi", default=False)
    # e-mail queue (emergency alerts are sent in batches, failures retried)
    attempts = models.PositiveSmallIntegerField("số lần thử gửi", default=0)
    last_error = models.CharField("lỗi gần nhất", max_length=300, blank=True)
    next_attempt_at = models.DateTimeField("thử lại lúc", null=True, blank=True)
    created_at = models.DateTimeField("tạo lúc", auto_now_add=True, db_index=True)
    seen_at = models.DateTimeField("đã xem lúc", null=True, blank=True)

    class Meta:
        verbose_name = "thông báo"
        verbose_name_plural = "thông báo"
        ordering = ["-created_at", "-id"]
        indexes = [models.Index(fields=["recipient", "channel", "seen_at"])]

    def __str__(self):
        return f"{self.recipient} – {self.get_channel_display()} – {self.alert_id}"


class AlertTemplate(models.Model):
    """Ready-made emergency texts (CN11) with short action advice; admins edit them."""
    name = models.CharField("tên mẫu", max_length=100, unique=True)
    content = models.TextField("nội dung", max_length=1000)
    display_order = models.PositiveSmallIntegerField("thứ tự", default=0)
    updated_at = models.DateTimeField("cập nhật lúc", auto_now=True)

    class Meta:
        verbose_name = "mẫu cảnh báo khẩn cấp"
        verbose_name_plural = "mẫu cảnh báo khẩn cấp"
        ordering = ["display_order", "name"]

    def __str__(self):
        return self.name
