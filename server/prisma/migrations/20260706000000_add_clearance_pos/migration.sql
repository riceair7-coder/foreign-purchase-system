-- 통관↔발주 다대다 브릿지 (묶음 통관: 한 통관에 여러 발주 연결)
CREATE TABLE "customs_clearance_pos" (
    "id" TEXT NOT NULL,
    "clearance_id" TEXT NOT NULL,
    "po_id" TEXT NOT NULL,

    CONSTRAINT "customs_clearance_pos_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "customs_clearance_pos_clearance_id_po_id_key" ON "customs_clearance_pos"("clearance_id", "po_id");

CREATE INDEX "customs_clearance_pos_po_id_idx" ON "customs_clearance_pos"("po_id");

ALTER TABLE "customs_clearance_pos" ADD CONSTRAINT "customs_clearance_pos_clearance_id_fkey" FOREIGN KEY ("clearance_id") REFERENCES "customs_clearances"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "customs_clearance_pos" ADD CONSTRAINT "customs_clearance_pos_po_id_fkey" FOREIGN KEY ("po_id") REFERENCES "purchase_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 기존 단일-발주 통관을 브릿지로 백필(대표 poId → 브릿지 1행)
INSERT INTO "customs_clearance_pos" ("id", "clearance_id", "po_id")
SELECT gen_random_uuid(), "id", "po_id" FROM "customs_clearances";
