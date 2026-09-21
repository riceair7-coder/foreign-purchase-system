import { useState, useEffect, useCallback } from 'react';
import { Calculator, ChevronDown, ChevronUp } from 'lucide-react';
import api from '../../services/api';
import { costEligibility } from '../../utils/costEligible';

// 품목명 요약 (첫 5개 + 외 N건)
const summarizeNames = (names?: string[]) => {
  const ns = (names || []).filter(Boolean) as string[];
  if (!ns.length) return '';
  return ns.length <= 5 ? ns.join(', ') : `${ns.slice(0, 5).join(', ')} 외 ${ns.length - 5}건`;
};

type PoStatus = 'DRAFT' | 'PENDING' | 'APPROVED' | 'ORDERED' | 'PARTIAL' | 'RECEIVED' | 'CLOSED';

interface CostRow {
  poId: string;
  itemCount: number;
  itemNames?: string[];
  totalCostKrw: string;
  purchasePriceKrw: string;
  po?: {
    id: string;
    poNumber: string;
    status: PoStatus;
    currency: string;
    totalAmount: string;
    exchangeRate: string | null;
    orderDate: string | null;
    supplier?: { companyName: string };
  };
}

interface CostSummary {
  id: string;
  poId: string;
  itemId: string;
  purchasePrice: string;
  purchasePriceKrw: string;
  dutyAmount: string;
  shippingCost: string;
  insuranceCost: string;
  handlingFee: string;
  otherCost: string;
  bankFee: string;
  vatAmount: string;
  totalCostKrw: string;
  unitCostKrw: string;
  qty: number;
  calculatedAt: string;
}

interface PoDetail {
  itemId: string;
  qtyOrdered: number;
  lineTotal: string;
  unit: string;
  item?: { nameKo: string; sku: string; unit: string };
}

interface DetailData {
  po: {
    id: string;
    poNumber: string;
    status: PoStatus;
    currency: string;
    totalAmount: string;
    exchangeRate: string | null;
    supplier?: { companyName: string };
    details?: PoDetail[];
  };
  summaries: CostSummary[];
  meta: {
    // 확정환율 미입력 발주는 null (0으로 계산하면 실적환율 전액이 환차손으로 잡힌다 — FP-001)
    exchangeRate: number | null;
    actualExchangeRate: number;
    exchangeDiff: number | null;
    totalRemittedKrw: number;
    totalRemittedFx: number;
    totalClearanceCost: number;
    allocationBasis?: string;
    grandTotalKrw: number;
  };
}

const STATUS_LABELS: Record<PoStatus, string> = {
  DRAFT: '초안', PENDING: '승인요청', APPROVED: '승인', ORDERED: '발주확정',
  PARTIAL: '부분입고', RECEIVED: '입고완료', CLOSED: '마감',
};
const STATUS_COLORS: Record<PoStatus, string> = {
  DRAFT: 'bg-gray-100 text-gray-600', PENDING: 'bg-yellow-100 text-yellow-800',
  APPROVED: 'bg-blue-100 text-blue-800', ORDERED: 'bg-indigo-100 text-indigo-800',
  PARTIAL: 'bg-orange-100 text-orange-800', RECEIVED: 'bg-green-100 text-green-800',
  CLOSED: 'bg-gray-200 text-gray-700',
};

const fmt = (n: string | number) => Number(n).toLocaleString();
const fmtRate = (n: number) => n.toFixed(2);

export default function CostPage() {
  const [rows, setRows] = useState<CostRow[]>([]);
  const [expandedPoId, setExpandedPoId] = useState<string | null>(null);
  const [detailData, setDetailData] = useState<DetailData | null>(null);
  const [calculating, setCalculating] = useState<string | null>(null);
  const [closing, setClosing] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await api.get('/cost-summaries');
    setRows(data);
  }, []);

  useEffect(() => { load(); }, [load]);

  const loadDetail = async (poId: string) => {
    const { data } = await api.get(`/cost-summaries/by-po/${poId}`);
    setDetailData(data);
    setExpandedPoId(poId);
  };

  const handleCalculate = async (poId: string) => {
    setCalculating(poId);
    try {
      await api.post(`/cost-summaries/calculate/${poId}`);
      await loadDetail(poId);
      await load();
    } finally {
      setCalculating(null);
    }
  };

  const handleClose = async (poId: string) => {
    if (!confirm('발주서를 마감합니다. 이 작업은 되돌릴 수 없습니다. 계속하시겠습니까?')) return;
    setClosing(poId);
    try {
      await api.post(`/orders/${poId}/close`);
      await loadDetail(poId);
      await load();
    } finally {
      setClosing(null);
    }
  };

  const toggleExpand = async (poId: string) => {
    if (expandedPoId === poId) {
      setExpandedPoId(null);
      setDetailData(null);
    } else {
      await loadDetail(poId);
    }
  };

  // 아직 원가 계산이 없는 RECEIVED/PARTIAL/CLOSED PO를 찾아서 보여주기
  const [allReceived, setAllReceived] = useState<CostRow[]>([]);
  useEffect(() => {
    api.get('/orders').then(({ data }) => {
      const eligible = data.orders
        .filter((po: any) => costEligibility(po).eligible)
        .map((po: any) => ({
          poId: po.id,
          itemCount: (po.details || []).length,
          itemNames: (po.details || []).map((d: any) => d.item?.nameKo).filter(Boolean),
          totalCostKrw: '0',
          purchasePriceKrw: '0',
          po: {
            id: po.id,
            poNumber: po.poNumber,
            status: po.status,
            currency: po.currency,
            totalAmount: po.totalAmount,
            exchangeRate: po.exchangeRate,
            orderDate: po.orderDate,
            supplier: po.supplier,
          },
        }));
      setAllReceived(eligible);
    }).catch(() => {});
  }, [rows]);

  // 원가 계산된 PO ID 목록
  const calculatedPoIds = new Set(rows.map(r => r.poId));
  // 아직 계산 안 된 항목
  const uncalculated = allReceived.filter(r => !calculatedPoIds.has(r.poId));
  const displayRows = [...rows, ...uncalculated];

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">재무/원가 관리</h1>
        <div className="text-sm text-gray-500">통관·입고가 모두 완료된 발주서의 품목별 원가를 계산합니다</div>
      </div>

      {/* PO 목록 */}
      <div className="space-y-3">
        {displayRows.length === 0 && (
          <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-400">
            통관·입고가 모두 완료된 발주서가 없습니다.
            <div className="text-xs mt-1">통관 전에는 관세·운임이 확정되지 않아 원가를 산출하지 않습니다.</div>
          </div>
        )}
        {displayRows.map(row => {
          const isExpanded = expandedPoId === row.poId;
          const hasCalc = calculatedPoIds.has(row.poId);
          const status = row.po?.status as PoStatus;

          return (
            <div key={row.poId} className="bg-white rounded-xl border border-gray-200 overflow-hidden">
              {/* 헤더 행 */}
              <div className="flex items-center gap-4 px-5 py-4">
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-gray-900">{row.po?.poNumber}</span>
                    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_COLORS[status]}`}>
                      {STATUS_LABELS[status]}
                    </span>
                  </div>
                  <div className="text-sm text-gray-500 mt-0.5">
                    {row.po?.supplier?.companyName} · {row.po?.currency} {fmt(row.po?.totalAmount || 0)}
                    {row.po?.exchangeRate && ` · 환율 ${fmtRate(Number(row.po.exchangeRate))}`}
                  </div>
                  {summarizeNames(row.itemNames) && (
                    <div className="text-xs text-gray-500 mt-1 break-words">{summarizeNames(row.itemNames)}</div>
                  )}
                </div>

                {hasCalc && (
                  <div className="text-right">
                    <div className="text-xs text-gray-400">총원가 (KRW)</div>
                    <div className="text-lg font-bold text-blue-700">₩{fmt(row.totalCostKrw)}</div>
                    <div className="text-xs text-gray-400">{row.itemCount}개 품목</div>
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleCalculate(row.poId)}
                    disabled={calculating === row.poId}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
                  >
                    <Calculator size={14} />
                    {calculating === row.poId ? '계산중...' : hasCalc ? '재계산' : '원가계산'}
                  </button>
                  {['RECEIVED', 'PARTIAL'].includes(status) && hasCalc && (
                    <button
                      onClick={() => handleClose(row.poId)}
                      disabled={closing === row.poId}
                      className="px-3 py-1.5 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50"
                    >
                      {closing === row.poId ? '처리중...' : '마감'}
                    </button>
                  )}
                  {hasCalc && (
                    <button onClick={() => toggleExpand(row.poId)} className="p-1.5 text-gray-400 hover:text-gray-600">
                      {isExpanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                    </button>
                  )}
                </div>
              </div>

              {/* 상세 펼침 */}
              {isExpanded && detailData && detailData.po.id === row.poId && (
                <div className="border-t border-gray-100 p-5 space-y-4 bg-gray-50">
                  {/* 메타 정보 — 확정환율 미입력(null)이면 환율차이를 계산하지 않고 '미입력'으로 표기 */}
                  {(() => {
                    const { exchangeRate: contract, exchangeDiff: diff } = detailData.meta;
                    const noContract = contract == null;
                    return (
                      <>
                        <div className="grid grid-cols-4 gap-3">
                          {[
                            ['확정 환율', noContract ? '미입력' : `${fmtRate(contract)}원`],
                            ['실적 환율', `${fmtRate(detailData.meta.actualExchangeRate)}원`],
                            ['환율 차이', diff == null ? '-' : `${diff > 0 ? '+' : ''}${fmtRate(diff)}원`],
                            ['통관 부대비', `₩${fmt(detailData.meta.totalClearanceCost)}`],
                          ].map(([label, value]) => (
                            <div key={label} className="bg-white rounded-lg p-3 border border-gray-200">
                              <div className="text-xs text-gray-500 mb-0.5">{label}</div>
                              <div className={`text-sm font-semibold ${
                                label === '환율 차이' && diff != null
                                  ? diff > 0 ? 'text-red-600' : 'text-green-600'
                                  : label === '확정 환율' && noContract ? 'text-orange-500' : 'text-gray-900'
                              }`}>{value}</div>
                            </div>
                          ))}
                        </div>

                        {noContract && (
                          <div className="bg-orange-50 border border-orange-200 rounded-lg p-3 text-sm text-orange-700">
                            확정환율(발주 시점 환율)이 입력되지 않아 환율차이를 산출할 수 없습니다.
                            발주 상세 → 확정환율 입력 후 재계산하세요.
                          </div>
                        )}

                        {/* 송금 합계 */}
                        {detailData.meta.totalRemittedFx > 0 && (
                          <div className="bg-blue-50 rounded-lg p-3 text-sm text-blue-700">
                            송금 실적: {detailData.po.currency} {fmt(detailData.meta.totalRemittedFx)} → ₩{fmt(detailData.meta.totalRemittedKrw)}
                            {diff != null && diff !== 0 && (
                              <span className={`ml-2 font-medium ${diff > 0 ? 'text-red-600' : 'text-green-600'}`}>
                                (환율차 {diff > 0 ? '손실' : '이익'})
                              </span>
                            )}
                          </div>
                        )}
                      </>
                    );
                  })()}

                  {/* 품목별 원가 테이블 */}
                  <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
                    <table className="w-full text-sm">
                      <thead className="bg-gray-50 border-b border-gray-200">
                        <tr>
                          {['품목', '수량', '구매가(외화)', '구매가(KRW)', '통관 부대비', '은행수수료', '총원가', '단위원가(VAT별도)'].map(h => (
                            <th key={h} className="px-3 py-2 text-left text-xs font-medium text-gray-500">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {detailData.summaries.map(s => {
                          const poDetail = detailData.po.details?.find(d => d.itemId === s.itemId);
                          return (
                            <tr key={s.id}>
                              <td className="px-3 py-2">
                                <div className="font-medium text-gray-800">{poDetail?.item?.nameKo || '-'}</div>
                                <div className="text-xs text-gray-400">{poDetail?.item?.sku}</div>
                              </td>
                              <td className="px-3 py-2">{s.qty} {poDetail?.item?.unit}</td>
                              <td className="px-3 py-2">{detailData.po.currency} {fmt(s.purchasePrice)}</td>
                              <td className="px-3 py-2">₩{fmt(s.purchasePriceKrw)}</td>
                              {/* 통관 부대비 = 총원가 − 구매가 − 은행수수료 (은행수수료는 별도 열로 뺀다) */}
                              <td className="px-3 py-2">₩{fmt(Number(s.totalCostKrw) - Number(s.purchasePriceKrw) - Number(s.bankFee || 0))}</td>
                              <td className="px-3 py-2">₩{fmt(s.bankFee || 0)}</td>
                              <td className="px-3 py-2 font-semibold text-blue-700">₩{fmt(s.totalCostKrw)}</td>
                              {/* totalCostKrw 자체가 VAT 제외 취득원가이므로 저장된 단위원가를 그대로 쓴다.
                                  (이전엔 여기서 vatAmount 추정치를 뺐는데, 총원가에 없는 VAT를 빼서 통관 전 발주가 10% 낮게 나왔다) */}
                              <td className="px-3 py-2 font-semibold text-gray-900">₩{fmt(s.unitCostKrw)}</td>
                            </tr>
                          );
                        })}
                        {/* 합계 행 */}
                        <tr className="bg-blue-50 font-semibold">
                          <td className="px-3 py-2 text-gray-700" colSpan={6}>합계</td>
                          <td className="px-3 py-2 text-blue-700">₩{fmt(detailData.meta.grandTotalKrw)}</td>
                          <td className="px-3 py-2 text-gray-500 text-xs">
                            {detailData.summaries.length > 1 ? (detailData.meta.allocationBasis || '금액 기준 안분') : ''}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  <div className="text-xs text-gray-400 text-right">
                    마지막 계산: {detailData.summaries[0]?.calculatedAt?.slice(0, 16).replace('T', ' ')}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
