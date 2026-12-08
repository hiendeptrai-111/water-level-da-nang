from rest_framework.routers import SimpleRouter

from . import views

router = SimpleRouter()
router.register("admin/config", views.SystemConfigViewSet, basename="admin-config")
router.register("admin/audit-logs", views.AuditLogViewSet, basename="admin-audit-log")

from django.urls import path

urlpatterns = [
    path("site/", views.SiteView.as_view(), name="site"),
    path("admin/demo-mode/", views.DemoModeView.as_view(), name="admin-demo-mode"),
    path("admin/jobs/", views.JobsView.as_view(), name="admin-jobs"),
    path("admin/jobs/update_forecasts/run/", views.RunUpdateView.as_view(), name="admin-run-update"),
] + router.urls
