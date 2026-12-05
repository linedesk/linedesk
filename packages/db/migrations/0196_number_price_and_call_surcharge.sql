ALTER TABLE "call_reservations" ADD COLUMN "surcharge_micros_per_minute" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "phone_numbers" ADD COLUMN "monthly_cents" integer;