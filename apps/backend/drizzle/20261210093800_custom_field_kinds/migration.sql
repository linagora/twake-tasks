ALTER TYPE "custom_field_type" ADD VALUE 'text';--> statement-breakpoint
ALTER TYPE "custom_field_type" ADD VALUE 'percent';--> statement-breakpoint
ALTER TYPE "custom_field_type" ADD VALUE 'url';--> statement-breakpoint
ALTER TYPE "custom_field_type" ADD VALUE 'users';--> statement-breakpoint
ALTER TYPE "custom_field_type" ADD VALUE 'task';--> statement-breakpoint
CREATE TABLE "task_field_people" (
	"task_id" uuid,
	"field_id" uuid,
	"user_id" uuid,
	"email" text NOT NULL,
	"name" text,
	"position" smallint NOT NULL,
	"org_id" text,
	"tenant" text GENERATED ALWAYS AS (coalesce(org_id, '')) STORED NOT NULL,
	CONSTRAINT "task_field_people_pkey" PRIMARY KEY("task_id","field_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "task_field_people" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "task_field_values" ADD COLUMN "text" text;--> statement-breakpoint
ALTER TABLE "task_field_values" ADD COLUMN "linked_task_id" uuid;--> statement-breakpoint
CREATE INDEX "task_field_people_field_id_index" ON "task_field_people" ("field_id");--> statement-breakpoint
CREATE INDEX "task_field_people_user_id_index" ON "task_field_people" ("user_id");--> statement-breakpoint
CREATE INDEX "task_field_values_linked_task_id_index" ON "task_field_values" ("linked_task_id") WHERE "linked_task_id" is not null;--> statement-breakpoint
ALTER TABLE "task_field_people" ADD CONSTRAINT "task_field_people_task_id_tasks_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "task_field_people" ADD CONSTRAINT "task_field_people_field_id_custom_fields_id_fkey" FOREIGN KEY ("field_id") REFERENCES "custom_fields"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "task_field_people" ADD CONSTRAINT "task_field_people_tenant_task_id_tasks_tenant_id_fkey" FOREIGN KEY ("tenant","task_id") REFERENCES "tasks"("tenant","id");--> statement-breakpoint
ALTER TABLE "task_field_people" ADD CONSTRAINT "task_field_people_tenant_field_id_custom_fields_tenant_id_fkey" FOREIGN KEY ("tenant","field_id") REFERENCES "custom_fields"("tenant","id");--> statement-breakpoint
ALTER TABLE "task_field_values" ADD CONSTRAINT "task_field_values_tenant_linked_task_id_tasks_tenant_id_fkey" FOREIGN KEY ("tenant","linked_task_id") REFERENCES "tasks"("tenant","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "task_field_values" DROP CONSTRAINT "task_field_values_one_value", ADD CONSTRAINT "task_field_values_one_value" CHECK (num_nonnulls("checked", "day", "option_id", "number", "text", "linked_task_id") = 1);--> statement-breakpoint
CREATE POLICY "tenant" ON "task_field_people" AS PERMISSIVE FOR ALL TO public USING ("task_field_people"."org_id" is not distinct from nullif(current_setting('app.org_id', true), '') and ("task_field_people"."org_id" is not null or exists (select 1 from "tasks" where "tasks"."id" = "task_field_people"."task_id") or "task_field_people"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid)) WITH CHECK ("task_field_people"."org_id" is not distinct from nullif(current_setting('app.org_id', true), '') and ("task_field_people"."org_id" is not null or exists (select 1 from "tasks" where "tasks"."id" = "task_field_people"."task_id")));--> statement-breakpoint
ALTER TABLE "task_field_people" FORCE ROW LEVEL SECURITY;
