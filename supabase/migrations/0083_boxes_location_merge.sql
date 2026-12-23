-- Migration 0083: Merge thông minh first_location / last_location (GPS vs IP) cho bảng public.boxes
-- Quy tắc:
--   1. Chỉ chấp nhận location object hợp lệ (không phải null, không phải {} rỗng, có ít nhất 1 trường dữ liệu thật).
--   2. first_location: giữ nguyên bản ghi đầu tiên; chỉ ghi nếu chưa có, hoặc nâng cấp từ non-gps (vd ip) lên gps.
--   3. last_location: luôn cập nhật dữ liệu mới nhất, NHƯNG:
--      - Nếu bản cũ là gps trong vòng 24 giờ (và không lệch đồng hồ quá +1 giờ tương lai) mà bản mới là ip -> ưu tiên giữ gps.
--      - Nếu cùng nguồn (gps-gps / ip-ip) mà gói đến sau có timestamp cũ hơn -> giữ bản mới hơn.
--   4. Giữ nguyên toàn bộ các key metadata khác của cả 2 app (smartvoice_version, mvtube_version, bluetooth_name, ...).
--   5. Lưu snapshot riêng theo nguồn (smartvoice_*_location / mvtube_*_location) theo kiểu lũy đẳng (idempotent).
--   6. Bảo mật: SET search_path = 'public' và REVOKE PUBLIC trên hàm nội bộ fn_boxes_merge_metadata_safe.

CREATE OR REPLACE FUNCTION public.fn_boxes_merge_metadata_safe(p_old jsonb, p_new jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path TO 'public'
AS $$
DECLARE
  v_old           jsonb := CASE WHEN jsonb_typeof(p_old) = 'object' THEN p_old ELSE '{}'::jsonb END;
  v_new           jsonb := CASE WHEN jsonb_typeof(p_new) = 'object' THEN p_new ELSE '{}'::jsonb END;
  v_res           jsonb;
  v_old_first     jsonb;
  v_new_first     jsonb;
  v_old_last      jsonb;
  v_new_last      jsonb;
  v_old_first_src text;
  v_new_first_src text;
  v_old_last_src  text;
  v_new_last_src  text;
  v_old_last_at   timestamptz;
  v_new_last_at   timestamptz;
  v_raw_src       text;
  v_sv_first_ok   boolean;
  v_mv_first_ok   boolean;
BEGIN
  -- Merge cơ bản: giữ toàn bộ key của app cũ và cập nhật key mới
  v_res := v_old || v_new;

  -- Chỉ coi là location object hợp lệ nếu là object khác {} và có ít nhất 1 trường dữ liệu thật
  IF jsonb_typeof(v_old->'first_location') = 'object' AND (v_old->'first_location') <> '{}'::jsonb
     AND (
       NULLIF(trim(COALESCE(v_old->'first_location'->>'label', '')), '') IS NOT NULL OR
       NULLIF(trim(COALESCE(v_old->'first_location'->>'city', '')), '') IS NOT NULL OR
       NULLIF(trim(COALESCE(v_old->'first_location'->>'province', '')), '') IS NOT NULL OR
       NULLIF(trim(COALESCE(v_old->'first_location'->>'district', '')), '') IS NOT NULL OR
       NULLIF(trim(COALESCE(v_old->'first_location'->>'address', '')), '') IS NOT NULL OR
       NULLIF(trim(COALESCE(v_old->'first_location'->>'at', '')), '') IS NOT NULL OR
       NULLIF(trim(COALESCE(v_old->'first_location'->>'lat', '')), '') IS NOT NULL
     ) THEN
    v_old_first := v_old->'first_location';
  END IF;

  IF jsonb_typeof(v_new->'first_location') = 'object' AND (v_new->'first_location') <> '{}'::jsonb
     AND (
       NULLIF(trim(COALESCE(v_new->'first_location'->>'label', '')), '') IS NOT NULL OR
       NULLIF(trim(COALESCE(v_new->'first_location'->>'city', '')), '') IS NOT NULL OR
       NULLIF(trim(COALESCE(v_new->'first_location'->>'province', '')), '') IS NOT NULL OR
       NULLIF(trim(COALESCE(v_new->'first_location'->>'district', '')), '') IS NOT NULL OR
       NULLIF(trim(COALESCE(v_new->'first_location'->>'address', '')), '') IS NOT NULL OR
       NULLIF(trim(COALESCE(v_new->'first_location'->>'at', '')), '') IS NOT NULL OR
       NULLIF(trim(COALESCE(v_new->'first_location'->>'lat', '')), '') IS NOT NULL
     ) THEN
    v_new_first := v_new->'first_location';
  END IF;

  IF jsonb_typeof(v_old->'last_location') = 'object' AND (v_old->'last_location') <> '{}'::jsonb
     AND (
       NULLIF(trim(COALESCE(v_old->'last_location'->>'label', '')), '') IS NOT NULL OR
       NULLIF(trim(COALESCE(v_old->'last_location'->>'city', '')), '') IS NOT NULL OR
       NULLIF(trim(COALESCE(v_old->'last_location'->>'province', '')), '') IS NOT NULL OR
       NULLIF(trim(COALESCE(v_old->'last_location'->>'district', '')), '') IS NOT NULL OR
       NULLIF(trim(COALESCE(v_old->'last_location'->>'address', '')), '') IS NOT NULL OR
       NULLIF(trim(COALESCE(v_old->'last_location'->>'at', '')), '') IS NOT NULL OR
       NULLIF(trim(COALESCE(v_old->'last_location'->>'lat', '')), '') IS NOT NULL
     ) THEN
    v_old_last := v_old->'last_location';
  END IF;

  IF jsonb_typeof(v_new->'last_location') = 'object' AND (v_new->'last_location') <> '{}'::jsonb
     AND (
       NULLIF(trim(COALESCE(v_new->'last_location'->>'label', '')), '') IS NOT NULL OR
       NULLIF(trim(COALESCE(v_new->'last_location'->>'city', '')), '') IS NOT NULL OR
       NULLIF(trim(COALESCE(v_new->'last_location'->>'province', '')), '') IS NOT NULL OR
       NULLIF(trim(COALESCE(v_new->'last_location'->>'district', '')), '') IS NOT NULL OR
       NULLIF(trim(COALESCE(v_new->'last_location'->>'address', '')), '') IS NOT NULL OR
       NULLIF(trim(COALESCE(v_new->'last_location'->>'at', '')), '') IS NOT NULL OR
       NULLIF(trim(COALESCE(v_new->'last_location'->>'lat', '')), '') IS NOT NULL
     ) THEN
    v_new_last := v_new->'last_location';
  END IF;

  -- Chuẩn hóa source đồng bộ với TypeScript (gps / fused -> 'gps'; ip / geoip -> 'ip')
  v_raw_src := lower(trim(COALESCE(v_old_first->>'source', '')));
  v_old_first_src := CASE
    WHEN v_raw_src = 'gps' OR v_raw_src LIKE '%gps%' OR v_raw_src = 'fused' THEN 'gps'
    WHEN v_raw_src = 'ip' OR v_raw_src LIKE '%ip%' OR v_raw_src = 'geoip' THEN 'ip'
    ELSE v_raw_src
  END;

  v_raw_src := lower(trim(COALESCE(v_new_first->>'source', '')));
  v_new_first_src := CASE
    WHEN v_raw_src = 'gps' OR v_raw_src LIKE '%gps%' OR v_raw_src = 'fused' THEN 'gps'
    WHEN v_raw_src = 'ip' OR v_raw_src LIKE '%ip%' OR v_raw_src = 'geoip' THEN 'ip'
    ELSE v_raw_src
  END;

  v_raw_src := lower(trim(COALESCE(v_old_last->>'source', '')));
  v_old_last_src := CASE
    WHEN v_raw_src = 'gps' OR v_raw_src LIKE '%gps%' OR v_raw_src = 'fused' THEN 'gps'
    WHEN v_raw_src = 'ip' OR v_raw_src LIKE '%ip%' OR v_raw_src = 'geoip' THEN 'ip'
    ELSE v_raw_src
  END;

  v_raw_src := lower(trim(COALESCE(v_new_last->>'source', '')));
  v_new_last_src := CASE
    WHEN v_raw_src = 'gps' OR v_raw_src LIKE '%gps%' OR v_raw_src = 'fused' THEN 'gps'
    WHEN v_raw_src = 'ip' OR v_raw_src LIKE '%ip%' OR v_raw_src = 'geoip' THEN 'ip'
    ELSE v_raw_src
  END;

  -- 1. Bảo vệ first_location:
  --    - Nếu đã có first_location cũ hợp lệ -> chỉ ghi đè khi nâng cấp từ non-gps lên gps
  --    - Nếu v_new truyền first_location rỗng/{}/null -> giữ nguyên v_old_first (hoặc bỏ key rỗng nếu chưa có)
  IF v_old_first IS NOT NULL THEN
    IF v_new_first IS NOT NULL AND v_old_first_src <> 'gps' AND v_new_first_src = 'gps' THEN
      v_res := jsonb_set(v_res, '{first_location}', v_new_first, true);
    ELSE
      v_res := jsonb_set(v_res, '{first_location}', v_old_first, true);
    END IF;
  ELSIF v_new_first IS NOT NULL THEN
    v_res := jsonb_set(v_res, '{first_location}', v_new_first, true);
  ELSE
    v_res := v_res - 'first_location';
  END IF;

  -- 2. Bảo vệ last_location:
  --    - Không cho phép {} / null ghi đè last_location cũ hợp lệ
  --    - Nếu bản cũ là gps trong vòng 24h (và <= now() + 1h chống lệch đồng hồ tương lai) mà bản mới là ip -> giữ gps cũ
  --    - Nếu cùng nguồn mà bản mới có timestamp cũ hơn bản cũ -> giữ bản mới hơn
  IF v_old_last IS NOT NULL AND v_new_last IS NULL THEN
    v_res := jsonb_set(v_res, '{last_location}', v_old_last, true);
  ELSIF v_old_last IS NULL AND v_new_last IS NULL THEN
    v_res := v_res - 'last_location';
  ELSIF v_old_last IS NOT NULL AND v_new_last IS NOT NULL THEN
    BEGIN
      v_old_last_at := NULLIF(trim(v_old_last->>'at'), '')::timestamptz;
    EXCEPTION WHEN OTHERS THEN
      v_old_last_at := NULL;
    END;
    BEGIN
      v_new_last_at := NULLIF(trim(v_new_last->>'at'), '')::timestamptz;
    EXCEPTION WHEN OTHERS THEN
      v_new_last_at := NULL;
    END;

    IF v_old_last_src = 'gps' AND v_new_last_src = 'ip' THEN
      IF v_old_last_at IS NOT NULL
         AND v_old_last_at >= (now() - interval '24 hours')
         AND v_old_last_at <= (now() + interval '1 hour')
      THEN
        v_res := jsonb_set(v_res, '{last_location}', v_old_last, true);
      END IF;
    ELSIF v_old_last_src = v_new_last_src
          AND v_old_last_at IS NOT NULL
          AND v_new_last_at IS NOT NULL
          AND v_new_last_at < v_old_last_at
    THEN
      v_res := jsonb_set(v_res, '{last_location}', v_old_last, true);
    END IF;
  END IF;

  -- 3. Lưu snapshot riêng theo nguồn (lũy đẳng: ưu tiên backfill từ v_old_first trước rồi mới tới v_new_first)
  v_sv_first_ok := COALESCE(jsonb_typeof(v_old->'smartvoice_first_location') = 'object' AND (v_old->'smartvoice_first_location') <> '{}'::jsonb, false);
  v_mv_first_ok := COALESCE(jsonb_typeof(v_old->'mvtube_first_location') = 'object' AND (v_old->'mvtube_first_location') <> '{}'::jsonb, false);

  IF NOT v_sv_first_ok THEN
    IF v_old_first IS NOT NULL AND v_old_first_src = 'gps' THEN
      v_res := jsonb_set(v_res, '{smartvoice_first_location}', v_old_first, true);
    ELSIF v_new_first IS NOT NULL AND v_new_first_src = 'gps' THEN
      v_res := jsonb_set(v_res, '{smartvoice_first_location}', v_new_first, true);
    END IF;
  ELSE
    v_res := jsonb_set(v_res, '{smartvoice_first_location}', v_old->'smartvoice_first_location', true);
  END IF;

  IF NOT v_mv_first_ok THEN
    IF v_old_first IS NOT NULL AND v_old_first_src = 'ip' THEN
      v_res := jsonb_set(v_res, '{mvtube_first_location}', v_old_first, true);
    ELSIF v_new_first IS NOT NULL AND v_new_first_src = 'ip' THEN
      v_res := jsonb_set(v_res, '{mvtube_first_location}', v_new_first, true);
    END IF;
  ELSE
    v_res := jsonb_set(v_res, '{mvtube_first_location}', v_old->'mvtube_first_location', true);
  END IF;

  IF v_new_last IS NOT NULL THEN
    IF v_new_last_src = 'gps' THEN
      v_res := jsonb_set(v_res, '{smartvoice_last_location}', v_new_last, true);
    ELSIF v_new_last_src = 'ip' THEN
      v_res := jsonb_set(v_res, '{mvtube_last_location}', v_new_last, true);
    END IF;
  END IF;

  RETURN v_res;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_boxes_merge_metadata_safe(jsonb, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_boxes_merge_metadata_safe(jsonb, jsonb) TO service_role;

-- Cập nhật RPC report_mvtube_box dùng fn_boxes_merge_metadata_safe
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

  IF v_raw_serial IS NOT NULL
     AND lower(v_raw_serial) NOT IN ('unknown', 'none', 'null', 'n/a', '0123456789abcdef', '00000000', 'default')
  THEN
    v_merge_serial := v_raw_serial;
    PERFORM pg_advisory_xact_lock(hashtext('boxes_serial:' || v_merge_serial));
  END IF;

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
      metadata = public.fn_boxes_merge_metadata_safe(boxes.metadata, v_mv_meta)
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
      public.fn_boxes_merge_metadata_safe('{}'::jsonb, v_mv_meta)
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
      metadata = public.fn_boxes_merge_metadata_safe(boxes.metadata, v_mv_meta)
    RETURNING status INTO v_status;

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

-- Cập nhật trigger fn_boxes_merge_dual_app_versions dùng fn_boxes_merge_metadata_safe
CREATE OR REPLACE FUNCTION public.fn_boxes_merge_dual_app_versions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_old_meta       jsonb;
  v_new_meta       jsonb;
  v_meta           jsonb;
  v_ver            text := trim(COALESCE(NEW.app_version_name, ''));
  v_is_mv          boolean := (trim(COALESCE(NEW.app_version_name, '')) ~* '^mvtube');
  v_mv             text;
  v_raw_serial     text := NULLIF(trim(COALESCE(NEW.serial_number, '')), '');
  v_merge_serial   text;
  v_existing       record;
  v_existing_meta  jsonb;
  v_merged_meta    jsonb;
  v_existing_is_sv boolean;
  v_model_in       text := NULLIF(NULLIF(trim(COALESCE(NEW.device_model, '')), ''), 'Unknown');
  v_mfg_in         text := NULLIF(NULLIF(trim(COALESCE(NEW.device_manufacturer, '')), ''), 'Unknown');
  v_andver_in      text := NULLIF(NULLIF(trim(COALESCE(NEW.android_version, '')), ''), 'Unknown');
BEGIN
  NEW.serial_number := v_raw_serial;

  IF v_raw_serial IS NOT NULL
     AND lower(v_raw_serial) NOT IN ('unknown', 'none', 'null', 'n/a', '0123456789abcdef', '00000000', 'default')
  THEN
    v_merge_serial := v_raw_serial;
  END IF;

  v_old_meta := CASE
    WHEN TG_OP = 'UPDATE' AND jsonb_typeof(OLD.metadata) = 'object' THEN OLD.metadata
    ELSE '{}'::jsonb
  END;
  v_new_meta := CASE
    WHEN jsonb_typeof(NEW.metadata) = 'object' THEN NEW.metadata
    ELSE '{}'::jsonb
  END;

  v_meta := public.fn_boxes_merge_metadata_safe(v_old_meta, v_new_meta);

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
      v_merged_meta := public.fn_boxes_merge_metadata_safe(v_existing_meta, v_meta);
      v_existing_is_sv := (
        (COALESCE(v_existing.app_version_name, '') <> '' AND NOT (COALESCE(v_existing.app_version_name, '') ~* '^mvtube'))
        OR (v_existing_meta ? 'smartvoice_version')
      );

      IF v_is_mv AND v_existing_is_sv THEN
        v_merged_meta := jsonb_set(v_merged_meta, '{mvtube_android_id}', to_jsonb(NEW.android_id), true);

        UPDATE public.boxes SET
          last_seen_at = GREATEST(COALESCE(last_seen_at, now()), COALESCE(NEW.last_seen_at, now())),
          metadata     = v_merged_meta
        WHERE id = v_existing.id;
      ELSE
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
