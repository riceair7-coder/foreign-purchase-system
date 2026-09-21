-- Add vat_amount to cost_summaries (VAT 분리 저장)
ALTER TABLE "cost_summaries" ADD COLUMN "vat_amount" DECIMAL(14,0) NOT NULL DEFAULT 0;
