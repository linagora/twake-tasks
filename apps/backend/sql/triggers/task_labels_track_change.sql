CREATE OR REPLACE TRIGGER task_labels_track_change AFTER INSERT OR DELETE ON public.task_labels FOR EACH ROW EXECUTE FUNCTION track_task_part_change('task_id');
