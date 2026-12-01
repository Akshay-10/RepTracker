-- Run after schema.sql and bootstrap.sql. Safe to rerun.
begin;
-- Keep fractional-pound inputs stable after converting to normalized kg.
alter table public.workout_sets alter column weight type numeric(10,5);

create or replace function public.save_workout_session(p_draft jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_id uuid := (p_draft->>'sessionId')::uuid;
  v_day uuid := (p_draft->>'workoutId')::uuid;
  v_session public.workout_sessions%rowtype;
  v_previous jsonb;
  v_set jsonb;
  v_exercise text;
begin
  if v_user is null or p_draft->>'userId' is distinct from v_user::text then
    raise exception 'Sign in again to save your workout.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.workout_days where id = v_day and user_id = v_user) then
    raise exception 'This workout is no longer in your plan.';
  end if;
  if jsonb_typeof(p_draft->'sets') is distinct from 'object' or
     coalesce((p_draft->>'revision')::integer, -1) < 0 then
    raise exception 'Invalid workout draft.';
  end if;
  insert into public.workout_sessions(id,user_id,workout_day_id,started_at,status)
  values(v_id,v_user,v_day,least(now(),to_timestamp((p_draft->>'startedAt')::double precision / 1000)),'active')
  on conflict(id) do nothing;
  select * into v_session from public.workout_sessions where id = v_id for update;
  if v_session.user_id is distinct from v_user or v_session.workout_day_id is distinct from v_day then
    raise exception 'Workout session not found.' using errcode = '42501';
  end if;
  if v_session.status <> 'active' then
    raise exception 'This session has ended. Open a new workout to continue.';
  end if;
  begin v_previous := v_session.notes::jsonb; exception when others then v_previous := null; end;
  if coalesce((v_previous->>'revision')::integer,0) > (p_draft->>'revision')::integer then
    raise exception 'A newer workout was saved on another tab. Refresh to restore it before editing.';
  end if;
  for v_exercise, v_set in select key, value from jsonb_each(p_draft->'sets') loop
    if jsonb_typeof(v_set) <> 'array' or jsonb_array_length(v_set) > 10 then raise exception 'Invalid workout sets.'; end if;
    for v_set in select value from jsonb_array_elements(v_set) loop
      if v_set->>'exerciseId' <> v_exercise or (v_set->>'setNumber')::integer not between 1 and 10 or
         (v_set->>'weight')::numeric not between 0 and 99999 or
         (v_set->>'reps')::integer not between 0 and 1000 or
         ((v_set->>'completed')::boolean and (v_set->>'reps')::integer < 1) then
        raise exception 'Check the weight and reps for each completed set.';
      end if;
      insert into public.workout_sets(session_id,exercise_id,set_number,weight,reps,completed)
      values(v_id,v_exercise::uuid,(v_set->>'setNumber')::smallint,round((v_set->>'weight')::numeric,5),
        (v_set->>'reps')::smallint,(v_set->>'completed')::boolean)
      on conflict(session_id,exercise_id,set_number) do update set
        weight=excluded.weight,reps=excluded.reps,completed=excluded.completed;
    end loop;
  end loop;
  update public.workout_sessions set notes = (p_draft || jsonb_build_object('syncedRevision',(p_draft->>'revision')::integer))::text where id=v_id;
end;
$$;
revoke all on function public.save_workout_session(jsonb) from public;
grant execute on function public.save_workout_session(jsonb) to authenticated;

create or replace function public.finish_workout_session(p_session_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_session public.workout_sessions%rowtype;
begin
  select * into v_session from public.workout_sessions where id=p_session_id and user_id=v_user for update;
  if not found then raise exception 'Workout session not found.' using errcode='42501'; end if;
  if v_session.status='completed' then return; end if;
  if v_session.status<>'active' then raise exception 'This workout has ended.'; end if;
  if not exists(select 1 from public.workout_sets where session_id=p_session_id and completed and reps>0) then
    raise exception 'Complete at least one set before finishing.';
  end if;
  update public.workout_sessions set status='completed',completed_at=now(),
    duration_minutes=least(360,greatest(1,round(extract(epoch from(now()-started_at))/60)))::smallint
    where id=p_session_id;
  insert into public.personal_records(user_id,exercise_id,workout_set_id,record_type,weight,reps,estimated_1rm,achieved_at)
  select v_user,best.exercise_id,best.id,'estimated_1rm',best.weight,best.reps,
    round(best.weight*(1+best.reps::numeric/30),2),now()
  from(select distinct on(ws.exercise_id) ws.id,ws.exercise_id,ws.weight,ws.reps
    from public.workout_sets ws where ws.session_id=p_session_id and ws.completed and ws.reps>0
    order by ws.exercise_id,(ws.weight*(1+ws.reps::numeric/30)) desc) best
  where best.weight>0 and not exists(select 1 from public.personal_records pr where pr.user_id=v_user
    and pr.exercise_id=best.exercise_id and coalesce(pr.estimated_1rm,0)>=round(best.weight*(1+best.reps::numeric/30),2));
end;
$$;
revoke all on function public.finish_workout_session(uuid) from public;
grant execute on function public.finish_workout_session(uuid) to authenticated;

create or replace function public.update_workout_plan_day(p_day_id uuid,p_plan jsonb)
returns void language plpgsql security definer set search_path=public as $$
declare
  v_user uuid:=auth.uid(); v_item jsonb; v_ex public.exercises%rowtype; v_slot uuid;
  v_count integer:=0; v_abs integer:=0; v_groups text[]:='{}'; v_day integer;
begin
  perform 1 from public.workout_days where id=p_day_id and user_id=v_user for update;
  if not found then raise exception 'Workout not found.' using errcode='42501'; end if;
  v_day:=(p_plan->>'dayOfWeek')::integer;
  if length(trim(p_plan->>'title')) not between 1 and 80 or v_day not between 0 and 6 or
     (p_plan->>'duration')::integer not between 15 and 180 or jsonb_typeof(p_plan->'exercises')<>'array' or
     jsonb_array_length(p_plan->'exercises') not between 2 and 6 then raise exception 'Check your workout name, day, duration, and exercises.'; end if;
  if exists(select 1 from public.workout_days where user_id=v_user and active and day_of_week=v_day and id<>p_day_id) then
    raise exception 'Another workout is scheduled on that day. Choose a free day.';
  end if;
  if (select count(distinct value->>'exerciseId') from jsonb_array_elements(p_plan->'exercises'))<>jsonb_array_length(p_plan->'exercises') then
    raise exception 'Each exercise can only appear once.';
  end if;
  -- Template edits leave every logged session and its exercise snapshot intact.
  delete from public.workout_day_exercises where workout_day_id=p_day_id;
  delete from public.planned_exercise_slots where workout_day_id=p_day_id;
  for v_item in select value from jsonb_array_elements(p_plan->'exercises') loop
    select * into v_ex from public.exercises where id=(v_item->>'exerciseId')::uuid;
    if not found then raise exception 'Choose an exercise from the library.'; end if;
    if (v_item->>'sets')::integer not between 1 and 10 or (v_item->>'repMin')::integer not between 1 and 100 or
       (v_item->>'repMax')::integer not between (v_item->>'repMin')::integer and 100 or
       (v_item->>'rest')::integer not between 15 and 600 then raise exception 'Check your sets, rep range, and rest time.'; end if;
    if lower(v_ex.muscle_group) in('core','abs','abdominals') then v_abs:=v_abs+1; end if;
    v_count:=v_count+1; v_groups:=array_append(v_groups,v_ex.muscle_group);
    insert into public.planned_exercise_slots(workout_day_id,slot_name,muscle_group,movement_pattern,angle_focus,priority,sets,reps_min,reps_max,rest_seconds,sort_order)
      values(p_day_id,v_ex.name,v_ex.muscle_group,v_ex.movement_pattern,coalesce(v_ex.angle_focus,v_ex.target_muscle),
        case when v_count=1 then 'main' else 'accessory' end,(v_item->>'sets')::smallint,(v_item->>'repMin')::smallint,
        (v_item->>'repMax')::smallint,(v_item->>'rest')::smallint,v_count) returning id into v_slot;
    insert into public.workout_day_exercises(workout_day_id,slot_id,exercise_id,sort_order,sets,reps_min,reps_max,rest_seconds,notes)
      values(p_day_id,v_slot,v_ex.id,v_count,(v_item->>'sets')::smallint,(v_item->>'repMin')::smallint,
        (v_item->>'repMax')::smallint,(v_item->>'rest')::smallint,'Customized by you.');
  end loop;
  if v_abs<>1 or v_count-v_abs>5 then raise exception 'Choose up to five main exercises and exactly one abs exercise.'; end if;
  update public.workout_days set title=trim(p_plan->>'title'),day_of_week=v_day,sort_order=case when v_day=0 then 7 else v_day end,
    estimated_duration=(p_plan->>'duration')::smallint,muscle_groups=array(select distinct unnest(v_groups)),updated_at=now() where id=p_day_id;
end;
$$;
revoke all on function public.update_workout_plan_day(uuid,jsonb) from public;
grant execute on function public.update_workout_plan_day(uuid,jsonb) to authenticated;

-- Bring existing active templates to five main movements plus one daily abs slot.
-- Only template rows change; workout_sessions, workout_sets and records are preserved.
do $$
declare v_day record; v_row record; v_main integer; v_abs integer; v_order integer; v_core uuid;
begin
  select id into v_core from public.exercises where slug='hanging-knee-raise';
  for v_day in select id,title from public.workout_days where active loop
    v_main:=0; v_abs:=0; v_order:=0;
    for v_row in select w.id,w.slot_id,e.muscle_group from public.workout_day_exercises w join public.exercises e on e.id=w.exercise_id where w.workout_day_id=v_day.id order by w.sort_order loop
      if lower(v_row.muscle_group) in('core','abs','abdominals') then v_abs:=v_abs+1; else v_main:=v_main+1; end if;
      if (lower(v_row.muscle_group) in('core','abs','abdominals') and v_abs>1) or
         (lower(v_row.muscle_group) not in('core','abs','abdominals') and v_main>5) then
        delete from public.workout_day_exercises where id=v_row.id;
        delete from public.planned_exercise_slots where id=v_row.slot_id;
      end if;
    end loop;
    update public.workout_day_exercises set sort_order=-sort_order where workout_day_id=v_day.id;
    for v_row in select w.id,e.muscle_group from public.workout_day_exercises w join public.exercises e on e.id=w.exercise_id where w.workout_day_id=v_day.id order by case when lower(e.muscle_group) in('core','abs','abdominals') then 1 else 0 end,-w.sort_order loop
      v_order:=v_order+1; update public.workout_day_exercises set sort_order=v_order where id=v_row.id;
    end loop;
    if v_abs=0 and v_core is not null then
      insert into public.workout_day_exercises(workout_day_id,exercise_id,sort_order,sets,reps_min,reps_max,rest_seconds,notes)
      values(v_day.id,v_core,v_order+1,3,10,15,45,'Daily abs finisher.');
    end if;
    update public.workout_days set title=replace(v_day.title,'Legs + Abs','Legs'),muscle_groups=
      array(select distinct e.muscle_group from public.workout_day_exercises w join public.exercises e on e.id=w.exercise_id where w.workout_day_id=v_day.id) where id=v_day.id;
  end loop;
end;
$$;

notify pgrst,'reload schema';
commit;
