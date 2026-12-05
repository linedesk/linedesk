ALTER TABLE "partner_branding" ADD COLUMN "ai_review_revision" integer;--> statement-breakpoint
ALTER TABLE "partner_branding" ADD COLUMN "ai_review_verdict" text;--> statement-breakpoint
ALTER TABLE "partner_branding" ADD COLUMN "ai_review_concerns" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "partner_branding" ADD COLUMN "ai_review_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "partner_branding" ADD CONSTRAINT "partner_branding_ai_verdict" CHECK ("partner_branding"."ai_review_verdict" in ('approve', 'flag', 'failed', 'held'));