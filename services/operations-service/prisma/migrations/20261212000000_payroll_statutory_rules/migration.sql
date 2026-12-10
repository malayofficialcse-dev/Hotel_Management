ALTER TABLE "payroll_records"
  ADD COLUMN IF NOT EXISTS "employer_contributions_breakdown" JSONB;

ALTER TABLE "payroll_runs"
  ADD COLUMN IF NOT EXISTS "employer_cost_total" DOUBLE PRECISION NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS "payroll_statutory_settings" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "scope_key" VARCHAR(80) NOT NULL,
  "hotel_id" VARCHAR(64),
  "jurisdiction" VARCHAR(80),
  "pf_enabled" BOOLEAN NOT NULL DEFAULT false,
  "pf_employee_rate" DOUBLE PRECISION NOT NULL DEFAULT 12,
  "pf_employer_rate" DOUBLE PRECISION NOT NULL DEFAULT 12,
  "pf_wage_ceiling" DOUBLE PRECISION NOT NULL DEFAULT 15000,
  "pf_apply_above_ceiling" BOOLEAN NOT NULL DEFAULT false,
  "esi_enabled" BOOLEAN NOT NULL DEFAULT false,
  "esi_employee_rate" DOUBLE PRECISION NOT NULL DEFAULT 0.75,
  "esi_employer_rate" DOUBLE PRECISION NOT NULL DEFAULT 3.25,
  "esi_wage_ceiling" DOUBLE PRECISION NOT NULL DEFAULT 21000,
  "esi_low_wage_daily_exemption" DOUBLE PRECISION NOT NULL DEFAULT 176,
  "professional_tax_enabled" BOOLEAN NOT NULL DEFAULT false,
  "professional_tax_slabs" JSONB,
  "medical_insurance_enabled" BOOLEAN NOT NULL DEFAULT false,
  "medical_insurance_employer_rate" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "payroll_statutory_settings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payroll_statutory_settings_rates_check" CHECK (
    "pf_employee_rate" BETWEEN 0 AND 100 AND "pf_employer_rate" BETWEEN 0 AND 100 AND
    "esi_employee_rate" BETWEEN 0 AND 100 AND "esi_employer_rate" BETWEEN 0 AND 100 AND
    "medical_insurance_employer_rate" BETWEEN 0 AND 100 AND "pf_wage_ceiling" >= 0 AND
    "esi_wage_ceiling" >= 0 AND "esi_low_wage_daily_exemption" >= 0
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS "payroll_statutory_settings_scope_key_key" ON "payroll_statutory_settings"("scope_key");
CREATE INDEX IF NOT EXISTS "payroll_statutory_settings_hotel_id_idx" ON "payroll_statutory_settings"("hotel_id");

CREATE TABLE IF NOT EXISTS "payroll_statutory_profiles" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "employee_id" UUID NOT NULL,
  "pf_enrolled" BOOLEAN NOT NULL DEFAULT false,
  "pf_wage_override" DOUBLE PRECISION,
  "provident_fund_number" VARCHAR(32),
  "esi_insured" BOOLEAN NOT NULL DEFAULT false,
  "esi_coverage_continues" BOOLEAN NOT NULL DEFAULT false,
  "esi_wage_override" DOUBLE PRECISION,
  "esi_insurance_number" VARCHAR(32),
  "esi_employee_exempt" BOOLEAN NOT NULL DEFAULT false,
  "medical_insurance_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "payroll_statutory_profiles_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payroll_statutory_profiles_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "payroll_statutory_profiles_amounts_check" CHECK (
    ("pf_wage_override" IS NULL OR "pf_wage_override" >= 0) AND
    ("esi_wage_override" IS NULL OR "esi_wage_override" >= 0) AND
    "medical_insurance_amount" >= 0
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS "payroll_statutory_profiles_employee_id_key" ON "payroll_statutory_profiles"("employee_id");
