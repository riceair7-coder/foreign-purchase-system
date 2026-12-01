import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './hooks/useAuth';
import Layout from './components/Layout';
import Login from './pages/Login';
import DashboardPage from './pages/dashboard/DashboardPage';
import ItemsPage from './pages/items/ItemsPage';
import SuppliersPage from './pages/suppliers/SuppliersPage';
import InventoryPage from './pages/inventory/InventoryPage';
import AlertsPage from './pages/inventory/AlertsPage';
import OrdersPage from './pages/orders/OrdersPage';
import RemittancesPage from './pages/remittances/RemittancesPage';
import ClearancesPage from './pages/clearances/ClearancesPage';
import ReceiptsPage from './pages/receipts/ReceiptsPage';
import CostPage from './pages/cost/CostPage';
import CostItemsPage from './pages/cost/CostItemsPage';
import OrderItemQtyPage from './pages/orders/OrderItemQtyPage';

function App() {
  const { user, logout } = useAuth();

  if (!user) {
    return (
      <BrowserRouter basename="/foreignpurchase">
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="*" element={<Navigate to="/login" />} />
        </Routes>
      </BrowserRouter>
    );
  }

  return (
    <BrowserRouter basename="/foreignpurchase">
      <Routes>
        <Route element={<Layout user={user} onLogout={logout} />}>
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/items" element={<ItemsPage />} />
          <Route path="/suppliers" element={<SuppliersPage />} />
          <Route path="/inventory" element={<InventoryPage />} />
          <Route path="/inventory/alerts" element={<AlertsPage />} />
          <Route path="/orders" element={<OrdersPage />} />
          <Route path="/orders/item-qty" element={<OrderItemQtyPage />} />
          <Route path="/remittances" element={<RemittancesPage />} />
          <Route path="/clearances" element={<ClearancesPage />} />
          <Route path="/receipts" element={<ReceiptsPage />} />
          <Route path="/cost" element={<CostPage />} />
          <Route path="/cost/items" element={<CostItemsPage />} />
          <Route path="/" element={<Navigate to="/dashboard" />} />
          <Route path="*" element={<Navigate to="/dashboard" />} />
        </Route>
        <Route path="/login" element={<Navigate to="/dashboard" />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
