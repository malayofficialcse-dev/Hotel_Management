CREATE TABLE IF NOT EXISTS "employee_letters" (
  "id" UUID NOT NULL,
  "employee_id" UUID NOT NULL,
  "type" VARCHAR(32) NOT NULL,
  "title" VARCHAR(160) NOT NULL,
  "issue_date" DATE NOT NULL,
  "content" TEXT NOT NULL,
  "is_published" BOOLEAN NOT NULL DEFAULT true,
  "created_by" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "employee_letters_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "employee_letters_employee_id_fkey"
    FOREIGN KEY ("employee_id") REFERENCES "employees"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "employee_letters_employee_id_is_published_issue_date_idx"
  ON "employee_letters"("employee_id", "is_published", "issue_date");
