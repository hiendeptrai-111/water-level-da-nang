# Chuẩn bị triển khai

Tài liệu này mô tả các bước đưa hệ thống lên một máy chủ thật. Dự án **chưa được triển khai**: các file trong `deploy/` chỉ là mẫu, không có gì được cài tự động.

Mô hình đề xuất:

- **Frontend:** bản build tĩnh (`frontend/dist/`) đặt trên Netlify, Vercel, Cloudflare Pages hoặc nginx.
- **Backend:** Django chạy bằng gunicorn, đứng sau nginx hoặc Caddy (HTTPS), trên một VPS Linux.
- **Cơ sở dữ liệu:** PostgreSQL trên Supabase (hoặc PostgreSQL tự quản).
- **Việc định kỳ:** `run_scheduler` chạy liên tục bằng systemd.

## 1. Biến môi trường (`backend/.env` trên máy chủ, không commit)

| Biến | Giá trị khi chạy thật | Ghi chú |
|---|---|---|
| `DJANGO_DEBUG` | `false` | bắt buộc |
| `DJANGO_SECRET_KEY` | chuỗi ngẫu nhiên mới | `python -c "import secrets; print(secrets.token_urlsafe(50))"`, khác máy phát triển |
| `DJANGO_ALLOWED_HOSTS` | `api.ten-mien.vn` | tên miền của API |
| `CORS_ALLOWED_ORIGINS` | `https://ten-mien.vn` | địa chỉ frontend |
| `CSRF_TRUSTED_ORIGINS` | `https://ten-mien.vn,https://api.ten-mien.vn` | mặc định bằng `CORS_ALLOWED_ORIGINS` |
| `FRONTEND_URL` | `https://ten-mien.vn` | đường dẫn trong email (xác thực, đặt lại mật khẩu) |
| `DATABASE_URL` | xem mục 2 | ưu tiên hơn các biến `DB_*` |
| `DB_SSL_REQUIRE` | `true` | ép `sslmode=require` |
| `EMAIL_*` | SMTP thật | xem README, mục "Email thật" |
| `DJANGO_ADMIN_ENABLED` | `false` (mặc định khi DEBUG=false) | xem mục 5 |
| `SECURE_SSL_REDIRECT` | `true` (mặc định) | đặt `false` nếu proxy đã tự chuyển sang HTTPS |
| `SECURE_HSTS_SECONDS` | `3600`, tăng dần khi đã chắc chắn | |

Khi `DJANGO_DEBUG=false`, `settings.py` tự bật thêm:

- cookie `Secure`;
- `SECURE_PROXY_SSL_HEADER` (đứng sau proxy HTTPS);
- `X-Frame-Options: DENY` và `nosniff`;
- whitenoise phục vụ file tĩnh (trang quản trị Django, trang tài liệu API) với tên file có mã băm.

Lỗi chỉ ghi ra log (stdout của gunicorn, xem bằng `journalctl`); người xem không bao giờ thấy chi tiết lỗi.

## 2. Cơ sở dữ liệu Supabase

1. Tạo project trên Supabase, chọn vùng Singapore cho gần Việt Nam.
2. Vào **Project Settings → Database → Connection string → URI**, lấy chuỗi kết nối. Dùng *Session pooler* (cổng 5432) hoặc *Direct connection*. Không dùng *Transaction pooler* (cổng 6543): chế độ này không giữ được advisory lock theo phiên mà `run_scheduler` cần.
3. Đặt vào `.env`:
   ```
   DATABASE_URL=postgresql://postgres.<project-ref>:<mat-khau>@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres
   DB_SSL_REQUIRE=true
   ```
4. Tạo bảng và nạp dữ liệu nền (theo thứ tự trong README, mục 4):
   ```bash
   cd backend
   .venv/bin/python manage.py migrate
   .venv/bin/python manage.py load_wards && .venv/bin/python manage.py load_ward_centroids
   .venv/bin/python manage.py load_reservoirs && .venv/bin/python manage.py load_history
   ```
   Lệnh `seed_demo_data` **từ chối chạy** khi `DJANGO_DEBUG=false`, nên máy chủ thật không bao giờ có tài khoản demo với mật khẩu công khai.

## 3. Tài khoản admin thật

```bash
.venv/bin/python manage.py createsuperuser      # email + mật khẩu mạnh, nhập tay, không ghi vào đâu
```

Sau đó đăng nhập trang web và kiểm tra vai trò là **admin**. Tạo tài khoản cho các đội cứu hộ và admin khác ở `/admin/users`. Không dùng lại mật khẩu từ máy phát triển.

## 4. Backend: gunicorn và file tĩnh

```bash
cd backend
python3.12 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python manage.py collectstatic --noinput
.venv/bin/python manage.py check --deploy          # Django tự kiểm tra cấu hình bảo mật
```

- File mẫu: `deploy/systemd/water-level-web.service`. Lệnh chạy là `gunicorn config.wsgi:application --bind 127.0.0.1:8000 --workers 3 --timeout 120`.
- nginx hoặc Caddy nhận HTTPS và chuyển `/api/` và `/static/` vào cổng 8000.
- Tăng `client_max_body_size` lên khoảng 12 MB vì có ảnh SOS và ảnh điểm ngập.

## 5. Trang quản trị Django và tài liệu API

- **`/django-admin/`:** khi `DEBUG=false` thì **không được mount** (trả 404) trừ khi đặt `DJANGO_ADMIN_ENABLED=true`. Nếu bật, nên đổi đường dẫn bằng `DJANGO_ADMIN_PATH=duong-dan-kho-doan/` và giới hạn IP ở nginx.
- **`/api/docs/`** (Swagger UI) và **`/api/schema/`** (OpenAPI): khi `DEBUG=false`, chỉ tài khoản admin mở được. Có hai cách xác thực:
  - token JWT: `curl -H "Authorization: Bearer <access>" https://api.ten-mien.vn/api/schema/`;
  - phiên đăng nhập của trang quản trị Django, nếu trang đó đang bật.

  Người chưa đăng nhập nhận 401, người dân hoặc đội cứu hộ nhận 403.

## 6. Việc định kỳ (`run_scheduler`)

Chạy **một** tiến trình `run_scheduler` liên tục. Mẫu: `deploy/systemd/water-level-scheduler.service`.

```bash
sudo cp deploy/systemd/water-level-scheduler.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now water-level-scheduler
journalctl -u water-level-scheduler -f
```

Tiến trình này lo các việc sau:

| Việc | Chu kỳ |
|---|---|
| `update_forecasts` (chạy ở luồng riêng) | mỗi giờ |
| `check_sos_claims`, `expire_floods`, `email_queue` | mỗi phút |
| `autoclose_sos`, `anonymize_sos` | mỗi ngày |

- Vô tình chạy hai tiến trình cũng không sao: advisory lock của PostgreSQL chặn hai lượt của cùng một việc.
- Nếu không dùng được systemd thì dùng cron với `--once` (mẫu: `deploy/cron.example`).
- Trang `/admin` hiện lần chạy gần nhất của từng việc và cảnh báo **Quá hạn** khi một việc không chạy quá 2 chu kỳ.

## 7. Frontend và bản đồ Stadia

1. **Tài khoản Stadia Maps:**
   - Đăng ký tại <https://client.stadiamaps.com/>, tạo *property* cho tên miền thật.
   - Trên localhost không cần khoá. Khi chạy trên tên miền thật thì phải khai báo tên miền đó (xác thực theo domain), hoặc dùng API key đặt trong `VITE_MAP_TILE_URL_LIGHT/DARK` (`...png?api_key=...`).
   - Gói miễn phí giới hạn số lượt tải ô bản đồ mỗi tháng, xem điều khoản của Stadia trước khi công bố.
2. **`frontend/.env.production`:**
   - `VITE_API_BASE=https://api.ten-mien.vn/api`;
   - `VITE_DJANGO_ADMIN_URL`, nếu bật trang quản trị Django.
3. **Build:** `cd frontend && npm ci && npm run build`, rồi tải thư mục `dist/` lên. Cấu hình máy chủ tĩnh trả `index.html` cho mọi đường dẫn (SPA fallback).

## 8. Dựng lại dữ liệu bản đồ đường và Geofabrik

File OSM (`kho_du_lieu/osm/*.pbf`, khoảng 330 MB) và đồ thị đường (`kho_du_lieu/roads/*.graphml`, khoảng 36 MB) **không nằm trong git**, nên trên máy chủ mới phải dựng lại:

```bash
sudo apt install osmium-tool
curl -L -o kho_du_lieu/osm/vietnam-latest.osm.pbf https://download.geofabrik.de/asia/vietnam-latest.osm.pbf
cd backend && .venv/bin/python manage.py fetch_road_network          # khoảng 1–2 phút
```

- Nên dựng lại vài tháng một lần (đường mới) bằng `fetch_road_network --refresh`, rồi khởi động lại gunicorn để nạp đồ thị mới.
- Nếu thiếu đồ thị, SOS vẫn nhận bình thường. Khi đó hệ thống chỉ không gợi ý được thời gian tiếp cận và báo "Chưa có mạng đường".

## 9. Kiểm tra trước khi công bố

- [ ] `manage.py check --deploy` chỉ còn các cảnh báo `drf_spectacular.W001` (kiểu dữ liệu trong tài liệu API, vô hại) và `security.W005/W021` (HSTS subdomain/preload: tự quyết theo tên miền).
- [ ] `https://api.ten-mien.vn/django-admin/` trả 404 (hoặc chỉ mở qua đường dẫn riêng hoặc IP cho phép).
- [ ] `https://api.ten-mien.vn/api/docs/` trả 401 khi chưa đăng nhập.
- [ ] Một đường dẫn không tồn tại trả 404 ngắn gọn, không có danh sách URL hay traceback.
- [ ] `seed_demo_data` báo "TỪ CHỐI".
- [ ] Gửi thử một email (đăng ký tài khoản thử) và kiểm tra thư đến hộp thư thật.
- [ ] `/admin` hiện đủ các việc định kỳ, không có việc nào "Quá hạn" sau 5 phút.
- [ ] Chế độ trình diễn đang **tắt**.

Các mục về `DEBUG=false` (404 cho django-admin, 401/403 cho tài liệu API, lỗi không lộ chi tiết, `seed_demo_data` từ chối) đã có test tự động trong `core/tests/test_deploy.py` và `core/tests/test_seed_demo_data.py`.
