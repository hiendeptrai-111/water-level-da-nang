"""CN11: emergency alerts issued by an admin, the e-mail queue (batches, retry, give-up), banner."""
from datetime import timedelta
from unittest import mock

from django.core import mail
from django.test import override_settings
from django.utils import timezone

from accounts.models import User
from accounts.tests.helpers import BaseAPITestCase
from alerts import emergency
from alerts.models import Alert, AlertTemplate, Notification
from core.models import AuditLog, SiteState
from reservoirs.models import AlertLevel, Reservoir, ReservoirWard

URL = "/api/admin/emergency/"


@override_settings(EMAIL_SEND_INLINE=True)
class EmergencyTests(BaseAPITestCase):
    def setUp(self):
        super().setUp()
        self.res = Reservoir.objects.create(code="av", model_key="a_vuong", name="A Vương", normal_water_level=380)
        ReservoirWard.objects.create(reservoir=self.res, ward=self.ward2, zone=ReservoirWard.Zone.DELTA_DOWNSTREAM)
        ReservoirWard.objects.create(reservoir=self.res, ward=self.ward, zone=ReservoirWard.Zone.NEAR_DOWNSTREAM)
        self.admin = self.make_user("admin@example.com", "0922222222", role=User.Role.ADMIN)
        self.citizen = self.make_user()                                            # ward, e-mail on
        self.quiet = self.make_user("im@example.com", "0911111112", notify_email=False)
        self.unverified = self.make_user("chua@example.com", "0911111113", verified=False)
        self.other = self.make_user("khac@example.com", "0911111114", ward=self.ward2)
        self.team_user = self.make_user("doi@example.com", "0933333333", role=User.Role.RESCUE_TEAM)
        self.auth(self.admin)
        mail.outbox = []

    def payload(self, **kw):
        data = {"reservoirs": ["av"], "wards": [self.ward.pk], "content": "Xả lũ khẩn cấp. Gọi 112.",
                "valid_until": (timezone.now() + timedelta(hours=6)).isoformat()}
        data.update(kw)
        return data

    def test_suggest_puts_near_downstream_first(self):
        res = self.client.get(URL + "suggest/?reservoirs=av")
        self.assertEqual([w["id"] for w in res.data["wards"]], [self.ward.pk, self.ward2.pk])
        self.assertEqual(res.data["wards"][0]["zone"], "near_downstream")

    def test_preview_counts_recipients_and_sends_nothing(self):
        res = self.client.post(URL + "preview/", self.payload(), format="json")
        self.assertEqual(res.status_code, 200, res.data)
        # verified, active residents of the chosen commune; e-mail only for those who accept it
        self.assertEqual(res.data["recipients"], {"web": 2, "email": 1})
        self.assertEqual(res.data["content"], "Xả lũ khẩn cấp. Gọi 112.")
        self.assertFalse(Alert.objects.exists())
        self.assertEqual(len(mail.outbox), 0)

    def test_validation(self):
        for bad in ({"content": "x" * 1001}, {"content": "  "}, {"wards": []}, {"reservoirs": []},
                    {"valid_until": (timezone.now() - timedelta(minutes=1)).isoformat()}):
            res = self.client.post(URL, self.payload(**bad), format="json")
            self.assertEqual(res.status_code, 400, bad)
        self.assertFalse(Alert.objects.exists())

    def test_issue_notifies_right_people_and_logs(self):
        with self.captureOnCommitCallbacks(execute=True):              # the queue starts after commit
            res = self.client.post(URL, self.payload(), format="json")
        self.assertEqual(res.status_code, 201, res.data)
        alert = Alert.objects.get()
        self.assertEqual((alert.level, alert.source, alert.issued_by), (AlertLevel.EMERGENCY, "manual", self.admin))
        self.assertFalse(alert.is_simulation)
        web = set(Notification.objects.filter(channel="web").values_list("recipient_id", flat=True))
        self.assertEqual(web, {self.citizen.pk, self.quiet.pk})
        self.assertEqual([m.to for m in mail.outbox], [[self.citizen.email]])
        self.assertIn("KHẨN CẤP", mail.outbox[0].subject)
        self.assertTrue(Notification.objects.get(channel="email").sent)
        log = AuditLog.objects.get(action=AuditLog.Action.EMERGENCY_ISSUED)
        self.assertEqual((log.actor, log.details["web"], log.details["email_queued"]), (self.admin, 2, 1))

    def test_only_admin(self):
        self.auth(self.citizen)
        self.assertEqual(self.client.post(URL, self.payload(), format="json").status_code, 403)
        self.client.credentials()
        self.assertEqual(self.client.post(URL + "preview/", self.payload(), format="json").status_code, 401)

    def test_update_and_end_are_logged(self):
        pk = self.client.post(URL, self.payload(), format="json").data["id"]
        until = (timezone.now() + timedelta(hours=12)).isoformat()
        res = self.client.patch(f"{URL}{pk}/", {"content": "Nội dung mới", "valid_until": until}, format="json")
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(Alert.objects.get().content, "Nội dung mới")
        self.assertTrue(AuditLog.objects.filter(action=AuditLog.Action.EMERGENCY_UPDATED).exists())
        self.assertEqual(self.client.post(f"{URL}{pk}/end/").status_code, 200)
        self.assertIsNotNone(Alert.objects.get().ended_at)
        self.assertTrue(AuditLog.objects.filter(action=AuditLog.Action.EMERGENCY_ENDED).exists())
        self.assertEqual(self.client.post(f"{URL}{pk}/end/").status_code, 400)   # already ended
        self.assertEqual(self.client.get("/api/alerts/banner/").data["alerts"], [])

    def test_banner_puts_my_commune_first(self):
        self.client.post(URL, self.payload(wards=[self.ward2.pk], content="Hội An"), format="json")
        self.client.post(URL, self.payload(content="Đại Lộc"), format="json")
        self.client.credentials()
        anonymous = self.client.get("/api/alerts/banner/").data["alerts"]
        self.assertEqual(len(anonymous), 2)
        self.assertFalse(any(a["in_my_ward"] for a in anonymous))
        self.auth(self.other)                                                       # lives in Hội An
        mine = self.client.get("/api/alerts/banner/").data["alerts"]
        self.assertEqual([a["content"] for a in mine][0], "Hội An")
        self.assertEqual([a["in_my_ward"] for a in mine], [True, False])

    def test_demo_mode_never_emails(self):
        SiteState.objects.update_or_create(pk=1, defaults={"demo_mode": True})
        self.client.post(URL, self.payload(), format="json")
        alert = Alert.objects.get()
        self.assertTrue(alert.is_simulation)
        self.assertFalse(Notification.objects.filter(channel="email").exists())
        self.assertEqual(len(mail.outbox), 0)
        self.assertTrue(Notification.objects.get(recipient=self.citizen).content.startswith("[MÔ PHỎNG]"))

    def test_templates_editable_and_logged(self):
        self.assertGreaterEqual(AlertTemplate.objects.count(), 3)                   # seeded by a migration
        self.assertTrue(all("112" in t.content for t in AlertTemplate.objects.all()))
        tpl = AlertTemplate.objects.first()
        res = self.client.patch(f"/api/admin/alert-templates/{tpl.pk}/", {"content": "Mẫu mới 114"}, format="json")
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(AlertTemplate.objects.get(pk=tpl.pk).content, "Mẫu mới 114")
        self.assertTrue(AuditLog.objects.filter(action=AuditLog.Action.TEMPLATE_CHANGED).exists())


class EmailQueueTests(BaseAPITestCase):
    def setUp(self):
        super().setUp()
        self.alert = Alert.objects.create(level=AlertLevel.EMERGENCY, source="manual", content="x",
                                          starts_at=timezone.now(), valid_until=timezone.now() + timedelta(hours=1))
        self.people = [self.make_user(f"u{i}@example.com", f"09000000{i:02d}") for i in range(5)]
        Notification.objects.bulk_create([Notification(recipient=u, alert=self.alert, channel="email", content="x")
                                          for u in self.people])

    def test_batches_with_pause(self):
        sleeps = []
        with mock.patch("alerts.emergency.get_config",
                        side_effect=lambda k: {"email_batch_size": 3, "email_send_pause_ms": 200,
                                               "email_max_attempts": 5}[k]):
            self.assertEqual(emergency.process_email_queue(sleep=sleeps.append), (3, 0))
            self.assertEqual(sleeps, [0.2, 0.2])                     # a pause between messages
            self.assertEqual(emergency.process_email_queue(sleep=sleeps.append), (2, 0))
            self.assertEqual(emergency.process_email_queue(sleep=sleeps.append), (0, 0))
        self.assertEqual(len(mail.outbox), 5)

    def test_failure_recorded_and_retried_later(self):
        with mock.patch("alerts.emergency.send_mail", side_effect=OSError("SMTP down")):
            self.assertEqual(emergency.process_email_queue(sleep=lambda s: None), (0, 5))
        note = Notification.objects.filter(channel="email").first()
        self.assertEqual((note.attempts, note.sent), (1, False))
        self.assertIn("SMTP down", note.last_error)
        self.assertGreater(note.next_attempt_at, timezone.now())
        # not retried before next_attempt_at
        self.assertEqual(emergency.process_email_queue(sleep=lambda s: None), (0, 0))
        Notification.objects.update(next_attempt_at=timezone.now() - timedelta(seconds=1))
        self.assertEqual(emergency.process_email_queue(sleep=lambda s: None), (5, 0))
        self.assertEqual(Notification.objects.get(pk=note.pk).last_error, "")

    def test_gives_up_after_max_attempts_and_when_too_old(self):
        Notification.objects.filter(recipient=self.people[0]).update(attempts=5)
        Notification.objects.filter(recipient=self.people[1]).update(created_at=timezone.now() - timedelta(hours=25))
        self.assertEqual(emergency.pending_emails(), 3)
        self.assertEqual(emergency.process_email_queue(sleep=lambda s: None), (3, 0))
        old = Notification.objects.get(recipient=self.people[1])
        self.assertFalse(old.sent)
        self.assertIn("quá 24 giờ", old.last_error)
