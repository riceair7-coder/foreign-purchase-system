import { useState, useEffect } from 'react';
import { Link, useLocation, Outlet } from 'react-router-dom';
import { LayoutDashboard, Package, Truck, BarChart3, ShoppingCart, LogOut, AlertTriangle, DollarSign, Ship, PackageCheck, Calculator } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import api from '../services/api';
import type { User } from '../types';

type NavItem = {
  to: string;
  icon: LucideIcon;
  label: string;
  badgeKey: string;
  children?: { to: string; label: string }[];
};

const nav: NavItem[] = [
  { to: '/dashboard', icon: LayoutDashboard, label: '대시보드', badgeKey: '' },
  { to: '/items', icon: Package, label: '품목 관리', badgeKey: '' },
  { to: '/suppliers', icon: Truck, label: '공급업체', badgeKey: '' },
  { to: '/inventory', icon: BarChart3, label: '재고 현황', badgeKey: '' },
  { to: '/inventory/alerts', icon: AlertTriangle, label: '발주 알림', badgeKey: 'alerts' },
  {
    to: '/orders', icon: ShoppingCart, label: '발주 관리', badgeKey: 'pending',
    children: [
      { to: '/orders', label: '발주 목록' },
      { to: '/orders/item-qty', label: '품목별 발주수량' },
    ],
  },
  { to: '/remittances', icon: DollarSign, label: '송금 관리', badgeKey: '' },
  { to: '/clearances', icon: Ship, label: '통관 관리', badgeKey: '' },
  { to: '/receipts', icon: PackageCheck, label: '입고 관리', badgeKey: '' },
  {
    to: '/cost', icon: Calculator, label: '재무/원가', badgeKey: '',
    children: [
      { to: '/cost', label: '원가 계산' },
      { to: '/cost/items', label: '품목별 원가' },
    ],
  },
];

export default function Layout({ user, onLogout }: { user: User; onLogout: () => void }) {
  const { pathname } = useLocation();
  const [badges, setBadges] = useState<Record<string, number>>({});

  useEffect(() => {
    const fetchBadges = () => {
      api.get('/dashboard/stats').then(({ data }) => {
        setBadges({
          alerts: data.alertCount || 0,
          pending: data.orderStats?.pending || 0,
        });
      }).catch(() => {});
    };
    fetchBadges();
    const interval = setInterval(fetchBadges, 30000); // 30초마다 갱신
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="flex h-screen bg-gray-50">
      <aside className="w-60 bg-slate-900 text-white flex flex-col">
        <div className="p-4 border-b border-slate-700">
          <h1 className="text-lg font-bold">외자구매 시스템</h1>
          <p className="text-xs text-slate-400 mt-1">Foreign Purchase</p>
        </div>
        <nav className="flex-1 py-4">
          {nav.map(({ to, icon: Icon, label, badgeKey, children }) => {
            const active = pathname === to || (to !== '/dashboard' && pathname.startsWith(to) && to !== '/inventory') ||
              (to === '/inventory' && pathname === '/inventory') ||
              (to === '/inventory/alerts' && pathname === '/inventory/alerts');
            const badge = badgeKey ? badges[badgeKey] || 0 : 0;
            const sectionActive = pathname === to || pathname.startsWith(to + '/');
            return (
              <div key={to}>
                <Link
                  to={to}
                  className={`flex items-center gap-3 px-4 py-2.5 text-sm transition-colors ${
                    active ? 'bg-slate-700 text-white' : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <Icon size={18} />
                  <span className="flex-1">{label}</span>
                  {badge > 0 && (
                    <span className="bg-red-500 text-white text-xs rounded-full px-1.5 py-0.5 min-w-[20px] text-center">{badge}</span>
                  )}
                </Link>
                {children && sectionActive && (
                  <div className="bg-slate-950/30 py-1">
                    {children.map(ch => {
                      const chActive = pathname === ch.to;
                      return (
                        <Link
                          key={ch.to + ch.label}
                          to={ch.to}
                          className={`flex items-center gap-2 pl-11 pr-4 py-2 text-sm transition-colors ${
                            chActive ? 'text-white font-medium' : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-current opacity-60" />
                          {ch.label}
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
        <div className="p-4 border-t border-slate-700">
          <div className="text-sm text-slate-300 mb-2">{user.name} ({user.role})</div>
          <button onClick={onLogout} className="flex items-center gap-2 text-sm text-slate-400 hover:text-white">
            <LogOut size={16} /> 로그아웃
          </button>
        </div>
      </aside>
      <main className="flex-1 overflow-auto">
        <Outlet />
      </main>
    </div>
  );
}
