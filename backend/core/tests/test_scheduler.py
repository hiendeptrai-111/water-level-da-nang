"""run_scheduler: each job independent and logged, due times, overdue flag, advisory lock,
and the "Cập nhật ngay" button (409 while running, 429 within the cooldown)."""
import uuid
from datetime import timedelta
from unittest import mock

from django.core.management import call_command
from django.test import override_settings
from django.utils import timezone

from accounts.models import User
from accounts.tests.helpers import BaseAPITestCase
from core import scheduler
from core.models import AuditLog
from reservoirs.models import UpdateRun

RUN_URL = "/api/admin/jobs/update_forecasts/run/"


def fake_jobs(**funcs):
    """JOBS with the given job functions replaced (the rest do nothing)."""
    return [scheduler.Job(j.name, j.step, j.every, funcs.get(j.name, lambda: {"ok": 1}), j.label, j.slow)
            for j in scheduler.JOBS]


class SchedulerTests(BaseAPITestCase):
    def patch_jobs(self, **funcs):
        jobs = fake_jobs(**funcs)
        p1 = mock.patch.object(scheduler, "JOBS", jobs)
        p2 = mock.patch.object(scheduler, "BY_NAME", {j.name: j for j in jobs})
        p1.start(), p2.start()
        self.addCleanup(p1.stop)
        self.addCleanup(p2.stop)

    def test_failing_job_does_not_stop_the_others(self):
        def boom():
            raise RuntimeError("hỏng")
        self.patch_jobs(check_sos_claims=boom)
        done = scheduler.run_due()
        self.assertEqual(len(done), len(scheduler.JOBS))
        self.assertEqual({n: ok for n, ok, _ in done}["check_sos_claims"], False)
        self.assertTrue(all(ok for n, ok, _ in done if n != "check_sos_claims"))
        bad = UpdateRun.objects.get(step="job_check_sos_claims")
        self.assertIn("RuntimeError: hỏng", bad.error)
        self.assertIsNotNone(bad.finished_at)
        self.assertEqual(UpdateRun.objects.filter(step__startswith="job_").count(), len(scheduler.JOBS))

    def test_due_by_period(self):
        self.patch_jobs()
        scheduler.run_due()
        later = timezone.now() + timedelta(minutes=1)
        names = {n for n, *_ in scheduler.run_due(now=later)}
        self.assertEqual(names, {"check_sos_claims", "expire_floods", "email_queue"})   # minute jobs only
        names = {n for n, *_ in scheduler.run_due(now=timezone.now() + timedelta(hours=1, minutes=1))}
        self.assertIn("update_forecasts", names)
        self.assertNotIn("anonymize_sos", names)

    def test_busy_job_is_skipped(self):
        self.patch_jobs()
        with mock.patch.object(scheduler, "advisory_lock", side_effect=scheduler.JobBusy("đang chạy")):
            done = scheduler.run_due()
        self.assertTrue(all(ok is None for _, ok, _ in done))
        self.assertFalse(UpdateRun.objects.exists())

    def test_advisory_lock_is_exclusive(self):
        with scheduler.advisory_lock("x"):
            from django.db import connections
            other = connections.create_connection("default")
            try:
                with other.cursor() as c:
                    import zlib
                    c.execute("SELECT pg_try_advisory_lock(%s)", [zlib.crc32(b"water-level-job:x")])
                    self.assertFalse(c.fetchone()[0])
            finally:
                other.close()

    def test_status_overdue(self):
        self.patch_jobs()
        self.assertTrue(all(r["overdue"] for r in scheduler.status()))           # never ran
        scheduler.run_due()
        rows = {r["name"]: r for r in scheduler.status()}
        self.assertFalse(any(r["overdue"] for r in rows.values()))
        rows = {r["name"]: r for r in scheduler.status(now=timezone.now() + timedelta(minutes=10))}
        self.assertTrue(rows["check_sos_claims"]["overdue"])
        self.assertFalse(rows["update_forecasts"]["overdue"])

    def test_slow_job_in_its_own_thread(self):
        import threading
        started, release = threading.Event(), threading.Event()

        def slow():
            started.set()
            release.wait(5)
        self.patch_jobs(update_forecasts=slow)
        with mock.patch.object(scheduler, "run_job", wraps=scheduler.run_job) as run:
            run.side_effect = lambda name, manual_by=None: (slow() if name == "update_forecasts" else None) or \
                mock.Mock(success=True, error="")
            done = dict((n, ok) for n, ok, _ in scheduler.run_due(threaded=True))
            self.assertTrue(started.wait(2))
            # the minute jobs ran while the slow one is still going
            self.assertEqual(done["update_forecasts"], None)
            self.assertTrue(done["check_sos_claims"])
            release.set()
            scheduler._threads["update_forecasts"].join(5)

    def test_command_once(self):
        self.patch_jobs()
        call_command("run_scheduler", "--once", stdout=mock.MagicMock())
        self.assertEqual(UpdateRun.objects.filter(step__startswith="job_", success=True).count(), len(scheduler.JOBS))

    def test_real_light_jobs_run(self):
        """The real minute/day jobs work on an empty database (update_forecasts needs the network)."""
        for name in ("check_sos_claims", "expire_floods", "email_queue", "autoclose_sos", "anonymize_sos"):
            rec = scheduler.run_job(name)
            self.assertTrue(rec.success, rec.error)


@override_settings(JOBS_INLINE=True)
class RunUpdateButtonTests(BaseAPITestCase):
    def setUp(self):
        super().setUp()
        self.admin = self.make_user("admin@example.com", "0922222222", role=User.Role.ADMIN)
        self.auth(self.admin)
        jobs = fake_jobs()
        for p in (mock.patch.object(scheduler, "JOBS", jobs),
                  mock.patch.object(scheduler, "BY_NAME", {j.name: j for j in jobs})):
            p.start()
            self.addCleanup(p.stop)

    def test_runs_and_logs_then_cooldown(self):
        res = self.client.post(RUN_URL)
        self.assertEqual(res.status_code, 200, res.data)
        self.assertTrue(res.data["success"])
        self.assertTrue(AuditLog.objects.filter(action=AuditLog.Action.MANUAL_UPDATE, actor=self.admin).exists())
        res = self.client.post(RUN_URL)
        self.assertEqual(res.status_code, 429)
        UpdateRun.objects.update(started_at=timezone.now() - timedelta(minutes=6))
        self.assertEqual(self.client.post(RUN_URL).status_code, 200)

    def test_refused_while_running(self):
        UpdateRun.objects.create(run_id=uuid.uuid4(), step="job_update_forecasts", started_at=timezone.now())
        self.assertEqual(self.client.post(RUN_URL).status_code, 409)

    def test_jobs_status_api(self):
        res = self.client.get("/api/admin/jobs/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.data["jobs"]), len(scheduler.JOBS))
        self.auth(self.make_user())
        self.assertEqual(self.client.get("/api/admin/jobs/").status_code, 403)
        self.assertEqual(self.client.post(RUN_URL).status_code, 403)
