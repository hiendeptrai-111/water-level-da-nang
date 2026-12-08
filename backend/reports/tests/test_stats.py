"""CN22: SOS by day / commune, outcome rates, handling times from SOSHistory, alerts, demo filter, export."""
import io
from datetime import timedelta

from django.utils import timezone
from openpyxl import load_workbook

from accounts.models import User
from accounts.tests.helpers import BaseAPITestCase
from alerts.models import Alert
from reports import services
from reservoirs.models import AlertLevel, Reservoir
from rescue.models import SOS, SOSHistory

URL = "/api/admin/stats/"


class StatsTests(BaseAPITestCase):
    def setUp(self):
        super().setUp()
        self.admin = self.make_user("admin@example.com", "0922222222", role=User.Role.ADMIN)
        self.now = timezone.now().replace(microsecond=0)
        self.res = Reservoir.objects.create(code="av", model_key="a_vuong", name="A Vương", normal_water_level=380)

        def sos(minutes_ago, status, ward=None, demo=False, **kw):
            s = SOS.objects.create(phone="0987654321", latitude=15.9, longitude=108.1, ward=ward or self.ward,
                                   status=status, is_demo=demo, **kw)
            SOS.objects.filter(pk=s.pk).update(created_at=self.now - timedelta(minutes=minutes_ago))
            s.refresh_from_db()
            return s

        def hist(s, minutes_after, to_status, event=""):
            h = SOSHistory.objects.create(sos=s, to_status=to_status, event=event)
            SOSHistory.objects.filter(pk=h.pk).update(time=s.created_at + timedelta(minutes=minutes_after))

        a = sos(300, SOS.Status.CLOSED)                       # received after 10', arrived after 40'
        hist(a, 10, SOS.Status.RECEIVED)
        hist(a, 40, SOS.Status.MOVING, "arrived")
        hist(a, 60, SOS.Status.RESCUED)
        b = sos(200, SOS.Status.RESCUED, ward=self.ward2)     # received after 20', arrived after 60'
        hist(b, 20, SOS.Status.RECEIVED)
        hist(b, 60, SOS.Status.MOVING, "arrived")
        hist(b, 70, SOS.Status.RESCUED)
        c = sos(100, SOS.Status.RECEIVED)                     # received after 60'
        hist(c, 60, SOS.Status.RECEIVED)
        e = sos(60, SOS.Status.MOVING)                        # assigned straight from "new" after 5'
        hist(e, 5, SOS.Status.MOVING)
        sos(50, SOS.Status.CANCELLED)
        sos(40, SOS.Status.CLOSED, merged_into=c)             # duplicate
        d = sos(30, SOS.Status.RESCUED, demo=True)            # demo: excluded by default
        hist(d, 1, SOS.Status.RECEIVED)
        hist(d, 2, SOS.Status.RESCUED)

        def alert(level, simulation=False):
            al = Alert.objects.create(level=level, content="x", starts_at=self.now - timedelta(hours=1),
                                      valid_until=self.now + timedelta(hours=1), is_simulation=simulation)
            al.reservoirs.add(self.res)
        alert(AlertLevel.WARNING)
        alert(AlertLevel.WARNING)
        alert(AlertLevel.EMERGENCY)
        alert(AlertLevel.WARNING, simulation=True)

    def test_compute(self):
        data = services.compute()
        o = data["outcomes"]
        self.assertEqual((o["total"], o["rescued"], o["cancelled"], o["duplicate"]), (6, 2, 1, 1))
        self.assertEqual((o["rescued_pct"], o["cancelled_pct"], o["duplicate_pct"]), (33.3, 16.7, 16.7))
        self.assertEqual(data["time_to_received_min"], {"count": 4, "mean": 23.8, "median": 15.0})
        self.assertEqual(data["time_to_arrived_min"], {"count": 2, "mean": 50.0, "median": 50.0})
        self.assertEqual(sum(d["count"] for d in data["sos_by_day"]), 6)
        self.assertEqual(len(data["sos_by_day"]), 30)
        self.assertEqual(data["sos_by_ward"][0], {"ward": "Xã Đại Lộc", "count": 5})
        self.assertEqual({r["level"]: r["count"] for r in data["alerts_by_level"]},
                         {AlertLevel.WARNING: 2, AlertLevel.EMERGENCY: 1})
        self.assertEqual({(r["reservoir"], r["level"]): r["count"] for r in data["alerts_by_reservoir"]},
                         {("A Vương", AlertLevel.WARNING): 2, ("A Vương", AlertLevel.EMERGENCY): 1})

    def test_include_demo(self):
        data = services.compute(include_demo=True)
        self.assertEqual((data["outcomes"]["total"], data["outcomes"]["rescued"]), (7, 3))
        self.assertEqual(sum(r["count"] for r in data["alerts_by_level"]), 4)

    def test_date_filter(self):
        far = timezone.localdate() - timedelta(days=100)
        data = services.compute(far, far + timedelta(days=1))
        self.assertEqual(data["outcomes"]["total"], 0)
        self.assertIsNone(data["outcomes"]["rescued_pct"])
        self.assertEqual(data["time_to_received_min"]["mean"], None)

    def test_api_admin_only_and_validation(self):
        self.assertEqual(self.client.get(URL).status_code, 401)
        self.auth(self.make_user())
        self.assertEqual(self.client.get(URL).status_code, 403)
        self.auth(self.admin)
        self.assertEqual(self.client.get(URL + "?include_demo=1").data["outcomes"]["total"], 7)
        self.assertEqual(self.client.get(URL + "?from=2025-13-01").status_code, 400)
        self.assertEqual(self.client.get(URL + "?from=2025-10-10&to=2025-10-01").status_code, 400)

    def test_export_csv_and_xlsx_without_personal_data(self):
        self.auth(self.admin)
        res = self.client.get(URL + "export/?file=csv")
        self.assertEqual(res.status_code, 200)
        self.assertIn("text/csv", res["Content-Type"])
        text = res.content.decode("utf-8-sig")
        self.assertIn("== SOS theo ngày ==", text)
        self.assertIn("Tỷ lệ đã cứu (%),33.3", text)
        self.assertNotIn("0987654321", text)                     # no phone numbers in the export
        res = self.client.get(URL + "export/?file=xlsx")
        self.assertEqual(res.status_code, 200)
        wb = load_workbook(io.BytesIO(res.content))
        self.assertIn("Danh sách SOS", wb.sheetnames)
        self.assertEqual(wb["Danh sách SOS"].max_row, 1 + 6)
