begin;

create or replace function public.apply_tracking_plan(p_user uuid, p_replace boolean)
returns boolean language plpgsql set search_path = public as $$
declare
  v_existing integer;
  v_legacy integer;
  v_previous integer;
  v_update_sunday boolean := false;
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
    count(*) filter (where title = (array['Core & Recovery','Push A','Pull A','Legs A','Push B','Pull B','Legs B'])[day_of_week + 1])
    into v_existing, v_legacy, v_previous
    from public.workout_days where user_id = p_user and active;

  if not p_replace and v_existing <> 0 and (v_existing <> 6 or v_legacy <> 6) then
    -- Upgrade just the original recovery template on accounts already using the six-day split.
    if v_existing <> 7 or v_previous <> 7 then return false; end if;
    select exists (
      select 1 from public.workout_days d
      join public.workout_day_exercises w on w.workout_day_id = d.id
      join public.exercises e on e.id = w.exercise_id
      where d.user_id = p_user and d.active and d.day_of_week = 0
        and d.created_at = d.updated_at and d.estimated_duration = 10 and d.block_type = 'deload'
        and e.slug = 'bird-dog' and w.sets = 2 and w.reps_min = 6 and w.reps_max = 8 and w.rest_seconds = 45
        and not exists (select 1 from public.workout_day_exercises other where other.workout_day_id = d.id and other.id <> w.id)
    ) into v_update_sunday;
    if not v_update_sunday then return false; end if;
  end if;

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
    (0, 'Biceps & Core', array['Biceps','Abs'], 15, 'deload',
      '[ ["cable-curl",2,12,15,60], ["bird-dog",2,6,8,45] ]'::jsonb)
  ) as day(day_index, title, groups, duration, block, items)
  where not v_update_sunday or day.day_index = 0 loop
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
    where active and title in ('Back + Biceps', 'Core & Recovery') order by user_id
  loop
    perform public.apply_tracking_plan(v_user, false);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
commit;
