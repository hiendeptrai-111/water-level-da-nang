"""OpenAPI schema (drf-spectacular). Many views are plain APIViews that build their JSON by
hand; for those the docs show a free-form JSON object instead of skipping the view."""
from drf_spectacular.openapi import AutoSchema as BaseAutoSchema
from drf_spectacular.types import OpenApiTypes


class AutoSchema(BaseAutoSchema):
    def _get_serializer(self):
        view = self.view
        if not hasattr(view, "get_serializer") and not getattr(view, "serializer_class", None):
            return OpenApiTypes.OBJECT
        return super()._get_serializer()


try:
    from drf_spectacular.contrib.rest_framework_simplejwt import SimpleJWTScheme

    class ProjectJWTScheme(SimpleJWTScheme):
        """Our JWTAuthentication (simplejwt + locked-account check) is the same Bearer scheme."""
        target_class = "accounts.authentication.JWTAuthentication"
        name = "jwtAuth"
except ImportError:      # pragma: no cover
    pass
