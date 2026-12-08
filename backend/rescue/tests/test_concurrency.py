"""Real concurrency: two threads, each with its own database connection, act on the same SOS
at the same moment. The row locks (SELECT ... FOR UPDATE) must let exactly one of them win."""
import threading
from datetime import timedelta
from unittest import mock

from django.db import connection
from django.test import TransactionTestCase
from django.utils import timezone

from accounts.models import User
from catalog.models import RescueTeam
from rescue import services
from rescue.models import SOS, SOSHistory


def race(actions):
    """Run the callables in parallel threads released together by a barrier."""
    barrier = threading.Barrier(len(actions))
    results = [None] * len(actions)

    def run(i, fn):
        try:
            barrier.wait(timeout=10)
            fn()
            results[i] = "ok"
        except services.SOSConflict:
            results[i] = "conflict"
        except Exception as e:                     # anything else is a test failure
            results[i] = f"error: {type(e).__name__}: {e}"
        finally:
            connection.close()                     # each thread had its own connection

    threads = [threading.Thread(target=run, args=(i, fn)) for i, fn in enumerate(actions)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=30)
    return results


class ConcurrencyTests(TransactionTestCase):
    serialized_rollback = True        # keep the seeded SystemConfig rows for the other tests

    def setUp(self):
        self.teams = [RescueTeam.objects.create(name=f"Đội song song {i}", phone_number="0905000000",
                                                vehicles=["motorbike"]) for i in (1, 2)]
        self.users = [User.objects.create_user(email=f"doi{i}@ss.vn", password="x", full_name="Đội",
                                               phone_number=f"093000000{i}", role=User.Role.RESCUE_TEAM,
                                               rescue_team=t) for i, t in enumerate(self.teams, 1)]
        self.admins = [User.objects.create_user(email=f"admin{i}@ss.vn", password="x", full_name="Admin",
                                                phone_number=f"092000000{i}", role=User.Role.ADMIN)
                       for i in (1, 2)]
        self.sos = SOS.objects.create(phone="0987000000", latitude="15.899", longitude="108.103")
        SOS.objects.filter(pk=self.sos.pk).update(created_at=timezone.now() - timedelta(minutes=30))
        patcher = mock.patch.object(services, "_set_route")      # no routing needed here
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_two_teams_claim_at_the_same_time(self):
        for attempt in range(5):                                  # repeat: races are not deterministic
            with self.subTest(attempt=attempt):
                SOS.objects.filter(pk=self.sos.pk).update(team=None, status=SOS.Status.NEW)
                RescueTeam.objects.update(status=RescueTeam.Status.AVAILABLE)
                SOSHistory.objects.all().delete()
                results = race([lambda t=t, u=u: services.claim(self.sos.pk, t, u)
                                for t, u in zip(self.teams, self.users)])
                self.assertEqual(sorted(results), ["conflict", "ok"], results)
                sos = SOS.objects.get(pk=self.sos.pk)
                winner = self.teams[results.index("ok")]
                self.assertEqual(sos.team, winner)
                self.assertEqual(SOSHistory.objects.filter(sos=sos, to_status=SOS.Status.MOVING).count(), 1)
                self.assertEqual(RescueTeam.objects.get(pk=winner.pk).status, RescueTeam.Status.BUSY)

    def test_two_admins_receive_at_the_same_time(self):
        for attempt in range(5):
            with self.subTest(attempt=attempt):
                SOS.objects.filter(pk=self.sos.pk).update(status=SOS.Status.NEW, handled_by=None)
                SOSHistory.objects.all().delete()
                results = race([lambda a=a: services.receive(self.sos.pk, a) for a in self.admins])
                self.assertEqual(sorted(results), ["conflict", "ok"], results)
                sos = SOS.objects.get(pk=self.sos.pk)
                self.assertEqual(sos.handled_by, self.admins[results.index("ok")])
                self.assertEqual(SOSHistory.objects.filter(sos=sos, to_status=SOS.Status.RECEIVED).count(), 1)
