-- Migration 0081: Sửa lỗi xung đột serial_number (HTTP 409) khi 2 app SmartVOICE & MVtube
-- trên cùng 1 Android Box có android_id khác nhau (do Android 8+ cấp ANDROID_ID theo signing key của từng app).
--
-- Hiện tượng trước đây:
--   - SmartVOICE và MVtube gửi CÙNG serial_number (vd: c01f6eb0, dd2bd8c0) nhưng KHÁC android_id.
--   - Cả 2 đều upsert theo ON CONFLICT (android_id), nên app gửi sau bị lỗi 409:
--     "duplicate key value violates unique constraint boxes_serial_unique".
--
-- Cách sửa (không cần sửa code 2 app Android):
--   1. Cập nhật RPC public.report_mvtube_box(jsonb): tìm box hiện có theo android_id HOẶC serial_number.
--      Nếu đã có (vd do SmartVOICE tạo trước), UPDATE gộp mvtube_version/mvtube_build/mvtube_android_id
--      vào metadata, giữ nguyên android_id và device_model/app_version_name của SmartVOICE.
--   2. Cập nhật trigger public.fn_boxes_merge_dual_app_versions(): khi INSERT (vd từ SmartVOICE)
--      trùng serial_number với 1 box đã có (vd do MVtube tạo trước với android_id khác),
--      tự động gộp vào box hiện có, chuyển android_id sang android_id mới (lưu android_id cũ của MVtube
--      vào metadata.mvtube_android_id) và trả NULL để tránh lỗi 409 boxes_serial_unique.

-- 1. Cập nhật RPC report_mvtube_box
CREATE OR REPLACE FUNCTION public.report_mvtube_box(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_android_id    text := NULLIF(trim(p_payload->>'android_id'), '');
  v_serial_number text := NULLIF(trim(p_payload->>'serial_number'), '');
  v_app_ver_name  text := COALESCE(NULLIF(trim(p_payload->>'app_version_name'), ''), 'MVtube');
  v_app_ver_code  int  := COALESCE(NULLIF(trim(p_payload->>'app_version_code'), '')::int, 0);
  v_mv_ver        text;
  v_mv_meta       jsonb;
  v_existing_id   uuid;
  v_status        text;
  v_allowed       boolean;
BEGIN
  IF v_android_id IS NULL THEN
    RAISE EXCEPTION 'android_id is required';
  END IF;

  -- Tách phiên bản sạch cho MVtube (vd "MVtube 1.5.0" -> "1.5.0")
  v_mv_ver := COALESCE(
    NULLIF(trim(p_payload->'metadata'->>'mvtube_version'), ''),
    NULLIF(trim(regexp_replace(v_app_ver_name, '^mvtube\s*v?', '', 'i')), '')
  );

  v_mv_meta := COALESCE(p_payload->'metadata', '{}'::jsonb)
    || jsonb_build_object('mvtube_android_id', v_android_id);

  IF v_mv_ver IS NOT NULL THEN
    v_mv_meta := jsonb_set(v_mv_meta, '{mvtube_version}', to_jsonb(v_mv_ver), true);
  END IF;
  IF v_app_ver_code > 0 THEN
    v_mv_meta := jsonb_set(v_mv_meta, '{mvtube_build}', to_jsonb(v_app_ver_code), true);
  END IF;

  -- Tìm box đã tồn tại theo android_id hoặc serial_number (ưu tiên khớp android_id)
  SELECT id INTO v_existing_id
  FROM public.boxes
  WHERE android_id = v_android_id
     OR (v_serial_number IS NOT NULL AND serial_number = v_serial_number)
  ORDER BY (android_id = v_android_id) DESC
  LIMIT 1;

  IF v_existing_id IS NOT NULL THEN
    UPDATE public.boxes SET
      serial_number = COALESCE(v_serial_number, boxes.serial_number),
      device_model = CASE
        WHEN boxes.device_model IS NULL OR boxes.device_model IN ('', 'Unknown') OR boxes.device_model ILIKE 'Bengal%'
        THEN COALESCE(NULLIF(trim(p_payload->>'device_model'), ''), boxes.device_model, 'Unknown')
        ELSE boxes.device_model
      END,
      device_manufacturer = COALESCE(NULLIF(boxes.device_manufacturer, 'Unknown'), NULLIF(trim(p_payload->>'device_manufacturer'), ''), boxes.device_manufacturer),
      android_version = COALESCE(NULLIF(trim(p_payload->>'android_version'), ''), boxes.android_version),
      android_sdk_int = COALESCE(NULLIF(trim(p_payload->>'android_sdk_int'), '')::int, boxes.android_sdk_int),
      app_version_code = CASE
        WHEN boxes.app_version_name IS NULL OR boxes.app_version_name IN ('', '0') OR boxes.app_version_name ~* '^mvtube'
        THEN v_app_ver_code ELSE boxes.app_version_code
      END,
      app_version_name = CASE
        WHEN boxes.app_version_name IS NULL OR boxes.app_version_name IN ('', '0') OR boxes.app_version_name ~* '^mvtube'
        THEN v_app_ver_name ELSE boxes.app_version_name
      END,
      ram_total_gb = COALESCE(NULLIF(trim(p_payload->>'ram_total_gb'), '')::int, boxes.ram_total_gb),
      storage_total_gb = COALESCE(NULLIF(trim(p_payload->>'storage_total_gb'), '')::int, boxes.storage_total_gb),
      cpu_name = COALESCE(NULLIF(trim(p_payload->>'cpu_name'), ''), boxes.cpu_name),
      cpu_max_freq = COALESCE(NULLIF(trim(p_payload->>'cpu_max_freq'), ''), boxes.cpu_max_freq),
      cpu_abi = COALESCE(NULLIF(trim(p_payload->>'cpu_abi'), ''), boxes.cpu_abi),
      cpu_cores = COALESCE(NULLIF(trim(p_payload->>'cpu_cores'), '')::int, boxes.cpu_cores),
      build_brand = COALESCE(NULLIF(trim(p_payload->>'build_brand'), ''), boxes.build_brand),
      build_product = COALESCE(NULLIF(trim(p_payload->>'build_product'), ''), boxes.build_product),
      locale = COALESCE(NULLIF(trim(p_payload->>'locale'), ''), boxes.locale),
      timezone = COALESCE(NULLIF(trim(p_payload->>'timezone'), ''), boxes.timezone),
      network_operator = COALESCE(NULLIF(trim(p_payload->>'network_operator'), ''), boxes.network_operator),
      network_country = COALESCE(NULLIF(trim(p_payload->>'network_country'), ''), boxes.network_country),
      last_seen_at = now(),
      metadata = COALESCE(boxes.metadata, '{}'::jsonb) || v_mv_meta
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
      v_serial_number,
      COALESCE(NULLIF(trim(p_payload->>'device_model'), ''), 'Unknown'),
      COALESCE(NULLIF(trim(p_payload->>'device_manufacturer'), ''), 'Unknown'),
      COALESCE(NULLIF(trim(p_payload->>'android_version'), ''), 'Unknown'),
      NULLIF(trim(p_payload->>'android_sdk_int'), '')::int,
      v_app_ver_code,
      v_app_ver_name,
      NULLIF(trim(p_payload->>'ram_total_gb'), '')::int,
      NULLIF(trim(p_payload->>'storage_total_gb'), '')::int,
      NULLIF(trim(p_payload->>'cpu_name'), ''),
      NULLIF(trim(p_payload->>'cpu_max_freq'), ''),
      NULLIF(trim(p_payload->>'cpu_abi'), ''),
      NULLIF(trim(p_payload->>'cpu_cores'), '')::int,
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
      serial_number = COALESCE(EXCLUDED.serial_number, boxes.serial_number),
      last_seen_at = now(),
      metadata = COALESCE(boxes.metadata, '{}'::jsonb) || v_mv_meta
    RETURNING status INTO v_status;
  END IF;

  v_allowed := COALESCE(v_status, 'active') NOT IN ('inactive', 'returned', 'defective');
  RETURN jsonb_build_object('ok', true, 'allowed', v_allowed, 'status', COALESCE(v_status, 'active'));
END;
$function$;

-- 2. Cập nhật trigger gộp 2 app & xử lý xung đột serial_number khác android_id khi SmartVOICE INSERT
CREATE OR REPLACE FUNCTION public.fn_boxes_merge_dual_app_versions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_old_meta    jsonb := CASE WHEN TG_OP = 'UPDATE' THEN COALESCE(OLD.metadata, '{}'::jsonb) ELSE '{}'::jsonb END;
  v_new_meta    jsonb := COALESCE(NEW.metadata, '{}'::jsonb);
  v_meta        jsonb;
  v_ver         text  := trim(COALESCE(NEW.app_version_name, ''));
  v_mv          text;
  v_serial      text  := NULLIF(trim(COALESCE(NEW.serial_number, '')), '');
  v_existing    record;
  v_merged_meta jsonb;
BEGIN
  -- Chuẩn hóa metadata cho bản ghi hiện tại
  v_meta := v_old_meta || v_new_meta;

  IF v_ver ~* '^mvtube' THEN
    v_mv := COALESCE(
      NULLIF(trim(v_new_meta->>'mvtube_version'), ''),
      NULLIF(trim(regexp_replace(v_ver, '^mvtube\s*v?', '', 'i')), '')
    );
    IF v_mv IS NOT NULL THEN
      v_meta := jsonb_set(v_meta, '{mvtube_version}', to_jsonb(v_mv), true);
    END IF;
    IF NEW.app_version_code IS NOT NULL THEN
      v_meta := jsonb_set(v_meta, '{mvtube_build}', to_jsonb(NEW.app_version_code), true);
    END IF;
  ELSIF v_ver <> '' THEN
    v_meta := jsonb_set(v_meta, '{smartvoice_version}', to_jsonb(regexp_replace(v_ver, '^v', '', 'i')), true);
    IF NEW.app_version_code IS NOT NULL THEN
      v_meta := jsonb_set(v_meta, '{smartvoice_build}', to_jsonb(NEW.app_version_code), true);
    END IF;
  END IF;

  NEW.metadata := v_meta;

  -- Nếu đang INSERT mà trùng serial_number với 1 box đã có (khác android_id, vd MVtube tạo trước rồi SmartVOICE đẩy lên)
  IF TG_OP = 'INSERT' AND v_serial IS NOT NULL THEN
    SELECT id, android_id, metadata, device_model, app_version_name, app_version_code
    INTO v_existing
    FROM public.boxes
    WHERE serial_number = v_serial
    LIMIT 1;

    IF FOUND
       AND v_existing.android_id IS DISTINCT FROM NEW.android_id
       AND NOT EXISTS (SELECT 1 FROM public.boxes WHERE android_id = NEW.android_id)
    THEN
      v_merged_meta := COALESCE(v_existing.metadata, '{}'::jsonb) || v_meta;

      -- Lưu lại android_id cũ của MVtube vào metadata trước khi chuyển android_id sang SmartVOICE
      IF COALESCE(v_existing.app_version_name, '') ~* '^mvtube' OR (v_existing.metadata ? 'mvtube_version') THEN
        v_merged_meta := jsonb_set(v_merged_meta, '{mvtube_android_id}', to_jsonb(v_existing.android_id), true);
      END IF;

      UPDATE public.boxes SET
        android_id          = NEW.android_id,
        device_model        = COALESCE(NULLIF(trim(NEW.device_model), ''), device_model),
        device_manufacturer = COALESCE(NULLIF(trim(NEW.device_manufacturer), ''), device_manufacturer),
        android_version     = COALESCE(NULLIF(trim(NEW.android_version), ''), android_version),
        android_sdk_int     = COALESCE(NEW.android_sdk_int, android_sdk_int),
        app_version_name    = CASE WHEN v_ver <> '' AND NOT (v_ver ~* '^mvtube') THEN NEW.app_version_name ELSE app_version_name END,
        app_version_code    = CASE WHEN v_ver <> '' AND NOT (v_ver ~* '^mvtube') THEN NEW.app_version_code ELSE app_version_code END,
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

      -- Hủy INSERT gây trùng boxes_serial_unique (đã gộp xong vào box hiện có)
      RETURN NULL;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
