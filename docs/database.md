# Cơ sở dữ liệu

Tài liệu này được sinh tự động bằng `python manage.py export_db_schema` từ các model Django; đừng sửa tay, hãy sửa model rồi chạy lại lệnh. CSDL: PostgreSQL. Các bảng sẵn có của Django/thư viện (phiên đăng nhập, quyền, token JWT bị thu hồi…) không liệt kê.

Quy ước: PK khoá chính, FK khoá ngoại, NOT NULL bắt buộc có giá trị.

## Danh sách bảng

- [`accounts_user`](#accounts_user) — người dùng
- [`accounts_emailtoken`](#accounts_emailtoken) — email token
- [`accounts_loginattempt`](#accounts_loginattempt) — login attempt
- [`catalog_ward`](#catalog_ward) — phường/xã
- [`catalog_rescueteam`](#catalog_rescueteam) — đội cứu hộ
- [`core_systemconfig`](#core_systemconfig) — tham số cấu hình
- [`core_auditlog`](#core_auditlog) — nhật ký
- [`core_sitestate`](#core_sitestate) — trạng thái hệ thống
- [`reservoirs_reservoir`](#reservoirs_reservoir) — hồ chứa
- [`reservoirs_reservoirward`](#reservoirs_reservoirward) — liên kết hồ – phường/xã
- [`reservoirs_operationrecord`](#reservoirs_operationrecord) — số liệu vận hành
- [`reservoirs_riverflow`](#reservoirs_riverflow) — lưu lượng về hạ du
- [`reservoirs_rainfall`](#reservoirs_rainfall) — lượng mưa
- [`reservoirs_forecast`](#reservoirs_forecast) — kết quả dự báo
- [`reservoirs_regulatorythreshold`](#reservoirs_regulatorythreshold) — ngưỡng quy định
- [`reservoirs_operatingdirective`](#reservoirs_operatingdirective) — chỉ đạo điều hành
- [`reservoirs_updaterun`](#reservoirs_updaterun) — lần cập nhật
- [`alerts_alert`](#alerts_alert) — cảnh báo
- [`alerts_alertstate`](#alerts_alertstate) — trạng thái cảnh báo tự động
- [`alerts_notification`](#alerts_notification) — thông báo
- [`alerts_alerttemplate`](#alerts_alerttemplate) — mẫu cảnh báo khẩn cấp
- [`weather_weatherreading`](#weather_weatherreading) — thời tiết theo giờ
- [`rescue_sos`](#rescue_sos) — SOS
- [`rescue_soshistory`](#rescue_soshistory) — lịch sử SOS
- [`rescue_floodpoint`](#rescue_floodpoint) — điểm ngập

## Ứng dụng `accounts`

### `accounts_user`

Model `accounts.User` — người dùng.

| Cột | Kiểu | Ràng buộc | Quan hệ | Mô tả |
|---|---|---|---|---|
| `id` | bigint | PK; NOT NULL |  | ID |
| `password` | varchar(128) | NOT NULL |  | Mật khẩu |
| `last_login` | timestamp with time zone | NULL |  | Lần cuối đăng nhập |
| `is_superuser` | boolean | NOT NULL; mặc định `False` |  | trạng thái superuser |
| `full_name` | varchar(100) | NOT NULL |  | họ và tên |
| `phone_number` | varchar(10) | UNIQUE; NOT NULL |  | số điện thoại |
| `email` | varchar(254) | UNIQUE; NOT NULL |  |  |
| `email_verified` | boolean | NOT NULL; mặc định `False` |  | đã xác thực email |
| `role` | varchar(20) | NOT NULL; mặc định `User.Role.CITIZEN`; giá trị: `citizen`, `rescue_team`, `admin`; INDEX |  | vai trò |
| `ward_id` | bigint | NULL | FK → `catalog_ward`, ON DELETE PROTECT | phường/xã nơi ở |
| `address_detail` | varchar(255) | NOT NULL |  | số nhà, thôn/tổ |
| `home_latitude` | numeric(9, 6) | NULL |  | vĩ độ nhà |
| `home_longitude` | numeric(9, 6) | NULL |  | kinh độ nhà |
| `relative_phone` | varchar(10) | NOT NULL |  | số điện thoại người thân |
| `rescue_team_id` | bigint | NULL | FK → `catalog_rescueteam`, ON DELETE SET_NULL | đội cứu hộ |
| `notify_in_app` | boolean | NOT NULL; mặc định `True` |  | nhận thông báo trên website |
| `notify_email` | boolean | NOT NULL; mặc định `True` |  | nhận thông báo qua email |
| `terms_accepted_at` | timestamp with time zone | NULL |  | đồng ý điều khoản lúc |
| `is_active` | boolean | NOT NULL; mặc định `True` |  | đang hoạt động |
| `is_staff` | boolean | NOT NULL; mặc định `False` |  | vào được trang Django admin |
| `date_joined` | timestamp with time zone | NOT NULL; mặc định `now()` |  | ngày tạo |
| `token_version` | integer | NOT NULL; mặc định `0` |  |  |
| _groups_ | nhiều-nhiều | qua bảng `accounts_user_groups` | ↔ `auth_group` | |
| _user_permissions_ | nhiều-nhiều | qua bảng `accounts_user_user_permissions` | ↔ `auth_permission` | |

Ràng buộc và chỉ mục thêm:

- UNIQUE () — `uniq_user_email_ci`
- CHECK `(OR: ('rescue_team__isnull', True), ('role', 'rescue_team'))` — `rescue_team_only_for_rescue_role`

### `accounts_emailtoken`

Model `accounts.EmailToken` — email token.

Single-use link token (email verification / password reset). Only the hash is stored.

| Cột | Kiểu | Ràng buộc | Quan hệ | Mô tả |
|---|---|---|---|---|
| `id` | bigint | PK; NOT NULL |  | ID |
| `user_id` | bigint | NOT NULL | FK → `accounts_user`, ON DELETE CASCADE |  |
| `purpose` | varchar(20) | NOT NULL; giá trị: `verify_email`, `reset_password` |  |  |
| `token_hash` | varchar(64) | UNIQUE; NOT NULL |  |  |
| `email` | varchar(254) | NOT NULL |  |  |
| `created_at` | timestamp with time zone | NOT NULL; tự điền lúc tạo |  |  |
| `expires_at` | timestamp with time zone | NOT NULL |  |  |
| `used_at` | timestamp with time zone | NULL |  |  |

### `accounts_loginattempt`

Model `accounts.LoginAttempt` — login attempt.

Consecutive failed logins per key. The key is the user id when the identifier matches an account, otherwise the identifier itself, so non-existent accounts are locked the same way and responses never reveal whether an account exists.

| Cột | Kiểu | Ràng buộc | Quan hệ | Mô tả |
|---|---|---|---|---|
| `id` | bigint | PK; NOT NULL |  | ID |
| `key` | varchar(255) | UNIQUE; NOT NULL |  |  |
| `failures` | integer | NOT NULL; mặc định `0` |  |  |
| `locked_until` | timestamp with time zone | NULL |  |  |
| `updated_at` | timestamp with time zone | NOT NULL; tự cập nhật |  |  |

## Ứng dụng `catalog`

### `catalog_ward`

Model `catalog.Ward` — phường/xã.

Commune-level administrative unit of Da Nang (Resolution 1659/NQ-UBTVQH15).

| Cột | Kiểu | Ràng buộc | Quan hệ | Mô tả |
|---|---|---|---|---|
| `id` | bigint | PK; NOT NULL |  | ID |
| `name` | varchar(100) | NOT NULL |  | tên |
| `kind` | varchar(20) | NOT NULL; giá trị: `ward`, `commune`, `special_zone` |  | loại |
| `latitude` | numeric(9, 6) | NULL |  | vĩ độ |
| `longitude` | numeric(9, 6) | NULL |  | kinh độ |
| `priority` | smallint | NOT NULL; mặc định `100` |  | thứ tự ưu tiên |
| `coord_confidence` | varchar(12) | NOT NULL; mặc định `Ward.Confidence.MISSING`; giá trị: `boundary`, `needs_check`, `missing`, `manual` |  | độ tin cậy tọa độ |
| `coord_source` | varchar(255) | NOT NULL |  | nguồn tọa độ |
| `coord_note` | varchar(255) | NOT NULL |  | ghi chú tọa độ |
| `osm_id` | varchar(20) | NOT NULL |  | mã OSM |

Ràng buộc và chỉ mục thêm:

- UNIQUE (kind, name) — `uniq_ward_kind_name`

### `catalog_rescueteam`

Model `catalog.RescueTeam` — đội cứu hộ.

Rescue team (CN26). Its position for routing: the current position sent from the task page when recent (team_location_max_age_minutes), otherwise its base.

| Cột | Kiểu | Ràng buộc | Quan hệ | Mô tả |
|---|---|---|---|---|
| `id` | bigint | PK; NOT NULL |  | ID |
| `name` | varchar(150) | UNIQUE; NOT NULL |  | tên đội |
| `phone_number` | varchar(15) | NOT NULL |  | số điện thoại |
| `vehicles` | varchar(20)[] | NOT NULL; mặc định `list()` |  | phương tiện |
| `member_count` | smallint | NOT NULL; mặc định `0` |  | số thành viên |
| `base_name` | varchar(150) | NOT NULL |  | căn cứ |
| `base_latitude` | numeric(9, 6) | NULL |  | vĩ độ căn cứ |
| `base_longitude` | numeric(9, 6) | NULL |  | kinh độ căn cứ |
| `status` | varchar(10) | NOT NULL; mặc định `RescueTeam.Status.AVAILABLE`; giá trị: `available`, `busy`, `off` |  | trạng thái |
| `current_latitude` | numeric(9, 6) | NULL |  | vĩ độ hiện tại |
| `current_longitude` | numeric(9, 6) | NULL |  | kinh độ hiện tại |
| `location_updated_at` | timestamp with time zone | NULL |  | cập nhật vị trí lúc |
| _service_wards_ | nhiều-nhiều | qua bảng `catalog_rescueteam_service_wards` | ↔ `catalog_ward` | |

## Ứng dụng `core`

### `core_systemconfig`

Model `core.SystemConfig` — tham số cấu hình.

Tunable parameters (one row per key). Edited by admins, never hard-coded.

| Cột | Kiểu | Ràng buộc | Quan hệ | Mô tả |
|---|---|---|---|---|
| `id` | bigint | PK; NOT NULL |  | ID |
| `key` | varchar(64) | UNIQUE; NOT NULL; giá trị: `sos_self_claim_wait_minutes`, `sos_anonymize_days`, `max_failed_logins`, `login_lockout_minutes`, `email_verification_ttl_hours`, `password_reset_ttl_minutes`, `jwt_access_minutes`, `jwt_refresh_days`, `rapid_rise_threshold_m`, `suspicious_jump_threshold_m`, `overview_refresh_minutes`, `stale_data_hours`, `warning_reminder_hours`, `auto_alert_valid_hours`, `forecast_input_hours`, `history_max_days`, `pctt_min_interval_minutes`, `heavy_rain_threshold_mm`, `rain_archive_lag_days`, `dispatch_refresh_seconds`, `flood_point_radius_m`, `flood_slowdown_factor`, `flood_point_ttl_hours`, `boat_speed_kmh`, `sos_rate_limit_per_hour`, `sos_photo_max_kb`, `team_location_max_age_minutes`, `sos_rescued_autoclose_hours`, `email_batch_size`, `email_send_pause_ms`, `email_max_attempts`, `manual_update_cooldown_minutes`, `claim_notify_teams` |  | khoá |
| `value` | numeric(12, 3) | NOT NULL |  | giá trị |
| `unit` | varchar(20) | NOT NULL |  | đơn vị |
| `description` | varchar(255) | NOT NULL |  | mô tả |
| `updated_at` | timestamp with time zone | NOT NULL; tự cập nhật |  | cập nhật lúc |
| `updated_by_id` | bigint | NULL | FK → `accounts_user`, ON DELETE SET_NULL | người cập nhật |

### `core_auditlog`

Model `core.AuditLog` — nhật ký.

Append-only system log (CN28). Also protected by a database trigger (migration 0003): UPDATE and DELETE on this table always fail.

| Cột | Kiểu | Ràng buộc | Quan hệ | Mô tả |
|---|---|---|---|---|
| `id` | bigint | PK; NOT NULL |  | ID |
| `created_at` | timestamp with time zone | NOT NULL; tự điền lúc tạo; INDEX |  | thời điểm |
| `actor_id` | bigint | NULL | FK → `accounts_user`, ON DELETE PROTECT | người thực hiện |
| `actor_label` | varchar(255) | NOT NULL |  | người thực hiện (lúc ghi) |
| `action` | varchar(40) | NOT NULL; giá trị: `login`, `user_created`, `user_updated`, `user_locked`, `user_unlocked`, `role_changed`, `password_reset_by_admin`, `config_changed`, `threshold_changed`, `directive_created`, `directive_deactivated`, `ward_coords_changed`, `reservoir_ward_changed`, `reservoir_coords_changed`, `emergency_issued`, `emergency_updated`, `emergency_ended`, `template_changed`, `demo_mode_changed`, `manual_update`; INDEX |  | thao tác |
| `target_type` | varchar(50) | NOT NULL |  | loại đối tượng |
| `target_id` | varchar(64) | NOT NULL |  | mã đối tượng |
| `target_label` | varchar(255) | NOT NULL |  | đối tượng |
| `details` | jsonb | NOT NULL; mặc định `dict()` |  | chi tiết |
| `ip_address` | inet | NULL |  | địa chỉ IP |

### `core_sitestate`

Model `core.SiteState` — trạng thái hệ thống.

Site-wide switches (one row). demo_mode: the whole website shows the replayed data (October 2025), no email is sent and what is created meanwhile is marked as demo.

| Cột | Kiểu | Ràng buộc | Quan hệ | Mô tả |
|---|---|---|---|---|
| `id` | bigint | PK; NOT NULL |  | ID |
| `demo_mode` | boolean | NOT NULL; mặc định `False` |  | chế độ trình diễn |
| `demo_at` | timestamp with time zone | NULL |  | thời điểm trình diễn mặc định |
| `updated_by_id` | bigint | NULL | FK → `accounts_user`, ON DELETE SET_NULL | người cập nhật |
| `updated_at` | timestamp with time zone | NOT NULL; tự cập nhật |  | cập nhật lúc |

## Ứng dụng `reservoirs`

### `reservoirs_reservoir`

Model `reservoirs.Reservoir` — hồ chứa.

| Cột | Kiểu | Ràng buộc | Quan hệ | Mô tả |
|---|---|---|---|---|
| `id` | bigint | PK; NOT NULL |  | ID |
| `code` | varchar(4) | UNIQUE; NOT NULL |  | mã |
| `model_key` | varchar(20) | UNIQUE; NOT NULL |  | khoá trong module dự báo |
| `name` | varchar(100) | NOT NULL |  | tên hồ |
| `normal_water_level` | double precision | NOT NULL |  | MNDBT (m) |
| `latitude` | numeric(9, 6) | NULL |  | vĩ độ đập |
| `longitude` | numeric(9, 6) | NULL |  | kinh độ đập |
| `display_order` | smallint | NOT NULL; mặc định `0` |  | thứ tự hiển thị |
| `coord_source` | varchar(255) | NOT NULL |  | nguồn tọa độ đập |
| `coord_needs_verification` | boolean | NOT NULL; mặc định `False` |  | tọa độ cần xác minh |

### `reservoirs_reservoirward`

Model `reservoirs.ReservoirWard` — liên kết hồ – phường/xã.

Appendix B: which communes lie in each reservoir's dam area / downstream.

| Cột | Kiểu | Ràng buộc | Quan hệ | Mô tả |
|---|---|---|---|---|
| `id` | bigint | PK; NOT NULL |  | ID |
| `reservoir_id` | bigint | NOT NULL | FK → `reservoirs_reservoir`, ON DELETE CASCADE | hồ |
| `ward_id` | bigint | NOT NULL | FK → `catalog_ward`, ON DELETE CASCADE | phường/xã |
| `zone` | varchar(20) | NOT NULL; giá trị: `dam_area`, `near_downstream`, `delta_downstream` |  | loại vùng |
| `needs_verification` | boolean | NOT NULL; mặc định `False` |  | cần xác minh trên bản đồ |

Ràng buộc và chỉ mục thêm:

- UNIQUE (reservoir, ward) — `uniq_reservoir_ward`

### `reservoirs_operationrecord`

Model `reservoirs.OperationRecord` — số liệu vận hành.

Hourly operating data of one reservoir (PCTT Da Nang portal), as stored in the data store kho_du_lieu/van_hanh/van_hanh.csv (duplicates already resolved by xu_ly_du_lieu.bo_trung_moc_gio). Values are kept as published; cleaning happens in du_bao() and in the suspicious flag below.

| Cột | Kiểu | Ràng buộc | Quan hệ | Mô tả |
|---|---|---|---|---|
| `id` | bigint | PK; NOT NULL |  | ID |
| `reservoir_id` | bigint | NOT NULL | FK → `reservoirs_reservoir`, ON DELETE CASCADE | hồ |
| `time` | timestamp with time zone | NOT NULL; INDEX |  | thời điểm |
| `water_level` | double precision | NULL |  | mực nước (m) |
| `inflow` | double precision | NULL |  | lưu lượng đến (m³/s) |
| `turbine_flow` | double precision | NULL |  | lưu lượng qua máy (m³/s) |
| `spillway_flow` | double precision | NULL |  | lưu lượng qua tràn (m³/s) |
| `suspicious` | boolean | NOT NULL; mặc định `False` |  | nghi ngờ |

Ràng buộc và chỉ mục thêm:

- UNIQUE (reservoir, time) — `uniq_operation_record`

### `reservoirs_riverflow`

Model `reservoirs.RiverFlow` — lưu lượng về hạ du.

Hourly flow towards the two river branches, from the same PCTT operating table (columns q_vugia, q_thubon of the data store).

| Cột | Kiểu | Ràng buộc | Quan hệ | Mô tả |
|---|---|---|---|---|
| `id` | bigint | PK; NOT NULL |  | ID |
| `time` | timestamp with time zone | UNIQUE; NOT NULL |  | thời điểm |
| `vu_gia` | double precision | NULL |  | Q về Vu Gia (m³/s) |
| `thu_bon` | double precision | NULL |  | Q về Thu Bồn (m³/s) |

### `reservoirs_rainfall`

Model `reservoirs.Rainfall` — lượng mưa.

Hourly catchment rainfall = arithmetic mean of the points in du_bao/models/toa_do_mua.json (same as the training data).

| Cột | Kiểu | Ràng buộc | Quan hệ | Mô tả |
|---|---|---|---|---|
| `id` | bigint | PK; NOT NULL |  | ID |
| `reservoir_id` | bigint | NOT NULL | FK → `reservoirs_reservoir`, ON DELETE CASCADE | hồ |
| `time` | timestamp with time zone | NOT NULL; INDEX |  | thời điểm |
| `rain_mm` | double precision | NOT NULL |  | mưa (mm) |
| `source` | varchar(12) | NOT NULL; giá trị: `historical`, `forecast` |  | nguồn |

Ràng buộc và chỉ mục thêm:

- UNIQUE (reservoir, time) — `uniq_rainfall`

### `reservoirs_forecast`

Model `reservoirs.Forecast` — kết quả dự báo.

One horizon of one du_bao() call. `details` keeps the whole du_bao() result.

| Cột | Kiểu | Ràng buộc | Quan hệ | Mô tả |
|---|---|---|---|---|
| `id` | bigint | PK; NOT NULL |  | ID |
| `reservoir_id` | bigint | NOT NULL | FK → `reservoirs_reservoir`, ON DELETE CASCADE | hồ |
| `issued_at` | timestamp with time zone | NOT NULL; INDEX |  | thời điểm dự báo |
| `horizon` | smallint | NOT NULL; giá trị: `1`, `3`, `6` |  | tầm (giờ) |
| `expected_level` | double precision | NULL |  | mực nước dự kiến (m) |
| `alert_level` | varchar(10) | NULL; giá trị: `normal`, `watch`, `warning`, `emergency` |  | mức cảnh báo |
| `baseline_alert` | boolean | NULL |  | Baseline báo |
| `a_alert` | boolean | NULL |  | phương án A báo |
| `b_alert` | boolean | NULL |  | phương án B báo |
| `needs_confirmation` | boolean | NOT NULL; mặc định `False` |  | cần xác nhận dữ liệu |
| `model_version` | varchar(40) | NOT NULL |  | phiên bản mô hình |
| `is_simulation` | boolean | NOT NULL; mặc định `False`; INDEX |  | mô phỏng |
| `details` | jsonb | NOT NULL; mặc định `dict()` |  | chi tiết |
| `created_at` | timestamp with time zone | NOT NULL; tự điền lúc tạo |  | tạo lúc |

Ràng buộc và chỉ mục thêm:

- UNIQUE (reservoir, issued_at, horizon, is_simulation) — `uniq_forecast`

### `reservoirs_regulatorythreshold`

Model `reservoirs.RegulatoryThreshold` — ngưỡng quy định.

Appendix A.1/A.2 (Decision 1865/QĐ-TTg, Article 6). A range such as 377–380 is stored as value_low=377, value_high=380; a single value has value_low == value_high.

| Cột | Kiểu | Ràng buộc | Quan hệ | Mô tả |
|---|---|---|---|---|
| `id` | bigint | PK; NOT NULL |  | ID |
| `reservoir_id` | bigint | NOT NULL | FK → `reservoirs_reservoir`, ON DELETE CASCADE | hồ |
| `kind` | varchar(24) | NOT NULL; giá trị: `max_before_flood`, `min_flood_reception` |  | loại ngưỡng |
| `start_day` | varchar(5) | NOT NULL |  | từ ngày (tháng-ngày) |
| `end_day` | varchar(5) | NOT NULL |  | đến ngày (tháng-ngày) |
| `value_low` | double precision | NOT NULL |  | giá trị thấp (m) |
| `value_high` | double precision | NOT NULL |  | giá trị cao (m) |
| `document` | varchar(255) | NOT NULL |  | văn bản |
| `updated_at` | timestamp with time zone | NOT NULL; tự cập nhật |  | cập nhật lúc |

Ràng buộc và chỉ mục thêm:

- UNIQUE (reservoir, kind, start_day) — `uniq_threshold_period`
- CHECK `(AND: ('value_low__lte', F(value_high)))` — `threshold_low_lte_high`

### `reservoirs_operatingdirective`

Model `reservoirs.OperatingDirective` — chỉ đạo điều hành.

City directive for one reservoir in one flood event (Appendix A.3). Never deleted: an old directive is only marked inactive, to keep the operating history (CN24).

| Cột | Kiểu | Ràng buộc | Quan hệ | Mô tả |
|---|---|---|---|---|
| `id` | bigint | PK; NOT NULL |  | ID |
| `reservoir_id` | bigint | NOT NULL | FK → `reservoirs_reservoir`, ON DELETE PROTECT | hồ |
| `requirement` | varchar(12) | NOT NULL; giá trị: `not_exceed`, `lower_to` |  | loại yêu cầu |
| `target_level` | double precision | NOT NULL |  | mực nước mục tiêu (m) |
| `starts_at` | timestamp with time zone | NULL |  | bắt đầu |
| `deadline` | timestamp with time zone | NULL |  | hạn hoàn thành |
| `document` | varchar(255) | NOT NULL |  | văn bản |
| `is_active` | boolean | NOT NULL; mặc định `True`; INDEX |  | còn hiệu lực |
| `entered_by_id` | bigint | NULL | FK → `accounts_user`, ON DELETE PROTECT | người nhập |
| `created_at` | timestamp with time zone | NOT NULL; tự điền lúc tạo |  | nhập lúc |
| `deactivated_at` | timestamp with time zone | NULL |  | hết hiệu lực lúc |
| `deactivated_by_id` | bigint | NULL | FK → `accounts_user`, ON DELETE PROTECT | người đánh dấu |

### `reservoirs_updaterun`

Model `reservoirs.UpdateRun` — lần cập nhật.

One step of one run of update_forecasts / replay_forecasts (CN27).

| Cột | Kiểu | Ràng buộc | Quan hệ | Mô tả |
|---|---|---|---|---|
| `id` | bigint | PK; NOT NULL |  | ID |
| `run_id` | uuid | NOT NULL; INDEX |  | lần chạy |
| `kind` | varchar(10) | NOT NULL; mặc định `UpdateRun.Kind.LIVE`; giá trị: `live`, `replay` |  | loại |
| `step` | varchar(24) | NOT NULL; giá trị: `reservoir_data`, `rain_archive`, `rain_forecast`, `suspicious_flags`, `forecast`, `alerts`, `weather`, `job_update_forecasts`, `job_check_sos_claims`, `job_expire_floods`, `job_email_queue`, `job_autoclose_sos`, `job_anonymize_sos` |  | bước |
| `reservoir_id` | bigint | NULL | FK → `reservoirs_reservoir`, ON DELETE CASCADE | hồ |
| `started_at` | timestamp with time zone | NOT NULL |  | bắt đầu |
| `finished_at` | timestamp with time zone | NULL |  | kết thúc |
| `success` | boolean | NOT NULL; mặc định `False` |  | thành công |
| `error` | text | NOT NULL |  | lỗi |
| `details` | jsonb | NOT NULL; mặc định `dict()` |  | chi tiết |

Ràng buộc và chỉ mục thêm:

- INDEX (step, -started_at) — `reservoirs__step_85f82b_idx`

## Ứng dụng `alerts`

### `alerts_alert`

Model `alerts.Alert` — cảnh báo.

An alert episode. Automatic alerts (CN10) are opened when a reservoir's level rises, extended while it lasts and ended when it falls. Emergency alerts (manual) are phase 5.

| Cột | Kiểu | Ràng buộc | Quan hệ | Mô tả |
|---|---|---|---|---|
| `id` | bigint | PK; NOT NULL |  | ID |
| `level` | varchar(10) | NOT NULL; giá trị: `watch`, `warning`, `emergency` |  | mức |
| `source` | varchar(10) | NOT NULL; mặc định `Alert.Source.AUTO`; giá trị: `auto`, `manual` |  | nguồn |
| `content` | text | NOT NULL |  | nội dung |
| `starts_at` | timestamp with time zone | NOT NULL; INDEX |  | bắt đầu |
| `valid_until` | timestamp with time zone | NOT NULL |  | hiệu lực đến |
| `ended_at` | timestamp with time zone | NULL |  | kết thúc lúc |
| `issued_by_id` | bigint | NULL | FK → `accounts_user`, ON DELETE PROTECT | người phát |
| `forecast_id` | bigint | NULL | FK → `reservoirs_forecast`, ON DELETE SET_NULL | kết quả dự báo |
| `is_simulation` | boolean | NOT NULL; mặc định `False`; INDEX |  | mô phỏng |
| `last_notified_at` | timestamp with time zone | NULL |  | thông báo gần nhất (giờ số liệu) |
| `validity_history` | jsonb | NOT NULL; mặc định `list()` |  | lịch sử gia hạn |
| _reservoirs_ | nhiều-nhiều | qua bảng `alerts_alert_reservoirs` | ↔ `reservoirs_reservoir` | |
| _wards_ | nhiều-nhiều | qua bảng `alerts_alert_wards` | ↔ `catalog_ward` | |

### `alerts_alertstate`

Model `alerts.AlertState` — trạng thái cảnh báo tự động.

Last automatic level of each reservoir and the forecast hour it was evaluated at. Kept separately for live runs and replays so a replay never touches live alerts.

| Cột | Kiểu | Ràng buộc | Quan hệ | Mô tả |
|---|---|---|---|---|
| `id` | bigint | PK; NOT NULL |  | ID |
| `reservoir_id` | bigint | NOT NULL | FK → `reservoirs_reservoir`, ON DELETE CASCADE | hồ |
| `is_simulation` | boolean | NOT NULL; mặc định `False` |  | mô phỏng |
| `level` | varchar(10) | NOT NULL; mặc định `AlertLevel.NORMAL`; giá trị: `normal`, `watch`, `warning`, `emergency` |  | mức |
| `evaluated_at` | timestamp with time zone | NULL |  | xét đến giờ |

Ràng buộc và chỉ mục thêm:

- UNIQUE (reservoir, is_simulation) — `uniq_alert_state`

### `alerts_notification`

Model `alerts.Notification` — thông báo.

| Cột | Kiểu | Ràng buộc | Quan hệ | Mô tả |
|---|---|---|---|---|
| `id` | bigint | PK; NOT NULL |  | ID |
| `recipient_id` | bigint | NOT NULL | FK → `accounts_user`, ON DELETE CASCADE | người nhận |
| `alert_id` | bigint | NULL | FK → `alerts_alert`, ON DELETE CASCADE | cảnh báo |
| `sos_id` | bigint | NULL | FK → `rescue_sos`, ON DELETE CASCADE | SOS |
| `channel` | varchar(10) | NOT NULL; giá trị: `web`, `email` |  | kênh |
| `content` | text | NOT NULL |  | nội dung |
| `is_reminder` | boolean | NOT NULL; mặc định `False` |  | nhắc lại |
| `sent` | boolean | NOT NULL; mặc định `False` |  | đã gửi |
| `attempts` | smallint | NOT NULL; mặc định `0` |  | số lần thử gửi |
| `last_error` | varchar(300) | NOT NULL |  | lỗi gần nhất |
| `next_attempt_at` | timestamp with time zone | NULL |  | thử lại lúc |
| `created_at` | timestamp with time zone | NOT NULL; tự điền lúc tạo; INDEX |  | tạo lúc |
| `seen_at` | timestamp with time zone | NULL |  | đã xem lúc |

Ràng buộc và chỉ mục thêm:

- INDEX (recipient, channel, seen_at) — `alerts_noti_recipie_0712ef_idx`

### `alerts_alerttemplate`

Model `alerts.AlertTemplate` — mẫu cảnh báo khẩn cấp.

Ready-made emergency texts (CN11) with short action advice; admins edit them.

| Cột | Kiểu | Ràng buộc | Quan hệ | Mô tả |
|---|---|---|---|---|
| `id` | bigint | PK; NOT NULL |  | ID |
| `name` | varchar(100) | UNIQUE; NOT NULL |  | tên mẫu |
| `content` | text | NOT NULL |  | nội dung |
| `display_order` | smallint | NOT NULL; mặc định `0` |  | thứ tự |
| `updated_at` | timestamp with time zone | NOT NULL; tự cập nhật |  | cập nhật lúc |

## Ứng dụng `weather`

### `weather_weatherreading`

Model `weather.WeatherReading` — thời tiết theo giờ.

Cache of Open-Meteo hourly weather at each commune centre (CN13, CN14). observed = hours up to the current hour (model values, past_days), forecast = later hours. precipitation is the total of the PRECEDING hour (Open-Meteo convention).

| Cột | Kiểu | Ràng buộc | Quan hệ | Mô tả |
|---|---|---|---|---|
| `id` | bigint | PK; NOT NULL |  | ID |
| `ward_id` | bigint | NOT NULL | FK → `catalog_ward`, ON DELETE CASCADE | phường/xã |
| `time` | timestamp with time zone | NOT NULL; INDEX |  | thời điểm |
| `kind` | varchar(10) | NOT NULL; giá trị: `observed`, `forecast` |  | loại |
| `temperature` | double precision | NULL |  | nhiệt độ (°C) |
| `precipitation` | double precision | NULL |  | lượng mưa (mm) |
| `wind_speed` | double precision | NULL |  | gió (km/h) |
| `updated_at` | timestamp with time zone | NOT NULL |  | cập nhật lúc |

Ràng buộc và chỉ mục thêm:

- UNIQUE (ward, time, kind) — `uniq_weather`

## Ứng dụng `rescue`

### `rescue_sos`

Model `rescue.SOS` — SOS.

A call for help (CN15). Status flow (spec Hình 2): new -> received -> moving -> rescued -> closed, with cancelled (by the sender) and unreachable (team could not reach / contact the sender). Every change is a SOSHistory row.

| Cột | Kiểu | Ràng buộc | Quan hệ | Mô tả |
|---|---|---|---|---|
| `id` | bigint | PK; NOT NULL |  | ID |
| `code` | varchar(8) | UNIQUE; NOT NULL; mặc định `new_code()` |  | mã SOS |
| `sender_id` | bigint | NULL | FK → `accounts_user`, ON DELETE SET_NULL | người gửi |
| `phone` | varchar(10) | NOT NULL |  | số điện thoại |
| `latitude` | numeric(9, 6) | NOT NULL |  | vĩ độ |
| `longitude` | numeric(9, 6) | NOT NULL |  | kinh độ |
| `accuracy_m` | double precision | NULL |  | độ chính xác GPS (m) |
| `location_source` | varchar(10) | NOT NULL; mặc định `'gps'`; giá trị: `gps`, `map` |  | nguồn vị trí |
| `ward_id` | bigint | NULL | FK → `catalog_ward`, ON DELETE SET_NULL | phường/xã |
| `people_count` | varchar(4) | NOT NULL; giá trị: `1`, `2-4`, `5+` |  | số người |
| `vulnerable_groups` | varchar(12)[] | NOT NULL; mặc định `list()` |  | nhóm cần ưu tiên |
| `water_level` | varchar(12) | NOT NULL; giá trị: `knee`, `chest`, `first_floor`, `roof` |  | mức nước |
| `note` | varchar(300) | NOT NULL |  | ghi chú |
| `photo` | varchar(100) | NOT NULL |  | ảnh |
| `priority_score` | double precision | NOT NULL; mặc định `0`; INDEX |  | điểm ưu tiên |
| `status` | varchar(12) | NOT NULL; mặc định `SOS.Status.NEW`; giá trị: `new`, `received`, `moving`, `rescued`, `closed`, `cancelled`, `unreachable`; INDEX |  | trạng thái |
| `team_id` | bigint | NULL | FK → `catalog_rescueteam`, ON DELETE SET_NULL | đội phụ trách |
| `merged_into_id` | bigint | NULL | FK → `rescue_sos`, ON DELETE SET_NULL | gộp vào |
| `handled_by_id` | bigint | NULL | FK → `accounts_user`, ON DELETE SET_NULL | admin tiếp nhận |
| `eta_seconds` | double precision | NULL |  | thời gian tiếp cận ước tính (giây) |
| `route` | jsonb | NOT NULL; mặc định `list()` |  | tuyến đường gợi ý |
| `route_mode` | varchar(6) | NOT NULL |  | phương tiện tuyến |
| `arrived_at` | timestamp with time zone | NULL |  | đội đến nơi lúc |
| `claim_notified_at` | timestamp with time zone | NULL |  | đã báo các đội tự nhận lúc |
| `device_id` | varchar(64) | NOT NULL |  | mã thiết bị |
| `ip_address` | inet | NULL |  | địa chỉ IP |
| `created_at` | timestamp with time zone | NOT NULL; tự điền lúc tạo; INDEX |  | gửi lúc |
| `updated_at` | timestamp with time zone | NOT NULL; tự cập nhật |  | cập nhật lúc |
| `finished_at` | timestamp with time zone | NULL |  | kết thúc lúc |
| `anonymized_at` | timestamp with time zone | NULL |  | ẩn danh hoá lúc |
| `is_demo` | boolean | NOT NULL; mặc định `False` |  | dữ liệu demo |

Ràng buộc và chỉ mục thêm:

- INDEX (status, created_at) — `rescue_sos_status_186cfa_idx`
- INDEX (phone, status) — `rescue_sos_phone_6809df_idx`

### `rescue_soshistory`

Model `rescue.SOSHistory` — lịch sử SOS.

One row per status change (or event such as 'arrived', 'returned'). Processing-time statistics are computed from this table.

| Cột | Kiểu | Ràng buộc | Quan hệ | Mô tả |
|---|---|---|---|---|
| `id` | bigint | PK; NOT NULL |  | ID |
| `sos_id` | bigint | NOT NULL | FK → `rescue_sos`, ON DELETE CASCADE | SOS |
| `from_status` | varchar(12) | NOT NULL; giá trị: `new`, `received`, `moving`, `rescued`, `closed`, `cancelled`, `unreachable` |  | từ trạng thái |
| `to_status` | varchar(12) | NOT NULL; giá trị: `new`, `received`, `moving`, `rescued`, `closed`, `cancelled`, `unreachable` |  | sang trạng thái |
| `actor_id` | bigint | NULL | FK → `accounts_user`, ON DELETE SET_NULL | người thực hiện |
| `actor_label` | varchar(255) | NOT NULL |  | người thực hiện (lúc ghi) |
| `note` | varchar(300) | NOT NULL |  | ghi chú |
| `event` | varchar(12) | NOT NULL; giá trị: `sent`, `resent`, `arrived`, `returned`, `auto_closed`; INDEX |  | sự kiện |
| `time` | timestamp with time zone | NOT NULL; tự điền lúc tạo; INDEX |  | thời điểm |

### `rescue_floodpoint`

Model `rescue.FloodPoint` — điểm ngập.

A flooded road reported by a resident (pending) or a team/admin (approved at once) (CN20, CN21). Only approved, unexpired points affect routes and are shown publicly.

| Cột | Kiểu | Ràng buộc | Quan hệ | Mô tả |
|---|---|---|---|---|
| `id` | bigint | PK; NOT NULL |  | ID |
| `latitude` | numeric(9, 6) | NOT NULL |  | vĩ độ |
| `longitude` | numeric(9, 6) | NOT NULL |  | kinh độ |
| `level` | varchar(14) | NOT NULL; giá trị: `passable`, `no_motorbike`, `no_car`, `boat_only` |  | mức ngập |
| `photo` | varchar(100) | NOT NULL |  | ảnh |
| `reporter_id` | bigint | NULL | FK → `accounts_user`, ON DELETE SET_NULL | người báo |
| `status` | varchar(10) | NOT NULL; mặc định `FloodPoint.Status.PENDING`; giá trị: `pending`, `approved`, `rejected`, `expired`; INDEX |  | trạng thái |
| `approved_by_id` | bigint | NULL | FK → `accounts_user`, ON DELETE SET_NULL | người duyệt |
| `approved_at` | timestamp with time zone | NULL |  | duyệt lúc |
| `merged_into_id` | bigint | NULL | FK → `rescue_floodpoint`, ON DELETE SET_NULL | gộp vào |
| `created_at` | timestamp with time zone | NOT NULL; tự điền lúc tạo |  | báo lúc |
| `confirmed_at` | timestamp with time zone | NOT NULL; tự điền lúc tạo |  | xác nhận gần nhất |
| `expires_at` | timestamp with time zone | NOT NULL; INDEX |  | hết hạn lúc |
| `is_demo` | boolean | NOT NULL; mặc định `False` |  | dữ liệu demo |
