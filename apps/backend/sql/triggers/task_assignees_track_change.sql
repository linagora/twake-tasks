CREATE OR REPLACE TRIGGER task_assignees_track_change AFTER INSERT OR DELETE ON public.task_assignees FOR EACH ROW EXECUTE FUNCTION track_task_part_change('task_id');
