begin;

-- Keep decimal pounds stable after a round trip through canonical kilograms.
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'body_metrics'
    and column_name = 'weight_kg' and numeric_scale < 5) then
    alter table public.body_metrics alter column weight_kg type numeric(8,5);
  end if;
end $$;

insert into public.exercises (slug, name, muscle_group, target_muscle, equipment, movement_pattern) values
  ('barbell-bench-press', 'Barbell Bench Press', 'Chest', 'Mid chest', 'Barbell', 'Horizontal press'),
  ('goblet-squat', 'Goblet Squat', 'Legs', 'Quads and glutes', 'Dumbbell', 'Knee-dominant squat'),
  ('hack-squat', 'Hack Squat', 'Legs', 'Quads and glutes', 'Machine', 'Knee-dominant squat'),
  ('dumbbell-rdl', 'Dumbbell Romanian Deadlift', 'Legs', 'Hamstrings and glutes', 'Dumbbells', 'Hip hinge'),
  ('bulgarian-split-squat', 'Bulgarian Split Squat', 'Legs', 'Quads and glutes', 'Dumbbells', 'Single-leg squat'),
  ('lying-leg-curl', 'Lying Leg Curl', 'Legs', 'Hamstrings', 'Machine', 'Knee flexion'),
  ('standing-calf-raise', 'Standing Calf Raise', 'Legs', 'Calves', 'Machine', 'Plantar flexion'),
  ('cable-curl', 'Cable Curl', 'Biceps', 'Biceps', 'Cable', 'Elbow flexion'),
  ('cable-crunch', 'Cable Crunch', 'Core', 'Abs', 'Cable', 'Spinal flexion'),
  ('reverse-crunch', 'Reverse Crunch', 'Core', 'Abs', 'Bodyweight', 'Spinal flexion'),
  ('dead-bug', 'Dead Bug', 'Core', 'Abs', 'Bodyweight', 'Anti-extension'),
  ('pallof-press', 'Pallof Press', 'Core', 'Obliques', 'Cable', 'Anti-rotation'),
  ('bird-dog', 'Bird Dog', 'Core', 'Abs', 'Bodyweight', 'Anti-extension')
on conflict (slug) do nothing;

create or replace function public.ensure_tracking_plan(p_replace boolean default false)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_existing integer;
  v_legacy integer;
  v_day record;
  v_day_id uuid;
  v_count integer;
begin
  if v_user is null then raise exception 'Sign in to build your workout plan.' using errcode = '42501'; end if;
  perform 1 from public.profiles where id = v_user for update;
  if not found then raise exception 'Your profile is unavailable.'; end if;
  select count(*), count(*) filter (where created_at = updated_at and day_of_week between 1 and 6 and title =
    (array['Chest + Triceps','Back + Biceps','Shoulders + Arms','Chest + Back','Upper Body Hypertrophy',
      case when title = 'Legs + Abs' then 'Legs + Abs' else 'Legs' end])[day_of_week])
    into v_existing, v_legacy from public.workout_days where user_id = v_user and active;
  if not p_replace and v_existing <> 0 and (v_existing <> 6 or v_legacy <> 6) then return false; end if;

  for v_day in select * from (values
    (1, 'Push A', array['Chest','Shoulders','Triceps'], 50, 'strength',
      '[ ["incline-db-press",3,6,10,120], ["seated-db-shoulder-press",3,8,12,105], ["machine-chest-press",3,8,12,90], ["cable-lateral-raise",2,12,16,60], ["rope-pushdown",3,10,15,60], ["cable-crunch",2,10,15,45] ]'::jsonb),
    (2, 'Pull A', array['Back','Biceps','Rear delts'], 50, 'strength',
      '[ ["wide-lat-pulldown",3,8,12,105], ["seated-cable-row",3,8,12,105], ["reverse-pec-deck",2,12,16,60], ["ez-bar-curl",3,8,12,75], ["hammer-curl",2,10,15,60], ["hanging-knee-raise",2,8,12,45] ]'::jsonb),
    (3, 'Legs A', array['Quads','Hamstrings','Glutes','Calves'], 50, 'strength',
      '[ ["leg-press",3,8,12,120], ["romanian-deadlift",3,6,10,150], ["leg-extension",2,10,15,75], ["seated-leg-curl",2,10,15,75], ["standing-calf-raise",3,10,15,60], ["dead-bug",2,6,10,45] ]'::jsonb),
    (4, 'Push B', array['Chest','Shoulders','Triceps'], 45, 'hypertrophy',
      '[ ["flat-db-press",3,8,12,120], ["incline-machine-press",3,8,12,90], ["machine-lateral-raise",3,12,16,60], ["low-high-cable-fly",2,10,15,60], ["overhead-cable-extension",3,10,15,60], ["cable-wood-chop",2,8,12,45] ]'::jsonb),
    (5, 'Pull B', array['Back','Biceps','Rear delts'], 45, 'hypertrophy',
      '[ ["neutral-lat-pulldown",3,8,12,105], ["chest-supported-row",3,8,12,105], ["face-pull",2,12,16,60], ["incline-db-curl",3,8,12,75], ["preacher-curl",2,10,15,60], ["reverse-crunch",2,10,15,45] ]'::jsonb),
    (6, 'Legs B', array['Quads','Hamstrings','Glutes','Calves'], 50, 'hypertrophy',
      '[ ["hack-squat",3,8,12,120], ["walking-lunge",3,8,12,90], ["dumbbell-rdl",3,8,12,105], ["lying-leg-curl",2,10,15,75], ["seated-calf-raise",3,10,15,60], ["pallof-press",2,8,12,45] ]'::jsonb),
    (0, 'Core & Recovery', array['Abs'], 10, 'deload', '[ ["bird-dog",2,6,8,45] ]'::jsonb)
  ) as day(day_index, title, groups, duration, block, items) loop
    insert into public.workout_days (user_id, day_of_week, title, muscle_groups, estimated_duration, sort_order, block_type)
    values (v_user, v_day.day_index, v_day.title, v_day.groups, v_day.duration,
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
revoke all on function public.ensure_tracking_plan(boolean) from public;
grant execute on function public.ensure_tracking_plan(boolean) to authenticated;

create or replace function public.log_body_weight(p_date date, p_weight_kg numeric)
returns table(id uuid, measured_on date, weight_kg numeric) language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_user uuid := auth.uid();
  v_logged public.body_metrics%rowtype;
begin
  if v_user is null then raise exception 'Sign in to save your weight.' using errcode = '42501'; end if;
  if p_date is null or p_date > (now() at time zone 'Asia/Kolkata')::date then
    raise exception 'Choose today or an earlier date.' using errcode = '22023';
  end if;
  if p_weight_kg is null or not (round(p_weight_kg, 5) between 0.01 and 999.99) then
    raise exception 'Enter a valid positive weight.' using errcode = '22023';
  end if;
  perform 1 from public.profiles where profiles.id = v_user for update;
  insert into public.body_metrics (user_id, measured_on, weight_kg) values (v_user, p_date, round(p_weight_kg, 5))
    on conflict (user_id, measured_on) do update set weight_kg = excluded.weight_kg
    returning * into v_logged;
  update public.profiles set current_weight_kg = (
    select m.weight_kg from public.body_metrics m where m.user_id = v_user order by m.measured_on desc limit 1
  ), updated_at = now() where profiles.id = v_user;
  return query select v_logged.id, v_logged.measured_on, v_logged.weight_kg;
end;
$$;
revoke all on function public.log_body_weight(date,numeric) from public;
grant execute on function public.log_body_weight(date,numeric) to authenticated;

notify pgrst, 'reload schema';
commit;
