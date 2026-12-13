import { Menu } from 'lucide-react';
import { useAuth } from '@/lib/auth';

interface Props {
  title: string;
  onOpenMenu: () => void;
  right?: React.ReactNode;
}

export default function TopBar({ title, onOpenMenu, right }: Props) {
  const { profile } = useAuth();

  return (
    <header className="sticky top-0 z-20 h-16 bg-white border-b border-slate-200 flex items-center gap-4 px-4 lg:px-8 shrink-0">
      <button
        onClick={onOpenMenu}
        className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100"
        aria-label="Open menu"
      >
        <Menu className="w-5 h-5" />
      </button>
      <h1 className="text-lg font-semibold text-slate-900 truncate">{title}</h1>
      <div className="ml-auto flex items-center gap-3">
        {right}
        <div className="hidden sm:block text-right">
          <p className="text-sm font-medium text-slate-900 leading-tight">{profile?.full_name || profile?.email}</p>
          <p className="text-xs text-slate-500 capitalize leading-tight">{profile?.role}</p>
        </div>
        <div className="w-9 h-9 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-700 text-sm font-semibold shrink-0">
          {profile ? (profile.full_name ? profile.full_name.charAt(0).toUpperCase() : profile.email.charAt(0).toUpperCase()) : '?'}
        </div>
      </div>
    </header>
  );
}
