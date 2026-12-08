CREATE TYPE "column_aggregate" AS ENUM('count', 'estimate', 'spent', 'field', 'none');--> statement-breakpoint
CREATE TYPE "custom_field_type" AS ENUM('checkbox', 'date', 'select', 'multiselect', 'number');--> statement-breakpoint
CREATE TYPE "field_display" AS ENUM('hidden', 'detail', 'card');--> statement-breakpoint
CREATE TABLE "custom_field_options" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"field_id" uuid NOT NULL,
	"org_id" text,
	"name" text NOT NULL,
	"color" text,
	"position" text COLLATE "C" NOT NULL,
	"tenant" text GENERATED ALWAYS AS (coalesce(org_id, '')) STORED NOT NULL,
	CONSTRAINT "custom_field_options_field_id_id_unique" UNIQUE("field_id","id"),
	CONSTRAINT "custom_field_options_field_id_position_unique" UNIQUE("field_id","position")
);
--> statement-breakpoint
ALTER TABLE "custom_field_options" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "custom_fields" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"board_id" uuid NOT NULL,
	"org_id" text,
	"name" text NOT NULL,
	"type" "custom_field_type" NOT NULL,
	"display" "field_display" DEFAULT 'detail'::"field_display" NOT NULL,
	"unit" text,
	"position" text COLLATE "C" NOT NULL,
	"tenant" text GENERATED ALWAYS AS (coalesce(org_id, '')) STORED NOT NULL,
	CONSTRAINT "custom_fields_tenant_id_unique" UNIQUE("tenant","id"),
	CONSTRAINT "custom_fields_board_id_position_unique" UNIQUE("board_id","position")
);
--> statement-breakpoint
ALTER TABLE "custom_fields" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "task_field_options" (
	"task_id" uuid,
	"field_id" uuid,
	"option_id" uuid,
	"org_id" text,
	"tenant" text GENERATED ALWAYS AS (coalesce(org_id, '')) STORED NOT NULL,
	CONSTRAINT "task_field_options_pkey" PRIMARY KEY("task_id","field_id","option_id")
);
--> statement-breakpoint
ALTER TABLE "task_field_options" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "task_field_values" (
	"task_id" uuid,
	"field_id" uuid,
	"org_id" text,
	"checked" boolean,
	"day" date,
	"option_id" uuid,
	"number" numeric(11,2),
	"tenant" text GENERATED ALWAYS AS (coalesce(org_id, '')) STORED NOT NULL,
	CONSTRAINT "task_field_values_pkey" PRIMARY KEY("task_id","field_id"),
	CONSTRAINT "task_field_values_one_value" CHECK (num_nonnulls("checked", "day", "option_id", "number") = 1)
);
--> statement-breakpoint
ALTER TABLE "task_field_values" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "boards" ADD COLUMN "field_displays" jsonb DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "boards" ADD COLUMN "column_aggregate" "column_aggregate" DEFAULT 'count'::"column_aggregate" NOT NULL;--> statement-breakpoint
ALTER TABLE "boards" ADD COLUMN "column_aggregate_field" uuid;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "spent" numeric(7,2);--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "estimate" numeric(7,2);--> statement-breakpoint
CREATE INDEX "boards_column_aggregate_field_index" ON "boards" ("column_aggregate_field") WHERE "column_aggregate_field" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "custom_field_options_field_id_lower_name_index" ON "custom_field_options" ("field_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "custom_fields_board_id_lower_name_index" ON "custom_fields" ("board_id",lower("name"));--> statement-breakpoint
CREATE INDEX "task_field_options_field_id_option_id_index" ON "task_field_options" ("field_id","option_id");--> statement-breakpoint
CREATE INDEX "task_field_values_field_id_index" ON "task_field_values" ("field_id");--> statement-breakpoint
ALTER TABLE "boards" ADD CONSTRAINT "boards_column_aggregate_field_custom_fields_id_fkey" FOREIGN KEY ("column_aggregate_field") REFERENCES "custom_fields"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "custom_field_options" ADD CONSTRAINT "custom_field_options_field_id_custom_fields_id_fkey" FOREIGN KEY ("field_id") REFERENCES "custom_fields"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "custom_field_options" ADD CONSTRAINT "custom_field_options_d27ARleslpiM_fkey" FOREIGN KEY ("tenant","field_id") REFERENCES "custom_fields"("tenant","id");--> statement-breakpoint
ALTER TABLE "custom_fields" ADD CONSTRAINT "custom_fields_board_id_boards_id_fkey" FOREIGN KEY ("board_id") REFERENCES "boards"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "custom_fields" ADD CONSTRAINT "custom_fields_tenant_board_id_boards_tenant_id_fkey" FOREIGN KEY ("tenant","board_id") REFERENCES "boards"("tenant","id");--> statement-breakpoint
ALTER TABLE "task_field_options" ADD CONSTRAINT "task_field_options_task_id_tasks_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "task_field_options" ADD CONSTRAINT "task_field_options_field_id_custom_fields_id_fkey" FOREIGN KEY ("field_id") REFERENCES "custom_fields"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "task_field_options" ADD CONSTRAINT "task_field_options_tenant_task_id_tasks_tenant_id_fkey" FOREIGN KEY ("tenant","task_id") REFERENCES "tasks"("tenant","id");--> statement-breakpoint
ALTER TABLE "task_field_options" ADD CONSTRAINT "task_field_options_tenant_field_id_custom_fields_tenant_id_fkey" FOREIGN KEY ("tenant","field_id") REFERENCES "custom_fields"("tenant","id");--> statement-breakpoint
ALTER TABLE "task_field_options" ADD CONSTRAINT "task_field_options_bmxP73ZnxA4R_fkey" FOREIGN KEY ("field_id","option_id") REFERENCES "custom_field_options"("field_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "task_field_values" ADD CONSTRAINT "task_field_values_task_id_tasks_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "task_field_values" ADD CONSTRAINT "task_field_values_field_id_custom_fields_id_fkey" FOREIGN KEY ("field_id") REFERENCES "custom_fields"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "task_field_values" ADD CONSTRAINT "task_field_values_tenant_task_id_tasks_tenant_id_fkey" FOREIGN KEY ("tenant","task_id") REFERENCES "tasks"("tenant","id");--> statement-breakpoint
ALTER TABLE "task_field_values" ADD CONSTRAINT "task_field_values_tenant_field_id_custom_fields_tenant_id_fkey" FOREIGN KEY ("tenant","field_id") REFERENCES "custom_fields"("tenant","id");--> statement-breakpoint
ALTER TABLE "task_field_values" ADD CONSTRAINT "task_field_values_InBtjMuwlMSt_fkey" FOREIGN KEY ("field_id","option_id") REFERENCES "custom_field_options"("field_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_time_tracking" CHECK ("spent" >= 0 and "estimate" >= 0);--> statement-breakpoint
CREATE POLICY "tenant" ON "custom_field_options" AS PERMISSIVE FOR ALL TO public USING ("custom_field_options"."org_id" is not distinct from nullif(current_setting('app.org_id', true), '') and ("custom_field_options"."org_id" is not null or exists (select 1 from "custom_fields" where "custom_fields"."id" = "custom_field_options"."field_id"))) WITH CHECK ("custom_field_options"."org_id" is not distinct from nullif(current_setting('app.org_id', true), '') and ("custom_field_options"."org_id" is not null or exists (select 1 from "custom_fields" where "custom_fields"."id" = "custom_field_options"."field_id")));--> statement-breakpoint
CREATE POLICY "tenant" ON "custom_fields" AS PERMISSIVE FOR ALL TO public USING ("custom_fields"."org_id" is not distinct from nullif(current_setting('app.org_id', true), '') and ("custom_fields"."org_id" is not null or exists (select 1 from "boards" where "boards"."id" = "custom_fields"."board_id"))) WITH CHECK ("custom_fields"."org_id" is not distinct from nullif(current_setting('app.org_id', true), '') and ("custom_fields"."org_id" is not null or exists (select 1 from "boards" where "boards"."id" = "custom_fields"."board_id")));--> statement-breakpoint
CREATE POLICY "tenant" ON "task_field_options" AS PERMISSIVE FOR ALL TO public USING ("task_field_options"."org_id" is not distinct from nullif(current_setting('app.org_id', true), '') and ("task_field_options"."org_id" is not null or exists (select 1 from "tasks" where "tasks"."id" = "task_field_options"."task_id"))) WITH CHECK ("task_field_options"."org_id" is not distinct from nullif(current_setting('app.org_id', true), '') and ("task_field_options"."org_id" is not null or exists (select 1 from "tasks" where "tasks"."id" = "task_field_options"."task_id")));--> statement-breakpoint
CREATE POLICY "tenant" ON "task_field_values" AS PERMISSIVE FOR ALL TO public USING ("task_field_values"."org_id" is not distinct from nullif(current_setting('app.org_id', true), '') and ("task_field_values"."org_id" is not null or exists (select 1 from "tasks" where "tasks"."id" = "task_field_values"."task_id"))) WITH CHECK ("task_field_values"."org_id" is not distinct from nullif(current_setting('app.org_id', true), '') and ("task_field_values"."org_id" is not null or exists (select 1 from "tasks" where "tasks"."id" = "task_field_values"."task_id")));--> statement-breakpoint
ALTER TABLE "custom_fields" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "custom_field_options" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "task_field_values" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "task_field_options" FORCE ROW LEVEL SECURITY;
