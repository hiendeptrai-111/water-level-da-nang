"""Ready-made emergency texts (CN11). Admins edit them afterwards; {ho} and {gio} are filled in
by the page (reservoirs chosen, valid-until time)."""
from django.db import migrations

TEMPLATES = [
    ("Xả lũ lớn – chuẩn bị sơ tán", 1,
     "KHẨN CẤP: Hồ {ho} đang xả lũ lớn, mực nước sông ở vùng hạ du có thể lên nhanh trong vài giờ tới "
     "(hiệu lực đến {gio}).\n"
     "- Kê cao hoặc di chuyển đồ đạc, tài sản lên cao.\n"
     "- Chuẩn bị sẵn sàng sơ tán; ưu tiên người già, trẻ nhỏ, người bệnh.\n"
     "- Không đi qua sông suối, ngầm tràn, đường ngập.\n"
     "- Cần cứu hộ: gọi 112 (tìm kiếm cứu nạn), 114 (cứu hoả, cứu nạn cứu hộ), 115 (cấp cứu) "
     "hoặc gửi SOS trên website."),
    ("Sơ tán ngay", 2,
     "KHẨN CẤP – SƠ TÁN NGAY: Nước từ hồ {ho} đang dâng cao ở khu vực của bạn (hiệu lực đến {gio}).\n"
     "- Rời khỏi nhà ngay theo hướng dẫn của chính quyền địa phương, đến nơi cao, an toàn.\n"
     "- Mang theo giấy tờ, thuốc men, điện thoại đã sạc.\n"
     "- Không quay lại khi nước chưa rút.\n"
     "- Cần cứu hộ: gọi 112, 114, 115 hoặc gửi SOS trên website."),
    ("Ngập sâu – ở trên cao", 3,
     "KHẨN CẤP: Khu vực hạ du hồ {ho} đang ngập sâu (hiệu lực đến {gio}).\n"
     "- Nếu chưa kịp sơ tán: lên tầng cao hoặc mái nhà, mang theo áo phao, đèn pin.\n"
     "- Ngắt cầu dao điện khi nước vào nhà.\n"
     "- Gọi 112 hoặc gửi SOS trên website, giữ điện thoại bên mình."),
]


def seed(apps, schema_editor):
    AlertTemplate = apps.get_model("alerts", "AlertTemplate")
    for name, order, content in TEMPLATES:
        AlertTemplate.objects.get_or_create(name=name, defaults={"content": content, "display_order": order})


class Migration(migrations.Migration):
    dependencies = [("alerts", "0005_alerttemplate_notification_attempts_and_more")]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
