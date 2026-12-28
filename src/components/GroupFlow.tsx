import { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, RotateCcw } from 'lucide-react';
import { GROUPS, GROUP_ORDER } from '../lib/meta';
import { AnimatedNumber, Btn, cx } from './ui';

/** Shows how N records are organised into actionable review groups. */
export default function GroupFlow({ counts, total, selected, onSelect, compact }: { counts: Record<string, number>; total: number; selected?: string | null; onSelect?: (key: string | null) => void; compact?: boolean }) {
  const [run, setRun] = useState(0);
  const groups = GROUP_ORDER.filter((g) => (counts[g] || 0) > 0);
  const nonEmpty = groups.length;
  return (
    <div>
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="flex items-baseline gap-3 flex-wrap">
          <span className="mono text-[34px] font-semibold leading-none"><AnimatedNumber value={total} /></span>
          <span className="text-muted text-sm">records</span>
          <ArrowRight className="size-4 text-faint" />
          <span className="mono text-[34px] font-semibold leading-none text-lime"><AnimatedNumber value={nonEmpty} /></span>
          <span className="text-muted text-sm">actionable groups</span>
        </div>
        <Btn size="sm" variant="quiet" onClick={() => setRun((r) => r + 1)}><RotateCcw className="size-3.5" />Replay</Btn>
      </div>

      <div key={run} className="flex h-3.5 rounded-full overflow-hidden bg-raised gap-[2px] mb-5">
        {groups.map((g, i) => (
          <motion.div
            key={g}
            initial={{ width: 0, opacity: 0.4 }}
            animate={{ width: `${((counts[g] || 0) / Math.max(1, total)) * 100}%`, opacity: selected && selected !== g ? 0.3 : 1 }}
            transition={{ delay: 0.15 + i * 0.11, duration: 0.7, ease: [0.2, 0.8, 0.2, 1] }}
            style={{ background: GROUPS[g].color }}
            className="cursor-pointer"
            onClick={() => onSelect?.(selected === g ? null : g)}
            title={`${GROUPS[g].label}: ${counts[g]}`}
          />
        ))}
      </div>

      <div className={cx('grid gap-2.5', compact ? 'sm:grid-cols-2 xl:grid-cols-4' : 'sm:grid-cols-2 xl:grid-cols-3')}>
        {groups.map((g, i) => {
          const m = GROUPS[g];
          const active = selected === g;
          return (
            <motion.button
              key={`${g}-${run}`}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3 + i * 0.08 }}
              onClick={() => onSelect?.(active ? null : g)}
              className={cx('text-left rounded-xl border p-3.5 transition cursor-pointer group', active ? 'bg-raised' : 'bg-panel hover:bg-raised/70')}
              style={{ borderColor: active ? m.color : 'var(--color-line)' }}
            >
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-[12px] font-medium"><span className="size-2 rounded-sm" style={{ background: m.color }} />{m.short}</span>
                <span className="mono text-xl font-semibold" style={{ color: m.color }}>{counts[g]}</span>
              </div>
              <div className="text-[12.5px] text-muted mt-2 leading-snug">{m.blurb}</div>
              {!compact && <div className="text-[12px] mt-2.5 pt-2.5 border-t hairline text-fg/80 leading-snug"><span className="eyebrow mr-1">Action</span>{m.action}</div>}
            </motion.button>
          );
        })}
      </div>
    </div>
  );
}
