-- v124: question-images ichidagi ortiqcha nusxalar — hech qayerda ishlatilmagan, lekin aynan bir xil
-- mazmunli (eTag) boshqa fayl ishlatilayotgan rasmlar. Ularni o'chirish hech narsani yo'qotmaydi.
create or replace function public.duplicate_orphan_images()
returns table (name text, size bigint)
language sql
security definer
set search_path = public, storage
as $$
  with refs as (
    select coalesce(image,'')||' '||coalesce(layout::text,'')||' '||coalesce(passage,'')||' '||coalesce(prompt,'')||' '||coalesce(choices::text,'')||' '||coalesce(explanation,'')||' '||coalesce(equations::text,'') t from questions
    union all select coalesce(image,'')||' '||coalesce(prompt,'')||' '||coalesce(choices::text,'')||' '||coalesce(explanation,'')||' '||coalesce(equations::text,'') from question_bank
    union all select coalesce(image,'')||' '||coalesce(layout::text,'')||' '||coalesce(passage,'')||' '||coalesce(prompt,'')||' '||coalesce(choices::text,'')||' '||coalesce(explanation,'') from question_twins
    union all select coalesce(image,'')||' '||coalesce(message,'') from support_messages
    union all select value::text from site_settings
    union all select coalesce(body,'') from notifications
    union all select coalesce(avatar_url,'') from users
    union all select coalesce(suggested,'') from question_flags
    union all select coalesce(review_json::text,'') from skill_drills
    union all select coalesce(data::text,'') from student_reports
  ),
  o as (
    select ob.name, ob.metadata->>'eTag' etag, (ob.metadata->>'size')::bigint size,
      exists (select 1 from refs r where position(ob.name in r.t) > 0) used
    from storage.objects ob where ob.bucket_id = 'question-images'
  )
  select a.name, a.size from o a
  where not a.used and exists (select 1 from o b where b.used and b.etag = a.etag)
$$;
revoke all on function public.duplicate_orphan_images() from public, anon, authenticated;
grant execute on function public.duplicate_orphan_images() to service_role;
