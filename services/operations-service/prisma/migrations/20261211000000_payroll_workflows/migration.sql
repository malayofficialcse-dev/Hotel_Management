CREATE TABLE IF NOT EXISTS "payroll_runs" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "scope_key" VARCHAR(80) NOT NULL,
  "hotel_id" VARCHAR(64),
  "payroll_month" VARCHAR(7) NOT NULL,
  "status" VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
  "employee_count" INTEGER NOT NULL DEFAULT 0,
  "gross_total" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "deductions_total" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "net_total" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "created_by" UUID,
  "submitted_by" UUID,
  "submitted_at" TIMESTAMPTZ(6),
  "approved_by" UUID,
  "approved_at" TIMESTAMPTZ(6),
  "paid_by" UUID,
  "paid_at" TIMESTAMPTZ(6),
  "payment_reference" VARCHAR(128),
  "notes" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "payroll_runs_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "payroll_runs_scope_key_payroll_month_key" ON "payroll_runs"("scope_key", "payroll_month");
CREATE INDEX IF NOT EXISTS "payroll_runs_hotel_id_payroll_month_status_idx" ON "payroll_runs"("hotel_id", "payroll_month", "status");

ALTER TABLE "payroll_records"
  ADD COLUMN IF NOT EXISTS "payroll_run_id" UUID,
  ADD COLUMN IF NOT EXISTS "working_days" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "paid_days" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "unpaid_days" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "earnings_breakdown" JSONB,
  ADD COLUMN IF NOT EXISTS "deductions_breakdown" JSONB;

INSERT INTO "payroll_runs" (
  "id", "scope_key", "hotel_id", "payroll_month", "status", "employee_count",
  "gross_total", "deductions_total", "net_total", "created_at", "updated_at"
)
SELECT gen_random_uuid(), COALESCE("hotel_id", 'PORTFOLIO'), "hotel_id", "payroll_month",
  CASE WHEN bool_and("status" = 'PAID') THEN 'PAID' ELSE 'DRAFT' END,
  COUNT(*)::INTEGER, COALESCE(SUM("base_salary" + "allowances"), 0), COALESCE(SUM("deductions"), 0),
  COALESCE(SUM("net_salary"), 0), MIN("created_at"), MAX("updated_at")
FROM "payroll_records"
WHERE "payroll_run_id" IS NULL
GROUP BY "hotel_id", "payroll_month"
ON CONFLICT ("scope_key", "payroll_month") DO NOTHING;

UPDATE "payroll_records" AS record
SET "payroll_run_id" = run."id",
    "working_days" = CASE WHEN record."working_days" = 0 THEN
      EXTRACT(DAY FROM (date_trunc('month', to_date(record."payroll_month" || '-01', 'YYYY-MM-DD')) + INTERVAL '1 month - 1 day'))::INTEGER
      ELSE record."working_days" END,
    "paid_days" = CASE WHEN record."paid_days" = 0 THEN
      EXTRACT(DAY FROM (date_trunc('month', to_date(record."payroll_month" || '-01', 'YYYY-MM-DD')) + INTERVAL '1 month - 1 day'))::INTEGER
      ELSE record."paid_days" END
FROM "payroll_runs" AS run
WHERE record."payroll_run_id" IS NULL
  AND run."scope_key" = COALESCE(record."hotel_id", 'PORTFOLIO')
  AND run."payroll_month" = record."payroll_month";

ALTER TABLE "payroll_records"
  ADD CONSTRAINT "payroll_records_payroll_run_id_fkey"
  FOREIGN KEY ("payroll_run_id") REFERENCES "payroll_runs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX IF NOT EXISTS "payroll_records_payroll_run_id_idx" ON "payroll_records"("payroll_run_id");

CREATE TABLE IF NOT EXISTS "payroll_run_events" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "payroll_run_id" UUID NOT NULL,
  "actor_id" UUID,
  "from_status" VARCHAR(16),
  "to_status" VARCHAR(16) NOT NULL,
  "note" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payroll_run_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payroll_run_events_payroll_run_id_fkey" FOREIGN KEY ("payroll_run_id") REFERENCES "payroll_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "payroll_run_events_payroll_run_id_created_at_idx" ON "payroll_run_events"("payroll_run_id", "created_at");

CREATE TABLE IF NOT EXISTS "employee_payroll_components" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "employee_id" UUID NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "kind" VARCHAR(16) NOT NULL,
  "calculation" VARCHAR(16) NOT NULL DEFAULT 'FIXED',
  "amount" DOUBLE PRECISION NOT NULL,
  "is_taxable" BOOLEAN NOT NULL DEFAULT true,
  "is_recurring" BOOLEAN NOT NULL DEFAULT true,
  "effective_from" DATE NOT NULL DEFAULT CURRENT_DATE,
  "effective_to" DATE,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "employee_payroll_components_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "employee_payroll_components_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "employee_payroll_components_kind_check" CHECK ("kind" IN ('EARNING', 'DEDUCTION')),
  CONSTRAINT "employee_payroll_components_calculation_check" CHECK ("calculation" IN ('FIXED', 'PERCENTAGE')),
  CONSTRAINT "employee_payroll_components_amount_check" CHECK ("amount" >= 0)
);
CREATE INDEX IF NOT EXISTS "employee_payroll_components_employee_id_is_active_effective_from_effective_to_idx"
  ON "employee_payroll_components"("employee_id", "is_active", "effective_from", "effective_to");
