import abcjs from 'abcjs';
import type { AbcElem, ClickListenerAnalysis, NoteTimingEvent, TuneObject } from 'abcjs';
import { useEffect, useMemo, useRef, useState } from 'react';
import { engine, usePlayer } from '../audio/engine';
import { toAbc } from '../core/abc';
import { noteAt } from '../core/timeline';
import { TICKS_PER_BEAT } from '../core/types';
import { useStore } from '../state/store';
import { revealSlot } from './editor/commands';

interface TimedEvent {
  tick: number;
  /** voice class ("abcjs-v2") → elements that start sounding here */
  byVoice: Map<string, Element[]>;
}

const FORMAT = {
  titlefont: '"Instrument Serif" 30',
  subtitlefont: '"Instrument Serif" 18',
  composerfont: '"Geist Variable" italic 12',
  vocalfont: '"Geist Variable" 11',
  annotationfont: '"Geist Variable" bold 11',
  voicefont: '"Geist Variable" 11',
  tempofont: '"Geist Variable" 11',
  measurefont: '"Geist Mono Variable" 9',
};

export function StaffView() {
  const score = useStore((s) => s.score);
  const built = useStore((s) => s.built);
  const layout = useStore((s) => s.prefs.layout);
  const bpl = useStore((s) => s.prefs.barsPerLine);
  const host = useRef<HTMLDivElement>(null);
  const timeline = useRef<TimedEvent[]>([]);
  const [renderError, setRenderError] = useState<string | null>(null);

  const abc = useMemo(() => toAbc(score, built, { layout, barsPerLine: bpl }), [score, built, layout, bpl]);

  // Render (debounced so typing stays smooth).
  useEffect(() => {
    const t = setTimeout(() => {
      if (!host.current) return;
      try {
        const half = Math.ceil(score.parts.length / 2);
        const [tune] = abcjs.renderAbc(host.current, abc, {
          add_classes: true,
          responsive: 'resize',
          staffwidth: 860,
          paddingtop: 8,
          paddingbottom: 24,
          paddingleft: 4,
          paddingright: 4,
          foregroundColor: 'currentColor',
          selectionColor: 'var(--accent)',
          format: FORMAT,
          clickListener: (el: AbcElem, _n: number, _c: string, a: ClickListenerAnalysis) => {
            const bar = a.line * bpl + a.measure;
            const part = layout === 'closed' ? (a.staffPos === 0 ? a.voice : half + a.voice) : a.staffPos;
            const st = useStore.getState();
            st.setCursorBar(bar);
            const ms = el.currentTrackMilliseconds;
            const tickInBar = typeof ms === 'number' ? msToTick(ms) - bar * st.built.barTicks : 0;
            revealSlot(part, bar, Math.max(0, tickInBar));
            if (typeof ms === 'number' && !usePlayer.getState().playing) {
              const tick = msToTick(ms);
              const ev = noteAt(st.built.timelines[part], tick + 1);
              const p = st.score.parts[part];
              if (ev?.midi && p) {
                engine.syncParts(st.score).then(() => {
                  engine.applyMix(st.score, st.mix);
                  engine.audition(p.id, [ev.midi!]);
                });
              }
            }
          },
        }) as TuneObject[];
        tune.setTiming();
        timeline.current = ((tune as TuneObject & { noteTimings?: NoteTimingEvent[] }).noteTimings ?? [])
          .filter((e) => e.type === 'event' && e.elements)
          .map((e) => {
            const byVoice = new Map<string, Element[]>();
            for (const group of e.elements!) {
              for (const el of group) {
                const v = [...el.classList].find((c) => /^abcjs-v\d+$/.test(c)) ?? 'v?';
                const list = byVoice.get(v) ?? [];
                list.push(el);
                byVoice.set(v, list);
              }
            }
            return { tick: msToTick(e.milliseconds), byVoice };
          });
        setRenderError(null);
      } catch (err) {
        setRenderError(err instanceof Error ? err.message : String(err));
      }
    }, 120);

    function msToTick(ms: number) {
      const quarterBpm = Math.round((score.tempo * 4) / score.beatUnit);
      const ticksPerQuarter = (TICKS_PER_BEAT * score.beatUnit) / 4;
      return Math.round((ms / 60000) * quarterBpm * ticksPerQuarter);
    }
    return () => clearTimeout(t);
  }, [abc, bpl, layout, score.parts.length, score.tempo, score.beatUnit]);

  // Playhead: light up the notes sounding now, per voice; follow the line.
  useEffect(() => {
    let lit: Element[] = [];
    let lastIndex = -2;
    let lastLineTop = -1;
    const clear = () => {
      for (const el of lit) el.classList.remove('ph-on');
      lit = [];
    };
    const unsub = usePlayer.subscribe((s) => {
      const evs = timeline.current;
      if (!s.playing || !evs.length) {
        if (lit.length) clear();
        lastIndex = -2;
        return;
      }
      // Last event at or before now.
      let lo = 0;
      let hi = evs.length - 1;
      let idx = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (evs[mid].tick <= s.tick + 1) {
          idx = mid;
          lo = mid + 1;
        } else hi = mid - 1;
      }
      if (idx === lastIndex) return;
      lastIndex = idx;
      clear();
      if (idx < 0) return;
      // For each voice, the most recent event that touched it.
      const seen = new Set<string>();
      for (let i = idx; i >= 0 && i > idx - 64; i--) {
        for (const [v, els] of evs[i].byVoice) {
          if (seen.has(v)) continue;
          seen.add(v);
          for (const el of els) {
            el.classList.add('ph-on');
            lit.push(el);
          }
        }
      }
      const first = lit[0] as SVGGraphicsElement | undefined;
      const pane = host.current?.closest('.pane-scroll');
      if (first && pane) {
        const r = first.getBoundingClientRect();
        const pr = pane.getBoundingClientRect();
        const top = Math.round(r.top);
        if (top !== lastLineTop && (r.top < pr.top + 40 || r.bottom > pr.bottom - 80)) {
          pane.scrollBy({ top: r.top - pr.top - pr.height / 3, behavior: 'smooth' });
        }
        lastLineTop = top;
      }
    });
    return () => {
      unsub();
      clear();
    };
  }, []);

  return (
    <div className="staff-paper">
      {renderError && <div className="staff-error">Couldn’t engrave: {renderError}</div>}
      <div ref={host} className="staff-host" />
    </div>
  );
}
