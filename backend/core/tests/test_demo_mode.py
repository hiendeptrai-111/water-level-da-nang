"""Demo mode: admin switch (logged), every page gets the replayed data at the chosen hour,
nothing is e-mailed, and SOS / flood reports made meanwhile never mix with real statistics."""
from datetime import timedelta
from unittest import mock

from django.core import mail
from django.utils import timezone

from accounts.models import User
from accounts.tests.helpers import BaseAPITestCase
from alerts.models import Alert
from alerts.services import notify
from core.models import AuditLog, SiteState
from reports.services import compute
from reservoirs.models import AlertLevel, Forecast, Reservoir
from rescue.models import SOS

T = timezone.make_aware(timezone.datetime(2025, 10, 27, 14))


class DemoModeTests(BaseAPITestCase):
    def setUp(self):
        super().setUp()
        self.admin = self.make_user("admin@example.com", "0922222222", role=User.Role.ADMIN)
        self.res = Reservoir.objects.create(code="av", model_key="a_vuong", name="A Vương", normal_water_level=380)
        for h, level in ((0, "binh_thuong"), (1, "canh_bao"), (2, "theo_doi")):
            Forecast.objects.create(reservoir=self.res, issued_at=T + timedelta(hours=h), horizon=1,
                                    model_version="t", is_simulation=True,
                                    details={"muc_canh_bao_chung": level})

    def switch(self, enabled, **extra):
        self.auth(self.admin)
        res = self.client.post("/api/admin/demo-mode/", {"enabled": enabled, **extra}, format="json")
        self.client.credentials()
        return res

    def test_switch_is_admin_only_and_logged(self):
        self.auth(self.make_user())
        self.assertEqual(self.client.post("/api/admin/demo-mode/", {"enabled": True}, format="json").status_code, 403)
        res = self.switch(True)
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data["demo_at"], T + timedelta(hours=1))          # the busiest replayed hour
        log = AuditLog.objects.get(action=AuditLog.Action.DEMO_MODE_CHANGED)
        self.assertEqual((log.actor, log.details["enabled"]), (self.admin, True))
        site = self.client.get("/api/site/").data
        self.assertTrue(site["demo_mode"])
        self.assertTrue(site["simulation"]["available"])
        self.switch(False)
        self.assertFalse(self.client.get("/api/site/").data["demo_mode"])

    def test_refused_without_replayed_data(self):
        Forecast.objects.all().delete()
        self.assertEqual(self.switch(True).status_code, 400)
        self.assertFalse(SiteState.get().demo_mode)

    def test_pages_get_simulation_at_chosen_hour(self):
        self.assertFalse(self.client.get("/api/reservoirs/").data["simulation"])
        self.switch(True, at=(T + timedelta(hours=2)).isoformat())
        data = self.client.get("/api/reservoirs/").data
        self.assertTrue(data["simulation"])
        self.assertEqual(data["at"], T + timedelta(hours=2))
        data = self.client.get("/api/reservoirs/", {"at": T.isoformat()}).data     # the time slider
        self.assertEqual(data["at"], T)

    def test_no_email_in_demo_mode(self):
        citizen = self.make_user()
        alert = Alert.objects.create(level=AlertLevel.WARNING, content="x", starts_at=timezone.now(),
                                     valid_until=timezone.now() + timedelta(hours=1))
        with mock.patch("alerts.services.recipients", return_value=[citizen]):
            self.switch(True)
            notify(alert, AlertLevel.WARNING, "Cảnh báo", reminder=False, send_email=True)
            self.assertEqual(len(mail.outbox), 0)
            self.switch(False)
            notify(alert, AlertLevel.WARNING, "Cảnh báo", reminder=False, send_email=True)
            self.assertEqual(len(mail.outbox), 1)

    def test_sos_in_demo_mode_is_marked_and_excluded_from_stats(self):
        self.switch(True)
        res = self.client.post("/api/sos/", {"phone": "0987654321", "latitude": 15.9, "longitude": 108.1,
                                             "accuracy_m": 10}, format="json")
        self.assertEqual(res.status_code, 201, res.data)
        sos = SOS.objects.get()
        self.assertTrue(sos.is_demo)
        self.assertEqual(compute()["outcomes"]["total"], 0)
        self.assertEqual(compute(include_demo=True)["outcomes"]["total"], 1)
