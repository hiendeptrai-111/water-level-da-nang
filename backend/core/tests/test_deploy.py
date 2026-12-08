"""Checks for a real server (DEBUG=False): API docs and Django admin are not public, errors
reveal no details. (seed_demo_data refusing to run is in test_seed_demo_data.)"""
import importlib

from django.test import override_settings
from django.urls import clear_url_caches

from accounts.models import User
from accounts.tests.helpers import BaseAPITestCase


def reload_urls():
    import config.urls
    clear_url_caches()
    importlib.reload(config.urls)


class ProductionTests(BaseAPITestCase):
    def tearDown(self):
        reload_urls()                                  # back to the URLconf of the test settings
        super().tearDown()

    @override_settings(DEBUG=True)
    def test_api_docs_open_while_developing(self):
        self.assertEqual(self.client.get("/api/schema/").status_code, 200)
        self.assertEqual(self.client.get("/api/docs/").status_code, 200)

    @override_settings(DEBUG=False)
    def test_api_docs_admin_only(self):
        for url in ("/api/schema/", "/api/docs/"):
            self.assertIn(self.client.get(url).status_code, (401, 403), url)
        self.auth(self.make_user())
        self.assertEqual(self.client.get("/api/schema/").status_code, 403)
        self.auth(self.make_user("admin@example.com", "0922222222", role=User.Role.ADMIN))
        self.assertEqual(self.client.get("/api/schema/").status_code, 200)

    @override_settings(DEBUG=False, DJANGO_ADMIN_ENABLED=False)
    def test_django_admin_not_mounted(self):
        reload_urls()
        self.assertEqual(self.client.get("/django-admin/").status_code, 404)

    @override_settings(DEBUG=False, DJANGO_ADMIN_ENABLED=True, DJANGO_ADMIN_PATH="quan-tri-an/")
    def test_django_admin_on_custom_path_when_enabled(self):
        reload_urls()
        self.assertEqual(self.client.get("/django-admin/").status_code, 404)
        self.assertEqual(self.client.get("/quan-tri-an/").status_code, 302)          # to its login page

    @override_settings(DEBUG=False)
    def test_errors_reveal_no_details(self):
        res = self.client.get("/khong-ton-tai/")
        self.assertEqual(res.status_code, 404)
        self.assertNotIn(b"urlpatterns", res.content)
        self.assertNotIn(b"Traceback", res.content)
        self.client.raise_request_exception = False
        from unittest import mock
        with mock.patch("core.views.SiteState.get", side_effect=RuntimeError("bí mật nội bộ")):
            res = self.client.get("/api/site/")
        self.assertEqual(res.status_code, 500)
        self.assertNotIn("bí mật nội bộ".encode(), res.content)
        self.assertNotIn(b"Traceback", res.content)
