from django.urls import path
from rest_framework.routers import SimpleRouter

from . import views

router = SimpleRouter()
router.register("notifications", views.NotificationViewSet, basename="notification")
router.register("admin/alerts", views.AdminAlertViewSet, basename="admin-alert")
router.register("admin/alert-templates", views.AlertTemplateViewSet, basename="admin-alert-template")

urlpatterns = [
    path("alerts/", views.PublicAlertListView.as_view(), name="alert-list"),
    path("alerts/banner/", views.EmergencyBannerView.as_view(), name="alert-banner"),
    path("admin/emergency/", views.EmergencyListView.as_view(), name="admin-emergency"),
    path("admin/emergency/suggest/", views.EmergencySuggestView.as_view(), name="admin-emergency-suggest"),
    path("admin/emergency/preview/", views.EmergencyPreviewView.as_view(), name="admin-emergency-preview"),
    path("admin/emergency/<int:pk>/", views.EmergencyDetailView.as_view(), name="admin-emergency-detail"),
    path("admin/emergency/<int:pk>/end/", views.EmergencyEndView.as_view(), name="admin-emergency-end"),
] + router.urls
