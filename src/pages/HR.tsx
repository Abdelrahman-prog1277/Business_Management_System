import { useEffect, useState, useCallback, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { getErrorMessage, formatDate, todayISO } from '@/lib/format';
import type { Department, Employee, JobPosition } from '@/lib/types';
import Button from '@/components/Button';
import Notice from '@/components/Notice';
import Modal from '@/components/Modal';
import EmptyState from '@/components/EmptyState';
import { Plus, Pencil, Search } from 'lucide-react';

type Tab = 'employees' | 'departments' | 'positions';

interface EmpDraft {
  id?: string;
  employee_code: string;
  full_name: string;
  department_id: string;
  position_id: string;
  phone: string;
  email: string;
  hire_date: string;
  employment_status: 'active' | 'on_leave' | 'terminated';
}

const emptyEmp: EmpDraft = {
  employee_code: '', full_name: '', department_id: '', position_id: '',
  phone: '', email: '', hire_date: todayISO(), employment_status: 'active',
};

export default function HR() {
  const { hasRole } = useAuth();
  const canEdit = hasRole(['admin', 'manager']);
  const canDelete = hasRole(['admin']);

  const [tab, setTab] = useState<Tab>('employees');
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [positions, setPositions] = useState<JobPosition[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);

  const [empModal, setEmpModal] = useState(false);
  const [empDraft, setEmpDraft] = useState<EmpDraft>(emptyEmp);

  const [deptModal, setDeptModal] = useState(false);
  const [deptDraft, setDeptDraft] = useState({ name: '', description: '' });

  const [posModal, setPosModal] = useState(false);
  const [posDraft, setPosDraft] = useState({ title: '', description: '' });

  const load = useCallback(async () => {
    setLoading(true);
    const [emp, dept, pos] = await Promise.all([
      supabase.from('employees').select('*').order('full_name'),
      supabase.from('departments').select('*').order('name'),
      supabase.from('job_positions').select('*').order('title'),
    ]);
    setLoading(false);
    if (emp.error) { setError(getErrorMessage(emp.error)); return; }
    if (dept.error) setError(getErrorMessage(dept.error));
    if (pos.error) setError(getErrorMessage(pos.error));
    setEmployees((emp.data as Employee[]) ?? []);
    setDepartments((dept.data as Department[]) ?? []);
    setPositions((pos.data as JobPosition[]) ?? []);
  }, []);

  useEffect(() => { load(); }, [load]);

  const filteredEmps = employees.filter((e) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return e.full_name.toLowerCase().includes(q) || e.employee_code.toLowerCase().includes(q);
  });

  const saveEmployee = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null); setNotice(null);
    const payload = {
      employee_code: empDraft.employee_code.trim().toUpperCase(),
      full_name: empDraft.full_name.trim(),
      department_id: empDraft.department_id || null,
      position_id: empDraft.position_id || null,
      phone: empDraft.phone.trim(),
      email: empDraft.email.trim(),
      hire_date: empDraft.hire_date || null,
      employment_status: empDraft.employment_status,
    };
    if (!payload.employee_code || !payload.full_name) {
      setError('Employee code and full name are required (FR-HR-01).');
      setBusy(false); return;
    }
    const { error: err } = empDraft.id
      ? await supabase.from('employees').update(payload).eq('id', empDraft.id)
      : await supabase.from('employees').insert(payload);
    setBusy(false);
    if (err) { setError(getErrorMessage(err)); return; }
    setEmpModal(false);
    setNotice(empDraft.id ? 'Employee updated.' : 'Employee added.');
    load();
  };

  const deleteNamed = async (table: 'departments' | 'job_positions', id: string, label: string) => {
    setError(null); setNotice(null);
    const { error: err } = await supabase.from(table).delete().eq('id', id);
    if (err) {
      setError(getErrorMessage(err).includes('foreign key')
        ? `"${label}" is referenced by employees and cannot be removed (FR-HR-02/03).`
        : getErrorMessage(err));
      return;
    }
    setNotice(`"${label}" removed.`);
    load();
  };

  const tabs: { key: Tab; label: string }[] = [
    { key: 'employees', label: `Employees (${employees.length})` },
    { key: 'departments', label: `Departments (${departments.length})` },
    { key: 'positions', label: `Job positions (${positions.length})` },
  ];

  return (
    <div className="space-y-5">
      {error && <Notice message={error} kind="error" onDismiss={() => setError(null)} />}
      {notice && <Notice message={notice} kind="success" onDismiss={() => setNotice(null)} />}

      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        {tabs.map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${tab === t.key ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
            {t.label}
          </button>
        ))}
        <div className="ml-auto flex items-center gap-3">
          {tab === 'employees' && (
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search employees…"
                className="w-56 rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
          )}
          {canEdit && tab === 'employees' && (
            <Button onClick={() => { setEmpDraft(emptyEmp); setEmpModal(true); }}><Plus className="w-4 h-4" /> New employee</Button>
          )}
          {canEdit && tab === 'departments' && <Button onClick={() => setDeptModal(true)}><Plus className="w-4 h-4" /> New department</Button>}
          {canEdit && tab === 'positions' && <Button onClick={() => setPosModal(true)}><Plus className="w-4 h-4" /> New position</Button>}
        </div>
      </div>

      {loading ? (
        <div className="text-sm text-slate-500">Loading HR records…</div>
      ) : tab === 'employees' ? (
        filteredEmps.length === 0 ? (
          <EmptyState>No employees yet. Add your first employee record.</EmptyState>
        ) : (
          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-semibold text-slate-500 uppercase tracking-wide border-b border-slate-200">
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Position</th>
                  <th className="px-4 py-3">Contact</th>
                  <th className="px-4 py-3">Hire date</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody>
                {filteredEmps.map((e) => (
                  <tr key={e.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">{e.employee_code}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">{e.full_name}</td>
                    <td className="px-4 py-3 text-slate-600">{departments.find((d) => d.id === e.department_id)?.name ?? '—'}</td>
                    <td className="px-4 py-3 text-slate-600">{positions.find((p) => p.id === e.position_id)?.title ?? '—'}</td>
                    <td className="px-4 py-3 text-slate-600">{e.phone || e.email || '—'}</td>
                    <td className="px-4 py-3 text-slate-600">{formatDate(e.hire_date)}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                        e.employment_status === 'active' ? 'bg-emerald-50 text-emerald-700' :
                        e.employment_status === 'on_leave' ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-500'}`}>
                        {e.employment_status.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canEdit && (
                        <button onClick={() => {
                          setEmpDraft({
                            id: e.id, employee_code: e.employee_code, full_name: e.full_name,
                            department_id: e.department_id ?? '', position_id: e.position_id ?? '',
                            phone: e.phone, email: e.email, hire_date: e.hire_date ?? todayISO(),
                            employment_status: e.employment_status,
                          });
                          setEmpModal(true);
                        }} className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-600 hover:bg-emerald-50" title="Edit">
                          <Pencil className="w-4 h-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : tab === 'departments' ? (
        departments.length === 0 ? (
          <EmptyState>No departments yet.</EmptyState>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {departments.map((d) => (
              <div key={d.id} className="bg-white rounded-xl border border-slate-200 p-4">
                <p className="text-sm font-semibold text-slate-900">{d.name}</p>
                {d.description && <p className="text-xs text-slate-500 mt-0.5">{d.description}</p>}
                <p className="text-xs text-slate-400 mt-2">{employees.filter((e) => e.department_id === d.id).length} employee(s)</p>
                {canDelete && (
                  <Button variant="ghost" className="mt-2 !px-2 !py-1 text-xs text-red-600" onClick={() => deleteNamed('departments', d.id, d.name)}>Remove</Button>
                )}
              </div>
            ))}
          </div>
        )
      ) : (
        positions.length === 0 ? (
          <EmptyState>No job positions yet.</EmptyState>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {positions.map((p) => (
              <div key={p.id} className="bg-white rounded-xl border border-slate-200 p-4">
                <p className="text-sm font-semibold text-slate-900">{p.title}</p>
                {p.description && <p className="text-xs text-slate-500 mt-0.5">{p.description}</p>}
                <p className="text-xs text-slate-400 mt-2">{employees.filter((e) => e.position_id === p.id).length} employee(s)</p>
                {canDelete && (
                  <Button variant="ghost" className="mt-2 !px-2 !py-1 text-xs text-red-600" onClick={() => deleteNamed('job_positions', p.id, p.title)}>Remove</Button>
                )}
              </div>
            ))}
          </div>
        )
      )}

      {/* Employee modal */}
      <Modal open={empModal} onClose={() => setEmpModal(false)} title={empDraft.id ? 'Edit employee' : 'New employee'}>
        <form onSubmit={saveEmployee} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="e-code" className="block text-sm font-medium text-slate-700 mb-1">Employee code</label>
              <input id="e-code" required value={empDraft.employee_code} onChange={(e) => setEmpDraft({ ...empDraft, employee_code: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
            <div>
              <label htmlFor="e-name" className="block text-sm font-medium text-slate-700 mb-1">Full name</label>
              <input id="e-name" required value={empDraft.full_name} onChange={(e) => setEmpDraft({ ...empDraft, full_name: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="e-dept" className="block text-sm font-medium text-slate-700 mb-1">Department</label>
              <select id="e-dept" value={empDraft.department_id} onChange={(e) => setEmpDraft({ ...empDraft, department_id: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500">
                <option value="">— none —</option>
                {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="e-pos" className="block text-sm font-medium text-slate-700 mb-1">Position</label>
              <select id="e-pos" value={empDraft.position_id} onChange={(e) => setEmpDraft({ ...empDraft, position_id: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500">
                <option value="">— none —</option>
                {positions.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="e-phone" className="block text-sm font-medium text-slate-700 mb-1">Phone</label>
              <input id="e-phone" value={empDraft.phone} onChange={(e) => setEmpDraft({ ...empDraft, phone: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
            <div>
              <label htmlFor="e-email" className="block text-sm font-medium text-slate-700 mb-1">Email</label>
              <input id="e-email" type="email" value={empDraft.email} onChange={(e) => setEmpDraft({ ...empDraft, email: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="e-hire" className="block text-sm font-medium text-slate-700 mb-1">Hire date</label>
              <input id="e-hire" type="date" value={empDraft.hire_date} onChange={(e) => setEmpDraft({ ...empDraft, hire_date: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
            <div>
              <label htmlFor="e-status" className="block text-sm font-medium text-slate-700 mb-1">Employment status</label>
              <select id="e-status" value={empDraft.employment_status} onChange={(e) => setEmpDraft({ ...empDraft, employment_status: e.target.value as EmpDraft['employment_status'] })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500">
                <option value="active">Active</option>
                <option value="on_leave">On leave</option>
                <option value="terminated">Terminated</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setEmpModal(false)}>Cancel</Button>
            <Button type="submit" busy={busy}>{empDraft.id ? 'Save changes' : 'Add employee'}</Button>
          </div>
        </form>
      </Modal>

      {/* Department modal */}
      <Modal open={deptModal} onClose={() => setDeptModal(false)} title="New department">
        <form onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true); setError(null);
          const { error: err } = await supabase.from('departments').insert({ name: deptDraft.name.trim(), description: deptDraft.description.trim() });
          setBusy(false);
          if (err) { setError(getErrorMessage(err)); return; }
          setDeptModal(false); setDeptDraft({ name: '', description: '' }); setNotice('Department created.'); load();
        }} className="space-y-4">
          <div>
            <label htmlFor="d-name" className="block text-sm font-medium text-slate-700 mb-1">Name</label>
            <input id="d-name" required value={deptDraft.name} onChange={(e) => setDeptDraft({ ...deptDraft, name: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
          </div>
          <div>
            <label htmlFor="d-desc" className="block text-sm font-medium text-slate-700 mb-1">Description</label>
            <input id="d-desc" value={deptDraft.description} onChange={(e) => setDeptDraft({ ...deptDraft, description: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
          </div>
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setDeptModal(false)}>Cancel</Button>
            <Button type="submit" busy={busy}>Create</Button>
          </div>
        </form>
      </Modal>

      {/* Position modal */}
      <Modal open={posModal} onClose={() => setPosModal(false)} title="New job position">
        <form onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true); setError(null);
          const { error: err } = await supabase.from('job_positions').insert({ title: posDraft.title.trim(), description: posDraft.description.trim() });
          setBusy(false);
          if (err) { setError(getErrorMessage(err)); return; }
          setPosModal(false); setPosDraft({ title: '', description: '' }); setNotice('Position created.'); load();
        }} className="space-y-4">
          <div>
            <label htmlFor="jp-title" className="block text-sm font-medium text-slate-700 mb-1">Title</label>
            <input id="jp-title" required value={posDraft.title} onChange={(e) => setPosDraft({ ...posDraft, title: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
          </div>
          <div>
            <label htmlFor="jp-desc" className="block text-sm font-medium text-slate-700 mb-1">Description</label>
            <input id="jp-desc" value={posDraft.description} onChange={(e) => setPosDraft({ ...posDraft, description: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
          </div>
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setPosModal(false)}>Cancel</Button>
            <Button type="submit" busy={busy}>Create</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
