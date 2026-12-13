import { type ReactNode } from 'react';
import {
  LayoutDashboard, Package, ShoppingCart, Truck, Users, Building2,
  Wallet, Briefcase, BarChart3, ShieldCheck, Settings, LogOut, X,
} from 'lucide-react';
import { useAuth } from '@/lib/auth';
import type { Role } from '@/lib/types';

export interface NavItem {
  key: string;
  label: string;
  icon: typeof LayoutDashboard;
  roles?: Role[];
}

export const NAV_ITEMS: NavItem[] = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'inventory', label: 'Inventory', icon: Package },
  { key: 'sales', label: 'Sales', icon: ShoppingCart },
  { key: 'purchases', label: 'Purchases', icon: Truck },
  { key: 'customers', label: 'Customers', icon: Users },
  { key: 'suppliers', label: 'Suppliers', icon: Building2 },
  { key: 'accounting', label: 'Accounting', icon: Wallet },
  { key: 'hr', label: 'Human Resources', icon: Briefcase },
  { key: 'reports', label: 'Reports', icon: BarChart3 },
  { key: 'users', label: 'Users & Security', icon: ShieldCheck, roles: ['admin'] },
  { key: 'settings', label: 'System Settings', icon: Settings },
];

interface Props {
  active: string;
  onNavigate: (key: string) => void;
  onSignOut: () => void;
  open: boolean;
  onClose: () => void;
}

export default function Sidebar({ active, onNavigate, onSignOut, open, onClose }: Props) {
  const { profile } = useAuth();
  if (!profile) return null;

  const items = NAV_ITEMS.filter((item) => !item.roles || item.roles.includes(profile.role));

  const handleClick = (key: string) => {
    onNavigate(key);
    onClose();
  };

  const nav = (
    <div className="flex flex-col h-full bg-slate-900 text-slate-300">
      <div className="flex items-center gap-2.5 px-5 h-16 border-b border-slate-800 shrink-0">
        <div className="w-8 h-8 rounded-lg bg-emerald-500 flex items-center justify-center">
          <Package className="w-4.5 h-4.5 w-5 h-5 text-white" />
        </div>
        <div>
          <p className="text-white font-semibold text-sm leading-tight">BMS</p>
          <p className="text-slate-500 text-xs leading-tight">Business Management</p>
        </div>
        <button
          onClick={onClose}
          className="ml-auto lg:hidden p-1.5 rounded-lg hover:bg-slate-800 text-slate-400"
          aria-label="Close menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto py-4 px-3 space-y-0.5">
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = active === item.key;
          return (
            <button
              key={item.key}
              onClick={() => handleClick(item.key)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Icon className="w-4.5 h-4.5 w-5 h-5 shrink-0" />
              {item.label}
            </button>
          );
        })}
      </nav>

      <div className="border-t border-slate-800 p-3 shrink-0">
        <div className="flex items-center gap-3 px-2 py-2">
          <div className="w-9 h-9 rounded-full bg-slate-700 flex items-center justify-center text-white text-sm font-semibold shrink-0">
            {profile.full_name ? profile.full_name.charAt(0).toUpperCase() : profile.email.charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm text-white font-medium truncate">{profile.full_name || profile.email}</p>
            <p className="text-xs text-slate-500 capitalize">{profile.role}</p>
          </div>
          <button
            onClick={onSignOut}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <div className="hidden lg:block fixed inset-y-0 left-0 w-64 z-30">{nav}</div>
      <div
        className={`lg:hidden fixed inset-0 z-40 bg-slate-900/60 transition-opacity ${
          open ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
        onClick={onClose}
      />
      <div
        className={`lg:hidden fixed inset-y-0 left-0 w-72 z-50 transform transition-transform duration-200 ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {nav}
      </div>
    </>
  );
}
