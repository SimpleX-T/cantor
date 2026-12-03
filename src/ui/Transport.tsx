import { usePlayer } from '../audio/engine';
import { TICKS_PER_BEAT } from '../core/types';
import { mixFor, useStore } from '../state/store';
import { Ear, Loop, Metronome, Pause, Play, Stop } from './icons';
import { stop, togglePlay } from './playback';
import { partColor } from './theme';

function Position() {
  const tick = usePlayer((s) => Math.floor(s.tick / (TICKS_PER_BEAT / 4)) * (TICKS_PER_BEAT / 4));
  const bt = useStore((s) => s.built.barTicks);
  const total = useStore((s) => s.built.totalTicks);
  if (tick < 0) {
    return (
      <div className="pos">
        <span className="pos-main">count</span>
        <span className="pos-sub">{Math.ceil(-tick / TICKS_PER_BEAT)}</span>
      </div>
    );
  }
  const bar = Math.floor(tick / bt);
  const beat = Math.floor((tick % bt) / TICKS_PER_BEAT);
  return (
    <div className="pos" aria-label={`Bar ${bar + 1}, beat ${beat + 1}`}>
      <span className="pos-main">
        {String(bar + 1).padStart(2, '0')}
        <i>:</i>
        {beat + 1}
      </span>
      <div className="pos-track">
        <div className="pos-fill" style={{ width: `${Math.min(100, (tick / total) * 100)}%` }} />
      </div>
    </div>
  );
}

function Mixer() {
  const parts = useStore((s) => s.score.parts);
  const mix = useStore((s) => s.mix);
  const setMix = useStore((s) => s.setMix);
  const anySolo = parts.some((p) => mix[p.id]?.solo);
  return (
    <div className="mixer" data-tour="transport-mixer" role="group" aria-label="Mixer">
      {parts.map((p, i) => {
        const m = mixFor(mix, p.id);
        const audible = anySolo ? m.solo : !m.muted;
        return (
          <div className="strip" key={p.id} data-silent={!audible || undefined} style={{ '--part': partColor(i) } as React.CSSProperties}>
            <span className="strip-name" title={p.name}>{p.short}</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={m.volume}
              onChange={(e) => setMix(p.id, { volume: Number(e.target.value) })}
              aria-label={`${p.name} volume`}
              style={{ '--v': m.volume } as React.CSSProperties}
            />
            <button className="ms" data-on={m.muted || undefined} onClick={() => setMix(p.id, { muted: !m.muted })} aria-pressed={m.muted} title={`Mute ${p.name}`}>
              M
            </button>
            <button className="ms solo" data-on={m.solo || undefined} onClick={() => setMix(p.id, { solo: !m.solo })} aria-pressed={m.solo} title={`Solo ${p.name} (hear it alone)`}>
              S
            </button>
          </div>
        );
      })}
    </div>
  );
}

export function Transport() {
  const playing = usePlayer((s) => s.playing);
  const loading = usePlayer((s) => s.loading);
  const fallback = usePlayer((s) => s.usingFallback);
  const prefs = useStore((s) => s.prefs);
  const tempo = useStore((s) => s.score.tempo);
  const loop = useStore((s) => s.loop);
  const cursorBar = useStore((s) => s.cursorBar);
  const barCount = useStore((s) => s.built.barCount);
  const { setPrefs, setMeta, setLoop } = useStore.getState();

  const toggleLoop = () => {
    if (loop) return setLoop(null);
    const from = Math.floor(cursorBar / prefs.barsPerLine) * prefs.barsPerLine;
    setLoop({ from, to: Math.min(barCount, from + prefs.barsPerLine) });
  };

  return (
    <footer className="transport">
      <div className="t-group" data-tour="transport-play">
        <button
          className="t-play"
          data-loading={loading > 0 || undefined}
          onClick={togglePlay}
          aria-label={playing ? 'Pause' : 'Play'}
          aria-busy={loading > 0}
          title={loading ? 'Loading choir voices…' : 'Play / pause (Space)'}
        >
          {playing ? <Pause width={20} height={20} /> : <Play width={20} height={20} />}
        </button>
        <button className="t-btn" onClick={stop} aria-label="Stop" title="Stop (Esc)">
          <Stop />
        </button>
        <Position />
      </div>

      <div className="t-group t-opts" data-tour="transport-opts">
        <button className="t-btn" data-on={!!loop || undefined} onClick={toggleLoop} title="Loop the current line" aria-pressed={!!loop}>
          <Loop />
        </button>
        {loop && (
          <span className="loop-range">
            <input type="number" min={1} max={loop.to} value={loop.from + 1} onChange={(e) => setLoop({ ...loop, from: Math.max(0, Number(e.target.value) - 1) })} aria-label="Loop from bar" />
            –
            <input type="number" min={loop.from + 1} max={barCount} value={loop.to} onChange={(e) => setLoop({ ...loop, to: Math.min(barCount, Number(e.target.value)) })} aria-label="Loop to bar" />
          </span>
        )}
        <button className="t-btn" data-on={prefs.metronome || undefined} onClick={() => setPrefs({ metronome: !prefs.metronome })} title="Metronome" aria-pressed={prefs.metronome}>
          <Metronome />
        </button>
        <button className="t-btn t-text" data-on={prefs.countIn || undefined} onClick={() => setPrefs({ countIn: !prefs.countIn })} title="One bar count-in" aria-pressed={prefs.countIn}>
          1·2·3·4
        </button>
        <button className="t-btn" data-on={prefs.hearTyping || undefined} onClick={() => setPrefs({ hearTyping: !prefs.hearTyping })} title="Hear notes as you type" aria-pressed={prefs.hearTyping}>
          <Ear />
        </button>
        <label className="tempo" title="Tempo (beats per minute)">
          <span>♩</span>
          <input type="range" min={30} max={200} value={tempo} onChange={(e) => setMeta({ tempo: Number(e.target.value) })} aria-label="Tempo" />
          <b>{tempo}</b>
        </label>
      </div>

      <Mixer />
      {fallback && <span className="t-note" title="Sampled voices couldn’t load (offline?). Using the built-in synth.">synth voice</span>}
    </footer>
  );
}
