-- ============================================================================
-- CỘT "an_tich" (jsonb) — án tích của đối tượng dạng mảng, thay cho việc gõ
-- dấu ";" vào 5 cột CHARGE / JUDGMENT / DAYARRES / FREEDAY / DETENTION.
--
-- Chạy MỘT LẦN trong Supabase → SQL Editor của project POPULATION (chạy lại
-- nhiều lần cũng không sao). Phải chạy TRƯỚC khi dùng bản ppv2bat mới, nếu
-- không app báo lỗi "Could not find the 'an_tich' column".
--
-- Mỗi phần tử:
--   {"toi_danh": "...", "thoi_han": "...", "ngay_bat": "dd/mm/yyyy",
--    "ngay_chx": "dd/mm/yyyy", "noi_ch": "..."}
--
-- 5 cột chữ cũ VẪN GIỮ và luôn được trigger đồng bộ hai chiều:
--   • ghi an_tich (app ppv2bat mới)  → trigger dựng lại 5 cột nối bằng ";"
--   • chỉ ghi 5 cột (ppv2web, app cũ) → trigger dựng lại an_tich
-- nên tìm kiếm theo tội danh/ngày bắt, thống kê, trang SQL của ppv2web vẫn
-- chạy như cũ.
-- ============================================================================

alter table public.crime
  add column if not exists an_tich jsonb not null default '[]'::jsonb;

-- Tách 5 chuỗi ";" thành mảng án tích (bỏ phần tử trống hoàn toàn).
create or replace function public.an_tich_tu_chuoi(
  c text, j text, b text, f text, d text
) returns jsonb
language sql immutable as $$
  with a as (
    select string_to_array(coalesce(c, ''), ';') c,
           string_to_array(coalesce(j, ''), ';') j,
           string_to_array(coalesce(b, ''), ';') b,
           string_to_array(coalesce(f, ''), ';') f,
           string_to_array(coalesce(d, ''), ';') d
  ), r as (
    select i,
           btrim(coalesce(a.c[i], '')) toi_danh,
           btrim(coalesce(a.j[i], '')) thoi_han,
           btrim(coalesce(a.b[i], '')) ngay_bat,
           btrim(coalesce(a.f[i], '')) ngay_chx,
           btrim(coalesce(a.d[i], '')) noi_ch
    from a, generate_series(
      1,
      greatest(cardinality(a.c), cardinality(a.j), cardinality(a.b),
               cardinality(a.f), cardinality(a.d))
    ) i
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object('toi_danh', toi_danh, 'thoi_han', thoi_han,
                         'ngay_bat', ngay_bat, 'ngay_chx', ngay_chx,
                         'noi_ch', noi_ch)
      order by i
    ) filter (where toi_danh || thoi_han || ngay_bat || ngay_chx || noi_ch <> ''),
    '[]'::jsonb
  )
  from r
$$;

-- Lấy một trường của mọi phần tử, nối bằng ";" (";" trong giá trị đổi thành ",").
create or replace function public.an_tich_noi(a jsonb, khoa text)
returns text
language sql immutable as $$
  select coalesce(
    string_agg(replace(coalesce(e ->> khoa, ''), ';', ','), ';' order by n),
    ''
  )
  from jsonb_array_elements(
    case when jsonb_typeof(a) = 'array' then a else '[]'::jsonb end
  ) with ordinality x(e, n)
$$;

-- Chuyển dữ liệu cũ (chạy trước khi tạo trigger để không đụng 5 cột cũ).
update public.crime
set an_tich = public.an_tich_tu_chuoi("CHARGE", "JUDGMENT", "DAYARRES",
                                      "FREEDAY", "DETENTION")
where an_tich = '[]'::jsonb;

create or replace function public.crime_dong_bo_an_tich()
returns trigger
language plpgsql as $$
begin
  new.an_tich := coalesce(new.an_tich, '[]'::jsonb);

  if tg_op = 'UPDATE' and new.an_tich is not distinct from old.an_tich then
    -- an_tich không đổi: nếu ai đó sửa 5 cột chữ thì dựng lại an_tich.
    if (new."CHARGE", new."JUDGMENT", new."DAYARRES", new."FREEDAY", new."DETENTION")
       is distinct from
       (old."CHARGE", old."JUDGMENT", old."DAYARRES", old."FREEDAY", old."DETENTION")
    then
      new.an_tich := public.an_tich_tu_chuoi(new."CHARGE", new."JUDGMENT",
        new."DAYARRES", new."FREEDAY", new."DETENTION");
    end if;
    return new;
  end if;

  if tg_op = 'INSERT' and jsonb_array_length(
       case when jsonb_typeof(new.an_tich) = 'array' then new.an_tich else '[]'::jsonb end
     ) = 0 then
    -- Thêm mới không kèm an_tich (ppv2web, app cũ): dựng từ 5 cột.
    new.an_tich := public.an_tich_tu_chuoi(new."CHARGE", new."JUDGMENT",
      new."DAYARRES", new."FREEDAY", new."DETENTION");
    return new;
  end if;

  -- an_tich là nguồn: dựng lại 5 cột chữ rồi chuẩn hoá an_tich theo chúng.
  new."CHARGE"    := public.an_tich_noi(new.an_tich, 'toi_danh');
  new."JUDGMENT"  := public.an_tich_noi(new.an_tich, 'thoi_han');
  new."DAYARRES"  := public.an_tich_noi(new.an_tich, 'ngay_bat');
  new."FREEDAY"   := public.an_tich_noi(new.an_tich, 'ngay_chx');
  new."DETENTION" := public.an_tich_noi(new.an_tich, 'noi_ch');
  new.an_tich := public.an_tich_tu_chuoi(new."CHARGE", new."JUDGMENT",
    new."DAYARRES", new."FREEDAY", new."DETENTION");
  return new;
end
$$;

drop trigger if exists crime_dong_bo_an_tich on public.crime;
create trigger crime_dong_bo_an_tich
  before insert or update on public.crime
  for each row execute function public.crime_dong_bo_an_tich();

-- PostgREST lưu bộ nhớ đệm lược đồ — bảo nó đọc lại để thấy cột mới ngay.
notify pgrst, 'reload schema';

-- Kiểm tra nhanh:
--   select "HOTEN", "CHARGE", an_tich from public.crime
--   where jsonb_array_length(an_tich) > 1 limit 10;
