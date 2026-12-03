import { CacheStorage, Soundfont } from 'smplr';
import type { Storage } from 'smplr';
import { create } from 'zustand';
import type { BuiltScore } from '../core/timeline';
import type { Score } from '../core/types';
import { TICKS_PER_BEAT } from '../core/types';

/**
 * Playback engine.
 *
 * Web Audio can't be told "play this whole song"; it plays sounds at exact
 * clock times. So we run a small scheduler: every 25 ms it books the notes
 * that fall in the next ~200 ms on the audio clock. Timing stays sample-
 * accurate even if the UI thread stutters, and edits made during playback
 * are heard as soon as the scheduler reaches them.
 */

interface Voice {
  start(e: { note: number; time: number; duration: number; velocity: number }): void;
  stop(): void;
}

interface PartChannel {
  gain: GainNode;
  instrument: string;
  voice: Voice | null;
  loading: Promise<void> | null;
}

interface NoteEv {
  partId: string;
  midi: number;
  start: number;
  dur: number;
}

export interface PlayerState {
  playing: boolean;
  /** Current position in ticks; negative during count-in. */
  tick: number;
  loading: number; // instruments still loading
  error: string | null;
  usingFallback: boolean;
}

export const usePlayer = create<PlayerState>(() => ({
  playing: false,
  tick: 0,
  loading: 0,
  error: null,
  usingFallback: false,
}));

const LOOKAHEAD = 0.2;
const LOAD_TIMEOUT = 12000;

/**
 * Every part may use the same instrument; without this each would download
 * the same 3–4 MB sample file. One in-flight request per URL, persisted in
 * the browser's Cache API so the second visit loads instantly.
 */
const persistent = (() => {
  try {
    return CacheStorage('cantor-voices');
  } catch {
    return null;
  }
})();
const inflight = new Map<string, ReturnType<Storage['fetch']>>();
const sharedStorage: Storage = {
  fetch(url) {
    let p = inflight.get(url);
    if (!p) {
      p = (persistent ?? { fetch: (u: string) => fetch(u) }).fetch(url).then(async (res) => {
        // Buffer once so every reader gets the same bytes.
        const buf = await res.arrayBuffer();
        const text = () => Promise.resolve(new TextDecoder().decode(buf));
        return { status: res.status, arrayBuffer: () => Promise.resolve(buf.slice(0)), text, json: async () => JSON.parse(await text()) };
      });
      p.catch(() => inflight.delete(url));
      inflight.set(url, p);
    }
    return p;
  },
};
const INTERVAL = 25;

/** A vowel-ish synth used when the sampled voices can't be fetched (offline). */
function makeFallbackVoice(ctx: AudioContext, dest: AudioNode): Voice {
  const live = new Set<{ stop: (t: number) => void }>();
  return {
    start({ note, time, duration, velocity }) {
      const f = 440 * 2 ** ((note - 69) / 12);
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = f;
      const vib = ctx.createOscillator();
      const vibAmt = ctx.createGain();
      vib.frequency.value = 5.2;
      vibAmt.gain.value = f * 0.006;
      vib.connect(vibAmt).connect(osc.frequency);
      // Two formants of an open "ah".
      const f1 = ctx.createBiquadFilter();
      f1.type = 'bandpass';
      f1.frequency.value = 760;
      f1.Q.value = 5;
      const f2 = ctx.createBiquadFilter();
      f2.type = 'bandpass';
      f2.frequency.value = 1180;
      f2.Q.value = 6;
      const env = ctx.createGain();
      const peak = (velocity / 127) * 0.5;
      const end = time + duration;
      env.gain.setValueAtTime(0, time);
      env.gain.linearRampToValueAtTime(peak, time + 0.08);
      env.gain.setValueAtTime(peak, Math.max(time + 0.08, end - 0.05));
      env.gain.linearRampToValueAtTime(0, end + 0.12);
      osc.connect(f1).connect(env);
      osc.connect(f2).connect(env);
      env.connect(dest);
      osc.start(time);
      vib.start(time);
      osc.stop(end + 0.15);
      vib.stop(end + 0.15);
      const handle = {
        stop: (t: number) => {
          env.gain.cancelScheduledValues(t);
          env.gain.setTargetAtTime(0, t, 0.02);
          try {
            osc.stop(t + 0.1);
            vib.stop(t + 0.1);
          } catch {
            /* already stopped */
          }
        },
      };
      live.add(handle);
      osc.onended = () => live.delete(handle);
    },
    stop() {
      for (const h of live) h.stop(ctx.currentTime);
      live.clear();
    },
  };
}

function impulse(ctx: AudioContext, seconds: number, decay: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** decay;
  }
  return buf;
}

class Engine {
  private ctx: AudioContext | null = null;
  private bus!: GainNode;
  private clickGain!: GainNode;
  private channels = new Map<string, PartChannel>();

  private events: NoteEv[] = [];
  private totalTicks = 0;
  private beatsPerBar = 4;
  private tps = 1; // ticks per second
  private metronome = false;

  private timer: ReturnType<typeof setInterval> | null = null;
  private raf = 0;
  private anchors: { time: number; tick: number }[] = [];
  private horizonTime = 0;
  private cursorTick = 0;
  private endTime: number | null = null;
  private loop: { from: number; to: number } | null = null;

  private async ensureContext(): Promise<AudioContext> {
    if (!this.ctx) {
      const ctx = new AudioContext({ latencyHint: 'interactive' });
      const master = ctx.createGain();
      master.gain.value = 0.9;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 3;
      this.bus = ctx.createGain();
      const verb = ctx.createConvolver();
      verb.buffer = impulse(ctx, 2.4, 2.6);
      const wet = ctx.createGain();
      wet.gain.value = 0.22;
      this.bus.connect(master);
      this.bus.connect(verb).connect(wet).connect(master);
      master.connect(comp).connect(ctx.destination);
      this.clickGain = ctx.createGain();
      this.clickGain.gain.value = 0.5;
      this.clickGain.connect(ctx.destination);
      this.ctx = ctx;
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    return this.ctx;
  }

  /** Make sure every part has a channel with the right instrument loaded. */
  async syncParts(score: Score): Promise<void> {
    const ctx = await this.ensureContext();
    const ids = new Set(score.parts.map((p) => p.id));
    for (const [id, ch] of this.channels) {
      if (!ids.has(id)) {
        ch.voice?.stop();
        ch.gain.disconnect();
        this.channels.delete(id);
      }
    }
    const loads: Promise<void>[] = [];
    for (const part of score.parts) {
      let ch = this.channels.get(part.id);
      if (!ch) {
        const gain = ctx.createGain();
        gain.connect(this.bus);
        ch = { gain, instrument: '', voice: null, loading: null };
        this.channels.set(part.id, ch);
      }
      if (ch.instrument !== part.instrument) {
        ch.instrument = part.instrument;
        ch.voice?.stop();
        ch.voice = null;
        const target = ch;
        usePlayer.setState((s) => ({ loading: s.loading + 1 }));
        target.loading = (async () => {
          let settled = false;
          // If the samples are slow, sing with the synth until they arrive.
          const timer = setTimeout(() => {
            if (!settled && !target.voice) {
              target.voice = makeFallbackVoice(ctx, target.gain);
              usePlayer.setState({ usingFallback: true });
              settled = true;
              usePlayer.setState((s) => ({ loading: Math.max(0, s.loading - 1) }));
            }
          }, LOAD_TIMEOUT);
          const done = () => {
            clearTimeout(timer);
            if (!settled) {
              settled = true;
              usePlayer.setState((s) => ({ loading: Math.max(0, s.loading - 1) }));
            }
          };
          const wait = new Promise<void>((r) => setTimeout(r, LOAD_TIMEOUT + 50));
          const load = (async () => {
            try {
              const sf = Soundfont(ctx, { instrument: part.instrument, destination: target.gain, storage: sharedStorage });
              await sf.load;
              if (target.instrument === part.instrument) {
                target.voice?.stop();
                target.voice = sf as unknown as Voice;
                const fallbackLeft = [...this.channels.values()].some((c) => c.voice && !('load' in (c.voice as object)));
                if (!fallbackLeft) usePlayer.setState({ usingFallback: false });
              }
            } catch {
              if (!target.voice) target.voice = makeFallbackVoice(ctx, target.gain);
              usePlayer.setState({ usingFallback: true });
            } finally {
              done();
            }
          })();
          await Promise.race([load, wait]);
          target.loading = null;
        })();
      }
      if (ch.loading) loads.push(ch.loading);
    }
    await Promise.all(loads);
  }

  applyMix(score: Score, mix: Record<string, { volume: number; muted: boolean; solo: boolean }>) {
    if (!this.ctx) return;
    const anySolo = score.parts.some((p) => mix[p.id]?.solo);
    for (const p of score.parts) {
      const ch = this.channels.get(p.id);
      if (!ch) continue;
      const m = mix[p.id] ?? { volume: 0.8, muted: false, solo: false };
      const audible = anySolo ? m.solo : !m.muted;
      ch.gain.gain.setTargetAtTime(audible ? m.volume : 0, this.ctx.currentTime, 0.03);
    }
  }

  setScore(score: Score, built: BuiltScore) {
    this.tps = (score.tempo / 60) * TICKS_PER_BEAT;
    this.beatsPerBar = score.beatsPerBar;
    this.totalTicks = built.totalTicks;
    this.events = built.timelines
      .flatMap((tl) =>
        tl.events
          .filter((e) => e.kind === 'note' && e.midi !== undefined)
          .map((e) => ({ partId: score.parts[tl.partIndex].id, midi: e.midi!, start: e.start, dur: e.dur })),
      )
      .sort((a, b) => a.start - b.start);
  }

  setLoop(loop: { from: number; to: number } | null) {
    this.loop = loop;
  }
  setMetronome(on: boolean) {
    this.metronome = on;
  }

  /**
   * The audio clock runs ahead of what's coming out of the speakers by the
   * output latency (often 50–200 ms on Linux). Visuals must follow what is
   * *heard*, so map "now" back to the context time currently being output.
   */
  private heardTime(): number {
    const ctx = this.ctx!;
    const ts = ctx.getOutputTimestamp?.();
    if (ts && ts.contextTime !== undefined && ts.performanceTime !== undefined && ts.performanceTime > 0) {
      return ts.contextTime + (performance.now() - ts.performanceTime) / 1000;
    }
    return ctx.currentTime - (ctx.outputLatency || 0) - (ctx.baseLatency || 0);
  }

  position(): number {
    if (!this.ctx || !this.anchors.length) return usePlayer.getState().tick;
    const now = this.heardTime();
    let a = this.anchors[0];
    if (now < a.time) return a.tick; // still in the output pipeline
    for (const x of this.anchors) if (x.time <= now) a = x;
    return a.tick + (now - a.time) * this.tps;
  }

  async play(fromTick: number, opts: { countIn: boolean }) {
    this.halt();
    const ctx = await this.ensureContext();
    if (usePlayer.getState().loading) {
      await Promise.all([...this.channels.values()].map((c) => c.loading));
    }
    const start = ctx.currentTime + 0.08;
    const lead = opts.countIn ? (this.beatsPerBar * TICKS_PER_BEAT) / this.tps : 0;
    if (lead) {
      for (let b = 0; b < this.beatsPerBar; b++) this.click(start + (b * TICKS_PER_BEAT) / this.tps, b === 0);
    }
    this.anchors = [
      { time: start, tick: fromTick - (lead ? this.beatsPerBar * TICKS_PER_BEAT : 0) },
      { time: start + lead, tick: fromTick },
    ];
    this.horizonTime = start + lead;
    this.cursorTick = fromTick;
    this.endTime = null;
    usePlayer.setState({ playing: true, tick: this.anchors[0].tick });
    this.timer = setInterval(() => this.pump(), INTERVAL);
    this.pump();
    const frame = () => {
      const tick = this.position();
      usePlayer.setState({ tick });
      if (this.endTime !== null && this.heardTime() >= this.endTime) {
        this.stop(this.loop ? this.loop.from : 0);
        return;
      }
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }

  private pump() {
    const ctx = this.ctx;
    if (!ctx) return;
    while (this.endTime === null && this.horizonTime < ctx.currentTime + LOOKAHEAD) {
      const segEnd = this.loop ? Math.min(this.loop.to, this.totalTicks) : this.totalTicks;
      const chunkEnd = Math.min(this.cursorTick + TICKS_PER_BEAT / 2, segEnd);
      const from = this.cursorTick;
      const baseTime = this.horizonTime;
      for (const ev of this.events) {
        if (ev.start < from) continue;
        if (ev.start >= chunkEnd) break;
        const ch = this.channels.get(ev.partId);
        if (!ch?.voice) continue;
        const dur = Math.min(ev.dur, (this.loop ? segEnd : this.totalTicks) - ev.start);
        ch.voice.start({
          note: ev.midi,
          time: baseTime + (ev.start - from) / this.tps,
          // Tiny gap so repeated notes re-articulate.
          duration: Math.max(0.05, dur / this.tps - 0.03),
          velocity: 92,
        });
      }
      if (this.metronome) {
        for (let t = Math.ceil(from / TICKS_PER_BEAT) * TICKS_PER_BEAT; t < chunkEnd; t += TICKS_PER_BEAT) {
          this.click(baseTime + (t - from) / this.tps, t % (this.beatsPerBar * TICKS_PER_BEAT) === 0);
        }
      }
      this.horizonTime = baseTime + (chunkEnd - from) / this.tps;
      this.cursorTick = chunkEnd;
      if (chunkEnd >= segEnd) {
        if (this.loop && this.loop.to > this.loop.from) {
          this.cursorTick = this.loop.from;
          this.anchors.push({ time: this.horizonTime, tick: this.loop.from });
          if (this.anchors.length > 8) this.anchors.splice(0, this.anchors.length - 8);
        } else {
          this.endTime = this.horizonTime + 0.1;
        }
      }
    }
  }

  private click(time: number, accent: boolean) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.frequency.value = accent ? 1760 : 1175;
    env.gain.setValueAtTime(0.0001, time);
    env.gain.exponentialRampToValueAtTime(accent ? 0.6 : 0.35, time + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.06);
    osc.connect(env).connect(this.clickGain);
    osc.start(time);
    osc.stop(time + 0.08);
  }

  private halt() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    cancelAnimationFrame(this.raf);
    for (const ch of this.channels.values()) ch.voice?.stop();
  }

  pause() {
    const tick = Math.max(0, this.position());
    this.halt();
    this.anchors = [];
    usePlayer.setState({ playing: false, tick });
  }

  stop(toTick = 0) {
    this.halt();
    this.anchors = [];
    usePlayer.setState({ playing: false, tick: toTick });
  }

  /** Play a single note now (hear-as-you-type, clicking a note). */
  async audition(partId: string, midis: number[], seconds = 0.7) {
    const ctx = await this.ensureContext();
    const ch = this.channels.get(partId);
    if (!ch) return;
    if (ch.loading) await ch.loading;
    for (const m of midis) ch.voice?.start({ note: m, time: ctx.currentTime + 0.01, duration: seconds, velocity: 90 });
  }

  /** Play several parts' notes together (a chord). */
  async auditionChord(notes: { partId: string; midi: number }[], seconds = 1.2) {
    const ctx = await this.ensureContext();
    for (const n of notes) {
      const ch = this.channels.get(n.partId);
      if (ch?.loading) await ch.loading;
      ch?.voice?.start({ note: n.midi, time: ctx.currentTime + 0.01, duration: seconds, velocity: 90 });
    }
  }

  get isPlaying() {
    return usePlayer.getState().playing;
  }
}

export const engine = new Engine();
