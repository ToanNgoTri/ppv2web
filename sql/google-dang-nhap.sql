-- Đăng nhập Google cho ppv2bat (dự án POPULATION). Chạy SAU can-bo-admin.sql.
-- Tài khoản tạo qua Google không có meta ho_ten/don_vi như form Đăng ký →
-- lấy họ tên từ Google (full_name / name); đơn vị để trống, người dùng chọn ở
-- Cài đặt (màn Chờ duyệt). Vẫn luôn chờ duyệt như cũ.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_dv   text  := nullif(trim(v_meta ->> 'don_vi'), '');
  v_cv   text  := coalesce(nullif(trim(v_meta ->> 'chuc_vu'), ''), 'Cán bộ');
  v_ten  text  := left(coalesce(
    nullif(trim(v_meta ->> 'ho_ten'), ''),
    nullif(trim(v_meta ->> 'full_name'), ''),
    nullif(trim(v_meta ->> 'name'), '')
  ), 100);
begin
  if v_dv is not null and not exists (select 1 from public.don_vi where id = v_dv) then
    v_dv := null;
  end if;
  if v_cv not in ('Trưởng CA', 'Phó Trưởng CA', 'Cán bộ', 'Cán bộ (admin)') then
    v_cv := 'Cán bộ';
  end if;
  -- Đơn vị đã có người giữ chức này → Cán bộ (app đã chặn trước).
  if v_cv in ('Trưởng CA', 'Cán bộ (admin)') and exists (
    select 1 from public.profiles
    where don_vi = v_dv and chuc_vu = v_cv and is_active
  ) then
    v_cv := 'Cán bộ';
  end if;
  -- Chức vụ chỉ là ĐỀ NGHỊ: luôn chờ duyệt.
  insert into public.profiles (id, email, ho_ten, don_vi, chuc_vu, is_active)
  values (new.id, new.email, v_ten, v_dv, v_cv, false)
  on conflict (id) do nothing;
  return new;
end;
$$;
