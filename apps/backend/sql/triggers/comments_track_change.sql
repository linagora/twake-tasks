CREATE OR REPLACE TRIGGER comments_track_change AFTER INSERT OR DELETE ON public.comments FOR EACH ROW EXECUTE FUNCTION track_task_part_change('task_id');
