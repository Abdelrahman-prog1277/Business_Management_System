let currencySymbol = 'EGP';

export function setCurrencySymbol(symbol: string) {
  currencySymbol = symbol || 'EGP';
}

export function formatMoney(value: number | null | undefined): string {
  const v = Number(value ?? 0);
  return `${currencySymbol} ${v.toLocaleString('en-EG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatQty(value: number | null | undefined): string {
  const v = Number(value ?? 0);
  return v.toLocaleString('en-EG', { maximumFractionDigits: 4 });
}

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function firstDayOfCurrentMonthISO(): string {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10);
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  return value.slice(0, 10);
}

export function getErrorMessage(error: unknown): string {
  if (!error) return 'Something went wrong';
  const msg = error instanceof Error ? error.message : String(error);
  // Strip technical prefixes for readability
  return msg.replace(/^(\[\{.*\}\]|.*code: \d+\|)\s*/, '').trim() || msg;
}

export function getErrorMessageFmt(error: unknown): string {
  return getErrorMessage(error);
}
