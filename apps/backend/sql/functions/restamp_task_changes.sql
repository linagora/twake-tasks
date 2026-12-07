CREATE OR REPLACE FUNCTION public.restamp_task_changes()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  UPDATE task_changes SET version = NEW.version
  WHERE board_id = NEW.id AND tx = pg_current_xact_id()::text;
  RETURN NULL;
END
$function$;
