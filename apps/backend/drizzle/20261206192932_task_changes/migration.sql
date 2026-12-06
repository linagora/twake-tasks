CREATE TABLE "task_changes" (
	"board_id" uuid,
	"task_id" uuid,
	"org_id" text,
	"version" bigint NOT NULL,
	"tx" text NOT NULL,
	"tenant" text GENERATED ALWAYS AS (coalesce(org_id, '')) STORED NOT NULL,
	CONSTRAINT "task_changes_pkey" PRIMARY KEY("board_id","task_id")
);
--> statement-breakpoint
ALTER TABLE "task_changes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "task_changes" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "task_changes_board_id_version_index" ON "task_changes" ("board_id","version");--> statement-breakpoint
CREATE INDEX "task_changes_board_id_tx_index" ON "task_changes" ("board_id","tx");--> statement-breakpoint
ALTER TABLE "task_changes" ADD CONSTRAINT "task_changes_board_id_boards_id_fkey" FOREIGN KEY ("board_id") REFERENCES "boards"("id") ON DELETE CASCADE;--> statement-breakpoint
CREATE POLICY "tenant" ON "task_changes" AS PERMISSIVE FOR ALL TO public USING ("task_changes"."org_id" is not distinct from nullif(current_setting('app.org_id', true), '') and ("task_changes"."org_id" is not null or exists (select 1 from "boards" where "boards"."id" = "task_changes"."board_id"))) WITH CHECK ("task_changes"."org_id" is not distinct from nullif(current_setting('app.org_id', true), '') and ("task_changes"."org_id" is not null or exists (select 1 from "boards" where "boards"."id" = "task_changes"."board_id")));