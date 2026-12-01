begin;

insert into public.exercises (slug, name, muscle_group, target_muscle, equipment, movement_pattern, form_tips) values
  ('machine-shoulder-press', 'Machine Shoulder Press', 'Shoulders', 'Front delts', 'Machine', 'Vertical press', 'Adjust the seat so the handles start near shoulder height.'),
  ('pull-up', 'Pull-Up', 'Back', 'Lats', 'Pull-up bar', 'Vertical pull', 'Pull smoothly from a controlled hang, without kicking.'),
  ('barbell-hip-thrust', 'Barbell Hip Thrust', 'Legs', 'Glutes', 'Barbell', 'Hip extension', 'Pause at the top with ribs down and finish by squeezing the glutes.'),
  ('dumbbell-glute-bridge', 'Dumbbell Glute Bridge', 'Legs', 'Glutes', 'Dumbbell', 'Hip extension', 'Drive through the heels and stop when your hips are in line with your torso.'),
  ('pec-deck', 'Pec Deck Fly', 'Chest', 'Mid chest', 'Machine', 'Chest adduction', 'Keep a soft bend in your elbows and control the return.'),
  ('single-leg-extension', 'Single-Leg Extension', 'Legs', 'Quads', 'Machine', 'Knee extension', 'Keep your hips against the seat and lower the pad slowly.')
on conflict (slug) do nothing;

create or replace function public.apply_tracking_plan(p_user uuid, p_replace boolean)
returns boolean language plpgsql set search_path = public as $$
declare
  v_existing integer;
  v_legacy integer;
  v_previous integer;
  v_update_existing boolean := false;
  v_day record;
  v_day_id uuid;
  v_count integer;
begin
  perform 1 from public.profiles where id = p_user for update;
  if not found then raise exception 'Your profile is unavailable.'; end if;

  select count(*),
    count(*) filter (where created_at = updated_at and day_of_week between 1 and 6 and (
      title = (array['Chest + Triceps','Back + Biceps','Shoulders + Arms','Chest + Back','Upper Body Hypertrophy','Legs'])[day_of_week]
      or (day_of_week = 6 and title = 'Legs + Abs'))),
    count(*) filter (where title = (array['Core & Recovery','Push A','Pull A','Legs A','Push B','Pull B','Legs B'])[day_of_week + 1]
      or (day_of_week = 0 and title = 'Biceps & Core'))
    into v_existing, v_legacy, v_previous
    from public.workout_days where user_id = p_user and active;

  if not p_replace and v_existing <> 0 and (v_existing <> 6 or v_legacy <> 6) then
    -- Match the earlier default split and its original Sunday prescription.
    if v_existing <> 7 or v_previous <> 7 then return false; end if;
    select exists (
      select 1 from public.workout_days d
      cross join lateral (select jsonb_agg(jsonb_build_array(e.slug,w.sets,w.reps_min,w.reps_max,w.rest_seconds) order by w.sort_order) items
        from public.workout_day_exercises w join public.exercises e on e.id = w.exercise_id where w.workout_day_id = d.id) sunday
      where d.user_id = p_user and d.active and d.day_of_week = 0
        and d.block_type = 'deload' and (
          (d.title = 'Core & Recovery' and d.created_at = d.updated_at and d.estimated_duration = 10
            and sunday.items = '[["bird-dog",2,6,8,45]]'::jsonb)
          or (d.title = 'Biceps & Core' and d.estimated_duration = 15
            and sunday.items = '[["cable-curl",2,12,15,60],["bird-dog",2,6,8,45]]'::jsonb))
    ) into v_update_existing;
    if not v_update_existing then return false; end if;
  end if;

  for v_day in select * from (values
    (1, 'Push Strength', array['Chest','Shoulders','Triceps'], 50, 'strength',
      '[ ["barbell-bench-press",3,5,8,180], ["seated-db-shoulder-press",3,6,10,120], ["incline-db-press",2,8,12,105], ["cable-lateral-raise",2,12,20,60], ["rope-pushdown",2,10,15,60], ["cable-crunch",2,10,15,45] ]'::jsonb),
    (2, 'Pull Strength', array['Back','Biceps','Rear delts'], 50, 'strength',
      '[ ["neutral-lat-pulldown",3,6,10,120], ["chest-supported-row",3,6,10,120], ["reverse-pec-deck",2,12,18,60], ["ez-bar-curl",3,8,12,75], ["hammer-curl",2,10,15,60], ["hanging-knee-raise",2,8,12,45] ]'::jsonb),
    (3, 'Quad Focus', array['Quads','Glutes','Hamstrings','Calves'], 50, 'strength',
      '[ ["hack-squat",3,6,10,150], ["bulgarian-split-squat",3,8,12,105], ["seated-leg-curl",2,10,15,75], ["leg-extension",2,12,18,60], ["standing-calf-raise",3,10,15,60], ["dead-bug",2,6,10,45] ]'::jsonb),
    (4, 'Push + Biceps', array['Chest','Shoulders','Triceps','Biceps'], 45, 'hypertrophy',
      '[ ["incline-machine-press",3,8,12,105], ["low-high-cable-fly",3,12,15,75], ["machine-lateral-raise",3,12,20,60], ["overhead-cable-extension",2,10,15,75], ["cable-curl",2,12,15,60], ["cable-wood-chop",2,8,12,45] ]'::jsonb),
    (5, 'Glutes & Hamstrings', array['Glutes','Hamstrings','Quads','Calves'], 55, 'hypertrophy',
      '[ ["romanian-deadlift",3,6,10,150], ["leg-press",3,10,15,120], ["barbell-hip-thrust",2,8,12,90], ["lying-leg-curl",2,10,15,75], ["seated-calf-raise",3,12,18,60], ["reverse-crunch",2,10,15,45] ]'::jsonb),
    (6, 'Pull Volume', array['Back','Biceps','Rear delts'], 45, 'hypertrophy',
      '[ ["wide-lat-pulldown",3,10,14,105], ["single-arm-db-row",3,8,12,90], ["face-pull",2,12,18,60], ["preacher-curl",2,10,15,75], ["incline-db-curl",2,10,15,75], ["pallof-press",2,8,12,45] ]'::jsonb),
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

create or replace function public.ensure_tracking_plan(p_replace boolean default false)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'Sign in to build your workout plan.' using errcode = '42501'; end if;
  return public.apply_tracking_plan(v_user, p_replace);
end;
$$;
revoke all on function public.ensure_tracking_plan(boolean) from public;
grant execute on function public.ensure_tracking_plan(boolean) to authenticated;

-- Upgrade persisted templates before anyone next opens the tracker.
do $$
declare v_user uuid;
begin
  for v_user in select distinct user_id from public.workout_days
    where active and title in ('Back + Biceps', 'Core & Recovery', 'Biceps & Core') order by user_id
  loop
    perform public.apply_tracking_plan(v_user, false);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
commit;
