CREATE OR REPLACE TRIGGER task_field_values_track_change AFTER INSERT OR DELETE OR UPDATE ON public.task_field_values FOR EACH ROW EXECUTE FUNCTION track_task_part_change('task_id');
