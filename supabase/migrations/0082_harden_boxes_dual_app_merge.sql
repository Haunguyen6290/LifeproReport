-- Migration 0082: Gia cố RPC report_mvtube_box & trigger fn_boxes_merge_dual_app_versions
-- Khắc phục toàn bộ các edge-case từ code review sau 0081:
--   1. Không ghi đè android_id của SmartVOICE nếu MVtube phát sinh xung đột INSERT đồng thời;
--      re-fetch status nếu INSERT bị trigger gộp để không bao giờ lọt trạng thái inactive/paused.
--   2. Bảo vệ jsonb_typeof(...) = 'object' tránh lỗi JSON null biến metadata thành mảng.
--   3. Parse số nguyên an toàn (tránh lỗi 22P02 khi box gửi "3.8" hoặc "unknown").
--   4. Khóa pg_advisory_xact_lock theo serial_number chống race condition lúc khởi động box đồng thời.
--   5. Bỏ qua các serial_number giả/mặc định (unknown, 0123456789abcdef, 00000000...) khi gộp.
--   6. Không ghi đè device_model/device_manufacturer/android_version thật bằng 'Unknown' hoặc ''.
--   7. Khai báo tường minh GRANT EXECUTE cho report_mvtube_box.

CREATE OR REPLACE FUNCTION public.report_mvtube_box(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_android_id     text := NULLIF(trim(p_payload->>'android_id'), '');
  v_raw_serial     text := NULLIF(trim(p_payload->>'serial_number'), '');
  v_merge_serial   text;
  v_app_ver_name   text := COALESCE(NULLIF(trim(p_payload->>'app_version_name'), ''), 'MVtube');
  v_app_ver_code   int;
  v_sdk_int        int;
  v_ram_gb         int;
  v_storage_gb     int;
  v_cpu_cores      int;
  v_mv_ver         text;
  v_payload_meta   jsonb;
  v_mv_meta        jsonb;
  v_existing_id    uuid;
  v_serial_owner   uuid;
  v_status         text;
  v_allowed        boolean;
  v_model_in       text := NULLIF(NULLIF(trim(p_payload->>'device_model'), ''), 'Unknown');
  v_mfg_in         text := NULLIF(NULLIF(trim(p_payload->>'device_manufacturer'), ''), 'Unknown');
  v_andver_in      text := NULLIF(NULLIF(trim(p_payload->>'android_version'), ''), 'Unknown');
BEGIN
  IF v_android_id IS NULL THEN
    RAISE EXCEPTION 'android_id is required';
  END IF;

  -- Chỉ dùng serial_number để gộp nếu không phải giá trị mặc định/giả
  IF v_raw_serial IS NOT NULL
     AND lower(v_raw_serial) NOT IN ('unknown', 'none', 'null', 'n/a', '0123456789abcdef', '00000000', 'default')
  THEN
    v_merge_serial := v_raw_serial;
    PERFORM pg_advisory_xact_lock(hashtext('boxes_serial:' || v_merge_serial));
  END IF;

  -- Ép kiểu int an toàn (chấp nhận cả chuỗi thập phân như "3.8" -> 4, bỏ qua "unknown")
  v_app_ver_code := COALESCE(
    CASE WHEN trim(COALESCE(p_payload->>'app_version_code', '')) ~ '^\d+(\.\d+)?$'
         THEN round(trim(p_payload->>'app_version_code')::numeric)::int END,
    0
  );
  v_sdk_int := CASE WHEN trim(COALESCE(p_payload->>'android_sdk_int', '')) ~ '^\d+(\.\d+)?$'
                    THEN round(trim(p_payload->>'android_sdk_int')::numeric)::int END;
  v_ram_gb := CASE WHEN trim(COALESCE(p_payload->>'ram_total_gb', '')) ~ '^\d+(\.\d+)?$'
                   THEN round(trim(p_payload->>'ram_total_gb')::numeric)::int END;
  v_storage_gb := CASE WHEN trim(COALESCE(p_payload->>'storage_total_gb', '')) ~ '^\d+(\.\d+)?$'
                       THEN round(trim(p_payload->>'storage_total_gb')::numeric)::int END;
  v_cpu_cores := CASE WHEN trim(COALESCE(p_payload->>'cpu_cores', '')) ~ '^\d+(\.\d+)?$'
                      THEN round(trim(p_payload->>'cpu_cores')::numeric)::int END;

  -- Bảo vệ metadata luôn là JSON object (chống JSON null -> array)
  v_payload_meta := CASE
    WHEN jsonb_typeof(p_payload->'metadata') = 'object' THEN p_payload->'metadata'
    ELSE '{}'::jsonb
  END;

  v_mv_ver := COALESCE(
    NULLIF(trim(v_payload_meta->>'mvtube_version'), ''),
    NULLIF(trim(regexp_replace(v_app_ver_name, '^mvtube\s*v?', '', 'i')), '')
  );

  v_mv_meta := v_payload_meta || jsonb_build_object('mvtube_android_id', v_android_id);
  IF v_mv_ver IS NOT NULL THEN
    v_mv_meta := jsonb_set(v_mv_meta, '{mvtube_version}', to_jsonb(v_mv_ver), true);
  END IF;
  IF v_app_ver_code > 0 THEN
    v_mv_meta := jsonb_set(v_mv_meta, '{mvtube_build}', to_jsonb(v_app_ver_code), true);
  END IF;

  -- Nếu có serial hợp lệ, ưu tiên khớp dòng đang sở hữu serial đó trước để tránh đụng boxes_serial_unique
  IF v_merge_serial IS NOT NULL THEN
    SELECT id INTO v_serial_owner
    FROM public.boxes
    WHERE serial_number = v_merge_serial
    LIMIT 1;
  END IF;

  IF v_serial_owner IS NOT NULL THEN
    v_existing_id := v_serial_owner;
  ELSE
    SELECT id INTO v_existing_id
    FROM public.boxes
    WHERE android_id = v_android_id
    LIMIT 1;
  END IF;

  IF v_existing_id IS NOT NULL THEN
    UPDATE public.boxes SET
      serial_number = CASE
        WHEN boxes.serial_number IS NOT NULL AND boxes.serial_number <> '' THEN boxes.serial_number
        WHEN v_merge_serial IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM public.boxes b2 WHERE b2.serial_number = v_merge_serial AND b2.id <> v_existing_id
        ) THEN v_merge_serial
        ELSE boxes.serial_number
      END,
      device_model = CASE
        WHEN boxes.device_model IS NULL OR boxes.device_model IN ('', 'Unknown') OR boxes.device_model ILIKE 'Bengal%'
        THEN COALESCE(v_model_in, boxes.device_model, 'Unknown')
        ELSE boxes.device_model
      END,
      device_manufacturer = COALESCE(NULLIF(NULLIF(trim(boxes.device_manufacturer), ''), 'Unknown'), v_mfg_in, boxes.device_manufacturer),
      android_version = COALESCE(v_andver_in, boxes.android_version),
      android_sdk_int = COALESCE(v_sdk_int, boxes.android_sdk_int),
      app_version_code = CASE
        WHEN boxes.app_version_name IS NULL OR boxes.app_version_name IN ('', '0') OR boxes.app_version_name ~* '^mvtube'
        THEN CASE WHEN v_app_ver_code > 0 THEN v_app_ver_code ELSE boxes.app_version_code END
        ELSE boxes.app_version_code
      END,
      app_version_name = CASE
        WHEN boxes.app_version_name IS NULL OR boxes.app_version_name IN ('', '0') OR boxes.app_version_name ~* '^mvtube'
        THEN v_app_ver_name ELSE boxes.app_version_name
      END,
      ram_total_gb = COALESCE(v_ram_gb, boxes.ram_total_gb),
      storage_total_gb = COALESCE(v_storage_gb, boxes.storage_total_gb),
      cpu_name = COALESCE(NULLIF(trim(p_payload->>'cpu_name'), ''), boxes.cpu_name),
      cpu_max_freq = COALESCE(NULLIF(trim(p_payload->>'cpu_max_freq'), ''), boxes.cpu_max_freq),
      cpu_abi = COALESCE(NULLIF(trim(p_payload->>'cpu_abi'), ''), boxes.cpu_abi),
      cpu_cores = COALESCE(v_cpu_cores, boxes.cpu_cores),
      build_brand = COALESCE(NULLIF(trim(p_payload->>'build_brand'), ''), boxes.build_brand),
      build_product = COALESCE(NULLIF(trim(p_payload->>'build_product'), ''), boxes.build_product),
      locale = COALESCE(NULLIF(trim(p_payload->>'locale'), ''), boxes.locale),
      timezone = COALESCE(NULLIF(trim(p_payload->>'timezone'), ''), boxes.timezone),
      network_operator = COALESCE(NULLIF(trim(p_payload->>'network_operator'), ''), boxes.network_operator),
      network_country = COALESCE(NULLIF(trim(p_payload->>'network_country'), ''), boxes.network_country),
      last_seen_at = now(),
      metadata = (CASE WHEN jsonb_typeof(boxes.metadata) = 'object' THEN boxes.metadata ELSE '{}'::jsonb END) || v_mv_meta
    WHERE id = v_existing_id
    RETURNING status INTO v_status;
  ELSE
    INSERT INTO public.boxes (
      android_id, serial_number, device_model, device_manufacturer,
      android_version, android_sdk_int, app_version_code, app_version_name,
      ram_total_gb, storage_total_gb, cpu_name, cpu_max_freq, cpu_abi, cpu_cores,
      build_brand, build_product, locale, timezone, network_operator, network_country,
      last_seen_at, metadata
    )
    VALUES (
      v_android_id,
      v_merge_serial,
      COALESCE(v_model_in, 'Unknown'),
      COALESCE(v_mfg_in, 'Unknown'),
      COALESCE(v_andver_in, 'Unknown'),
      v_sdk_int,
      v_app_ver_code,
      v_app_ver_name,
      v_ram_gb,
      v_storage_gb,
      NULLIF(trim(p_payload->>'cpu_name'), ''),
      NULLIF(trim(p_payload->>'cpu_max_freq'), ''),
      NULLIF(trim(p_payload->>'cpu_abi'), ''),
      v_cpu_cores,
      NULLIF(trim(p_payload->>'build_brand'), ''),
      NULLIF(trim(p_payload->>'build_product'), ''),
      NULLIF(trim(p_payload->>'locale'), ''),
      NULLIF(trim(p_payload->>'timezone'), ''),
      NULLIF(trim(p_payload->>'network_operator'), ''),
      NULLIF(trim(p_payload->>'network_country'), ''),
      now(),
      v_mv_meta
    )
    ON CONFLICT (android_id) DO UPDATE SET
      serial_number = CASE
        WHEN boxes.serial_number IS NOT NULL AND boxes.serial_number <> '' THEN boxes.serial_number
        WHEN EXCLUDED.serial_number IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM public.boxes b2 WHERE b2.serial_number = EXCLUDED.serial_number AND b2.id <> boxes.id
        ) THEN EXCLUDED.serial_number
        ELSE boxes.serial_number
      END,
      last_seen_at = now(),
      metadata = (CASE WHEN jsonb_typeof(boxes.metadata) = 'object' THEN boxes.metadata ELSE '{}'::jsonb END) || v_mv_meta
    RETURNING status INTO v_status;

    -- Nếu trigger BEFORE INSERT trả NULL (do gộp vào dòng serial có sẵn), đọc lại status thật để không lọt inactive
    IF v_status IS NULL AND v_merge_serial IS NOT NULL THEN
      SELECT status INTO v_status
      FROM public.boxes
      WHERE serial_number = v_merge_serial
      LIMIT 1;
    END IF;
  END IF;

  v_allowed := COALESCE(v_status, 'active') NOT IN ('inactive', 'returned', 'defective');
  RETURN jsonb_build_object('ok', true, 'allowed', v_allowed, 'status', COALESCE(v_status, 'active'));
END;
$function$;

REVOKE ALL ON FUNCTION public.report_mvtube_box(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.report_mvtube_box(jsonb) TO anon, authenticated, service_role;

-- 2. Gia cố trigger gộp 2 app & chống xung đột serial_number
CREATE OR REPLACE FUNCTION public.fn_boxes_merge_dual_app_versions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_old_meta     jsonb;
  v_new_meta     jsonb;
  v_meta         jsonb;
  v_ver          text := trim(COALESCE(NEW.app_version_name, ''));
  v_is_mv        boolean := (trim(COALESCE(NEW.app_version_name, '')) ~* '^mvtube');
  v_mv           text;
  v_raw_serial   text := NULLIF(trim(COALESCE(NEW.serial_number, '')), '');
  v_merge_serial text;
  v_existing     record;
  v_existing_meta jsonb;
  v_merged_meta  jsonb;
  v_existing_is_sv boolean;
  v_model_in     text := NULLIF(NULLIF(trim(COALESCE(NEW.device_model, '')), ''), 'Unknown');
  v_mfg_in       text := NULLIF(NULLIF(trim(COALESCE(NEW.device_manufacturer, '')), ''), 'Unknown');
  v_andver_in    text := NULLIF(NULLIF(trim(COALESCE(NEW.android_version, '')), ''), 'Unknown');
BEGIN
  -- Chuẩn hóa serial_number (trim whitespace)
  NEW.serial_number := v_raw_serial;

  IF v_raw_serial IS NOT NULL
     AND lower(v_raw_serial) NOT IN ('unknown', 'none', 'null', 'n/a', '0123456789abcdef', '00000000', 'default')
  THEN
    v_merge_serial := v_raw_serial;
  END IF;

  -- Bảo vệ metadata luôn là JSON object
  v_old_meta := CASE
    WHEN TG_OP = 'UPDATE' AND jsonb_typeof(OLD.metadata) = 'object' THEN OLD.metadata
    ELSE '{}'::jsonb
  END;
  v_new_meta := CASE
    WHEN jsonb_typeof(NEW.metadata) = 'object' THEN NEW.metadata
    ELSE '{}'::jsonb
  END;

  v_meta := v_old_meta || v_new_meta;

  IF v_is_mv THEN
    v_mv := COALESCE(
      NULLIF(trim(v_new_meta->>'mvtube_version'), ''),
      NULLIF(trim(regexp_replace(v_ver, '^mvtube\s*v?', '', 'i')), '')
    );
    IF v_mv IS NOT NULL THEN
      v_meta := jsonb_set(v_meta, '{mvtube_version}', to_jsonb(v_mv), true);
    END IF;
    IF NEW.app_version_code IS NOT NULL AND NEW.app_version_code > 0 THEN
      v_meta := jsonb_set(v_meta, '{mvtube_build}', to_jsonb(NEW.app_version_code), true);
    END IF;
  ELSIF v_ver <> '' THEN
    v_meta := jsonb_set(v_meta, '{smartvoice_version}', to_jsonb(regexp_replace(v_ver, '^v', '', 'i')), true);
    IF NEW.app_version_code IS NOT NULL AND NEW.app_version_code > 0 THEN
      v_meta := jsonb_set(v_meta, '{smartvoice_build}', to_jsonb(NEW.app_version_code), true);
    END IF;
  END IF;

  NEW.metadata := v_meta;

  -- Xử lý xung đột serial_number khi INSERT khác android_id
  IF TG_OP = 'INSERT' AND v_merge_serial IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('boxes_serial:' || v_merge_serial));

    SELECT id, android_id, metadata, device_model, app_version_name, app_version_code
    INTO v_existing
    FROM public.boxes
    WHERE serial_number = v_merge_serial
    LIMIT 1;

    IF FOUND
       AND v_existing.android_id IS DISTINCT FROM NEW.android_id
       AND NOT EXISTS (SELECT 1 FROM public.boxes WHERE android_id = NEW.android_id)
    THEN
      v_existing_meta := CASE
        WHEN jsonb_typeof(v_existing.metadata) = 'object' THEN v_existing.metadata
        ELSE '{}'::jsonb
      END;
      v_merged_meta := v_existing_meta || v_meta;
      v_existing_is_sv := (
        (COALESCE(v_existing.app_version_name, '') <> '' AND NOT (COALESCE(v_existing.app_version_name, '') ~* '^mvtube'))
        OR (v_existing_meta ? 'smartvoice_version')
      );

      IF v_is_mv AND v_existing_is_sv THEN
        -- Bản mới là MVtube đụng dòng SmartVOICE: GIỮ NGUYÊN android_id của SmartVOICE, lưu android_id MVtube vào metadata
        v_merged_meta := jsonb_set(v_merged_meta, '{mvtube_android_id}', to_jsonb(NEW.android_id), true);

        UPDATE public.boxes SET
          last_seen_at = GREATEST(COALESCE(last_seen_at, now()), COALESCE(NEW.last_seen_at, now())),
          metadata     = v_merged_meta
        WHERE id = v_existing.id;
      ELSE
        -- Bản mới là SmartVOICE đụng dòng MVtube: chuyển android_id sang SmartVOICE, lưu android_id cũ của MVtube vào metadata
        IF COALESCE(v_existing.app_version_name, '') ~* '^mvtube' OR (v_existing_meta ? 'mvtube_version') THEN
          v_merged_meta := jsonb_set(v_merged_meta, '{mvtube_android_id}', to_jsonb(v_existing.android_id), true);
        END IF;

        UPDATE public.boxes SET
          android_id          = NEW.android_id,
          device_model        = CASE
            WHEN v_model_in IS NOT NULL AND (NOT (v_model_in ILIKE 'Bengal%') OR device_model IS NULL OR device_model IN ('', 'Unknown') OR device_model ILIKE 'Bengal%')
            THEN v_model_in ELSE device_model
          END,
          device_manufacturer = COALESCE(v_mfg_in, device_manufacturer),
          android_version     = COALESCE(v_andver_in, android_version),
          android_sdk_int     = COALESCE(NEW.android_sdk_int, android_sdk_int),
          app_version_name    = CASE WHEN v_ver <> '' AND NOT v_is_mv THEN NEW.app_version_name ELSE app_version_name END,
          app_version_code    = CASE WHEN v_ver <> '' AND NOT v_is_mv AND COALESCE(NEW.app_version_code, 0) > 0 THEN NEW.app_version_code ELSE app_version_code END,
          cpu_name            = COALESCE(NULLIF(trim(NEW.cpu_name), ''), cpu_name),
          cpu_max_freq        = COALESCE(NULLIF(trim(NEW.cpu_max_freq), ''), cpu_max_freq),
          cpu_abi             = COALESCE(NULLIF(trim(NEW.cpu_abi), ''), cpu_abi),
          cpu_cores           = COALESCE(NEW.cpu_cores, cpu_cores),
          ram_total_gb        = COALESCE(NEW.ram_total_gb, ram_total_gb),
          storage_total_gb    = COALESCE(NEW.storage_total_gb, storage_total_gb),
          build_brand         = COALESCE(NULLIF(trim(NEW.build_brand), ''), build_brand),
          build_product       = COALESCE(NULLIF(trim(NEW.build_product), ''), build_product),
          locale              = COALESCE(NULLIF(trim(NEW.locale), ''), locale),
          timezone            = COALESCE(NULLIF(trim(NEW.timezone), ''), timezone),
          network_operator    = COALESCE(NULLIF(trim(NEW.network_operator), ''), network_operator),
          network_country     = COALESCE(NULLIF(trim(NEW.network_country), ''), network_country),
          last_seen_at        = GREATEST(COALESCE(last_seen_at, now()), COALESCE(NEW.last_seen_at, now())),
          metadata            = v_merged_meta
        WHERE id = v_existing.id;
      END IF;

      RETURN NULL;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
