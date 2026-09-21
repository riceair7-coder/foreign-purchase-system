// 재고부족(발주알림) 판정 단일 출처.
// 대시보드 배지 / 대시보드 '재고 부족 상위 5개' / 발주알림 페이지가 각각 다른 조건을 쓰는 바람에
// 같은 시점에 3건·5건·0건으로 세 값이 달랐다(FP-003). 세 곳 모두 이 모듈만 참조한다.

// 집계 제외 카테고리 — 포장비·기계부품 등 비재고/비용 항목. 추가 시 여기에.
export const LOW_STOCK_EXCLUDE_CATEGORIES = ['포장', '기계부품'];

// 재고부족 판정 대상 품목 조건 (prisma inventory.where.item 에 그대로 넣는다)
export const lowStockItemWhere = {
  isActive: true,
  category: { notIn: LOW_STOCK_EXCLUDE_CATEGORIES },
};

export type LowStockInput = {
  qtyOnHand: number;
  qtyReserved: number;
  qtyOnOrder: number;
  reorderPoint: number;
};

// 발주점(reorderPoint)을 설정한 품목만 대상으로 한다.
// 발주점 0 은 '재고관리 대상 아님(미설정)' 으로 보고 제외 — 이 가드가 없으면 가용 0 ≤ 발주점 0 이
// 항상 참이 되어 전 품목이 알림으로 잡힌다(FP-004).
// 이미 발주가 나간 품목(qtyOnOrder > 0)은 중복 발주를 막기 위해 제외한다.
export function isLowStock(inv: LowStockInput): boolean {
  const available = inv.qtyOnHand - inv.qtyReserved;
  return inv.reorderPoint > 0 && available <= inv.reorderPoint && inv.qtyOnOrder === 0;
}

// 부족 심각도 정렬용(작을수록 급함)
export function lowStockSlack(inv: LowStockInput): number {
  return (inv.qtyOnHand - inv.qtyReserved) - inv.reorderPoint;
}
