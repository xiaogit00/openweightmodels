-- Base and Challenger become peers: every Response records its provenance
-- (`author` or `platform`) and its Model's position in the Comparison. The
-- Base role disappears from the schema and from every read.
ALTER TABLE "comparisons" DROP CONSTRAINT "comparisons_base_model_id_models_id_fk";
ALTER TABLE "comparisons" DROP COLUMN "base_model_id";

ALTER TABLE "responses" ADD COLUMN "source" text DEFAULT 'platform' NOT NULL;
ALTER TABLE "responses" ADD COLUMN "model_position" integer DEFAULT 0 NOT NULL;

UPDATE "responses" SET "source" = 'author' WHERE "is_base" = true;

-- Each old Challenger gets the next position, ordered by its earliest Response.
-- `created_at` cannot order rows written in one transaction, so it is used only
-- for this one-time backfill; `model_position` is the runtime source of truth.
WITH model_first AS (
  SELECT "comparison_id", "model_id", MIN("created_at") AS "first_at"
  FROM "responses"
  WHERE "is_base" = false
  GROUP BY "comparison_id", "model_id"
),
ranked AS (
  SELECT
    "comparison_id",
    "model_id",
    ROW_NUMBER() OVER (
      PARTITION BY "comparison_id"
      ORDER BY "first_at", "model_id"
    ) AS "position"
  FROM model_first
)
UPDATE "responses" AS r
SET "model_position" = ranked."position"
FROM ranked
WHERE r."comparison_id" = ranked."comparison_id"
  AND r."model_id" = ranked."model_id"
  AND r."is_base" = false;

DROP INDEX "responses_one_base_per_turn_unique";
ALTER TABLE "responses" DROP COLUMN "is_base";

CREATE UNIQUE INDEX "responses_one_author_per_turn_unique"
  ON "responses" ("turn_id")
  WHERE "source" = 'author';
