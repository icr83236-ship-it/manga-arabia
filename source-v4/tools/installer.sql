-- عالم المانجا: يسحب ملفات قاعدة البيانات من مستودعك وينفذها بالترتيب داخل عملية واحدة (إما تنجح كلها أو لا يتغير شيء)
create extension if not exists http with schema extensions;
do $$
declare f text; r record;
begin
  begin perform extensions.http_set_curlopt('CURLOPT_TIMEOUT', '60'); exception when others then null; end;
  foreach f in array array['01_core','02_helpers','03_auth','04_public','05_user','06_publisher','07_review','08_admin','09_storage','11_v41_messages','12_v41_reels','13_v41_ai','14_v42_import','15_v43_layers','16_v44_quick','17_v45_pro','18_v50_rights','19_v51_welcome','20_owner_lock','21_v503_bulk','22_v504_face','99_grants'] loop
    select * into r from extensions.http_get('__BASE__' || f || '.sql');
    if r.status <> 200 or r.content is null or length(r.content) < 500 then
      raise exception 'تعذر تحميل الملف % (رمز %)', f, r.status;
    end if;
    execute r.content;
    raise notice 'تم تثبيت %', f;
  end loop;
end $$;
