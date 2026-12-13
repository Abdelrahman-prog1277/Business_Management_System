interface Props {
  children: React.ReactNode;
  cols?: number;
}

export default function EmptyState({ children }: Props) {
  return (
    <div className="text-center py-12 text-sm text-slate-500 border border-dashed border-slate-300 rounded-xl">
      {children}
    </div>
  );
}
