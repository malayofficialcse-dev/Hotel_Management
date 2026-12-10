CREATE TABLE IF NOT EXISTS "payroll_records" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "employee_id" UUID NOT NULL,
  "hotel_id" VARCHAR(64),
  "payroll_month" VARCHAR(7) NOT NULL,
  "base_salary" DOUBLE PRECISION NOT NULL,
  "allowances" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "deductions" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "net_salary" DOUBLE PRECISION NOT NULL,
  "status" VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
  "paid_at" TIMESTAMPTZ(6),
  "notes" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "payroll_records_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payroll_records_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "payroll_records_employee_id_payroll_month_key" ON "payroll_records"("employee_id", "payroll_month");
CREATE INDEX IF NOT EXISTS "payroll_records_hotel_id_payroll_month_idx" ON "payroll_records"("hotel_id", "payroll_month");

CREATE TABLE IF NOT EXISTS "hr_holidays" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "hotel_id" VARCHAR(64),
  "name" VARCHAR(160) NOT NULL,
  "date" DATE NOT NULL,
  "type" VARCHAR(32) NOT NULL DEFAULT 'PUBLIC',
  "description" TEXT,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "hr_holidays_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "hr_holidays_hotel_id_date_idx" ON "hr_holidays"("hotel_id", "date");

CREATE TABLE IF NOT EXISTS "leave_requests" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "employee_id" UUID NOT NULL,
  "hotel_id" VARCHAR(64),
  "leave_type" VARCHAR(32) NOT NULL,
  "start_date" DATE NOT NULL,
  "end_date" DATE NOT NULL,
  "days" INTEGER NOT NULL,
  "reason" TEXT,
  "status" VARCHAR(16) NOT NULL DEFAULT 'PENDING',
  "reviewed_by" UUID,
  "reviewed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "leave_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "leave_requests_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "leave_requests_hotel_id_status_start_date_idx" ON "leave_requests"("hotel_id", "status", "start_date");
CREATE INDEX IF NOT EXISTS "leave_requests_employee_id_start_date_idx" ON "leave_requests"("employee_id", "start_date");

CREATE TABLE IF NOT EXISTS "attendance_records" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "employee_id" UUID NOT NULL,
  "hotel_id" VARCHAR(64),
  "date" DATE NOT NULL,
  "status" VARCHAR(16) NOT NULL DEFAULT 'PRESENT',
  "check_in_at" TIMESTAMPTZ(6),
  "check_out_at" TIMESTAMPTZ(6),
  "notes" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "attendance_records_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "attendance_records_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "attendance_records_employee_id_date_key" ON "attendance_records"("employee_id", "date");
CREATE INDEX IF NOT EXISTS "attendance_records_hotel_id_date_status_idx" ON "attendance_records"("hotel_id", "date", "status");
