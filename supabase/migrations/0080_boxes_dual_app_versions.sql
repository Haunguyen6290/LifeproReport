-- 0080_boxes_dual_app_versions.sql
-- Khi 1 Android Box cài cả 2 app SmartVOICE và MVtube (cùng android_id):
-- Trigger BEFORE INSERT OR UPDATE tự động:
--   1. Gộp metadata cũ + mới (không cho app này xóa mất dữ liệu metadata của app kia,
--      giữ nguyên bluetooth_name, device_name, mvtube_version, smartvoice_version...).
--   2. Tự ghi tách phiên bản SmartVOICE vào metadata.smartvoice_version và
--      phiên bản MVtube vào metadata.mvtube_version (không cần sửa code 2 app Android).

create or replace function public.fn_boxes_merge_dual_app_versions()
returns trigger
language plpgsql
as $$
declare
  v_old_meta jsonb := case when tg_op = 'UPDATE' then coalesce(old.metadata, '{}'::jsonb) else '{}'::jsonb end;
  v_new_meta jsonb := coalesce(new.metadata, '{}'::jsonb);
  v_meta     jsonb;
  v_ver      text  := trim(coalesce(new.app_version_name, ''));
  v_mv       text;
begin
  -- Gộp metadata: giữ key cũ không có trong bản ghi mới, cập nhật key mới
  v_meta := v_old_meta || v_new_meta;

  if v_ver ~* '^mvtube' then
    -- Bản đẩy từ MVtube: lưu mvtube_version, giữ nguyên smartvoice_version cũ nếu có
    v_mv := coalesce(
      nullif(trim(v_new_meta->>'mvtube_version'), ''),
      nullif(trim(regexp_replace(v_ver, '^mvtube\s*v?', '', 'i')), '')
    );
    if v_mv is not null then
      v_meta := jsonb_set(v_meta, '{mvtube_version}', to_jsonb(v_mv), true);
    end if;
    if new.app_version_code is not null then
      v_meta := jsonb_set(v_meta, '{mvtube_build}', to_jsonb(new.app_version_code), true);
    end if;
  elsif v_ver <> '' then
    -- Bản đẩy từ SmartVOICE: lưu smartvoice_version, giữ nguyên mvtube_version cũ nếu có
    v_meta := jsonb_set(v_meta, '{smartvoice_version}', to_jsonb(regexp_replace(v_ver, '^v', '', 'i')), true);
    if new.app_version_code is not null then
      v_meta := jsonb_set(v_meta, '{smartvoice_build}', to_jsonb(new.app_version_code), true);
    end if;
  end if;

  new.metadata := v_meta;
  return new;
end;
$$;

drop trigger if exists trg_boxes_merge_dual_app_versions on public.boxes;
create trigger trg_boxes_merge_dual_app_versions
before insert or update on public.boxes
for each row
execute function public.fn_boxes_merge_dual_app_versions();

-- Backfill dữ liệu hiện có trong bảng boxes
update public.boxes
set metadata = jsonb_set(
  coalesce(metadata, '{}'::jsonb),
  '{smartvoice_version}',
  to_jsonb(regexp_replace(trim(app_version_name), '^v', '', 'i')),
  true
)
where nullif(trim(app_version_name), '') is not null
  and trim(app_version_name) !~* '^mvtube'
  and nullif(trim(coalesce(metadata->>'smartvoice_version', '')), '') is null;

update public.boxes
set metadata = jsonb_set(
  coalesce(metadata, '{}'::jsonb),
  '{mvtube_version}',
  to_jsonb(trim(regexp_replace(trim(app_version_name), '^mvtube\s*v?', '', 'i'))),
  true
)
where trim(coalesce(app_version_name, '')) ~* '^mvtube'
  and nullif(trim(coalesce(metadata->>'mvtube_version', '')), '') is null;
