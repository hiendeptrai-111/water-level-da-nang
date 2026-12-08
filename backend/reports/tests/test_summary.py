"""GET /api/admin/summary/: counters of the /admin overview, never mixed with demo / simulated data."""
from datetime import timedelta

from django.utils import timezone

from accounts.models import User
from accounts.tests.helpers import BaseAPITestCase
from alerts.models import Alert
from core.models import AuditLog, SiteState
from core.services import audit
from reports import summary
from reservoirs.models import AlertLevel, Reservoir, UpdateRun
from rescue.models import SOS, FloodPoint, SOSHistory

URL = "/api/admin/summary/"


class SummaryTests(BaseAPITestCase):
    def setUp(self):
        super().setUp()
        self.admin = self.make_user("admin@example.com", "0922222222", role=User.Role.ADMIN)
        self.now = timezone.now()
        self.res = Reservoir.objects.create(code="av", model_key="a_vuong", name="A Vương", normal_water_level=380)

    def sos(self, minutes_ago, status=SOS.Status.NEW, demo=False, **kw):
        s = SOS.objects.create(phone="0987654321", latitude=15.9, longitude=108.1, ward=self.ward,
                               status=status, is_demo=demo, **kw)
        SOS.objects.filter(pk=s.pk).update(created_at=self.now - timedelta(minutes=minutes_ago))
        return s

    def flood(self, minutes_ago, status=FloodPoint.Status.PENDING, demo=False):
        p = FloodPoint.objects.create(latitude=15.9, longitude=108.1, level=FloodPoint.Level.NO_CAR,
                                      status=status, is_demo=demo, expires_at=self.now + timedelta(hours=6))
        FloodPoint.objects.filter(pk=p.pk).update(created_at=self.now - timedelta(minutes=minutes_ago))
        return p

    def alert(self, level=AlertLevel.WARNING, simulation=False, ended=False):
        a = Alert.objects.create(level=level, content="x", starts_at=self.now - timedelta(hours=1),
                                 valid_until=self.now + timedelta(hours=1), is_simulation=simulation,
                                 ended_at=self.now - timedelta(minutes=1) if ended else None)
        a.reservoirs.add(self.res)
        return a

    def get(self):
        self.auth(self.admin)
        res = self.client.get(URL)
        self.assertEqual(res.status_code, 200)
        return res.data

    def test_counts(self):
        self.sos(3)
        self.sos(12)                                            # longest wait among the pending ones
        self.sos(5, status=SOS.Status.RECEIVED)                 # received: not waiting any more
        self.sos(20)                                            # past 15 minutes, unassigned
        self.sos(40, status=SOS.Status.RECEIVED)                # past 15 minutes, received but no team
        self.sos(40, status=SOS.Status.MOVING, team=self.team)  # has a team
        self.sos(30, status=SOS.Status.RESCUED)
        dup = self.sos(30)
        dup.merged_into = dup
        dup.save()                                              # duplicates are never counted
        self.flood(5)
        latest = self.flood(2)
        self.flood(1, status=FloodPoint.Status.APPROVED)
        self.alert()
        self.alert(AlertLevel.EMERGENCY)
        self.alert(ended=True)

        data = self.get()
        self.assertEqual(data["sos_pending"]["count"], 2)
        self.assertEqual(data["sos_pending"]["longest_wait_minutes"], 12)
        self.assertEqual(data["sos_overdue"], {"count": 2, "minutes": 15})
        self.assertEqual(data["flood_pending"]["count"], 2)
        self.assertEqual(data["flood_pending"]["latest_at"],
                         timezone.localtime(FloodPoint.objects.get(pk=latest.pk).created_at))
        self.assertEqual(data["alerts_active"], {"count": 2, "emergency": 1})
        self.assertIsNone(data["demo"])

    def test_demo_and_simulation_never_mixed(self):
        self.sos(3)
        self.sos(3, demo=True)
        self.sos(30, demo=True)
        self.flood(1, demo=True)
        self.alert(simulation=True)
        SiteState.objects.update_or_create(pk=1, defaults={"demo_mode": True})

        data = self.get()
        self.assertTrue(data["demo_mode"])
        self.assertEqual((data["sos_pending"]["count"], data["sos_overdue"]["count"]), (1, 0))
        self.assertEqual(data["flood_pending"]["count"], 0)
        self.assertEqual(data["alerts_active"]["count"], 0)
        self.assertEqual(data["demo"], {"sos_pending": 1, "sos_overdue": 1, "flood_pending": 1, "alerts_active": 1})
        self.assertEqual([a["text"] for a in data["activity"] if a["kind"] != "audit"], [])

    def test_health(self):
        def run(step, hours_ago, success=True):
            UpdateRun.objects.create(run_id="00000000-0000-0000-0000-000000000001", step=step, success=success,
                                     started_at=self.now - timedelta(hours=hours_ago))
        run(UpdateRun.Step.RESERVOIR_DATA, 0.5)
        run(UpdateRun.Step.FORECAST, 0.5)
        run(UpdateRun.Step.ALERTS, 0.4, success=False)          # latest run of the group failed
        run(UpdateRun.Step.WEATHER, 5)                          # older than 2 periods
        rows = {r["key"]: r for r in self.get()["health"]}
        self.assertEqual(list(rows), ["reservoir_data", "forecast", "weather", "jobs"])
        self.assertTrue(rows["reservoir_data"]["ok"])
        self.assertTrue(rows["forecast"]["failed"])
        self.assertFalse(rows["forecast"]["ok"])
        self.assertTrue(rows["weather"]["overdue"])
        self.assertTrue(rows["jobs"]["overdue"])                # no job ever ran
        self.assertEqual(rows["jobs"]["overdue_count"], 6)

    def test_activity_sentences(self):
        s = self.sos(10)
        SOSHistory.objects.create(sos=s, to_status=SOS.Status.NEW, event="sent")
        SOSHistory.objects.create(sos=s, from_status=SOS.Status.NEW, to_status=SOS.Status.RECEIVED)
        SOSHistory.objects.create(sos=s, from_status=SOS.Status.RECEIVED, to_status=SOS.Status.MOVING,
                                  note=f"Phân công {self.team}")
        SOSHistory.objects.create(sos=s, from_status=SOS.Status.MOVING, to_status=SOS.Status.RESCUED)
        demo = self.sos(1, demo=True)
        SOSHistory.objects.create(sos=demo, to_status=SOS.Status.NEW, event="sent")
        audit(AuditLog.Action.THRESHOLD_CHANGED, actor=self.admin, target=self.res)

        data = self.get()                                       # logging in writes a LOGIN row: skipped
        texts = [a["text"] for a in data["activity"]]
        self.assertEqual(len(texts), 5)
        self.assertEqual(texts[0], "Sửa ngưỡng quy định · A Vương")
        self.assertIn(f"SOS {s.code} đã cứu xong", texts)
        self.assertIn(f"Phân công SOS {s.code} cho Đội test", texts)
        self.assertIn(f"Tiếp nhận SOS {s.code}", texts)
        self.assertIn("SOS mới · Xã Đại Lộc", texts)
        self.assertFalse(any(demo.code in t for t in texts))
        self.assertFalse(any("Đăng nhập" in t for t in texts))
        times = [a["time"] for a in data["activity"]]
        self.assertEqual(times, sorted(times, reverse=True))

    def test_alert_sentence(self):
        self.alert(AlertLevel.EMERGENCY)
        self.assertEqual(summary.activity()[0]["text"], "Phát khẩn cấp · A Vương")

    def test_admin_only(self):
        self.assertEqual(self.client.get(URL).status_code, 401)
        for role, phone in ((User.Role.CITIZEN, "0933333333"), (User.Role.RESCUE_TEAM, "0944444444")):
            self.auth(self.make_user(f"{role}@example.com", phone, role=role))
            self.assertEqual(self.client.get(URL).status_code, 403, role)
