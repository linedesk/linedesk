CREATE TABLE "text_messages" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"call_id" text NOT NULL,
	"to_number" text NOT NULL,
	"template_name" text NOT NULL,
	"body" text NOT NULL,
	"provider_message_id" text,
	"status" text NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" bigint DEFAULT nextval('row_version') NOT NULL
);
--> statement-breakpoint
ALTER TABLE "assistants" ADD COLUMN "text_templates" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD COLUMN "texts_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "text_messages" ADD CONSTRAINT "text_messages_call_id_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."calls"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "text_messages_call" ON "text_messages" USING btree ("call_id","created_at");--> statement-breakpoint
CREATE INDEX "text_messages_to" ON "text_messages" USING btree ("to_number","created_at");--> statement-breakpoint
CREATE INDEX "text_messages_workspace" ON "text_messages" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "text_messages_created" ON "text_messages" USING btree ("created_at");--> statement-breakpoint
create trigger text_messages_version before update on text_messages for each row execute function bump_row_version();