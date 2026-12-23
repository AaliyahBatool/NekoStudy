ALTER TABLE "rooms" ADD COLUMN "invite_code" VARCHAR(32);

UPDATE "rooms"
SET "invite_code" = REPLACE(gen_random_uuid()::text, '-', '')
WHERE "invite_code" IS NULL;

ALTER TABLE "rooms" ALTER COLUMN "invite_code" SET NOT NULL;

CREATE UNIQUE INDEX "rooms_invite_code_key" ON "rooms"("invite_code");