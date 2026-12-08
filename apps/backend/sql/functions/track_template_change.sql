CREATE OR REPLACE FUNCTION public.track_template_change()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  PERFORM record_board_change(task.board_id, task.id, task.org_id)
  FROM tasks task WHERE task.template_id = NEW.id;
  RETURN NULL;
END
$function$;
