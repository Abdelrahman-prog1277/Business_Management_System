import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { getErrorMessage, getErrorMessageFmt } from '@/lib/format';
import type { BusinessSettings } from '@/lib/types';
import Button from '@/components/Button';
import Notice from '@/components/Notice';

export default function Settings() {
  const { profile, hasRole, refreshProfile } = useAuth();
  const [settings, setSettings] = useState<BusinessSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const canEdit = hasRole(['admin']);

  useEffect(() => {
    supabase
      .from('business_settings')
      .select('*')
      .eq('id', 1)
      .maybeSingle()
      .then(({ data, error: err }) => {
        if (err) setError(getErrorMessage(err));
        else setSettings(data as BusinessSettings);
      });
  }, []);

  const update = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    const { error: err } = await supabase
      .from('business_settings')
      .update({
        business_name: settings.business_name,
        address: settings.address,
        phone: settings.phone,
        email: settings.email,
        currency_code: settings.currency_code,
        currency_symbol: settings.currency_symbol,
        timezone: settings.timezone,
      })
      .eq('id', 1);
    setBusy(false);
    if (err) setError(getErrorMessageFmt(err));
    else setSuccess('Business settings saved.');
  };

  if (!settings) {
    return <div className="text-sm text-slate-500">{error || 'Loading settings…'}</div>;
  }

  const field = (key: keyof BusinessSettings, label: string, opts?: { readOnly?: boolean; type?: string }) => (
    <div>
      <label htmlFor={`set-${key}`} className="block text-sm font-medium text-slate-700 mb-1">{label}</label>
      <input
        id={`set-${key}`}
        type={opts?.type || 'text'}
        value={String(settings[key] ?? '')}
        readOnly={opts?.readOnly || !canEdit}
        onChange={(e) => setSettings({ ...settings, [key]: e.target.value })}
        className={`w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 ${opts?.readOnly || !canEdit ? 'bg-slate-50 text-slate-500' : ''}`}
      />
    </div>
  );

  return (
    <div className="max-w-2xl space-y-6">
      {!canEdit && (
        <p className="text-sm text-slate-500">Only administrators can edit the business profile (FR-SET-01).</p>
      )}
      <Notice message={error} kind="error" onDismiss={() => setError(null)} />
      <Notice message={success} kind="success" onDismiss={() => setSuccess(null)} />

      <form onSubmit={update} className="bg-white rounded-xl border border-slate-200 p-6 space-y-5">
        <h2 className="text-sm font-semibold text-slate-900">Business Profile (FR-SET-01)</h2>
        {field('business_name', 'Business name')}
        {field('address', 'Address')}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          {field('phone', 'Phone')}
          {field('email', 'Email', { type: 'email' })}
        </div>

        <h2 className="text-sm font-semibold text-slate-900 pt-2 border-t border-slate-100">Currency & Timezone (FR-SET-02)</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
          {field('currency_code', 'Currency code')}
          {field('currency_symbol', 'Currency display')}
          {field('timezone', 'Business timezone')}
        </div>
        <p className="text-xs text-slate-500">
          The reporting currency applies to all monetary values. Changing it does not relabel historical amounts (FR-SET-02).
        </p>

        {canEdit && (
          <Button type="submit" busy={busy}>Save settings</Button>
        )}
      </form>

      <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-3">
        <h2 className="text-sm font-semibold text-slate-900">Your Profile (FR-SEC-02)</h2>
        <p className="text-sm text-slate-600">
          Signed in as <span className="font-medium text-slate-900">{profile?.email}</span> · role:{' '}
          <span className="font-medium text-slate-900 capitalize">{profile?.role}</span>
        </p>
        <p className="text-xs text-slate-500">
          You can update your own name and phone from the user menu, but privileges (role, active status) can only be changed by an administrator.
        </p>
        <Button
          variant="secondary"
          onClick={async () => {
            await refreshProfile();
            setSuccess('Profile refreshed.');
          }}
        >
          Refresh my profile
        </Button>
      </div>
    </div>
  );
}
