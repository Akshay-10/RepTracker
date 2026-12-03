begin;

create or replace function public.save_workout_session(p_draft jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_id uuid := (p_draft->>'sessionId')::uuid;
  v_day uuid := (p_draft->>'workoutId')::uuid;
  v_session public.workout_sessions%rowtype;
  v_previous jsonb;
  v_previous_revision integer;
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
  v_previous_revision := coalesce((v_previous->>'revision')::integer,0);
  if v_previous_revision > (p_draft->>'revision')::integer then
    raise exception 'A newer workout was saved on another tab. Refresh to restore it before editing.';
  end if;

  if jsonb_typeof(p_draft->'replacedExerciseIds') = 'array' then
    -- A set checked in another tab after the last sync takes priority over a swap.
    if v_previous_revision > coalesce((p_draft->>'syncedRevision')::integer,0) and exists (
      select 1 from public.workout_sets
      where session_id = v_id and completed and (p_draft->'replacedExerciseIds') ? exercise_id::text
        and not ((p_draft->'sets') ? exercise_id::text)
    ) then
      raise exception 'Another tab completed a set for this exercise. Your swap is saved on this device and is waiting to sync.';
    end if;
    delete from public.workout_sets
    where session_id = v_id and (p_draft->'replacedExerciseIds') ? exercise_id::text
      and not ((p_draft->'sets') ? exercise_id::text);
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

notify pgrst, 'reload schema';
commit;
