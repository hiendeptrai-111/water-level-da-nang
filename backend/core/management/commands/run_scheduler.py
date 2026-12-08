"""Run the periodic jobs of the system (core/scheduler.py).

  python manage.py run_scheduler            keep running (systemd / launchd KeepAlive)
  python manage.py run_scheduler --once     run the jobs that are due, then exit (cron / launchd every minute)
  python manage.py run_scheduler --job update_forecasts   run one job now
  python manage.py run_scheduler --list     show the jobs and their last run
"""
import signal
import time

from django.core.management.base import BaseCommand, CommandError
from django.db import close_old_connections
from django.utils import timezone

from core import scheduler


class Command(BaseCommand):
    help = "Chạy các việc định kỳ: dự báo mỗi giờ, SOS chờ nhận và email mỗi phút, tự đóng và ẩn danh SOS mỗi ngày"

    def add_arguments(self, parser):
        parser.add_argument("--once", action="store_true", help="chạy các việc đến hạn rồi thoát")
        parser.add_argument("--job", choices=list(scheduler.BY_NAME), help="chạy ngay một việc")
        parser.add_argument("--list", action="store_true", help="liệt kê các việc và lần chạy gần nhất")

    def handle(self, *args, **opts):
        if opts["list"]:
            for row in scheduler.status():
                last = timezone.localtime(row["last_started_at"]).strftime("%d/%m %H:%M") if row["last_started_at"] else "chưa chạy"
                flag = "QUÁ HẠN" if row["overdue"] else "ok"
                self.stdout.write(f"  {row['name']:<17} mỗi {row['every_minutes']:>4} phút · {last:<12} · {flag}")
            return
        if opts["job"]:
            try:
                rec = scheduler.run_job(opts["job"])
            except scheduler.JobBusy as e:
                raise CommandError(str(e)) from e
            self.stdout.write(("Xong" if rec.success else f"Lỗi: {rec.error}") + f" ({opts['job']})")
            return
        if opts["once"]:
            scheduler.run_due(out=self.stdout.write)
            return
        self.stdout.write(f"Bắt đầu chạy lịch lúc {timezone.localtime():%H:%M %d/%m/%Y}. Ctrl+C để dừng.")
        stop = {"now": False}
        signal.signal(signal.SIGTERM, lambda *_: stop.update(now=True))
        try:
            while not stop["now"]:
                close_old_connections()
                scheduler.run_due(out=self.stdout.write, threaded=True)
                time.sleep(max(1.0, 60 - time.time() % 60))     # wake up at the start of each minute
        except KeyboardInterrupt:
            pass
        self.stdout.write("Đã dừng lịch chạy.")
