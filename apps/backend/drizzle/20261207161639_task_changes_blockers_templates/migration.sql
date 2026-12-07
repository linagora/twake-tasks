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
  -- The tasks it blocks show its key and title while it is open. On another
  -- board, which this write neither bumps nor locks, they take that board's
  -- next version: its current one is one its readers may already have.
  IF TG_OP = 'UPDATE' AND (OLD.title, OLD.number, OLD.board_id, OLD.completed_at, OLD.canceled_at, OLD.archived_at, OLD.deleted_at)
      IS DISTINCT FROM (NEW.title, NEW.number, NEW.board_id, NEW.completed_at, NEW.canceled_at, NEW.archived_at, NEW.deleted_at) THEN
    PERFORM record_board_change(blocked.board_id, blocked.id, blocked.org_id)
    FROM task_links link JOIN tasks blocked ON blocked.id = link.blocked_task_id
    WHERE link.blocking_task_id = NEW.id AND blocked.board_id = NEW.board_id;
    INSERT INTO task_changes (board_id, task_id, org_id, version, tx)
    SELECT blocked.board_id, blocked.id, blocked.org_id, b.version + 1, pg_current_xact_id()::text
    FROM task_links link
    JOIN tasks blocked ON blocked.id = link.blocked_task_id
    JOIN boards b ON b.id = blocked.board_id
    WHERE link.blocking_task_id = NEW.id AND blocked.board_id <> NEW.board_id
      AND blocked.org_id IS NOT DISTINCT FROM nullif(current_setting('app.org_id', true), '')
    ON CONFLICT (board_id, task_id) DO UPDATE SET version = excluded.version, tx = excluded.tx;
  END IF;
  RETURN NULL;
END
$function$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.track_template_change()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  PERFORM record_board_change(task.board_id, task.id, task.org_id)
  FROM tasks task WHERE task.template_id = NEW.id;
  RETURN NULL;
END
$function$;--> statement-breakpoint
CREATE OR REPLACE TRIGGER task_templates_track_change AFTER UPDATE OF title ON public.task_templates FOR EACH ROW WHEN ((old.title IS DISTINCT FROM new.title)) EXECUTE FUNCTION track_template_change();
