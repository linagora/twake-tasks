CREATE TABLE "unsubscribe_tokens" (
	"token" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	CONSTRAINT "unsubscribe_tokens_user_id_kind_unique" UNIQUE("user_id","kind")
);
--> statement-breakpoint
ALTER TABLE "unsubscribe_tokens" ADD CONSTRAINT "unsubscribe_tokens_72BcDPdTQB09_fkey" FOREIGN KEY ("user_id") REFERENCES "notification_preferences"("user_id") ON DELETE CASCADE;