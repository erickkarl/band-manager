// O editor de tablaturas por dentro: muda o modelo do alphaTab e guarda o histórico. Sem tela, roda no Node e no navegador.
// Cada mudança troca os compassos mexidos por cópias; assim uma foto do estado é só uma lista de referências, e desfazer é voltar a foto.

const CHEIO = 3840; // ticks de uma semibreve
/** Instrumentos novos: nome, timbre MIDI, clave e cordas (da mais aguda para a mais grave). Sem cordas, as notas são escritas por altura. */
export const NOVOS = {
  guitarra: ['Guitarra', 27, 'G2', [64, 59, 55, 50, 45, 40]], violao: ['Violão', 25, 'G2', [64, 59, 55, 50, 45, 40]], baixo: ['Baixo', 33, 'F4', [43, 38, 33, 28]],
  bateria: ['Bateria', 0, 'neutral', null], percussao: ['Percussão', 0, 'neutral', null], teclado: ['Teclado', 0, 'G2', []], voz: ['Voz', 52, 'G2', []], sopro: ['Sopro', 66, 'G2', []], outro: ['Instrumento', 0, 'G2', []],
};
/** Peças da bateria na grade: número da peça no Guitar Pro e nome. */
export const PECAS = [[49, 'Ataque'], [57, 'Ataque 2'], [55, 'Splash'], [52, 'China'], [51, 'Condução'], [53, 'Cúpula'], [42, 'Chimbal fechado'], [92, 'Chimbal meio aberto'], [46, 'Chimbal aberto'], [44, 'Chimbal com o pé'], [38, 'Caixa'], [37, 'Aro'], [48, 'Tom 1'], [47, 'Tom 2'], [45, 'Tom 3'], [43, 'Surdo'], [36, 'Bumbo']];
export const DURACOES = [[1, 'Semibreve'], [2, 'Mínima'], [4, 'Semínima'], [8, 'Colcheia'], [16, 'Semicolcheia'], [32, 'Fusa']];
const NOTAS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const nomeNota = (midi) => NOTAS[midi % 12] + (Math.floor(midi / 12) - 1);

/** "1 tempo e meio", "meio tempo", "1/4 de tempo". */
export function emTempos(n) {
  const i = Math.floor(n + 1e-6), r = n - i, inteiro = i ? `${i} tempo${i > 1 ? 's' : ''}` : '';
  if (r < 0.01) return inteiro || 'menos de 1/16 de tempo';
  if (Math.abs(r - 0.5) < 0.01) return i ? `${inteiro} e meio` : 'meio tempo';
  const f = [[0.25, '1/4'], [0.75, '3/4'], [0.125, '1/8'], [0.375, '3/8'], [0.625, '5/8'], [0.875, '7/8'], [1 / 3, '1/3'], [2 / 3, '2/3'], [1 / 6, '1/6'], [5 / 6, '5/6']].find(([v]) => Math.abs(v - r) < 0.01);
  return f ? `${i ? `${inteiro} e ` : ''}${f[1]} de tempo` : `${n.toFixed(2).replace('.', ',')} tempo${n >= 2 ? 's' : ''}`;
}

/* ---------- cópias: só o que pertence ao trecho; as ligações entre notas são refeitas depois ---------- */
const NOTA = ['accentuated', 'bendType', 'bendStyle', 'fret', 'string', 'showStringNumber', 'octave', 'tone', 'percussionArticulation', 'isVisible', 'isLeftHandTapped', 'isHammerPullOrigin', 'isSlurDestination', 'slurDirection', 'harmonicType', 'harmonicValue', 'isGhost', 'isLetRing', 'isPalmMute', 'isDead', 'staccato', 'slideInType', 'slideOutType', 'vibrato', 'isTieDestination', 'tieDirection', 'leftHandFinger', 'rightHandFinger', 'trillValue', 'trillSpeed', 'isTrillStart', 'durationPercent', 'accidentalMode', 'dynamics', 'playbackVelocity', 'playbackVelocityGain', 'playbackStartOffset', 'playbackEndOffset', 'ornament', 'style'];
const BATIDA = ['isEmpty', 'whammyStyle', 'ottava', 'fermata', 'isLegatoOrigin', 'legatoDirection', 'duration', 'dots', 'fade', 'pop', 'slap', 'tap', 'text', 'slashed', 'deadSlapped', 'restDisplayTone', 'restDisplayOctave', 'brushType', 'brushDuration', 'tupletDenominator', 'tupletNumerator', 'whammyBarType', 'vibrato', 'chordId', 'graceType', 'graceSlash', 'size', 'pickStroke', 'tremoloPicking', 'crescendo', 'overrideDisplayDuration', 'golpe', 'dynamics', 'showDynamics', 'invertBeamDirection', 'preferredBeamDirection', 'beamingMode', 'wahPedal', 'barreFret', 'barreShape', 'rasgueado', 'showTimer', 'timer', 'style'];
const COMPASSO = ['clef', 'clefOttava', 'simileMark', 'displayScale', 'displayWidth', 'sustainPedals', 'barLineLeft', 'barLineRight', 'keySignature', 'keySignatureType', 'scoreDisplay', 'tabDisplay', 'slashDisplay', 'numberedDisplay', 'style'];
const MESTRE = ['alternateEndings', 'customBarNumberText', 'customBarNumber', 'isDoubleBar', 'isRepeatStart', 'repeatCount', 'timeSignatureNumerator', 'timeSignatureDenominator', 'timeSignatureCommon', 'beamingRules', 'isFreeTime', 'tripletFeel', 'section', 'syncPoints', 'fermata', 'isAnacrusis', 'displayScale', 'displayWidth', 'directions'];
const passar = (campos, de, para) => { for (const k of campos) if (k in de) para[k] = de[k]; return para; };
/** Campos que o alphaTab calcula no `finish` e que ficariam velhos depois de uma mudança. */
const LIGADAS = ['bendOrigin', 'letRingDestination', 'palmMuteDestination', 'hammerPullOrigin', 'hammerPullDestination', 'slideTarget', 'slideOrigin', 'effectSlurOrigin', 'effectSlurDestination'];
/** Ligações que o arquivo escreveu de propósito e a busca automática não acharia: [origem, destino]. */
const PARES = [['slurOrigin', 'slurDestination'], ['tieOrigin', 'tieDestination']];

export class Obra {
  /** `at`: o alphaTab. `score`: a partitura aberta. */
  constructor(at, score, settings = new at.Settings()) {
    Object.assign(this, { at, m: at.model, score, settings, passado: [], futuro: [], estado: 0, salvo: 0, serie: 0, origem: new WeakMap() });
    score.masterBars.forEach((mb, i) => this.origem.set(mb, i));
    if (this.#soltar()) score.finish(settings);
    this.pos = { t: 0, s: 0, c: 0, v: 0, b: 0, corda: 1 };
    this.ritmo = { duration: 8, dots: 0, tercina: false };
    this.novos = new Set();
  }
  /** O Guitar Pro guarda teclado, voz e sopro com cordas de violão escondidas. Aqui essas notas voltam a ser só alturas. */
  #soltar() {
    let mudou = false;
    for (const t of this.score.tracks) for (const s of t.staves) {
      const { program } = t.playbackInfo;
      if (s.isPercussion || !s.tuning.length || s.showTablature || (program >= 24 && program <= 39) || (program >= 104 && program <= 107)) continue;
      for (const bar of s.bars) for (const v of bar.voices) for (const b of v.beats) for (const n of b.notes) { const x = n.realValueWithoutHarmonic + s.transpositionPitch; n.octave = Math.floor(x / 12); n.tone = x % 12; n.fret = NaN; n.string = NaN; }
      for (const bar of s.bars) for (const v of bar.voices) for (const b of v.beats) b.noteStringLookup.clear();
      s.stringTuning = new this.m.Tuning('', [], false); s.capo = 0; mudou = true;
    }
    return mudou;
  }
  static abrir(at, bytes, settings = new at.Settings()) { return new Obra(at, at.importer.ScoreLoader.loadScoreFromBytes(bytes, settings), settings); }
  static doTexto(at, tex, settings = new at.Settings()) { const r = new at.importer.AlphaTexImporter(); r.initFromString(tex, settings); return r.readScore(); }
  static nova(at, { titulo = '', artista = '', bpm = 120, compasso = '4/4', instrumento = 'guitarra', compassos = 8 } = {}) {
    const [, n = 4, d = 4] = /^\s*(\d{1,2})\s*\/\s*(1|2|4|8|16|32)\b/.exec(compasso || '') || [], txt = (x) => String(x).replace(/[\\"\r\n]+/g, ' ').trim();
    const score = Obra.doTexto(at, `\\title "${txt(titulo)}"\n\\artist "${txt(artista)}"\n\\tempo ${Math.min(400, Math.max(20, Number(bpm) || 120))}\n.\n${Obra.faixaTex(instrumento, compassos, `\\ts ${Math.min(32, Math.max(1, n))} ${d}\n`)}`);
    return new Obra(at, score);
  }
  static faixaTex(instrumento, compassos, antes = '', nome) {
    const [padrao, timbre, clave, cordas] = NOVOS[instrumento] || NOVOS.outro;
    return `\\track "${String(nome || padrao).replace(/[\\"\r\n]+/g, ' ')}"\n\\instrument ${cordas ? timbre : 'percussion'}\n${cordas?.length ? `\\tuning ${cordas.map((x) => nomeNota(x)).join(' ')}\n` : cordas ? '\\tuning piano\n' : ''}\\clef ${clave}\n${antes}${Array(compassos).fill('r.1').join(' | ')}`;
  }

  /* ---------- onde o cursor está ---------- */
  faixa(p = this.pos) { return this.score.tracks[p.t]; }
  pauta(p = this.pos) { return this.faixa(p).staves[p.s]; }
  tipo(p = this.pos) { const s = this.pauta(p); return s.isPercussion ? 'bateria' : s.tuning.length ? 'cordas' : 'altura'; }
  cordas(p = this.pos) { return this.tipo(p) === 'cordas' ? this.pauta(p).tuning.length : 1; }
  voz(c = this.pos.c, p = this.pos) { return this.pauta(p).bars[c]?.voices[p.v] || null; }
  batidas(c = this.pos.c) { return this.voz(c)?.beats || []; }
  batida() { return this.batidas()[this.pos.b] || null; }
  nota() { return this.tipo() === 'cordas' ? this.batida()?.getNoteOnString(this.cordas() - this.pos.corda + 1) || null : this.batida()?.notes[0] || null; }
  /** As notas em que um efeito cai: a da corda do cursor ou, sem cordas, todas as do tempo. */
  alvo() { return this.tipo() === 'cordas' ? [this.nota()].filter(Boolean) : [...this.batida()?.notes || []]; }
  vazio(c = this.pos.c) { const b = this.batidas(c); return !b.length || (b.length === 1 && b[0].isRest && (b[0].isEmpty || b[0].duration === 1) && !b[0].dots); }

  /* ---------- duração ---------- */
  total(c) { const mb = this.score.masterBars[c]; return CHEIO * mb.timeSignatureNumerator / mb.timeSignatureDenominator; }
  ticks(b) {
    if (b.graceType) return 0;
    const d = b.duration, base = d > 0 ? CHEIO / d : CHEIO * -d;
    return base * (b.dots === 2 ? 1.75 : b.dots ? 1.5 : 1) * (b.tupletNumerator > 0 && b.tupletDenominator > 0 ? b.tupletDenominator / b.tupletNumerator : 1);
  }
  /** Quanto falta (positivo) ou sobra (negativo) em uma voz do compasso, em ticks. Compasso vazio está certo. */
  falta(c, voz = this.voz(c)) {
    const b = voz?.beats || [];
    if (!b.length || (b.length === 1 && b[0].isRest && (b[0].isEmpty || b[0].duration === 1))) return 0;
    const f = this.total(c) - b.reduce((n, x) => n + this.ticks(x), 0);
    return Math.abs(f) < 2 ? 0 : f;
  }
  /** Compassos da faixa com duração errada: [{ c, falta (em tempos; negativo = sobra), v }]. */
  errados(p = this.pos) {
    const out = [];
    this.pauta(p).bars.forEach((bar, c) => {
      const mb = this.score.masterBars[c]; if (mb.isFreeTime || bar.simileMark) return;
      for (const voz of bar.voices) { const f = this.falta(c, voz); if (f && !(mb.isAnacrusis && f > 0) && voz.beats.some((b) => !b.isEmpty)) { out.push({ c, v: voz.index, falta: f * mb.timeSignatureDenominator / CHEIO }); break; } }
    });
    return out;
  }

  /** Em que tempo do compasso o cursor está, contando a partir de 1 (2.5 é a metade do segundo tempo). */
  quando() { const { c, b } = this.pos; return 1 + this.batidas(c).slice(0, b).reduce((n, x) => n + this.ticks(x), 0) * this.score.masterBars[c].timeSignatureDenominator / CHEIO; }

  /* ---------- mover ---------- */
  /** Arruma o cursor depois de qualquer mudança. Um tempo além do último só vale se o compasso ainda tem espaço. */
  ajeitar(p = this.pos) {
    p.t = Math.min(Math.max(0, p.t), this.score.tracks.length - 1); p.s = Math.min(p.s, this.faixa(p).staves.length - 1);
    p.c = Math.min(Math.max(0, p.c), this.score.masterBars.length - 1);
    const n = this.batidas(p.c).length, ultimo = n && !(this.falta(p.c) > 0) ? n - 1 : n;
    p.b = Math.min(Math.max(0, p.b), ultimo); p.corda = Math.min(Math.max(1, p.corda), this.cordas(p));
    const b = this.batida();
    if (b && !this.vazio()) this.ritmo = { duration: b.duration, dots: b.dots, tercina: b.tupletNumerator === 3 };
    return p;
  }
  ir(p) { Object.assign(this.pos, p); return this.ajeitar(); }
  /** Anda um tempo. No fim da música, com o último compasso cheio, cria outro. Devolve o índice mudado, se criou. */
  andar(d) {
    const { c, b } = this.pos, n = this.batidas().length;
    if (d < 0) { if (b > 0) this.ir({ b: b - 1 }); else if (c > 0) this.ir({ c: c - 1, b: Infinity }); if (d < 0 && b === 0 && c > 0) this.ir({ b: Math.max(0, this.batidas().length - 1) }); return null; }
    if (b < n - 1 || (b === n - 1 && !this.vazio() && this.falta(c) > 0)) { this.ir({ b: b + 1 }); return null; }
    if (c < this.score.masterBars.length - 1) { this.ir({ c: c + 1, b: 0 }); return null; }
    if (this.vazio()) return null;
    return this.mudar(() => { this.#inserir(c + 1, 1, c); this.ir({ c: c + 1, b: 0 }); });
  }

  /* ---------- histórico ---------- */
  #foto() {
    const { score } = this;
    return { mestres: [...score.masterBars], faixas: score.tracks.map((t) => ({ t, name: t.name, shortName: t.shortName, program: t.playbackInfo.program, pautas: t.staves.map((s) => ({ s, bars: [...s.bars], stringTuning: s.stringTuning, capo: s.capo, chords: s.chords })) })) };
  }
  #voltar(f) {
    this.score.masterBars = [...f.mestres];
    this.score.tracks = f.faixas.map(({ t, pautas, program, ...x }) => { Object.assign(t, x); t.playbackInfo.program = program; for (const { s, bars, ...y } of pautas) Object.assign(s, y, { bars: [...bars] }); return t; });
  }
  /** Primeiro compasso diferente entre o estado de agora e uma foto; 0 quando mudou algo da faixa toda. */
  #diferenca(f) {
    const { score } = this; let de = Infinity;
    if (f.faixas.length !== score.tracks.length) return 0;
    const ver = (a, b) => { const n = Math.max(a.length, b.length); for (let i = 0; i < n && i < de; i++) if (a[i] !== b[i]) de = i; };
    ver(f.mestres, score.masterBars);
    for (const [i, x] of f.faixas.entries()) {
      const t = score.tracks[i]; if (t !== x.t || t.name !== x.name) return 0;
      for (const y of x.pautas) { if (y.s.stringTuning !== y.stringTuning || y.s.capo !== y.capo) return 0; ver(y.bars, y.s.bars); }
    }
    return de;
  }
  /** Faz uma mudança que pode ser desfeita. `f` devolve um texto quando não dá (e não muda nada). `chave`: junta com a mudança anterior de mesma chave. */
  mudar(f, chave) {
    const antes = this.#foto(), pos = { ...this.pos }, ritmo = { ...this.ritmo };
    this.novos = new Set();
    const erro = f();
    if (typeof erro === 'string') return { erro };
    const de = this.#diferenca(antes);
    if (de === Infinity) { this.ajeitar(); return { de }; }
    if (!(chave && this.passado.at(-1)?.chave === chave && this.passado.at(-1).depois === this.estado)) this.passado.push({ foto: antes, pos, ritmo, estado: this.estado, chave });
    this.estado = ++this.serie; this.passado.at(-1).depois = this.estado; this.futuro = [];
    if (this.passado.length > 300) this.passado.shift();
    this.acertar(de); this.ajeitar();
    return { de };
  }
  #trocar(de_, para) {
    const x = de_.pop(); if (!x) return null;
    para.push({ foto: this.#foto(), pos: { ...this.pos }, ritmo: { ...this.ritmo }, estado: this.estado });
    const agora = this.#foto(); this.#voltar(x.foto);
    const de = this.#diferenca(agora);
    this.novos = new Set(); this.estado = x.estado; this.acertar(de); this.pos = { ...x.pos }; this.ritmo = { ...x.ritmo }; this.ajeitar();
    return { de };
  }
  desfazer() { return this.#trocar(this.passado, this.futuro); }
  refazer() { return this.#trocar(this.futuro, this.passado); }
  get sujo() { return this.estado !== this.salvo; }

  /** Refaz índices, vizinhos e ligações e deixa o alphaTab recalcular o resto, como se o arquivo tivesse acabado de abrir. */
  acertar(de = 0) {
    const { score } = this, mestres = score.masterBars, vivas = new Set();
    mestres.forEach((mb, i) => { mb.index = i; mb.score = score; mb.previousMasterBar = mestres[i - 1] || null; mb.nextMasterBar = mestres[i + 1] || null; if (!i) mb.start = 0; });
    score.tracks.forEach((t, i) => {
      t.index = i; t.score = score;
      for (const s of t.staves) {
        // ligaduras que atravessam o compasso mudam a nota seguinte: ela também precisa ser cópia
        for (let c = de; c < Math.min(de + 4, s.bars.length); c++) if (!this.novos.has(s.bars[c]) && s.bars[c].voices.some((v) => v.beats.some((b) => b.notes.some((n) => n.isTieDestination || n.isSlurDestination)))) this.bar(s, c);
        s.bars.forEach((bar, c) => {
          bar.index = c; bar.staff = s; bar.previousBar = s.bars[c - 1] || null; bar.nextBar = s.bars[c + 1] || null;
          bar.voices.forEach((v, j) => {
            v.index = j; v.bar = bar;
            v.beats.forEach((b, k) => {
              b.index = k; b.voice = v; b.tupletGroup = null; b.graceGroup = null; b.isLetRing = false; b.isPalmMute = false; b.isEffectSlurOrigin = false; b.effectSlurOrigin = null; b.effectSlurDestination = null;
              b.notes.forEach((n, l) => { n.index = l; n.beat = b; vivas.add(n); });
            });
          });
        });
      }
    });
    // uma nota sem corda (piano, voz) ou ligada a outra voz guarda a ligação escrita no arquivo
    for (const [o, d] of PARES) {
      for (const n of vivas) if (n[d] && vivas.has(n[d])) n[d][o] = n;
      for (const n of vivas) if (n[o] && vivas.has(n[o])) n[o][d] = n;
      for (const n of vivas) for (const k of [o, d]) if (n[k] && (!vivas.has(n[k]) || (o === 'tieOrigin' && n.isStringed && n[k].beat.voice.index === n.beat.voice.index))) n[k] = null;
    }
    for (const n of vivas) { for (const k of LIGADAS) n[k] = null; n.hasEffectSlur = false; n.isEffectSlurOrigin = false; if ('effectSlur' in n) n.effectSlur = null; }
    score.rebuildRepeatGroups();
    score.finish(this.settings);
  }

  /* ---------- cópias ---------- */
  #nota(o) {
    const n = passar(NOTA, o, new this.m.Note());
    if (o.bendPoints) { n.bendPoints = null; for (const p of o.bendPoints) n.addBendPoint(new this.m.BendPoint(p.offset, p.value)); n.bendType = o.bendType; }
    return n;
  }
  #batida(o, mapa) {
    const b = passar(BATIDA, o, new this.m.Beat());
    if (o.whammyBarPoints) { for (const p of o.whammyBarPoints) b.addWhammyBarPoint(new this.m.BendPoint(p.offset, p.value)); b.whammyBarType = o.whammyBarType; }
    b.automations = [...o.automations];
    for (const n of o.notes) { const c = this.#nota(n); mapa?.set(n, c); b.addNote(c); }
    return b;
  }
  #vozes(bar, mapa) { return bar.voices.map((v) => { const c = new this.m.Voice(); if (v.style) c.style = v.style; for (const b of v.beats) c.addBeat(this.#batida(b, mapa)); return c; }); }
  /** O compasso `c` da pauta, pronto para mudar: troca por uma cópia na primeira vez. */
  bar(s, c) {
    const o = s.bars[c]; if (this.novos.has(o)) return o;
    const n = passar(COMPASSO, o, new this.m.Bar()), mapa = new Map();
    for (const v of this.#vozes(o, mapa)) n.addVoice(v);
    for (const [velha, nova] of mapa) for (const par of PARES) for (const k of par) if (velha[k]) nova[k] = mapa.get(velha[k]) || velha[k];
    n.staff = s; n.index = c; s.bars[c] = n; this.novos.add(n);
    return n;
  }
  mestre(c) {
    const o = this.score.masterBars[c]; if (this.novos.has(o)) return o;
    const n = passar(MESTRE, o, new this.m.MasterBar());
    n.tempoAutomations = [...o.tempoAutomations]; n.score = this.score;
    if (this.origem.has(o)) this.origem.set(n, this.origem.get(o));
    this.score.masterBars[c] = n; this.novos.add(n);
    return n;
  }
  #pausa(duration = 1, dots = 0) { return Object.assign(new this.m.Beat(), { duration, dots }); }
  /** A voz do cursor no compasso, criada se faltar. */
  #escrever(c = this.pos.c) { const bar = this.bar(this.pauta(), c); while (bar.voices.length <= this.pos.v) { const v = new this.m.Voice(); if (bar.voices.length < this.pos.v) v.addBeat(Object.assign(new this.m.Beat(), { isEmpty: true })); bar.addVoice(v); } return bar.voices[this.pos.v]; }
  #ritmo(b, r = this.ritmo) { b.duration = r.duration; b.dots = r.dots; b.tupletNumerator = r.tercina ? 3 : -1; b.tupletDenominator = r.tercina ? 2 : -1; b.overrideDisplayDuration = undefined; return b; }
  /** O tempo do cursor, pronto para receber notas: cria o que falta e, em compasso vazio, troca a pausa inteira pela duração escolhida. */
  #tempo() {
    const vazio = this.vazio(), v = this.#escrever(); let b = v.beats[this.pos.b];
    if (!b) { b = this.#ritmo(new this.m.Beat()); v.addBeat(b); this.pos.b = v.beats.length - 1; } else if (vazio) this.#ritmo(b);
    b.isEmpty = false; return b;
  }

  /* ---------- notas ---------- */
  por(casa, chave) {
    if (this.tipo() !== 'cordas') return { erro: 'Esta faixa não tem cordas.' };
    if (!(casa >= 0 && casa <= 36)) return { erro: 'Casa inválida.' };
    return this.mudar(() => {
      const b = this.#tempo(), string = this.cordas() - this.pos.corda + 1; let n = b.getNoteOnString(string);
      if (!n) { n = new this.m.Note(); n.string = string; b.addNote(n); }
      n.fret = casa; n.isTieDestination = false; n.isDead = false; b.slashed = false;
    }, chave);
  }
  /** Peça da bateria (número do Guitar Pro) no tempo do cursor: liga ou desliga. */
  peca(id) {
    return this.mudar(() => {
      const t = this.faixa(), b = this.#tempo(), ja = b.notes.find((n) => this.pecaDe(n) === id);
      if (ja) { b.removeNote(ja); return; }
      const n = new this.m.Note(); n.percussionArticulation = this.#articulacao(t, id); b.addNote(n);
    });
  }
  pecaDe(n) { return n.getPercussionArticulation()?.id ?? n.percussionArticulation; }
  #articulacao(t, id) {
    if (!t.percussionArticulations.length) return id;
    const i = t.percussionArticulations.findIndex((a) => a.id === id); if (i >= 0) return i;
    if (!this.kit) { this.kit = new this.m.Track(); this.kit.registerDefaultPercussionArticulations(); }
    return t.getOrRegisterPercussionArticulation(this.kit.percussionArticulations.find((a) => a.id === id));
  }
  /** Nota por altura (MIDI), para teclado, voz e sopro: liga ou desliga. */
  altura(midi) {
    return this.mudar(() => {
      const b = this.#tempo(), x = midi + this.pauta().transpositionPitch, ja = b.notes.find((n) => n.octave * 12 + n.tone === x);
      if (ja) { b.removeNote(ja); return; }
      const n = new this.m.Note(); n.octave = Math.floor(x / 12); n.tone = x % 12; b.addNote(n);
    });
  }
  /** Sobe ou desce em semitons as notas do tempo que não têm corda. */
  transpor(d) {
    if (!this.batida()?.notes.length) return { erro: 'Não há nota neste tempo.' };
    return this.mudar(() => { for (const n of this.#tempo().notes) { const x = Math.min(120, Math.max(12, n.octave * 12 + n.tone + d)); n.octave = Math.floor(x / 12); n.tone = x % 12; } });
  }
  /** Muda as notas do cursor; `f` recebe cada nota já em cópia. */
  #efeito(f) {
    if (!this.alvo().length) return { erro: 'Coloque o cursor em cima de uma nota.' };
    return this.mudar(() => { this.#escrever(); for (const n of this.alvo()) f(n); });
  }
  /** Liga ou desliga: 'isPalmMute', 'isDead', 'isHammerPullOrigin', 'vibrato'. */
  alternar(campo) {
    if (campo === 'isHammerPullOrigin' && this.alvo().some((n) => !n.isHammerPullOrigin && n.isStringed && !this.#proxima()?.getNoteOnString(n.string))) return { erro: 'Falta a nota seguinte, na mesma corda. Escreva as duas notas e ligue a partir da primeira.' };
    const on = !this.alvo().some((n) => n[campo]);
    return this.#efeito((n) => { n[campo] = campo === 'vibrato' ? Number(on) : on; });
  }
  #proxima() { return this.batida()?.nextBeat || null; }
  /** 0 sem slide, 1 até a próxima nota, 2 ligado, 3 sai para cima, 4 sai para baixo, 'baixo'/'cima' entra por baixo ou por cima. */
  slide(x) {
    if ((x === 1 || x === 2) && this.alvo().some((n) => n.isStringed && !this.#proxima()?.getNoteOnString(n.string))) return { erro: 'Falta a nota seguinte, na mesma corda. Escreva as duas notas e faça o slide a partir da primeira.' };
    return this.#efeito((n) => { n.slideInType = x === 'baixo' ? 1 : x === 'cima' ? 2 : 0; n.slideOutType = typeof x === 'number' ? x : 0; });
  }
  slideDe(n) { return n ? (n.slideInType === 1 ? 'baixo' : n.slideInType === 2 ? 'cima' : n.slideOutType) : 0; }
  /** `tons`: 0 tira, 0.5, 1, 1.5, 2. `volta`: sobe e desce. */
  bend(tons, volta = false) {
    return this.#efeito((n) => {
      n.bendPoints = null; n.maxBendPoint = null; n.bendType = 0; n.bendStyle = 0;
      for (const [o, v] of !tons ? [] : volta ? [[0, 0], [30, tons * 4], [30, tons * 4], [60, 0]] : [[0, 0], [60, tons * 4]]) n.addBendPoint(new this.m.BendPoint(o, v));
    });
  }
  bendDe(n) { if (!n?.hasBend) return [0, false]; const p = n.bendPoints, alto = Math.max(...p.map((x) => x.value)); return [alto / 4, p.at(-1).value < alto]; }
  /** Ligadura: a nota continua a anterior da mesma corda, sem tocar de novo. */
  ligar() {
    const n = this.nota();
    if (n?.isTieDestination) return this.#efeito((x) => { x.isTieDestination = false; x.tieOrigin = null; });
    if (this.tipo() === 'bateria') return { erro: 'A bateria não usa ligadura.' };
    if (this.tipo() !== 'cordas') return this.#efeito((x) => { x.isTieDestination = true; x.tieOrigin = null; });
    const string = this.cordas() - this.pos.corda + 1; let a = null;
    for (let c = this.pos.c, b = this.batidas()[this.pos.b - 1] || null, i = 0; i < 64; i++) {
      if (!b) { c--; if (c < 0 || c < this.pos.c - 3) break; b = this.batidas(c).at(-1); if (!b) continue; }
      a = b.getNoteOnString(string); if (a) break;
      if (b.index) b = this.batidas(c)[b.index - 1]; else b = null;
    }
    if (!a) return { erro: 'Não há nota antes desta, na mesma corda, para ligar.' };
    return this.mudar(() => { const b = this.#tempo(); let x = b.getNoteOnString(string); if (!x) { x = new this.m.Note(); x.string = string; b.addNote(x); } x.fret = a.fret; x.isTieDestination = true; });
  }
  /** Tira a nota do cursor; em um tempo que já é pausa, tira o tempo. */
  apagar() {
    const b = this.batida(); if (!b || this.vazio()) return { de: Infinity };
    if (!b.notes.length) return this.tirarTempo();
    const alvo = this.alvo().slice(-1);
    if (!alvo.length) return { erro: 'Não há nota nesta corda.' };
    return this.mudar(() => { this.#escrever(); const nb = this.batida(); nb.removeNote(nb.notes[alvo[0].index]); });
  }
  pausa() { return this.mudar(() => { const b = this.#tempo(); for (const n of [...b.notes]) b.removeNote(n); }); }

  /* ---------- tempos ---------- */
  /** Muda a duração escolhida e, se houver um tempo no cursor, a dele. */
  duracao(r) {
    const nova = { ...this.ritmo, ...r };
    if (!this.batida() || this.vazio()) { this.ritmo = nova; return { de: Infinity }; }
    return this.mudar(() => { this.#escrever(); this.#ritmo(this.batida(), nova); });
  }
  inserirTempo(depois = false) {
    if (this.vazio()) return { erro: 'Este compasso ainda está vazio. É só escrever.' };
    return this.mudar(() => { const v = this.#escrever(), i = Math.min(v.beats.length, this.pos.b + (depois ? 1 : 0)), b = this.#ritmo(new this.m.Beat()); b.voice = v; v.beats.splice(i, 0, b); v.beats.forEach((x, k) => { x.index = k; }); this.pos.b = i; });
  }
  tirarTempo() {
    if (!this.batida() || this.vazio()) return { de: Infinity };
    return this.mudar(() => { const v = this.#escrever(); v.beats.splice(this.pos.b, 1); if (!v.beats.length) v.addBeat(this.#pausa()); v.beats.forEach((x, k) => { x.index = k; }); });
  }
  /** Completa com pausas os compassos dados (da faixa do cursor). */
  completar(lista = [this.pos.c]) {
    return this.mudar(() => {
      for (const c of lista) for (let j = 0; j < this.pauta().bars[c].voices.length; j++) {
        let f = this.falta(c, this.pauta().bars[c].voices[j]); if (f <= 0) continue;
        const v = this.bar(this.pauta(), c).voices[j], por = (b) => { v.addBeat(b); f -= this.ticks(b); };
        // primeiro fecha a tercina que ficou aberta
        const u = v.beats.at(-1);
        if (u.tupletNumerator === 3 && !u.graceType) {
          const passo = this.ticks(u); let soma = 0; for (let k = v.beats.length - 1; k >= 0 && v.beats[k].tupletNumerator === 3; k--) soma += this.ticks(v.beats[k]);
          while (f >= passo - 1 && Math.abs(soma / (passo * 3) - Math.round(soma / (passo * 3))) > 0.01) { por(this.#ritmo(new this.m.Beat(), { duration: u.duration, dots: u.dots, tercina: true })); soma += passo; }
        }
        for (let d = 128, k = 0; f >= 30 && k < 64; k++) {
          const p = this.total(c) - f; d = 1;
          while (d < 128 && (CHEIO / d > f + 1 || p % (CHEIO / d) > 1)) d *= 2;
          if (CHEIO / d > f + 1) break;
          por(this.#pausa(d));
        }
      }
    });
  }
  /** Acorde e texto escritos em cima do tempo. Vazio tira. */
  acima({ acorde, texto }) {
    return this.mudar(() => {
      const s = this.pauta(), v = this.#escrever(), b = v.beats[this.pos.b] || this.#tempo(); b.isEmpty &&= false; b.text = texto || null;
      if (!acorde) { b.chordId = null; return; }
      const ja = [...s.chords || []].find(([, x]) => x.name === acorde);
      if (ja) { b.chordId = ja[0]; return; }
      const x = new this.m.Chord(); x.name = acorde; x.showDiagram = false; x.showFingering = false; x.staff = s;
      s.chords = new Map([...s.chords || [], [acorde, x]]); b.chordId = acorde;
    });
  }

  /* ---------- compassos (valem para todas as faixas) ---------- */
  #inserir(i, n, modelo) {
    const o = this.score.masterBars[modelo];
    for (let k = 0; k < n; k++) {
      const mb = passar(['timeSignatureNumerator', 'timeSignatureDenominator', 'timeSignatureCommon', 'beamingRules', 'tripletFeel', 'isFreeTime'], o, new this.m.MasterBar()); mb.score = this.score;
      this.score.masterBars.splice(i + k, 0, mb); this.novos.add(mb);
      for (const t of this.score.tracks) for (const s of t.staves) {
        const bar = passar(['clef', 'clefOttava', 'keySignature', 'keySignatureType'], s.bars[modelo + (i <= modelo ? k : 0)], new this.m.Bar()), v = new this.m.Voice();
        v.addBeat(this.#pausa()); bar.addVoice(v); bar.staff = s; s.bars.splice(i + k, 0, bar); this.novos.add(bar);
      }
    }
    if (i === 0) { const velho = this.mestre(n), novo = this.score.masterBars[0]; novo.tempoAutomations = velho.tempoAutomations; velho.tempoAutomations = []; } // o BPM fica no começo
  }
  inserir(depois = true) { return this.mudar(() => { const { c } = this.pos, i = c + (depois ? 1 : 0); this.#inserir(i, 1, c); this.ir({ c: i, b: 0 }); }); }
  duplicar(a = this.pos.c, z = a) {
    return this.mudar(() => {
      const n = z - a + 1; this.#inserir(z + 1, n, a);
      for (let k = 0; k < n; k++) {
        const mb = passar(['timeSignatureNumerator', 'timeSignatureDenominator', 'timeSignatureCommon', 'beamingRules', 'tripletFeel'], this.score.masterBars[a + k], this.score.masterBars[z + 1 + k]); mb.isFreeTime = this.score.masterBars[a + k].isFreeTime;
        for (const t of this.score.tracks) for (const s of t.staves) this.#encher(passar(['clef', 'clefOttava', 'keySignature', 'keySignatureType'], s.bars[a + k], s.bars[z + 1 + k]), this.#vozes(s.bars[a + k]));
      }
      this.ir({ c: z + 1, b: 0 });
    });
  }
  #encher(bar, vozes) { bar.voices = []; for (const v of vozes) bar.addVoice(v); }
  remover(a = this.pos.c, z = a) {
    const total = this.score.masterBars.length, n = z - a + 1;
    if (n >= total) return { erro: 'A tablatura precisa de pelo menos um compasso. Use Esvaziar.' };
    return this.mudar(() => {
      const fora = this.score.masterBars.slice(a, z + 1);
      if (z + 1 < total) { // o trecho que continua herda o nome da seção e o BPM que começavam aqui
        const secao = fora.findLast((x) => x.section)?.section, bpm = fora.findLast((x) => x.tempoAutomations.length)?.tempoAutomations.at(-1), x = this.score.masterBars[z + 1];
        if ((secao && !x.section) || (bpm && !x.tempoAutomations.length)) { const y = this.mestre(z + 1); y.section ||= secao || null; if (bpm && !y.tempoAutomations.length) y.tempoAutomations = [this.#bpm(bpm.value)]; }
      }
      this.score.masterBars.splice(a, n);
      for (const t of this.score.tracks) for (const s of t.staves) s.bars.splice(a, n);
      this.ir({ c: Math.min(a, total - n - 1), b: 0 });
    });
  }
  /** Tira as notas só da faixa do cursor. */
  esvaziar(a = this.pos.c, z = a) { return this.mudar(() => { for (let c = a; c <= z; c++) { const v = new this.m.Voice(); v.addBeat(this.#pausa()); this.#encher(this.bar(this.pauta(), c), [v]); } this.ir({ c: a, b: 0 }); }); }
  copiar(a = this.pos.c, z = a) {
    const s = this.pauta();
    return { tipo: this.tipo(), cordas: this.cordas(), compassos: s.bars.slice(a, z + 1).map((bar) => ({ vozes: this.#vozes(bar), pecas: bar.voices.map((v) => v.beats.map((b) => b.notes.map((n) => (s.isPercussion ? this.pecaDe(n) : 0)))), acordes: bar.voices.map((v) => v.beats.map((b) => b.chord)) })) };
  }
  /** Escreve os compassos copiados por cima, a partir do cursor, na faixa do cursor. Cria compassos no fim se faltar. */
  colar(clip) {
    if (!clip) return { erro: 'Copie um compasso primeiro.' };
    if (clip.tipo !== this.tipo()) return { erro: 'O trecho copiado é de outro tipo de instrumento.' };
    return this.mudar(() => {
      const { c } = this.pos, s = this.pauta(), dif = this.cordas() - clip.cordas, faltam = c + clip.compassos.length - this.score.masterBars.length;
      if (faltam > 0) this.#inserir(this.score.masterBars.length, faltam, this.score.masterBars.length - 1);
      clip.compassos.forEach((x, k) => {
        const vozes = this.#vozes({ voices: x.vozes });
        vozes.forEach((v, i) => v.beats.forEach((b, j) => {
          if (clip.tipo === 'bateria') b.notes.forEach((n, l) => { n.percussionArticulation = this.#articulacao(this.faixa(), x.pecas[i][j][l]); });
          if (dif) { const notas = [...b.notes]; for (const n of notas) b.removeNote(n); for (const n of notas) { n.string += dif; if (n.string >= 1) b.addNote(n); } }
          const a = x.acordes[i][j]; if (a && !s.chords?.has(b.chordId)) s.chords = new Map([...s.chords || [], [b.chordId, a]]);
        }));
        this.#encher(this.bar(s, c + k), vozes);
      });
      this.ir({ c: c + clip.compassos.length - 1, b: 0 });
    });
  }
  secao(nome) { const { c } = this.pos; return this.mudar(() => { const mb = this.mestre(c); mb.section = nome ? Object.assign(new this.m.Section(), { text: nome, marker: '' }) : null; }); }
  #bpm(v) { return this.m.Automation.buildTempoAutomation(false, 0, v, 2); }
  bpmEm(c = this.pos.c) { for (let i = c; i >= 0; i--) { const a = this.score.masterBars[i].tempoAutomations.at(-1); if (a) return a.value; } return 120; }
  /** BPM a partir do compasso do cursor. `null` tira a mudança (menos no primeiro). */
  bpm(valor) {
    const { c } = this.pos;
    if (valor !== null && !(valor >= 20 && valor <= 400)) return { erro: 'O BPM precisa estar entre 20 e 400.' };
    if (valor === null && !c) return { erro: 'O primeiro compasso precisa de um BPM.' };
    return this.mudar(() => { this.mestre(c).tempoAutomations = valor === null ? [] : [this.#bpm(valor)]; });
  }
  /** Fórmula de compasso. `ate`: 'um', 'trecho' (até a próxima mudança) ou 'tudo'. */
  formula(n, d, ate = 'trecho') {
    if (!(Number.isInteger(n) && n >= 1 && n <= 32 && [1, 2, 4, 8, 16, 32].includes(d))) return { erro: 'Fórmula de compasso inválida.' };
    return this.mudar(() => {
      const mbs = this.score.masterBars, { c } = this.pos, { timeSignatureNumerator: a, timeSignatureDenominator: b } = mbs[c];
      for (let i = ate === 'tudo' ? 0 : c; i < mbs.length; i++) {
        if (ate === 'trecho' && (mbs[i].timeSignatureNumerator !== a || mbs[i].timeSignatureDenominator !== b)) break;
        Object.assign(this.mestre(i), { timeSignatureNumerator: n, timeSignatureDenominator: d, timeSignatureCommon: false, beamingRules: undefined });
        if (ate === 'um') break;
      }
    });
  }

  /* ---------- faixas ---------- */
  /** Nova afinação (MIDI, da mais aguda para a mais grave) e capotraste. `som`: refaz as casas para soar igual. */
  afinar(afinacao, capo = this.pauta().capo, som = false) {
    const s = this.pauta(), antes = s.tuning;
    if (this.tipo() !== 'cordas' || afinacao.length < 3 || afinacao.length > 10) return { erro: 'Afinação inválida.' };
    return this.mudar(() => {
      const T = this.m.Tuning, igual = afinacao.length === antes.length && afinacao.every((x, i) => x === antes[i]);
      if (!igual) {
        const dif = afinacao.length - antes.length;
        for (let c = 0; c < s.bars.length; c++) {
          if (!s.bars[c].voices.some((v) => v.beats.some((b) => b.notes.length)) || (!dif && !som)) continue;
          for (const v of this.bar(s, c).voices) for (const b of v.beats) {
            const notas = [...b.notes]; for (const n of notas) b.removeNote(n);
            // a corda 1 continua a mais aguda; uma corda a mais entra no grave
            for (const n of notas) { const aguda = antes.length - n.string; n.string += dif; if (n.string < 1) continue; const f = n.fret + antes[aguda] - afinacao[aguda]; if (som && f >= 0 && f <= 36) n.fret = f; b.addNote(n); }
          }
        }
        const achada = T.getPresetsFor(afinacao.length).find((x) => x.tunings.every((v, i) => v === afinacao[i]));
        s.stringTuning = new T(achada?.name || 'Própria', [...afinacao], Boolean(achada?.isStandard));
      }
      s.capo = capo;
    });
  }
  novaFaixa(instrumento, nome) {
    return this.mudar(() => {
      const { score } = this, t = Obra.doTexto(this.at, `.\n${Obra.faixaTex(instrumento, score.masterBars.length, '', nome)}`, this.settings).tracks[0], usados = new Set(score.tracks.flatMap((x) => [x.playbackInfo.primaryChannel, x.playbackInfo.secondaryChannel]));
      if (!t.isPercussion) { const livres = Array.from({ length: 64 }, (_, i) => i).filter((i) => i % 16 !== 9 && !usados.has(i)); [t.playbackInfo.primaryChannel, t.playbackInfo.secondaryChannel] = livres; }
      for (const s of t.staves) for (const b of s.bars) this.novos.add(b);
      score.tracks.push(t); t.score = score; this.ir({ t: score.tracks.length - 1, s: 0, v: 0, b: 0, corda: 1 });
    });
  }
  renomear(i, nome) { return this.mudar(() => { const t = this.score.tracks[i]; t.name = nome; t.shortName = nome.slice(0, 10); }); }
  tirarFaixa(i) {
    if (this.score.tracks.length < 2) return { erro: 'A tablatura precisa de pelo menos uma faixa.' };
    return this.mudar(() => { this.score.tracks.splice(i, 1); this.ir({ t: this.pos.t > i || this.pos.t === this.score.tracks.length ? Math.max(0, this.pos.t - 1) : this.pos.t, s: 0, v: 0 }); });
  }

  /* ---------- guardar ---------- */
  bytes() { return new this.at.exporter.Gp7Exporter().export(this.score, this.settings); }
  tex() { return new this.at.exporter.AlphaTexExporter().exportToString(this.score, this.settings); }
  temNotas() { return this.score.tracks.some((t) => t.staves.some((s) => s.bars.some((b) => b.voices.some((v) => v.beats.some((x) => x.notes.length))))); }
  /** Pontos de sincronia depois de inserir ou remover compassos: cada ponto acompanha o compasso em que foi marcado. */
  sincronia(pontos) {
    const agora = new Map(this.score.masterBars.map((mb, i) => [this.origem.get(mb), i]));
    return pontos.filter((p) => agora.has(p.bar)).map((p) => ({ ...p, bar: agora.get(p.bar) }));
  }
  /** Para onde foi cada compasso antigo: [novo, novo, …]. Um compasso removido aponta para o vizinho que ficou antes dele. */
  mudancas(quantos) {
    const agora = new Map(this.score.masterBars.map((mb, i) => [this.origem.get(mb), i])); let ultimo = 0;
    return Array.from({ length: quantos }, (_, i) => (ultimo = agora.get(i) ?? ultimo));
  }
}
