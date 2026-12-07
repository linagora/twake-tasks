CREATE OR REPLACE FUNCTION public.record_board_change(board uuid, task uuid, org text)
 RETURNS void
 LANGUAGE sql
AS $function$
  INSERT INTO task_changes (board_id, task_id, org_id, version, tx)
  SELECT b.id, task, org, b.version, pg_current_xact_id()::text FROM boards b
  WHERE b.id = board AND org IS NOT DISTINCT FROM nullif(current_setting('app.org_id', true), '')
  ON CONFLICT (board_id, task_id) DO UPDATE SET version = excluded.version, tx = excluded.tx
$function$;
