CREATE OR REPLACE TRIGGER task_links_track_change AFTER INSERT OR DELETE ON public.task_links FOR EACH ROW EXECUTE FUNCTION track_task_part_change('blocked_task_id');
