begin;

create or replace function public.apply_tracking_plan(p_user uuid, p_replace boolean)
returns boolean language plpgsql set search_path = public as $$
declare
  v_existing integer;
  v_previous integer;
  v_legacy integer;
  v_same_revision boolean;
  v_day record;
  v_day_id uuid;
  v_count integer;
begin
  perform 1 from public.profiles where id = p_user for update;
  if not found then raise exception 'Your profile is unavailable.'; end if;

  select count(*),
    count(*) filter (where title = (array['Push Strength','Pull Strength','Quad Focus','Push + Biceps','Glutes & Hamstrings','Pull Volume'])[day_of_week]),
    count(*) filter (where created_at = updated_at and (title =
      (array['Chest + Triceps','Back + Biceps','Shoulders + Arms','Chest + Back','Upper Body Hypertrophy','Legs'])[day_of_week]
      or (day_of_week = 6 and title = 'Legs + Abs'))),
    min(updated_at) filter (where day_of_week <> 0) = max(updated_at) filter (where day_of_week <> 0)
    into v_existing, v_previous, v_legacy, v_same_revision
    from public.workout_days where user_id = p_user and active;

  if not coalesce(p_replace, false) and v_existing <> 0 and (v_existing <> 6 or v_legacy <> 6) then
    if v_previous <> 6 or not v_same_revision then return false; end if;
    if exists (select 1 from public.workout_days d where d.user_id = p_user and d.active and d.day_of_week = 0
      and (d.title <> 'Rest day' or exists (select 1 from public.workout_day_exercises w where w.workout_day_id = d.id))) then
      return false;
    end if;
  end if;

  for v_day in select * from (values
    (1, 'Push Strength + Biceps', array['Chest','Shoulders','Triceps','Biceps'], 50, 'strength',
      '[ ["barbell-bench-press",3,5,8,180], ["seated-db-shoulder-press",3,6,10,120], ["incline-db-press",2,8,12,105], ["rope-pushdown",2,10,15,60], ["cable-curl",2,12,15,60], ["cable-crunch",2,10,15,45] ]'::jsonb),
    (2, 'Core Recovery', array['Abs'], 10, 'deload',
      '[ ["dead-bug",2,6,10,45] ]'::jsonb),
    (3, 'Pull Strength', array['Back','Biceps','Rear delts'], 50, 'strength',
      '[ ["neutral-lat-pulldown",3,6,10,120], ["chest-supported-row",3,6,10,120], ["reverse-pec-deck",2,12,18,60], ["ez-bar-curl",3,8,12,75], ["hammer-curl",2,10,15,60], ["hanging-knee-raise",2,8,12,45] ]'::jsonb),
    (4, 'Push Volume', array['Chest','Shoulders','Triceps'], 45, 'hypertrophy',
      '[ ["incline-machine-press",3,8,12,105], ["machine-shoulder-press",2,10,14,90], ["low-high-cable-fly",3,12,15,75], ["machine-lateral-raise",3,12,20,60], ["overhead-cable-extension",2,10,15,75], ["cable-wood-chop",2,8,12,45] ]'::jsonb),
    (5, 'Pull Volume', array['Back','Biceps','Rear delts'], 45, 'hypertrophy',
      '[ ["wide-lat-pulldown",3,10,14,105], ["single-arm-db-row",3,8,12,90], ["face-pull",2,12,18,60], ["preacher-curl",2,10,15,75], ["incline-db-curl",2,10,15,75], ["pallof-press",2,8,12,45] ]'::jsonb),
    (6, 'Legs', array['Quads','Hamstrings','Glutes','Calves'], 55, 'strength',
      '[ ["hack-squat",3,6,10,150], ["romanian-deadlift",3,6,10,150], ["bulgarian-split-squat",2,8,12,105], ["seated-leg-curl",2,10,15,75], ["standing-calf-raise",3,10,15,60], ["reverse-crunch",2,10,15,45] ]'::jsonb),
    (0, 'Rest day', array[]::text[], 0, 'deload', '[]'::jsonb)
  ) as day(day_index, title, groups, duration, block, items)
  where day.day_index <> 0 or exists (select 1 from public.workout_days where user_id = p_user and active and day_of_week = 0) loop
    insert into public.workout_days (user_id, day_of_week, title, muscle_groups, estimated_duration, sort_order, block_type)
    values (p_user, v_day.day_index, v_day.title, v_day.groups, v_day.duration,
      case when v_day.day_index = 0 then 7 else v_day.day_index end, v_day.block)
    on conflict (user_id, day_of_week, active) do update set title=excluded.title, muscle_groups=excluded.muscle_groups,
      estimated_duration=excluded.estimated_duration, sort_order=excluded.sort_order, block_type=excluded.block_type, updated_at=now()
    returning id into v_day_id;

    delete from public.workout_day_exercises where workout_day_id = v_day_id;
    delete from public.planned_exercise_slots where workout_day_id = v_day_id;
    insert into public.workout_day_exercises (workout_day_id, exercise_id, sort_order, sets, reps_min, reps_max, rest_seconds)
    select v_day_id, e.id, p.ordinality, (p.item->>1)::smallint, (p.item->>2)::smallint, (p.item->>3)::smallint, (p.item->>4)::smallint
      from jsonb_array_elements(v_day.items) with ordinality as p(item, ordinality)
      join public.exercises e on e.slug = p.item->>0;
    get diagnostics v_count = row_count;
    if v_count <> jsonb_array_length(v_day.items) then raise exception 'A workout exercise is missing from the catalog.'; end if;
  end loop;
  return true;
end;
$$;
revoke all on function public.apply_tracking_plan(uuid,boolean) from public, authenticated;

do $$
declare v_user uuid;
begin
  for v_user in select distinct user_id from public.workout_days
    where active and title in ('Quad Focus', 'Back + Biceps') order by user_id
  loop
    perform public.apply_tracking_plan(v_user, false);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
commit;
