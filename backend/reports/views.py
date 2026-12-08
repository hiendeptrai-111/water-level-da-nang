import csv
import io
from datetime import date

from django.http import HttpResponse
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsAdminRole

from . import services, summary


def params(request):
    p = request.query_params

    def day(key):
        if not p.get(key):
            return None
        try:
            return date.fromisoformat(p[key])
        except ValueError as e:
            raise serializers.ValidationError({key: "Ngày dạng YYYY-MM-DD."}) from e
    date_from, date_to = day("from"), day("to")
    if date_from and date_to and date_to < date_from:
        raise serializers.ValidationError({"to": "Ngày cuối phải sau ngày đầu."})
    return date_from, date_to, p.get("include_demo") in ("1", "true")


class SummaryView(APIView):
    """GET /api/admin/summary/: counters, system health and recent activity for /admin."""
    permission_classes = [IsAdminRole]

    def get(self, request):
        from core.models import SiteState
        from reservoirs.views import local
        return Response(local(summary.compute(SiteState.get().demo_mode)))


class StatsView(APIView):
    """GET /api/admin/stats/?from=&to=&include_demo=0 (CN22)."""
    permission_classes = [IsAdminRole]

    def get(self, request):
        return Response(services.compute(*params(request)))


class StatsExportView(APIView):
    """GET /api/admin/stats/export/?file=csv|xlsx (not "format": DRF reserves it): summary tables + one row per SOS (no personal data)."""
    permission_classes = [IsAdminRole]

    def get(self, request):
        date_from, date_to, include_demo = params(request)
        data = services.compute(date_from, date_to, include_demo)
        header, rows = services.sos_rows(date_from, date_to, include_demo)
        o, t1, t2 = data["outcomes"], data["time_to_received_min"], data["time_to_arrived_min"]
        sheets = {
            "Tổng quan": [["Chỉ số", "Giá trị"],
                          ["Từ ngày", str(data["from"])], ["Đến ngày", str(data["to"])],
                          ["Gồm dữ liệu demo/mô phỏng", "có" if include_demo else "không"],
                          ["Tổng số SOS", o["total"]], ["Đã cứu", o["rescued"]], ["Tỷ lệ đã cứu (%)", o["rescued_pct"]],
                          ["Huỷ", o["cancelled"]], ["Tỷ lệ huỷ (%)", o["cancelled_pct"]],
                          ["Trùng lặp (gộp)", o["duplicate"]], ["Tỷ lệ trùng lặp (%)", o["duplicate_pct"]],
                          ["Không liên lạc được", o["unreachable"]], ["Đang mở", o["open"]],
                          ["Phút đến lúc tiếp nhận – trung bình", t1["mean"]], ["– trung vị", t1["median"]],
                          ["Phút đến lúc đội tới nơi – trung bình", t2["mean"]], ["– trung vị", t2["median"]]],
            "SOS theo ngày": [["Ngày", "Số SOS"]] + [[str(d["date"]), d["count"]] for d in data["sos_by_day"]],
            "SOS theo phường-xã": [["Phường/xã", "Số SOS"]] + [[w["ward"], w["count"]] for w in data["sos_by_ward"]],
            "Cảnh báo theo mức": [["Mức", "Số cảnh báo"]] + [[a["label"], a["count"]] for a in data["alerts_by_level"]],
            "Cảnh báo theo hồ": [["Hồ", "Mức", "Số cảnh báo"]] + [[a["reservoir"], a["label"], a["count"]]
                                                                  for a in data["alerts_by_reservoir"]],
            "Danh sách SOS": [header] + rows,
        }
        name = f"thong_ke_{data['from']}_{data['to']}"
        if request.query_params.get("file") == "xlsx":
            from openpyxl import Workbook
            from openpyxl.styles import Font
            wb = Workbook()
            wb.remove(wb.active)
            for title, table in sheets.items():
                ws = wb.create_sheet(title[:31])
                for r in table:
                    ws.append(r)
                for cell in ws[1]:
                    cell.font = Font(bold=True)
                for col in ws.columns:
                    ws.column_dimensions[col[0].column_letter].width = min(45, max(10, *(len(str(c.value or "")) + 2 for c in col)))
            buf = io.BytesIO()
            wb.save(buf)
            resp = HttpResponse(buf.getvalue(), content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
            resp["Content-Disposition"] = f'attachment; filename="{name}.xlsx"'
            return resp
        resp = HttpResponse(content_type="text/csv; charset=utf-8")
        resp["Content-Disposition"] = f'attachment; filename="{name}.csv"'
        resp.write("﻿")
        w = csv.writer(resp)
        for title, table in sheets.items():
            w.writerow([f"== {title} =="])
            w.writerows(table)
            w.writerow([])
        return resp
