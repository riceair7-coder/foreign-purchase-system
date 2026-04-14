export interface User {
  id: string;
  email: string;
  name: string;
  role: 'ADMIN' | 'MANAGER' | 'USER';
}

export interface Item {
  id: string;
  sku: string;
  nameKo: string;
  nameEn: string | null;
  category: string;
  unit: string;
  leadTimeDays: number;
  moq: number;
  hsCode: string | null;
  originCountry: string | null;
  isActive: boolean;
  remarks: string | null;
  createdAt: string;
  updatedAt: string;
  inventory?: Inventory;
  suppliers?: ItemSupplier[];
}

export interface Supplier {
  id: string;
  companyName: string;
  country: string;
  currency: string;
  paymentTerms: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  bankInfo: string | null;
  isActive: boolean;
  remarks: string | null;
  createdAt: string;
  updatedAt: string;
  items?: ItemSupplier[];
}

export interface ItemSupplier {
  id: string;
  itemId: string;
  supplierId: string;
  unitPrice: number;
  priceCurrency: string;
  moqOverride: number | null;
  leadTimeOverride: number | null;
  isPreferred: boolean;
  item?: Item;
  supplier?: Supplier;
}

export interface Inventory {
  id: string;
  itemId: string;
  qtyOnHand: number;
  qtyReserved: number;
  qtyOnOrder: number;
  safetyStock: number;
  reorderPoint: number;
  lastCountedAt: string | null;
  item?: Item;
}

export interface InventoryAlert extends Inventory {
  available: number;
  suggestedQty: number;
  preferredSupplier: Supplier | null;
  preferredPrice: number | null;
  preferredCurrency: string | null;
}

export type PoStatus = 'DRAFT' | 'PENDING' | 'APPROVED' | 'ORDERED' | 'PARTIAL' | 'RECEIVED' | 'CLOSED';

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  supplierId: string;
  status: PoStatus;
  currency: string;
  exchangeRate: number | null;
  totalAmount: number;
  orderDate: string | null;
  expectedDelivery: string | null;
  createdBy: string;
  remarks: string | null;
  createdAt: string;
  updatedAt: string;
  supplier?: Supplier;
  details?: PoDetail[];
  approval?: Approval;
  _count?: { details: number };
}

export interface PoDetail {
  id: string;
  poId: string;
  itemId: string;
  qtyOrdered: number;
  unitPrice: number;
  lineTotal: number;
  unit: string;
  item?: Item;
}

export interface Approval {
  id: string;
  poId: string;
  approverId: string;
  decision: 'PENDING' | 'APPROVED' | 'REJECTED';
  comment: string | null;
  decidedAt: string | null;
}

export interface PaginatedResponse<T> {
  total: number;
  page: number;
  limit: number;
  [key: string]: T[] | number;
}
