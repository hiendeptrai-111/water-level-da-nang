from django.conf import settings
from django.contrib import admin
from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView
from rest_framework.authentication import SessionAuthentication

from accounts.authentication import JWTAuthentication
from accounts.permissions import ApiDocsPermission

docs_access = {"permission_classes": [ApiDocsPermission],
               "authentication_classes": [JWTAuthentication, SessionAuthentication]}

admin.site.site_header = "Quản trị hệ thống cảnh báo lũ Đà Nẵng"
admin.site.site_title = "Quản trị"

urlpatterns = [
    path("api/", include("accounts.urls")),
    path("api/", include("catalog.urls")),
    path("api/", include("core.urls")),
    path("api/", include("reservoirs.urls")),
    path("api/", include("alerts.urls")),
    path("api/", include("weather.urls")),
    path("api/", include("rescue.urls")),
    path("api/", include("reports.urls")),
    path("api/schema/", SpectacularAPIView.as_view(**docs_access), name="schema"),
    path("api/docs/", SpectacularSwaggerView.as_view(url_name="schema", **docs_access),
         name="api-docs"),
]
if settings.DJANGO_ADMIN_ENABLED:
    urlpatterns.insert(0, path(settings.DJANGO_ADMIN_PATH, admin.site.urls))
