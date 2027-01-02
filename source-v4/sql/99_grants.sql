-- =====================================================================
--  الجزء 99: الصلاحيات النهائية (يعمل دائماً آخراً، بعد كل ملفات الميزات). الافتراضي: لا أحد يستدعي شيئاً.
--  فقط الدوال المذكورة أدناه تُفتح، والجداول لا يصل إليها المتصفح مباشرة أبداً.
-- =====================================================================
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated, public;
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
grant usage on schema public to anon, authenticated;

do $$
declare
  f record;
  v_public text[] := array['home_data','search_manga','get_manga','get_chapter','track_view','list_comments','get_publisher','get_profile',
                           'submit_report','signup_status','site_info','health','continue_reading',
                           'reel_list','reel_get','reel_view','reel_comments','pro_info','_pre_request'];
  v_users text[] := array['my_profile','update_profile','rate_manga','unrate_manga','add_comment','edit_comment','delete_comment','delete_my_account','like_comment',
                          'lib_set','lib_list','progress_save','follow_toggle','notif_list','notif_read','request_publisher',
                          'pub_dashboard','pub_save_manga','pub_submit_manga','pub_delete_manga','pub_manga_detail',
                          'pub_save_chapter','pub_get_chapter','pub_set_pages','pub_submit_chapter','pub_delete_chapter','pub_add_chapters','face_ref_set','face_ref_delete','face_challenge','face_recover',
                          'rev_queue','rev_detail','rev_decide','rev_history','archive_list','archive_restore','archive_purge',
                          'report_list','report_set_status','comment_mod_list','comment_hide','comment_unhide',
                          'admin_users','admin_set_role','admin_suspend','invite_create','invite_list','invite_revoke',
                          'pubreq_list','pubreq_decide','settings_get','settings_set','genre_set','admin_publishers','trust_override',
                          'admin_manga_list','admin_manga_action','admin_chapter_action','audit_list','admin_stats','admin_health',
                          'dm_start','dm_list','dm_messages','dm_send','dm_delete_message','dm_clear','user_block','block_list',
                          'reel_publish','reel_like','reel_delete','reel_hide','reel_unhide','reel_limits','reel_comment_add',
                          'dm_edit_message','dm_search','owner_import_manga','manga_set_rating','admin_set_age','owner_quick_start','owner_quick_finish',
                          'pro_redeem','pro_request','pro_admin','pro_decide','pro_codes_create','pro_code_revoke','pro_grant','manga_set_pro',
                          'manga_set_rights','manga_rights','rights_list','owner_import_licensed',
                          'age_face_check','gift_mine','gift_seen','gift_admin','gift_config','gift_grant',
                          'device_status','device_verify','device_enroll','device_list','device_revoke','device_code','owner_set_password',
                          'ai_todo','ai_status','ai_note_list','ai_note_action','ai_requeue','ai_key_set','ai_key_clear','ai_key_status'];
  v_storage text[] := array['_st_can_read','_st_can_write','_st_can_delete'];
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' loop
    if f.proname = any(v_public) then
      execute format('grant execute on function %s to anon, authenticated', f.sig);
    elsif f.proname = any(v_users) then
      execute format('grant execute on function %s to authenticated', f.sig);
    elsif f.proname = any(v_storage) then
      execute format('grant execute on function %s to anon, authenticated', f.sig);
    end if;
  end loop;
end $$;
-- دوال الخدمة (تستدعيها دوال Edge بمفتاح service_role فقط: signup_gate و ai_claim و ai_finish ...). في Supabase لا يحصل service_role
-- تلقائياً على صلاحية تنفيذ دوال أنشأها postgres، فتُمنح له صراحةً (هو أصلاً يتجاوز كل قيود الجداول). المتصفح (anon/authenticated) لا يصله شيء.
grant usage on schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant execute on functions to service_role;
-- دوال التخزين تعمل باسم المستخدم داخل سياسات storage، فتحتاج أن تصل لـ auth.uid()
grant usage on schema extensions to anon, authenticated;

-- أعد تحميل مخطط الواجهة البرمجية حتى تظهر الدوال فوراً
notify pgrst, 'reload schema';
