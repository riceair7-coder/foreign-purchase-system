-- 공급업체 거래조건 보강 (FP-013)
-- incoterms: 인도조건(FOB/CIF/EXW/DDP 등) — 운임·보험 부담 주체가 원가 구성에 직결된다.
-- lead_time_days: 업체 기준 표준 리드타임(일) — 발주점 산출의 입력값.
ALTER TABLE "suppliers" ADD COLUMN IF NOT EXISTS "incoterms" TEXT;
ALTER TABLE "suppliers" ADD COLUMN IF NOT EXISTS "lead_time_days" INTEGER;
