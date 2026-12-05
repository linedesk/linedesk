ALTER TABLE "assistants" ADD COLUMN IF NOT EXISTS "prompt" text;--> statement-breakpoint
ALTER TABLE "assistants" ADD COLUMN IF NOT EXISTS "template" text;--> statement-breakpoint
ALTER TABLE "assistants" ADD COLUMN IF NOT EXISTS "presets" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "assistants" ADD COLUMN IF NOT EXISTS "variables" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "assistants" ADD COLUMN IF NOT EXISTS "contact_memory" boolean DEFAULT true NOT NULL;