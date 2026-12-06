CREATE OR REPLACE FUNCTION public.track_task_part_change()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  part jsonb := to_jsonb(CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END);
BEGIN
  PERFORM record_board_change(task.board_id, task.id, task.org_id)
  FROM tasks task WHERE task.id = (part ->> TG_ARGV[0])::uuid;
  RETURN NULL;
END
$function$;
