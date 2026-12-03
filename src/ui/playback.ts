import { exportAs, exportDocTitle } from './files';
import { engine, usePlayer } from '../audio/engine';
import { noteAt } from '../core/timeline';
import { useStore } from '../state/store';

function loopTicks() {
  const { loop, built } = useStore.getState();
  return loop ? { from: loop.from * built.barTicks, to: loop.to * built.barTicks } : null;
}

export async function play(fromTick?: number) {
  const st = useStore.getState();
  engine.setScore(st.score, st.built);
  engine.setLoop(loopTicks());
  engine.setMetronome(st.prefs.metronome);
  const sync = engine.syncParts(st.score);
  await sync;
  engine.applyMix(st.score, useStore.getState().mix);
  const start = fromTick ?? st.cursorBar * st.built.barTicks;
  await engine.play(start, { countIn: st.prefs.countIn });
}

export function togglePlay() {
  const p = usePlayer.getState();
  if (p.playing) return engine.pause();
  const st = useStore.getState();
  // Resume where we paused, unless the cursor was moved since.
  const pausedAt = p.tick > 0 && p.tick < st.built.totalTicks ? p.tick : undefined;
  const cursorTick = st.cursorBar * st.built.barTicks;
  const resume = pausedAt !== undefined && Math.floor(pausedAt / st.built.barTicks) >= st.cursorBar ? pausedAt : cursorTick;
  return play(resume);
}

export function stop() {
  const st = useStore.getState();
  engine.stop(st.cursorBar * st.built.barTicks);
}

export async function hearChordAt(tick: number) {
  const st = useStore.getState();
  await engine.syncParts(st.score);
  engine.applyMix(st.score, st.mix);
  const notes = st.built.timelines
    .map((tl) => ({ partId: st.score.parts[tl.partIndex].id, midi: noteAt(tl, tick)?.midi }))
    .filter((n): n is { partId: string; midi: number } => n.midi !== undefined);
  engine.auditionChord(notes);
}

/** Keep the engine in step with the document while it plays. */
export function wirePlayback() {
  const offStore = useStore.subscribe((st, prev) => {
    if (st.score !== prev.score || st.built !== prev.built) {
      const tempoChanged = st.score.tempo !== prev.score.tempo || st.score.beatsPerBar !== prev.score.beatsPerBar;
      if (usePlayer.getState().playing && tempoChanged) {
        const at = Math.max(0, engine.position());
        play(at);
      } else {
        engine.setScore(st.score, st.built);
        if (usePlayer.getState().playing) engine.syncParts(st.score).then(() => engine.applyMix(st.score, useStore.getState().mix));
      }
    }
    if (st.mix !== prev.mix || st.score.parts !== prev.score.parts) engine.applyMix(st.score, st.mix);
    if (st.loop !== prev.loop) engine.setLoop(loopTicks());
    if (st.prefs.metronome !== prev.prefs.metronome) engine.setMetronome(st.prefs.metronome);
  });

  const onPlayFrom = (e: Event) => play((e as CustomEvent<number>).detail * useStore.getState().built.barTicks);
  const onChord = (e: Event) => hearChordAt((e as CustomEvent<number>).detail);
  window.addEventListener('cantor:play-from', onPlayFrom);
  window.addEventListener('cantor:chord', onChord);

  const onKey = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement;
    const typing = target.closest('input, textarea, select, [contenteditable]');
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) useStore.getState().redo();
      else useStore.getState().undo();
      return;
    }
    if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      useStore.getState().redo();
      return;
    }
    if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault();
      exportAs('project');
      return;
    }
    if (mod && e.key.toLowerCase() === 'p') {
      e.preventDefault();
      window.dispatchEvent(new CustomEvent('cantor:open-pdf'));
      return;
    }
    if ((e.code === 'Space' && !typing) || (e.code === 'Space' && mod)) {
      e.preventDefault();
      togglePlay();
    }
    if (e.key === 'Escape' && usePlayer.getState().playing) stop();
  };
  window.addEventListener('keydown', onKey);

  // Browsers only allow audio after a gesture: use the first one to start
  // fetching voices, so the first Play is instant.
  const warm = () => engine.syncParts(useStore.getState().score).catch(() => {});
  window.addEventListener('pointerdown', warm, { once: true });
  window.addEventListener('keydown', warm, { once: true });

  // Ensure even raw browser File -> Print suggests "<title> - <composer>".
  let savedTitle: string | null = null;
  const onBeforePrint = () => {
    if (document.body.dataset.printMode === 'custom') return;
    savedTitle = document.title;
    document.title = exportDocTitle(useStore.getState().score);
  };
  const onAfterPrint = () => {
    if (savedTitle !== null) {
      document.title = savedTitle;
      savedTitle = null;
    }
  };
  window.addEventListener('beforeprint', onBeforePrint);
  window.addEventListener('afterprint', onAfterPrint);

  return () => {
    offStore();
    window.removeEventListener('cantor:play-from', onPlayFrom);
    window.removeEventListener('cantor:chord', onChord);
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('pointerdown', warm);
    window.removeEventListener('keydown', warm);
    window.removeEventListener('beforeprint', onBeforePrint);
    window.removeEventListener('afterprint', onAfterPrint);
  };
}
