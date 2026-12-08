CREATE OR REPLACE FUNCTION public.record_board_change(board uuid, task uuid, org text)
 RETURNS void
 LANGUAGE sql
AS $function$
  INSERT INTO task_changes (board_id, task_id, org_id, version, tx)
  SELECT b.id, task, org, b.version, pg_current_xact_id()::text FROM boards b
  WHERE b.id = board AND org IS NOT DISTINCT FROM nullif(current_setting('app.org_id', true), '')
  ON CONFLICT (board_id, task_id) DO UPDATE SET version = excluded.version, tx = excluded.tx
$function$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.restamp_task_changes()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  UPDATE task_changes SET version = NEW.version
  WHERE board_id = NEW.id AND tx = pg_current_xact_id()::text;
  RETURN NULL;
END
$function$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.track_task_change()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM record_board_change(OLD.board_id, OLD.id, OLD.org_id);
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.board_id <> NEW.board_id THEN
    PERFORM record_board_change(OLD.board_id, OLD.id, OLD.org_id);
  END IF;
  PERFORM record_board_change(NEW.board_id, NEW.id, NEW.org_id);
  -- The tasks it blocks show its key and title while it is open.
  IF TG_OP = 'UPDATE' AND (OLD.title, OLD.number, OLD.board_id, OLD.completed_at, OLD.canceled_at, OLD.archived_at, OLD.deleted_at)
      IS DISTINCT FROM (NEW.title, NEW.number, NEW.board_id, NEW.completed_at, NEW.canceled_at, NEW.archived_at, NEW.deleted_at) THEN
    PERFORM record_board_change(blocked.board_id, blocked.id, blocked.org_id)
    FROM task_links link JOIN tasks blocked ON blocked.id = link.blocked_task_id
    WHERE link.blocking_task_id = NEW.id;
  END IF;
  RETURN NULL;
END
$function$;--> statement-breakpoint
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
$function$;--> statement-breakpoint
CREATE OR REPLACE TRIGGER boards_restamp_task_changes AFTER UPDATE OF version ON public.boards FOR EACH ROW WHEN ((old.version IS DISTINCT FROM new.version)) EXECUTE FUNCTION restamp_task_changes();--> statement-breakpoint
CREATE OR REPLACE TRIGGER comments_track_change AFTER INSERT OR DELETE ON public.comments FOR EACH ROW EXECUTE FUNCTION track_task_part_change('task_id');--> statement-breakpoint
CREATE OR REPLACE TRIGGER task_assignees_track_change AFTER INSERT OR DELETE ON public.task_assignees FOR EACH ROW EXECUTE FUNCTION track_task_part_change('task_id');--> statement-breakpoint
CREATE OR REPLACE TRIGGER task_labels_track_change AFTER INSERT OR DELETE ON public.task_labels FOR EACH ROW EXECUTE FUNCTION track_task_part_change('task_id');--> statement-breakpoint
CREATE OR REPLACE TRIGGER task_links_track_change AFTER INSERT OR DELETE ON public.task_links FOR EACH ROW EXECUTE FUNCTION track_task_part_change('blocked_task_id');--> statement-breakpoint
CREATE OR REPLACE TRIGGER tasks_track_change AFTER INSERT OR DELETE OR UPDATE ON public.tasks FOR EACH ROW EXECUTE FUNCTION track_task_change();
