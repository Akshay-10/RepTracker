begin;

insert into public.exercises (slug, name, muscle_group, target_muscle, equipment, movement_pattern,
  difficulty, joint_stress_level, fatigue_level, form_tips) values
  ('wall-slide', 'Wall Slide', 'Shoulders', 'Scapular control', 'Wall', 'Shoulder elevation',
    'beginner', 'low', 'low', 'Slide your forearms up the wall slowly. Keep your ribs down and use a comfortable range.'),
  ('wall-angel', 'Wall Angel', 'Shoulders', 'Scapular control', 'Wall', 'Shoulder elevation',
    'beginner', 'low', 'low', 'Move slowly and avoid forcing your arms to touch the wall.'),
  ('band-external-rotation', 'Band External Rotation', 'Shoulders', 'Rotator cuff', 'Resistance band', 'Shoulder external rotation',
    'beginner', 'low', 'low', 'Use a light band. Keep your bent elbow at your side as you rotate the forearm outward.'),
  ('side-lying-db-external-rotation', 'Side-Lying Dumbbell External Rotation', 'Shoulders', 'Rotator cuff', 'Dumbbell', 'Shoulder external rotation',
    'beginner', 'low', 'low', 'Use a very light dumbbell. Keep your top elbow against your side and lower slowly.'),
  ('scapular-push-up', 'Scapular Push-Up', 'Shoulders', 'Serratus anterior', 'Bodyweight', 'Scapular protraction',
    'beginner', 'low', 'low', 'Keep your elbows straight and let your shoulder blades move as you push the floor away.'),
  ('wall-scapular-push-up', 'Wall Scapular Push-Up', 'Shoulders', 'Serratus anterior', 'Wall', 'Scapular protraction',
    'beginner', 'low', 'low', 'Place your hands on the wall at shoulder height and keep your elbows straight as your shoulder blades move.')
on conflict (slug) do nothing;

create or replace function public.add_light_tuesday(p_user uuid)
returns boolean language plpgsql set search_path = public as $$
declare
  v_day_id uuid;
  v_ab_row_id uuid;
  v_count integer;
begin
  perform 1 from public.profiles where id = p_user for update;
  if not found then return false; end if;
  if (select count(*) from public.workout_days d where d.user_id = p_user and d.active and
    d.title = (array['Push Strength + Biceps','Core Recovery','Pull Strength','Push Volume','Pull Volume','Legs'])[d.day_of_week]) <> 6 then
    return false;
  end if;

  select d.id, w.id into v_day_id, v_ab_row_id
  from public.workout_days d
  join public.workout_day_exercises w on w.workout_day_id = d.id
  join public.exercises e on e.id = w.exercise_id
  where d.user_id = p_user and d.active and d.day_of_week = 2 and d.title = 'Core Recovery'
    and d.estimated_duration = 10 and d.block_type = 'deload' and w.sort_order = 1
    and e.slug = 'dead-bug' and w.sets = 2 and w.reps_min = 6 and w.reps_max = 10 and w.rest_seconds = 45
    and not exists (select 1 from public.workout_day_exercises extra where extra.workout_day_id = d.id and extra.id <> w.id);
  if not found then return false; end if;

  update public.workout_day_exercises set sort_order = 4 where id = v_ab_row_id;
  insert into public.workout_day_exercises (workout_day_id, exercise_id, sort_order, sets, reps_min, reps_max, rest_seconds)
  select v_day_id, e.id, item.sort_order, 2, item.reps_min, item.reps_max, 45
  from (values ('wall-slide', 1, 8, 12), ('band-external-rotation', 2, 12, 15), ('scapular-push-up', 3, 8, 12))
    as item(slug, sort_order, reps_min, reps_max)
  join public.exercises e on e.slug = item.slug;
  get diagnostics v_count = row_count;
  if v_count <> 3 then raise exception 'A Tuesday exercise is missing from the catalog.'; end if;

  update public.workout_days set title = 'Light Shoulders & Core', muscle_groups = array['Shoulders','Abs'],
    estimated_duration = 20, updated_at = now() where id = v_day_id;
  return true;
end;
$$;
revoke all on function public.add_light_tuesday(uuid) from public, authenticated;

create or replace function public.ensure_tracking_plan(p_replace boolean default false)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_applied boolean;
  v_tuesday_updated boolean;
begin
  if v_user is null then raise exception 'Sign in to build your workout plan.' using errcode = '42501'; end if;
  v_applied := public.apply_tracking_plan(v_user, p_replace);
  v_tuesday_updated := public.add_light_tuesday(v_user);
  return v_applied or v_tuesday_updated;
end;
$$;
revoke all on function public.ensure_tracking_plan(boolean) from public;
grant execute on function public.ensure_tracking_plan(boolean) to authenticated;

do $$
declare v_user uuid;
begin
  for v_user in select distinct user_id from public.workout_days
    where active and day_of_week = 2 and title = 'Core Recovery' order by user_id
  loop
    perform public.add_light_tuesday(v_user);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
commit;
