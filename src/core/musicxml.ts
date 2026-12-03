import { notateBar } from './notation';
import { keyInfo, signatureFor, spell } from './pitch';
import { gmProgram } from './instruments';
import type { BuiltScore } from './timeline';
import type { Clef, Score } from './types';
import { TICKS_PER_BEAT } from './types';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const ACC_NAME: Record<number, string> = {
  [-2]: 'flat-flat', [-1]: 'flat', 0: 'natural', 1: 'sharp', 2: 'double-sharp',
};

function clefXml(clef: Clef): string {
  if (clef === 'bass') return '<clef><sign>F</sign><line>4</line></clef>';
  if (clef === 'treble-8')
    return '<clef><sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change></clef>';
  return '<clef><sign>G</sign><line>2</line></clef>';
}

export function toMusicXml(score: Score, built: BuiltScore): string {
  const k = keyInfo(score.key);
  const sig = signatureFor(score.key);
  const divisions = (TICKS_PER_BEAT * score.beatUnit) / 4; // ticks per quarter
  const quarterBpm = Math.round((score.tempo * 4) / score.beatUnit);

  const out: string[] = [];
  out.push('<?xml version="1.0" encoding="UTF-8" standalone="no"?>');
  out.push(
    '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">',
  );
  out.push('<score-partwise version="4.0">');
  out.push(`<work><work-title>${esc(score.title || 'Untitled')}</work-title></work>`);
  out.push('<identification>');
  if (score.composer) out.push(`<creator type="composer">${esc(score.composer)}</creator>`);
  out.push('<encoding><software>Cantor</software></encoding></identification>');

  out.push('<part-list>');
  out.push('<part-group type="start" number="1"><group-symbol>bracket</group-symbol><group-barline>yes</group-barline></part-group>');
  score.parts.forEach((p, i) => {
    const id = `P${i + 1}`;
    out.push(`<score-part id="${id}"><part-name>${esc(p.name)}</part-name><part-abbreviation>${esc(p.short)}.</part-abbreviation>`);
    out.push(`<score-instrument id="${id}-I1"><instrument-name>${esc(p.instrument)}</instrument-name></score-instrument>`);
    out.push(`<midi-instrument id="${id}-I1"><midi-channel>${(i % 15) + 1 + (i >= 9 ? 1 : 0)}</midi-channel><midi-program>${gmProgram(p.instrument) + 1}</midi-program></midi-instrument></score-part>`);
  });
  out.push('<part-group type="stop" number="1"/>');
  out.push('</part-list>');

  score.parts.forEach((part, pi) => {
    out.push(`<part id="P${pi + 1}">`);
    let prevHyphen = false;
    for (let bar = 0; bar < built.barCount; bar++) {
      out.push(`<measure number="${bar + 1}">`);
      if (bar === 0) {
        out.push(
          `<attributes><divisions>${divisions}</divisions><key><fifths>${k.fifths}</fifths></key>` +
            `<time><beats>${score.beatsPerBar}</beats><beat-type>${score.beatUnit}</beat-type></time>${clefXml(part.clef)}</attributes>`,
        );
        if (pi === 0) {
          out.push(
            `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${quarterBpm}</per-minute></metronome></direction-type><sound tempo="${quarterBpm}"/></direction>`,
          );
        }
      }
      const ann = score.annotations[bar]?.trim();
      if (ann && pi === 0) {
        out.push(`<direction placement="above"><direction-type><words font-weight="bold">${esc(ann)}</words></direction-type></direction>`);
      }

      const accState = new Map<string, number>();
      for (const c of notateBar(score, built, pi, bar)) {
        const n: string[] = ['<note>'];
        if (c.kind === 'rest') {
          n.push(c.barRest ? '<rest measure="yes"/>' : '<rest/>');
        } else {
          const sp = spell(c.note!, score.key, c.midi!);
          n.push(
            `<pitch><step>${sp.letter}</step>${sp.accidental ? `<alter>${sp.accidental}</alter>` : ''}<octave>${sp.octave}</octave></pitch>`,
          );
        }
        n.push(`<duration>${c.ticks}</duration>`);
        if (c.tieStop) n.push('<tie type="stop"/>');
        if (c.tieStart) n.push('<tie type="start"/>');
        n.push('<voice>1</voice>');
        if (!c.barRest) n.push(`<type>${c.type}</type>`);
        for (let d = 0; d < c.dots; d++) n.push('<dot/>');
        if (c.kind === 'note') {
          const sp = spell(c.note!, score.key, c.midi!);
          const id = `${sp.letterIndex}:${sp.octave}`;
          const current = accState.get(id) ?? sig[sp.letterIndex];
          if (current !== sp.accidental && !c.tieStop) {
            n.push(`<accidental>${ACC_NAME[sp.accidental]}</accidental>`);
            accState.set(id, sp.accidental);
          }
        }
        if (c.tuplet) {
          n.push('<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>');
        }
        const notations: string[] = [];
        if (c.tieStop) notations.push('<tied type="stop"/>');
        if (c.tieStart) notations.push('<tied type="start"/>');
        if (c.tuplet?.start) notations.push('<tuplet type="start" bracket="yes"/>');
        if (c.tuplet?.stop) notations.push('<tuplet type="stop"/>');
        if (notations.length) n.push(`<notations>${notations.join('')}</notations>`);

        if (c.lyric) {
          const h = c.lyric.hyphen;
          const syllabic = prevHyphen ? (h ? 'middle' : 'end') : h ? 'begin' : 'single';
          prevHyphen = h;
          n.push(`<lyric number="1"><syllabic>${syllabic}</syllabic><text>${esc(c.lyric.text)}</text></lyric>`);
        } else if (c.melisma) {
          n.push('<lyric number="1"><extend/></lyric>');
        }
        n.push('</note>');
        out.push(n.join(''));
      }
      if (bar === built.barCount - 1) {
        out.push('<barline location="right"><bar-style>light-heavy</bar-style></barline>');
      }
      out.push('</measure>');
    }
    out.push('</part>');
  });
  out.push('</score-partwise>');
  return out.join('\n');
}
