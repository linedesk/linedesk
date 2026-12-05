-- The old assistant prompt's settings and the Server admin System prompt's parts (LIN-964): the template model
-- replaced them. Before go-live, dropped in one step (no customers, no compatibility path).
DROP TABLE "prompt_overrides" CASCADE;--> statement-breakpoint
ALTER TABLE "assistants" DROP COLUMN "ai_disclosure";--> statement-breakpoint
ALTER TABLE "assistants" DROP COLUMN "communication_style";--> statement-breakpoint
ALTER TABLE "assistants" DROP COLUMN "greet_by_name";--> statement-breakpoint
ALTER TABLE "assistants" DROP COLUMN "greeting_known_caller";--> statement-breakpoint
ALTER TABLE "assistants" DROP COLUMN "call_rules";--> statement-breakpoint
ALTER TABLE "assistants" DROP COLUMN "instructions_outside";--> statement-breakpoint
ALTER TABLE "assistants" DROP COLUMN "transfer_urgent";--> statement-breakpoint
ALTER TABLE "assistants" DROP COLUMN "behaviours";