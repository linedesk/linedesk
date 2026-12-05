-- Takes a short lock on every synced table (the delete triggers): fail fast rather than stall calls behind a busy table.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
CREATE TABLE "sync_deletes" (
	"version" bigint PRIMARY KEY DEFAULT nextval('row_version') NOT NULL,
	"table_name" text NOT NULL,
	"row_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"deleted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "sync_deletes_ws_table_version" ON "sync_deletes" USING btree ("workspace_id","table_name","version");--> statement-breakpoint
CREATE INDEX "sync_deletes_at" ON "sync_deletes" USING btree ("deleted_at");--> statement-breakpoint
-- Read sync without Electric (READ_SYNC=poll): every delete from a synced table leaves a row here, with a version from
-- the same sequence as the rows' own, so a polling client finds deleted rows (apps/api/src/poll-sync.ts).
create or replace function record_sync_delete() returns trigger as $$
begin
  insert into sync_deletes (table_name, row_id, workspace_id) select tg_table_name, o.id, o.workspace_id from old_rows o;
  return null;
end $$ language plpgsql;
--> statement-breakpoint
create trigger calls_sync_delete after delete on calls referencing old table as old_rows for each statement execute function record_sync_delete();
--> statement-breakpoint
create trigger contacts_sync_delete after delete on contacts referencing old table as old_rows for each statement execute function record_sync_delete();
--> statement-breakpoint
create trigger assistants_sync_delete after delete on assistants referencing old table as old_rows for each statement execute function record_sync_delete();
--> statement-breakpoint
create trigger phone_numbers_sync_delete after delete on phone_numbers referencing old table as old_rows for each statement execute function record_sync_delete();
--> statement-breakpoint
create trigger transcript_segments_sync_delete after delete on transcript_segments referencing old table as old_rows for each statement execute function record_sync_delete();
--> statement-breakpoint
create trigger appointment_types_sync_delete after delete on appointment_types referencing old table as old_rows for each statement execute function record_sync_delete();
--> statement-breakpoint
create trigger bookings_sync_delete after delete on bookings referencing old table as old_rows for each statement execute function record_sync_delete();
--> statement-breakpoint
create trigger calendar_connections_sync_delete after delete on calendar_connections referencing old table as old_rows for each statement execute function record_sync_delete();
--> statement-breakpoint
create trigger app_connections_sync_delete after delete on app_connections referencing old table as old_rows for each statement execute function record_sync_delete();
--> statement-breakpoint
create trigger assistant_calendars_sync_delete after delete on assistant_calendars referencing old table as old_rows for each statement execute function record_sync_delete();
--> statement-breakpoint
create trigger webhook_endpoints_sync_delete after delete on webhook_endpoints referencing old table as old_rows for each statement execute function record_sync_delete();
--> statement-breakpoint
create trigger workspace_members_sync_delete after delete on workspace_members referencing old table as old_rows for each statement execute function record_sync_delete();
--> statement-breakpoint
create trigger call_events_sync_delete after delete on call_events referencing old table as old_rows for each statement execute function record_sync_delete();
--> statement-breakpoint
create trigger knowledge_questions_sync_delete after delete on knowledge_questions referencing old table as old_rows for each statement execute function record_sync_delete();
--> statement-breakpoint
create trigger mail_connections_sync_delete after delete on mail_connections referencing old table as old_rows for each statement execute function record_sync_delete();
--> statement-breakpoint
create trigger text_messages_sync_delete after delete on text_messages referencing old table as old_rows for each statement execute function record_sync_delete();
