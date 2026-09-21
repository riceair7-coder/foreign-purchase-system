-- Add bank_fee to cost_summaries (송금 은행수수료 배분액 — 송금/전신/해외중계/기타 수수료 합계)
ALTER TABLE "cost_summaries" ADD COLUMN IF NOT EXISTS "bank_fee" DECIMAL(14,0) NOT NULL DEFAULT 0;
