"""Role-based permissions, enforced in the API (not only by hiding buttons in the UI)."""
from rest_framework.permissions import BasePermission

from .models import User


class HasRole(BasePermission):
    roles = ()
    message = "Bạn không có quyền thực hiện thao tác này."

    def has_permission(self, request, view):
        user = request.user
        return bool(user and user.is_authenticated and user.is_active and user.role in self.roles)


class IsAdminRole(HasRole):
    roles = (User.Role.ADMIN,)


class IsRescueTeam(HasRole):
    roles = (User.Role.RESCUE_TEAM,)


class IsCitizen(HasRole):
    roles = (User.Role.CITIZEN,)


class ApiDocsPermission(BasePermission):
    """API docs: open while developing (DEBUG), admins only on a real server (JWT, or the
    session of the Django admin site: the docs views also accept SessionAuthentication)."""
    message = "Tài liệu API chỉ dành cho admin."

    def has_permission(self, request, view):
        from django.conf import settings
        if settings.DEBUG:
            return True
        user = request.user
        return bool(user and user.is_authenticated and user.is_active and user.role == User.Role.ADMIN)
