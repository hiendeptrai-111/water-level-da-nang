"""Write docs/database.md from the Django models: every table of the project apps with its
columns (name, PostgreSQL type, constraints, relation) and the model docstring.

Run again after changing a model:  python manage.py export_db_schema
"""
from pathlib import Path

from django.apps import apps
from django.conf import settings
from django.core.management.base import BaseCommand
from django.db import connection, models

PROJECT_APPS = ["accounts", "catalog", "core", "reservoirs", "alerts", "weather", "rescue", "reports"]
OUT = Path(settings.BASE_DIR).parent / "docs" / "database.md"


def cell(text):
    return str(text).replace("|", "\\|").replace("\n", " ")


def constraints(field):
    out = []
    if field.primary_key:
        out.append("PK")
    if field.unique and not field.primary_key:
        out.append("UNIQUE")
    out.append("NULL" if field.null else "NOT NULL")
    if field.has_default():
        default = field.default
        out.append(f"mặc định `{default.__name__ + '()' if callable(default) else repr(default)}`")
    if getattr(field, "auto_now_add", False):
        out.append("tự điền lúc tạo")
    if getattr(field, "auto_now", False):
        out.append("tự cập nhật")
    if field.choices:
        out.append("giá trị: " + ", ".join(f"`{k}`" for k, _ in field.flatchoices))
    if field.db_index and not (field.primary_key or field.unique or field.is_relation):
        out.append("INDEX")
    return "; ".join(out)


def relation(field):
    if not field.is_relation or not field.concrete:
        return ""
    target = field.related_model._meta.db_table
    on_delete = getattr(field.remote_field, "on_delete", None)
    rule = f", ON DELETE {on_delete.__name__}" if on_delete else ""
    return f"FK → `{target}`{rule}"


class Command(BaseCommand):
    help = "Sinh docs/database.md (các bảng và cột) từ các model."

    def handle(self, *args, **opts):
        lines = ["# Cơ sở dữ liệu", "",
                 "Tài liệu này được sinh tự động bằng `python manage.py export_db_schema` từ các model "
                 "Django; đừng sửa tay, hãy sửa model rồi chạy lại lệnh. CSDL: PostgreSQL. Các bảng "
                 "sẵn có của Django/thư viện (phiên đăng nhập, quyền, token JWT bị thu hồi…) không liệt kê.",
                 "", "Quy ước: PK khoá chính, FK khoá ngoại, NOT NULL bắt buộc có giá trị.", ""]
        toc, body = [], []
        for label in PROJECT_APPS:
            app = apps.get_app_config(label)
            app_models = [m for m in app.get_models() if m._meta.managed]
            if not app_models:
                continue
            body += [f"## Ứng dụng `{label}`", ""]
            for model in app_models:
                meta = model._meta
                table = meta.db_table
                toc.append(f"- [`{table}`](#{table}) — {meta.verbose_name}")
                body += [f"### `{table}`", "", f"Model `{label}.{model.__name__}` — {meta.verbose_name}.", ""]
                doc = (model.__doc__ or "").strip()
                if doc and not doc.startswith(f"{model.__name__}("):
                    body += [" ".join(doc.split()), ""]
                body += ["| Cột | Kiểu | Ràng buộc | Quan hệ | Mô tả |", "|---|---|---|---|---|"]
                for f in meta.local_fields:
                    db_type = f.db_type(connection) or ""
                    body.append(f"| `{f.column}` | {cell(db_type)} | {cell(constraints(f))} | {cell(relation(f))} "
                                f"| {cell(f.verbose_name if f.verbose_name != f.name.replace('_', ' ') else '')} |")
                for f in meta.local_many_to_many:
                    through = f.remote_field.through._meta.db_table
                    body.append(f"| _{f.name}_ | nhiều-nhiều | qua bảng `{through}` | ↔ `{f.related_model._meta.db_table}` | |")
                extra = []
                for uc in meta.constraints:
                    if isinstance(uc, models.UniqueConstraint):
                        cond = f" khi `{uc.condition}`" if uc.condition else ""
                        extra.append(f"- UNIQUE ({', '.join(uc.fields)}){cond} — `{uc.name}`")
                    elif isinstance(uc, models.CheckConstraint):
                        extra.append(f"- CHECK `{uc.condition}` — `{uc.name}`")
                for fields in meta.unique_together:
                    extra.append(f"- UNIQUE ({', '.join(fields)})")
                for idx in meta.indexes:
                    extra.append(f"- INDEX ({', '.join(idx.fields)})" + (f" — `{idx.name}`" if idx.name else ""))
                if extra:
                    body += ["", "Ràng buộc và chỉ mục thêm:", ""] + extra
                body.append("")
        lines += ["## Danh sách bảng", ""] + toc + [""] + body
        OUT.write_text("\n".join(lines).rstrip() + "\n", encoding="utf-8")
        self.stdout.write(self.style.SUCCESS(f"Đã ghi {OUT} ({len(toc)} bảng)"))
