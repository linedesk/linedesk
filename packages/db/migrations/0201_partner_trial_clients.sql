ALTER TABLE "billing_accounts" ADD COLUMN "trial_clients_added" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE "billing_accounts" b SET "trial_clients_added" = (SELECT count(*) FROM "organization" o WHERE o."billing_account_id" = b."id")::int WHERE b."kind" = 'partner' AND b."status" = 'trialing';
