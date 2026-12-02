-- A NULL value keeps the same visit count every month and preserves existing contracts.
ALTER TABLE public."Contract"
  ADD COLUMN IF NOT EXISTS "monthlyExtraVisitInJanuary" boolean;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public."Contract"'::regclass
      AND conname = 'Contract_monthly_visit_alternation_check'
  ) THEN
    ALTER TABLE public."Contract"
      ADD CONSTRAINT "Contract_monthly_visit_alternation_check" CHECK (
        "monthlyExtraVisitInJanuary" IS NULL OR (
          "frequency" IS NOT DISTINCT FROM 'MONTHLY' AND "visitsPerMonth" BETWEEN 1 AND 29
        )
      );
  END IF;
END $$;
