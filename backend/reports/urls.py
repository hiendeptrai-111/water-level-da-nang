from django.urls import path

from . import views

urlpatterns = [
    path("admin/summary/", views.SummaryView.as_view(), name="admin-summary"),
    path("admin/stats/", views.StatsView.as_view(), name="admin-stats"),
    path("admin/stats/export/", views.StatsExportView.as_view(), name="admin-stats-export"),
]
