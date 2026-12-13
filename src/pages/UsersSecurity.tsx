import { useEffect, useState, useCallback, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { getErrorMessage } from '@/lib/format';
import type { Profile, Role } from '@/lib/types';
import Button from '@/components/Button';
import Notice from '@/components/Notice';
import Modal from '@/components/Modal';
import EmptyState from '@/components/EmptyState';
import { UserPlus, KeyRound, ShieldCheck, ShieldOff, Pencil } from 'lucide-react';

const ROLE_LABELS: Record<Role, string> = {
  admin: 'Administrator',
  manager: 'Manager',
  cashier: 'Cashier',
};

export default function UsersSecurity() {
  const { profile: me, refreshProfile } = useAuth();

  const [users, setUsers] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [createModal, setCreateModal] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<Role>('cashier');
  const [newPassword, setNewPassword] = useState('');

  const [pwModal, setPwModal] = useState<Profile | null>(null);
  const [pwValue, setPwValue] = useState('');

  const [editModal, setEditModal] = useState<Profile | null>(null);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<Role>('cashier');

  const isAdmin = me?.role === 'admin';

  const callAdminApi = useCallback(async (body: Record<string, unknown>) => {
    const apiUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/admin-users`;
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (!token) throw new Error('Not signed in');
    const response = await fetch(apiUrl, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload?.error ?? `Request failed (${response.status})`);
    return payload;
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: err } = await supabase.from('profiles').select('*').order('created_at');
    setLoading(false);
    if (err) { setError(getErrorMessage(err)); return; }
    setUsers((data as Profile[]) ?? []);
  }, []);

  useEffect(() => {
    if (isAdmin) load();
    else setLoading(false);
  }, [isAdmin, load]);

  const createUser = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null); setNotice(null);
    try {
      await callAdminApi({
        action: 'create',
        email: newEmail,
        password: newPassword,
        full_name: newName,
        role: newRole,
      });
      setCreateModal(false);
      setNewEmail(''); setNewName(''); setNewPassword(''); setNewRole('cashier');
      setNotice(`Account created for ${newEmail} with role ${ROLE_LABELS[newRole]} (FR-SEC-03).`);
      load();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const resetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!pwModal) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      await callAdminApi({ action: 'set_password', user_id: pwModal.id, password: pwValue });
      setPwModal(null); setPwValue('');
      setNotice('Password reset through the controlled procedure (FR-SEC-03).');
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const setActive = async (u: Profile, isActive: boolean) => {
    setError(null); setNotice(null);
    try {
      await callAdminApi({ action: 'set_active', user_id: u.id, is_active: isActive });
      setNotice(isActive ? `Account "${u.email}" reactivated.` : `Account "${u.email}" deactivated and signed out everywhere (FR-SEC-06).`);
      load();
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  const saveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editModal) return;
    setBusy(true); setError(null); setNotice(null);
    const { error: err } = await supabase.from('profiles').update({
      full_name: editName.trim(),
      role: editRole,
    }).eq('id', editModal.id);
    setBusy(false);
    if (err) { setError(getErrorMessage(err)); return; }
    setEditModal(null);
    setNotice('User updated.');
    load();
    if (me && editModal.id === me.id) refreshProfile();
  };

  if (!isAdmin) {
    return <EmptyState>User management is available to administrators only (FR-SEC-03).</EmptyState>;
  }

  return (
    <div className="space-y-5">
      {error && <Notice message={error} kind="error" onDismiss={() => setError(null)} />}
      {notice && <Notice message={notice} kind="success" onDismiss={() => setNotice(null)} />}

      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-500">
          Permissions are enforced on the server for every operation, not just by hiding menus (FR-SEC-04).
        </p>
        <Button onClick={() => setCreateModal(true)}><UserPlus className="w-4 h-4" /> New user</Button>
      </div>

      {loading ? (
        <div className="text-sm text-slate-500">Loading users…</div>
      ) : users.length === 0 ? (
        <EmptyState>No user accounts found.</EmptyState>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs font-semibold text-slate-500 uppercase tracking-wide border-b border-slate-200">
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                  <td className="px-4 py-3 font-medium text-slate-900">{u.email}</td>
                  <td className="px-4 py-3 text-slate-600">{u.full_name || '—'}</td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${
                      u.role === 'admin' ? 'bg-emerald-50 text-emerald-700' :
                      u.role === 'manager' ? 'bg-sky-50 text-sky-700' : 'bg-slate-100 text-slate-600'}`}>
                      <ShieldCheck className="w-3 h-3" />
                      {ROLE_LABELS[u.role]}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${
                      u.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>
                      {u.is_active ? 'Active' : 'Deactivated'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <button onClick={() => { setEditModal(u); setEditName(u.full_name); setEditRole(u.role); }}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-600 hover:bg-emerald-50" title="Edit user">
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button onClick={() => { setPwModal(u); setPwValue(''); }}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-sky-600 hover:bg-sky-50" title="Reset password">
                      <KeyRound className="w-4 h-4" />
                    </button>
                    {u.id !== me?.id && (u.is_active ? (
                      <button onClick={() => setActive(u, false)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50" title="Deactivate">
                        <ShieldOff className="w-4 h-4" />
                      </button>
                    ) : (
                      <button onClick={() => setActive(u, true)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-600 hover:bg-emerald-50" title="Reactivate">
                        <ShieldCheck className="w-4 h-4" />
                      </button>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Create user modal */}
      <Modal open={createModal} onClose={() => setCreateModal(false)} title="New user account (FR-SEC-03)">
        <form onSubmit={createUser} className="space-y-4">
          <div>
            <label htmlFor="u-email" className="block text-sm font-medium text-slate-700 mb-1">Email</label>
            <input id="u-email" type="email" required value={newEmail} onChange={(e) => setNewEmail(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
          </div>
          <div>
            <label htmlFor="u-name" className="block text-sm font-medium text-slate-700 mb-1">Full name</label>
            <input id="u-name" value={newName} onChange={(e) => setNewName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
          </div>
          <div>
            <label htmlFor="u-role" className="block text-sm font-medium text-slate-700 mb-1">Role</label>
            <select id="u-role" value={newRole} onChange={(e) => setNewRole(e.target.value as Role)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500">
              <option value="cashier">Cashier — sales and payments</option>
              <option value="manager">Manager — purchasing, stock, expenses</option>
              <option value="admin">Administrator — full access including users</option>
            </select>
          </div>
          <div>
            <label htmlFor="u-pw" className="block text-sm font-medium text-slate-700 mb-1">Temporary password (min 6 characters)</label>
            <input id="u-pw" type="password" required minLength={6} value={newPassword} onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setCreateModal(false)}>Cancel</Button>
            <Button type="submit" busy={busy}>Create account</Button>
          </div>
        </form>
      </Modal>

      {/* Reset password modal */}
      <Modal open={!!pwModal} onClose={() => setPwModal(null)} title={`Reset password — ${pwModal?.email ?? ''}`}>
        <form onSubmit={resetPassword} className="space-y-4">
          <div>
            <label htmlFor="pw-new" className="block text-sm font-medium text-slate-700 mb-1">New password (min 6 characters)</label>
            <input id="pw-new" type="password" required minLength={6} value={pwValue} onChange={(e) => setPwValue(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setPwModal(null)}>Cancel</Button>
            <Button type="submit" busy={busy}>Reset password</Button>
          </div>
        </form>
      </Modal>

      {/* Edit user modal */}
      <Modal open={!!editModal} onClose={() => setEditModal(null)} title={`Edit user — ${editModal?.email ?? ''}`}>
        <form onSubmit={saveEdit} className="space-y-4">
          <div>
            <label htmlFor="eu-name" className="block text-sm font-medium text-slate-700 mb-1">Full name</label>
            <input id="eu-name" value={editName} onChange={(e) => setEditName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
          </div>
          <div>
            <label htmlFor="eu-role" className="block text-sm font-medium text-slate-700 mb-1">Role</label>
            <select id="eu-role" value={editRole} onChange={(e) => setEditRole(e.target.value as Role)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500">
              <option value="cashier">Cashier</option>
              <option value="manager">Manager</option>
              <option value="admin">Administrator</option>
            </select>
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setEditModal(null)}>Cancel</Button>
            <Button type="submit" busy={busy}>Save changes</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
