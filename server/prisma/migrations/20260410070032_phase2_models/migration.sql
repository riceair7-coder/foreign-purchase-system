-- CreateEnum
CREATE TYPE "RemittanceType" AS ENUM ('TT', 'LC', 'DP');

-- CreateEnum
CREATE TYPE "RemittanceStatus" AS ENUM ('PENDING', 'COMPLETED', 'CONFIRMED');

-- CreateEnum
CREATE TYPE "ClearanceStatus" AS ENUM ('IN_TRANSIT', 'AT_PORT', 'IN_CUSTOMS', 'CLEARED', 'RELEASED');

-- CreateEnum
CREATE TYPE "ReceiptStatus" AS ENUM ('INSPECTING', 'ACCEPTED', 'PARTIAL', 'REJECTED', 'CONFIRMED');

-- CreateEnum
CREATE TYPE "DocumentType" AS ENUM ('INVOICE', 'PACKING_LIST', 'BL', 'LC_COPY', 'CUSTOMS_FORM', 'DUTY_RECEIPT', 'REMITTANCE_SLIP', 'INSPECTION_REPORT', 'CERTIFICATE', 'OTHER');

-- CreateTable
CREATE TABLE "remittances" (
    "id" TEXT NOT NULL,
    "remittance_no" TEXT NOT NULL,
    "po_id" TEXT NOT NULL,
    "type" "RemittanceType" NOT NULL,
    "currency" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "exchange_rate" DECIMAL(10,4) NOT NULL,
    "krw_amount" DECIMAL(14,0) NOT NULL,
    "bank_name" TEXT,
    "bank_ref" TEXT,
    "remitted_at" TIMESTAMP(3) NOT NULL,
    "status" "RemittanceStatus" NOT NULL DEFAULT 'PENDING',
    "remarks" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "remittances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customs_clearances" (
    "id" TEXT NOT NULL,
    "clearance_no" TEXT NOT NULL,
    "po_id" TEXT NOT NULL,
    "bl_number" TEXT,
    "invoice_number" TEXT,
    "hs_code" TEXT,
    "incoterms" TEXT,
    "customs_broker" TEXT,
    "status" "ClearanceStatus" NOT NULL DEFAULT 'IN_TRANSIT',
    "duty_amount" DECIMAL(14,0) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(14,0) NOT NULL DEFAULT 0,
    "shipping_cost" DECIMAL(14,0) NOT NULL DEFAULT 0,
    "insurance_cost" DECIMAL(14,0) NOT NULL DEFAULT 0,
    "handling_fee" DECIMAL(14,0) NOT NULL DEFAULT 0,
    "other_cost" DECIMAL(14,0) NOT NULL DEFAULT 0,
    "eta_date" TIMESTAMP(3),
    "cleared_at" TIMESTAMP(3),
    "remarks" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customs_clearances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goods_receipts" (
    "id" TEXT NOT NULL,
    "receipt_no" TEXT NOT NULL,
    "po_id" TEXT NOT NULL,
    "clearance_id" TEXT,
    "received_date" TIMESTAMP(3) NOT NULL,
    "status" "ReceiptStatus" NOT NULL DEFAULT 'INSPECTING',
    "inspected_by" TEXT,
    "inspection_note" TEXT,
    "confirmed_at" TIMESTAMP(3),
    "remarks" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "goods_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goods_receipt_lines" (
    "id" TEXT NOT NULL,
    "receipt_id" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "qty_expected" INTEGER NOT NULL,
    "qty_received" INTEGER NOT NULL,
    "qty_defective" INTEGER NOT NULL DEFAULT 0,
    "lot_number" TEXT,
    "expiry_date" TIMESTAMP(3),

    CONSTRAINT "goods_receipt_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "documents" (
    "id" TEXT NOT NULL,
    "doc_type" "DocumentType" NOT NULL,
    "file_name" TEXT NOT NULL,
    "file_path" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "mime_type" TEXT NOT NULL,
    "description" TEXT,
    "remittance_id" TEXT,
    "clearance_id" TEXT,
    "receipt_id" TEXT,
    "po_id" TEXT,
    "uploaded_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cost_summaries" (
    "id" TEXT NOT NULL,
    "po_id" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "purchase_price" DECIMAL(14,2) NOT NULL,
    "purchase_price_krw" DECIMAL(14,0) NOT NULL,
    "duty_amount" DECIMAL(14,0) NOT NULL DEFAULT 0,
    "shipping_cost" DECIMAL(14,0) NOT NULL DEFAULT 0,
    "insurance_cost" DECIMAL(14,0) NOT NULL DEFAULT 0,
    "handling_fee" DECIMAL(14,0) NOT NULL DEFAULT 0,
    "other_cost" DECIMAL(14,0) NOT NULL DEFAULT 0,
    "total_cost_krw" DECIMAL(14,0) NOT NULL,
    "unit_cost_krw" DECIMAL(14,2) NOT NULL,
    "qty" INTEGER NOT NULL,
    "calculated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cost_summaries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "remittances_remittance_no_key" ON "remittances"("remittance_no");

-- CreateIndex
CREATE UNIQUE INDEX "customs_clearances_clearance_no_key" ON "customs_clearances"("clearance_no");

-- CreateIndex
CREATE UNIQUE INDEX "goods_receipts_receipt_no_key" ON "goods_receipts"("receipt_no");

-- CreateIndex
CREATE UNIQUE INDEX "cost_summaries_po_id_item_id_key" ON "cost_summaries"("po_id", "item_id");

-- AddForeignKey
ALTER TABLE "remittances" ADD CONSTRAINT "remittances_po_id_fkey" FOREIGN KEY ("po_id") REFERENCES "purchase_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customs_clearances" ADD CONSTRAINT "customs_clearances_po_id_fkey" FOREIGN KEY ("po_id") REFERENCES "purchase_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipts" ADD CONSTRAINT "goods_receipts_po_id_fkey" FOREIGN KEY ("po_id") REFERENCES "purchase_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipts" ADD CONSTRAINT "goods_receipts_clearance_id_fkey" FOREIGN KEY ("clearance_id") REFERENCES "customs_clearances"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipt_lines" ADD CONSTRAINT "goods_receipt_lines_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "goods_receipts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_remittance_id_fkey" FOREIGN KEY ("remittance_id") REFERENCES "remittances"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_clearance_id_fkey" FOREIGN KEY ("clearance_id") REFERENCES "customs_clearances"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "goods_receipts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_po_id_fkey" FOREIGN KEY ("po_id") REFERENCES "purchase_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
