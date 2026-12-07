CREATE OR REPLACE TRIGGER boards_restamp_task_changes AFTER UPDATE OF version ON public.boards FOR EACH ROW WHEN ((old.version IS DISTINCT FROM new.version)) EXECUTE FUNCTION restamp_task_changes();
