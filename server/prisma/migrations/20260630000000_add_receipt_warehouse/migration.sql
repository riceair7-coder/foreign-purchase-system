-- 외자 입고 → materialerp 반영 창고 지정
ALTER TABLE "goods_receipts" ADD COLUMN "materialerp_warehouse_id" INTEGER;
