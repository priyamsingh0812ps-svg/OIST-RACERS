interface StatBarProps {
  label: string;
  value: number;
  baseValue?: number;
  accentClass?: string;
}

export function StatBar({
  label,
  value,
  baseValue,
  accentClass = 'from-cyan-400 to-blue-500',
}: StatBarProps) {
  const clamped = Math.max(0, Math.min(100, value));
  const delta = baseValue !== undefined ? clamped - baseValue : 0;

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="font-tech uppercase tracking-[0.16em] text-slate-300">{label}</span>
        <div className="flex items-center gap-1.5 font-display text-xs font-bold">
          {delta > 0 && <span className="text-emerald-400">+{delta}</span>}
          <span className="text-white">{clamped}</span>
        </div>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800/90 p-[1px]">
        <div
          className={`h-full rounded-full bg-gradient-to-r ${accentClass} transition-all duration-300`}
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}
