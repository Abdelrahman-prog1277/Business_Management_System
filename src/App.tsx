import { useEffect, useState } from 'react';
import { AuthProvider, useAuth } from '@/lib/auth';
import Sidebar, { NAV_ITEMS } from '@/components/Sidebar';
import TopBar from '@/components/TopBar';
import SignIn from '@/pages/SignIn';
import Settings from '@/pages/Settings';
import Dashboard from '@/pages/Dashboard';
import Inventory from '@/pages/Inventory';
import StockOps from '@/pages/StockOps';
import Sales from '@/pages/Sales';
import Purchases from '@/pages/Purchases';
import Customers from '@/pages/Customers';
import Suppliers from '@/pages/Suppliers';
import Accounting from '@/pages/Accounting';
import HR from '@/pages/HR';
import Reports from '@/pages/Reports';
import UsersSecurity from '@/pages/UsersSecurity';

function Shell() {
  const { session, profile, loading, signOut } = useAuth();
  const [active, setActive] = useState('dashboard');
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    document.title = 'BMS — Business Management System';
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="animate-pulse text-sm text-slate-500">Loading…</div>
      </div>
    );
  }

  if (!session || !profile) return <SignIn />;

  const page = (() => {
    switch (active) {
      case 'dashboard': return <Dashboard />;
      case 'inventory': return <StockOps />;      case 'sales': return <Sales />;
      case 'purchases': return <Purchases />;
      case 'customers': return <Customers />;
      case 'suppliers': return <Suppliers />;
      case 'accounting': return <Accounting />;
      case 'hr': return <HR />;
      case 'reports': return <Reports />;
      case 'users': return <UsersSecurity />;
      case 'settings': return <Settings />;
      default: return <Dashboard />;
    }
  })();

  const title = NAV_ITEMS.find((i) => i.key === active)?.label ?? 'Dashboard';

  return (
    <div className="min-h-screen bg-slate-50">
      <Sidebar active={active} onNavigate={setActive} onSignOut={signOut} open={menuOpen} onClose={() => setMenuOpen(false)} />
      <div className="lg:pl-64 flex flex-col min-h-screen">
        <TopBar title={title} onOpenMenu={() => setMenuOpen(true)} />
        <main className="flex-1 p-4 lg:p-8">{page}</main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Shell />
    </AuthProvider>
  );
}
