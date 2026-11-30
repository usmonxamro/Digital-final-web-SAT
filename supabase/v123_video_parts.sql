-- v123: Mock tahlili bir nechta YouTube videodan iborat bo'lishi mumkin (masalan, har bir modul alohida).
-- video_parts = [{ "id": "<11 belgili YouTube id>", "title": "1-qism" }, ...]
-- video_id eski kod uchun birinchi qism bo'lib qoladi.
alter table test_configs add column if not exists video_parts jsonb;
update test_configs set video_parts = jsonb_build_array(jsonb_build_object('id', video_id, 'title', ''))
where video_id is not null and video_parts is null;
