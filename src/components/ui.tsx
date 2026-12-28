import { createContext, useContext, useEffect, useRef, useState, useCallback, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { animate, AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, ImageOff, Info, Loader2, X } from 'lucide-react';
import { DIMS, SEVERITY, STATUS, TONE_COLOR } from '../lib/meta';
import type { Severity, Status } from '../lib/types';

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ');

export function Panel({ children, className, paper, ...rest }: { children: ReactNode; className?: string; paper?: boolean } & React.HTMLAttributes<HTMLDivElement>) {
  return <div {...rest} className={cx(paper ? 'paper rounded-2xl border border-paper-line shadow-[0_1px_0_rgba(255,255,255,.6)_inset,0_20px_50px_-30px_rgba(0,0,0,.8)]' : 'panel', className)}>{children}</div>;
}

export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('eyebrow', className)}>{children}</div>;
}

export function PageHeader({ eyebrow, title, children, sub }: { eyebrow: string; title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-7">
      <div className="min-w-0">
        <Eyebrow>{eyebrow}</Eyebrow>
        <h1 className="text-[28px] sm:text-[34px] leading-[1.05] font-bold tracking-tight mt-1.5">{title}</h1>
        {sub && <p className="text-muted mt-2 max-w-2xl text-[14.5px] leading-relaxed">{sub}</p>}
      </div>
      {children && <div className="flex items-center gap-2 flex-wrap">{children}</div>}
    </div>
  );
}

export function StatusBadge({ status, size = 'md' }: { status: Status | string; size?: 'sm' | 'md' }) {
  const m = STATUS[status as Status] || STATUS.pending;
  return (
    <span className={cx('inline-flex items-center gap-1.5 rounded-full border font-medium whitespace-nowrap', size === 'sm' ? 'text-[11px] px-2 py-0.5' : 'text-[12px] px-2.5 py-1')} style={{ color: m.color, borderColor: `${m.color}55`, background: `${m.color}12` }} title={m.hint}>
      <span className="size-1.5 rounded-full" style={{ background: m.color }} />
      {m.label}
    </span>
  );
}

export function SeverityTag({ severity }: { severity: Severity | string }) {
  const m = SEVERITY[severity as Severity] || SEVERITY.info;
  return <span className="mono text-[10px] uppercase tracking-wider font-semibold px-1.5 py-0.5 rounded" style={{ color: m.color, background: `${m.color}18` }}>{m.label}</span>;
}

export function DimState({ dim, state, size = 'md' }: { dim: string; state?: string; size?: 'sm' | 'md' }) {
  const meta = DIMS[dim]?.states[state || ''];
  const color = meta ? TONE_COLOR[meta.tone] : TONE_COLOR.neutral;
  return (
    <span className={cx('inline-flex items-center gap-1.5 rounded-md font-medium whitespace-nowrap', size === 'sm' ? 'text-[11px] px-1.5 py-0.5' : 'text-[12.5px] px-2 py-1')} style={{ color, background: `${color}16`, border: `1px solid ${color}38` }}>
      <span className="size-1.5 rounded-sm rotate-45" style={{ background: color }} />
      {meta?.label || state || 'n/a'}
    </span>
  );
}

export function Btn({ variant = 'ghost', size = 'md', className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger' | 'quiet'; size?: 'sm' | 'md' }) {
  const v = {
    primary: 'bg-lime text-ink hover:brightness-110 font-semibold shadow-[0_0_0_1px_rgba(191,242,61,.4),0_8px_24px_-10px_rgba(191,242,61,.5)]',
    ghost: 'border border-line-strong text-fg hover:bg-raised hover:border-faint',
    danger: 'border border-coral/50 text-coral hover:bg-coral/10',
    quiet: 'text-muted hover:text-fg hover:bg-raised',
  }[variant];
  return (
    <button {...rest} className={cx('inline-flex items-center justify-center gap-2 rounded-lg transition disabled:opacity-40 disabled:pointer-events-none cursor-pointer', size === 'sm' ? 'text-[12.5px] px-3 py-1.5' : 'text-[13.5px] px-4 py-2.5', v, className)}>
      {children}
    </button>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-16 text-muted text-sm">
      <Loader2 className="size-5 animate-spin text-lime" />
      {label || 'Loading'}
    </div>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="rounded-xl border border-coral/40 bg-coral/8 p-4 flex items-start gap-3 text-sm">
      <AlertTriangle className="size-4 text-coral mt-0.5 shrink-0" />
      <div className="flex-1"><div className="font-medium text-coral">Something went wrong</div><div className="text-muted mt-0.5">{message}</div></div>
      {onRetry && <Btn size="sm" onClick={onRetry}>Retry</Btn>}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="text-center py-12 px-6">
      <div className="mx-auto size-10 rounded-full border border-line-strong grid place-items-center text-muted mb-3"><Info className="size-4" /></div>
      <div className="font-medium">{title}</div>
      {children && <div className="text-muted text-sm mt-1 max-w-sm mx-auto">{children}</div>}
    </div>
  );
}

export function AnimatedNumber({ value, className }: { value: number; className?: string }) {
  const [v, setV] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const c = animate(from.current, value, { duration: 0.9, ease: 'easeOut', onUpdate: (x) => { from.current = x; setV(x); } });
    return () => c.stop();
  }, [value]);
  return <span className={className}>{Math.round(v)}</span>;
}

export function Thumb({ src, className, alt }: { src?: string | null; className?: string; alt?: string }) {
  const [bad, setBad] = useState(false);
  if (!src || bad) return <div className={cx('grid place-items-center bg-raised text-faint', className)}><ImageOff className="size-4" /></div>;
  return <img src={src} alt={alt || ''} loading="lazy" onError={() => setBad(true)} className={cx('object-cover bg-raised', className)} />;
}

/** 8x8 visualisation of a 64-bit perceptual hash. With `compare`, differing bits are highlighted. */
export function HashGrid({ hash, compare, size = 7 }: { hash?: string | null; compare?: string | null; size?: number }) {
  if (!hash) return <div className="mono text-[11px] text-faint">no hash</div>;
  const bits = hash.split('').flatMap((c) => parseInt(c, 16).toString(2).padStart(4, '0').split('').map(Number));
  const other = compare ? compare.split('').flatMap((c) => parseInt(c, 16).toString(2).padStart(4, '0').split('').map(Number)) : null;
  return (
    <div className="inline-grid gap-[2px]" style={{ gridTemplateColumns: `repeat(8, ${size}px)` }}>
      {bits.map((b, i) => {
        const diff = other ? other[i] !== b : false;
        return <span key={i} style={{ width: size, height: size, borderRadius: 1.5, background: diff ? '#f2735f' : b ? '#bff23d' : 'rgba(141,151,158,.22)' }} />;
      })}
    </div>
  );
}

export function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { key: T; label: string }[] }) {
  return (
    <div className="inline-flex rounded-lg border border-line-strong p-0.5 bg-canvas/60">
      {options.map((o) => (
        <button key={o.key} onClick={() => onChange(o.key)} className={cx('px-3 py-1.5 text-[12.5px] rounded-md transition cursor-pointer', value === o.key ? 'bg-raised text-fg shadow-sm' : 'text-muted hover:text-fg')}>{o.label}</button>
      ))}
    </div>
  );
}

// ---- toasts ----
interface ToastItem { id: number; msg: string; kind: 'ok' | 'err' }
const ToastCtx = createContext<(msg: string, kind?: 'ok' | 'err') => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const push = useCallback((msg: string, kind: 'ok' | 'err' = 'ok') => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, msg, kind }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), 4800);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="fixed bottom-5 right-5 z-[100] flex flex-col gap-2 max-w-sm">
        <AnimatePresence>
          {items.map((t) => (
            <motion.div key={t.id} initial={{ opacity: 0, y: 14, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, x: 30 }} className="flex items-start gap-3 rounded-xl border bg-panel px-4 py-3 text-sm shadow-2xl" style={{ borderColor: t.kind === 'ok' ? 'rgba(191,242,61,.4)' : 'rgba(242,115,95,.5)' }}>
              {t.kind === 'ok' ? <CheckCircle2 className="size-4 mt-0.5 text-lime shrink-0" /> : <AlertTriangle className="size-4 mt-0.5 text-coral shrink-0" />}
              <span className="flex-1">{t.msg}</span>
              <button onClick={() => setItems((x) => x.filter((i) => i.id !== t.id))} className="text-muted hover:text-fg cursor-pointer"><X className="size-3.5" /></button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}
