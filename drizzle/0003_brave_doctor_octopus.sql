CREATE TABLE "token_reservation" (
	"id" text PRIMARY KEY NOT NULL,
	"userId" text NOT NULL,
	"cost" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "token_reservation" ADD CONSTRAINT "token_reservation_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "token_reservation_user_id_idx" ON "token_reservation" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "token_reservation_status_created_idx" ON "token_reservation" USING btree ("status","createdAt");