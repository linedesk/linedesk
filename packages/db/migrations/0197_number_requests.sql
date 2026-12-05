CREATE TABLE "number_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"group_id" text NOT NULL,
	"country" text NOT NULL,
	"number_type" text NOT NULL,
	"locality" text,
	"assistant_id" text,
	"status" text NOT NULL,
	"reason" text,
	"provider" text NOT NULL,
	"carrier_account" text NOT NULL,
	"e164" text,
	"order_ref" text,
	"phone_number_id" text,
	"monthly_cents" integer,
	"requested_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone,
	"checked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "number_requirement_groups" (
	"id" text PRIMARY KEY NOT NULL,
	"holder" text DEFAULT 'workspace' NOT NULL,
	"workspace_id" text,
	"country" text NOT NULL,
	"number_type" text NOT NULL,
	"locality" text DEFAULT '' NOT NULL,
	"provider" text NOT NULL,
	"carrier_account" text NOT NULL,
	"carrier_ref" text,
	"status" text NOT NULL,
	"snapshot" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"reason" text,
	"declined" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"submitted_at" timestamp with time zone,
	"decided_at" timestamp with time zone,
	"checked_at" timestamp with time zone,
	CONSTRAINT "number_requirement_groups_key" UNIQUE NULLS NOT DISTINCT("workspace_id","country","number_type","locality"),
	CONSTRAINT "number_requirement_groups_holder" CHECK (("number_requirement_groups"."holder" = 'workspace') = ("number_requirement_groups"."workspace_id" is not null) and "number_requirement_groups"."holder" in ('workspace', 'platform'))
);
--> statement-breakpoint
CREATE TABLE "regulatory_documents" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"requirement_id" text NOT NULL,
	"filename" text NOT NULL,
	"content_type" text NOT NULL,
	"size" integer NOT NULL,
	"sha256" text NOT NULL,
	"content_encrypted" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text
);
--> statement-breakpoint
CREATE TABLE "regulatory_profiles" (
	"workspace_id" text PRIMARY KEY NOT NULL,
	"legal_name" text NOT NULL,
	"registration_number" text,
	"tax_id" text,
	"website" text,
	"use_case" text,
	"address" jsonb NOT NULL,
	"contact" jsonb NOT NULL,
	"values" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text
);
--> statement-breakpoint
CREATE INDEX "number_requests_ws" ON "number_requests" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "number_requests_order" ON "number_requests" USING btree ("order_ref");--> statement-breakpoint
CREATE INDEX "number_requests_group" ON "number_requests" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "number_requests_status" ON "number_requests" USING btree ("status");--> statement-breakpoint
CREATE INDEX "number_requirement_groups_ref" ON "number_requirement_groups" USING btree ("carrier_ref");--> statement-breakpoint
CREATE INDEX "number_requirement_groups_status" ON "number_requirement_groups" USING btree ("status");--> statement-breakpoint
CREATE INDEX "regulatory_documents_ws" ON "regulatory_documents" USING btree ("workspace_id","requirement_id");