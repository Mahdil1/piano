(() => {
  'use strict';

  /* =========================================================
     Notes & clavier
     ========================================================= */
  const FR = ['Do', 'Do♯', 'Ré', 'Ré♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si'];
  const BLACK = new Set([1, 3, 6, 8, 10]);
  const RANGE = 37; // 3 octaves + 1 note

  // Codes physiques -> décalage en demi-tons (fonctionne en AZERTY comme en QWERTY)
  const KEYMAP = {
    // rangée du bas
    KeyZ: 0, KeyS: 1, KeyX: 2, KeyD: 3, KeyC: 4, KeyV: 5, KeyG: 6, KeyB: 7, KeyH: 8,
    KeyN: 9, KeyJ: 10, KeyM: 11, Comma: 12, KeyL: 13, Period: 14, Semicolon: 15, Slash: 16,
    // rangée du haut
    KeyQ: 12, Digit2: 13, KeyW: 14, Digit3: 15, KeyE: 16, KeyR: 17, Digit5: 18, KeyT: 19,
    Digit6: 20, KeyY: 21, Digit7: 22, KeyU: 23, KeyI: 24, Digit9: 25, KeyO: 26, Digit0: 27,
    KeyP: 28, BracketLeft: 29, Equal: 30, BracketRight: 31,
  };
  const UPPER_ROW = new Set(['KeyQ', 'Digit2', 'KeyW', 'Digit3', 'KeyE']);

  const labels = {
    KeyZ: 'Z', KeyS: 'S', KeyX: 'X', KeyD: 'D', KeyC: 'C', KeyV: 'V', KeyG: 'G', KeyB: 'B', KeyH: 'H',
    KeyN: 'N', KeyJ: 'J', KeyM: 'M', Comma: ',', KeyL: 'L', Period: '.', Semicolon: ';', Slash: '/',
    KeyQ: 'Q', Digit2: '2', KeyW: 'W', Digit3: '3', KeyE: 'E', KeyR: 'R', Digit5: '5', KeyT: 'T',
    Digit6: '6', KeyY: 'Y', Digit7: '7', KeyU: 'U', KeyI: 'I', Digit9: '9', KeyO: 'O', Digit0: '0',
    KeyP: 'P', BracketLeft: '[', Equal: '=', BracketRight: ']',
  };
  if ((navigator.language || '').toLowerCase().startsWith('fr')) {
    Object.assign(labels, {
      KeyZ: 'W', KeyQ: 'A', KeyW: 'Z', KeyM: ',', Comma: ';', Period: ':', Semicolon: 'M', Slash: '!',
      Digit2: 'É', Digit3: '"', Digit5: '(', Digit6: '-', Digit7: 'È', Digit9: 'Ç', Digit0: 'À',
      BracketLeft: '^', Equal: '=', BracketRight: '$',
    });
  }

  const codesByOffset = {};
  for (const [code, off] of Object.entries(KEYMAP)) (codesByOffset[off] ||= []).push(code);
  for (const off in codesByOffset) codesByOffset[off].sort((a, b) => UPPER_ROW.has(b) - UPPER_ROW.has(a));

  const noteName = m => FR[m % 12] + (Math.floor(m / 12) - 2);
  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
  const hueOf = m => (m % 12) * 29 + 190;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  /* =========================================================
     Audio
     ========================================================= */
  let ctx, master, comp, dry, wet, noiseBuf, pianoWave, organWave;
  let volume = 0.75, reverb = 0.35, instrument = 'piano';

  function audio() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain();
      master.gain.value = volume;

      comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.knee.value = 12; comp.ratio.value = 4;
      comp.attack.value = 0.003; comp.release.value = 0.25;

      dry = ctx.createGain();
      wet = ctx.createGain();
      const conv = ctx.createConvolver();
      conv.buffer = makeImpulse(3, 2.6);

      master.connect(dry).connect(comp);
      master.connect(conv).connect(wet).connect(comp);
      comp.connect(ctx.destination);
      applyReverb();

      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

      pianoWave = makeWave([1, 0.55, 0.34, 0.22, 0.17, 0.1, 0.075, 0.05, 0.035, 0.022, 0.015, 0.01]);
      organWave = makeWave([1, 0.9, 0.7, 0.55, 0, 0.45, 0, 0.32, 0, 0, 0, 0.18]);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function makeWave(h) {
    const real = new Float32Array(h.length + 1), imag = new Float32Array(h.length + 1);
    h.forEach((a, i) => { imag[i + 1] = a; });
    return ctx.createPeriodicWave(real, imag);
  }

  function makeImpulse(sec, decay) {
    const len = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  function applyReverb() {
    if (!ctx) return;
    dry.gain.setTargetAtTime(1 - reverb * 0.45, ctx.currentTime, 0.05);
    wet.gain.setTargetAtTime(reverb * 0.9, ctx.currentTime, 0.05);
  }

  function hold(param, t) {
    if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(t);
    else { const v = param.value; param.cancelScheduledValues(t); param.setValueAtTime(v, t); }
  }

  function osc(type, freq, dest, gain = 1, detune = 0) {
    const o = ctx.createOscillator();
    if (type instanceof PeriodicWave) o.setPeriodicWave(type); else o.type = type;
    o.frequency.value = freq;
    o.detune.value = detune;
    const g = ctx.createGain();
    g.gain.value = gain;
    o.connect(g).connect(dest);
    return o;
  }

  function voice(out, srcs, relTau) {
    let released = false;
    srcs[0].onended = () => out.disconnect();
    return {
      release() {
        if (released) return;
        released = true;
        const t = ctx.currentTime;
        hold(out.gain, t);
        out.gain.setTargetAtTime(0, t, relTau);
        srcs.forEach(s => { try { s.stop(t + relTau * 8); } catch (e) { /* déjà arrêté */ } });
      },
    };
  }

  const VOICES = {
    piano(f, m, vel) {
      const t = ctx.currentTime, k = clamp((m - 21) / 87, 0, 1);
      const decay = 7 - 5.5 * k;
      const out = ctx.createGain(); out.connect(master);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.7; lp.connect(out);
      lp.frequency.setValueAtTime(Math.min(16000, f * (6 + 10 * vel)), t);
      lp.frequency.setTargetAtTime(Math.max(400, f * 2.2), t + 0.02, decay * 0.25);

      const peak = 0.3 * vel, g = out.gain;
      g.setValueAtTime(0.0001, t);
      g.linearRampToValueAtTime(peak, t + 0.005);
      g.setTargetAtTime(peak * 0.45, t + 0.005, 0.12);
      g.setTargetAtTime(0.0001, t + 0.3, decay / 5);

      const srcs = [
        osc(pianoWave, f, lp, 0.55),
        osc(pianoWave, f, lp, 0.33, 2.5),
        osc(pianoWave, f, lp, 0.22, -2),
      ];
      const end = t + decay + 0.5;
      srcs.forEach(o => { o.start(t); o.stop(end); });

      // attaque du marteau
      const n = ctx.createBufferSource(); n.buffer = noiseBuf;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass';
      bp.frequency.value = Math.min(f * 4, 8000); bp.Q.value = 1.2;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.22 * vel, t);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
      n.connect(bp).connect(ng).connect(out);
      n.start(t); n.stop(t + 0.06);

      return voice(out, srcs, 0.1 + 0.2 * (1 - k));
    },

    epiano(f, m, vel) {
      const t = ctx.currentTime, k = clamp((m - 21) / 87, 0, 1);
      const tau = 2.2 - 1.4 * k;
      const out = ctx.createGain(); out.connect(master);
      const peak = 0.32 * vel, g = out.gain;
      g.setValueAtTime(0.0001, t);
      g.linearRampToValueAtTime(peak, t + 0.003);
      g.setTargetAtTime(0, t + 0.01, tau);

      const car = osc('sine', f, out, 1);
      const mod = ctx.createOscillator(); mod.frequency.value = f;
      const mg = ctx.createGain();
      mg.gain.setValueAtTime(f * 2.4 * vel, t);
      mg.gain.setTargetAtTime(f * 0.25, t, 0.22);
      mod.connect(mg).connect(car.frequency);

      const tine = ctx.createOscillator(); tine.frequency.value = f * 7;
      const tg = ctx.createGain();
      tg.gain.setValueAtTime(0.05 * vel, t);
      tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      tine.connect(tg).connect(out);

      const srcs = [car, mod, tine];
      srcs.forEach(o => { o.start(t); o.stop(t + tau * 6 + 0.2); });
      return voice(out, srcs, 0.15);
    },

    organ(f, m, vel) {
      const t = ctx.currentTime;
      const out = ctx.createGain(); out.connect(master);
      const g = out.gain;
      g.setValueAtTime(0.0001, t);
      g.linearRampToValueAtTime(0.14 + 0.04 * vel, t + 0.02);

      const o1 = osc(organWave, f, out, 0.8);
      const o2 = osc('sine', f / 2, out, 0.45);
      const lfo = ctx.createOscillator(); lfo.frequency.value = 5.8;
      const lg = ctx.createGain(); lg.gain.value = 7;
      lfo.connect(lg); lg.connect(o1.detune); lg.connect(o2.detune);

      const srcs = [o1, o2, lfo];
      srcs.forEach(o => o.start(t));
      return voice(out, srcs, 0.06);
    },

    synth(f, m, vel) {
      const t = ctx.currentTime;
      const out = ctx.createGain(); out.connect(master);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 7; lp.connect(out);
      lp.frequency.setValueAtTime(f, t);
      lp.frequency.linearRampToValueAtTime(Math.min(f * 9, 14000), t + 0.03);
      lp.frequency.setTargetAtTime(Math.min(f * 2.5, 9000), t + 0.03, 0.3);

      const peak = 0.17 * vel, g = out.gain;
      g.setValueAtTime(0.0001, t);
      g.linearRampToValueAtTime(peak, t + 0.01);
      g.setTargetAtTime(peak * 0.6, t + 0.01, 0.4);

      const srcs = [
        osc('sawtooth', f, lp, 0.5, -8),
        osc('sawtooth', f, lp, 0.5, 8),
        osc('square', f / 2, lp, 0.25),
      ];
      srcs.forEach(o => o.start(t));
      return voice(out, srcs, 0.2);
    },
  };

  /* =========================================================
     Moteur de notes
     ========================================================= */
  const active = new Map(); // midi -> { voice, sources:Set }
  let sustainLatch = false, sustainSpace = false;
  const sustainOn = () => sustainLatch || sustainSpace;
  let lastMidi = null;

  function noteOn(midi, src, vel = 0.8) {
    audio();
    let a = active.get(midi);
    if (a) { a.voice.release(); a.sources.add(src); }
    else { a = { sources: new Set([src]) }; active.set(midi, a); }
    a.voice = VOICES[instrument](mtof(midi), midi, vel);
    lastMidi = midi;
    setKey(midi, true);
    fx.on(midi);
    record(true, midi, vel, src);
    updateDisplay();
  }

  function noteOff(midi, src) {
    const a = active.get(midi);
    if (!a || !a.sources.has(src)) return;
    a.sources.delete(src);
    if (a.sources.size) return;
    setKey(midi, false);
    fx.off(midi);
    record(false, midi, 0, src);
    if (!sustainOn()) { a.voice.release(); active.delete(midi); }
    updateDisplay();
  }

  function releaseSustained() {
    for (const [m, a] of active) {
      if (a.sources.size === 0) { a.voice.release(); active.delete(m); }
    }
  }

  function setSustain() {
    sustainBtn.classList.toggle('on', sustainOn());
    if (!sustainOn()) releaseSustained();
  }

  /* =========================================================
     Construction du piano
     ========================================================= */
  const pianoEl = document.getElementById('piano');
  const keyEls = new Map();
  let octave = 3; // Do de base = midi 48
  const baseMidi = () => 12 * (octave + 1);

  function buildPiano() {
    pianoEl.innerHTML = '';
    keyEls.clear();
    const base = baseMidi();
    let nWhite = 0;
    for (let i = 0; i < RANGE; i++) if (!BLACK.has((base + i) % 12)) nWhite++;
    const bw = (100 / nWhite) * 0.6;

    let wi = 0;
    for (let i = 0; i < RANGE; i++) {
      const midi = base + i, pc = midi % 12, isBlack = BLACK.has(pc);
      const el = document.createElement('div');
      el.className = 'key ' + (isBlack ? 'black' : 'white');
      el.dataset.midi = midi;
      el.dataset.off = i;
      el.style.setProperty('--h', hueOf(midi));
      if (isBlack) {
        el.style.left = `calc(${(wi * 100) / nWhite}% - ${bw / 2}%)`;
        el.style.width = bw + '%';
      } else wi++;

      const kb = document.createElement('span');
      kb.className = 'kb';
      el.appendChild(kb);
      if (pc === 0) {
        const nn = document.createElement('span');
        nn.className = 'nn';
        nn.textContent = noteName(midi);
        el.appendChild(nn);
      }
      pianoEl.appendChild(el);
      keyEls.set(midi, el);
      if (active.get(midi)?.sources.size) el.classList.add('active');
    }
    updateLabels();
    document.getElementById('octVal').textContent = `${noteName(base)} – ${noteName(base + 36)}`;
    requestAnimationFrame(fx.measure);
  }

  function updateLabels() {
    for (const el of keyEls.values()) {
      const codes = codesByOffset[el.dataset.off] || [];
      el.firstChild.innerHTML = codes.map(c => `<b>${labels[c]}</b>`).join('');
    }
  }

  function setKey(midi, on) {
    const el = keyEls.get(midi);
    if (el) el.classList.toggle('active', on);
  }

  function shiftOctave(d) {
    const n = clamp(octave + d, 1, 5);
    if (n === octave) return;
    octave = n;
    buildPiano();
  }

  /* =========================================================
     Affichage (note / accord)
     ========================================================= */
  const display = document.getElementById('display');
  const dispMain = document.getElementById('dispMain');
  const dispSub = document.getElementById('dispSub');
  const CHORDS = [
    [[0, 4, 7], 'majeur'], [[0, 3, 7], 'mineur'], [[0, 3, 6], 'diminué'], [[0, 4, 8], 'augmenté'],
    [[0, 5, 7], 'sus4'], [[0, 2, 7], 'sus2'], [[0, 4, 7, 10], '7'], [[0, 4, 7, 11], 'maj7'],
    [[0, 3, 7, 10], 'm7'], [[0, 3, 6, 10], 'm7♭5'], [[0, 3, 6, 9], 'dim7'],
  ];

  function detectChord(notes) {
    const pcs = [...new Set(notes.map(n => n % 12))];
    if (pcs.length < 3) return null;
    for (const root of pcs) {
      const iv = pcs.map(p => (p - root + 12) % 12).sort((a, b) => a - b);
      for (const [shape, name] of CHORDS) {
        if (shape.length === iv.length && shape.every((v, i) => v === iv[i])) return `${FR[root]} ${name}`;
      }
    }
    return null;
  }

  function updateDisplay() {
    const held = [...active].filter(([, a]) => a.sources.size).map(([m]) => m).sort((a, b) => a - b);
    if (lastMidi !== null) display.style.setProperty('--h', hueOf(lastMidi));
    if (!held.length) return;
    const chord = detectChord(held);
    if (chord) {
      dispMain.textContent = chord;
      dispSub.textContent = held.map(noteName).join(' · ');
    } else if (held.length === 1) {
      dispMain.textContent = noteName(held[0]);
      dispSub.textContent = `${mtof(held[0]).toFixed(1)} Hz · MIDI ${held[0]}`;
    } else {
      dispMain.textContent = held.map(noteName).join(' · ');
      dispSub.textContent = `${held.length} notes`;
    }
  }

  /* =========================================================
     Effets visuels (cascade lumineuse + étincelles)
     ========================================================= */
  const fx = (() => {
    const cv = document.getElementById('fx');
    const c = cv.getContext('2d');
    let W = 0, H = 0;
    const rects = new Map();
    const bars = [];
    const sparks = [];
    const SPEED = 0.11; // px / ms

    function measure() {
      const dpr = window.devicePixelRatio || 1;
      W = cv.clientWidth; H = cv.clientHeight;
      cv.width = W * dpr; cv.height = H * dpr;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      rects.clear();
      for (const [m, el] of keyEls) rects.set(m, { x: el.offsetLeft, w: el.offsetWidth, black: el.classList.contains('black') });
    }

    function on(m) {
      off(m);
      const r = rects.get(m);
      if (!r) return;
      const now = performance.now();
      bars.push({ m, h: hueOf(m), start: now, end: null, x: r.x, w: r.w });
      for (let i = 0; i < 14; i++) {
        sparks.push({
          x: r.x + r.w / 2 + (Math.random() - 0.5) * r.w * 0.6, y: H - 2,
          vx: (Math.random() - 0.5) * 0.12, vy: -(0.08 + Math.random() * 0.22),
          life: 1, decay: 0.0012 + Math.random() * 0.0014, h: hueOf(m), s: 1 + Math.random() * 2,
        });
      }
    }

    function off(m) {
      const now = performance.now();
      for (const b of bars) if (b.m === m && b.end === null) b.end = now;
    }

    let last = performance.now();
    function frame(now) {
      const dt = Math.min(50, now - last); last = now;
      c.clearRect(0, 0, W, H);
      c.globalCompositeOperation = 'lighter';

      for (let i = bars.length - 1; i >= 0; i--) {
        const b = bars[i];
        const top = H - (now - b.start) * SPEED;
        const bottom = b.end === null ? H : H - (now - b.end) * SPEED;
        if (bottom < -20) { bars.splice(i, 1); continue; }
        const y = Math.max(top, -20), hgt = bottom - y;
        if (hgt <= 0) continue;
        const pad = Math.max(2, b.w * 0.12);
        const g = c.createLinearGradient(0, y, 0, bottom);
        g.addColorStop(0, `hsla(${b.h},90%,60%,0.05)`);
        g.addColorStop(1, `hsla(${b.h},95%,65%,0.85)`);
        c.fillStyle = g;
        c.shadowColor = `hsla(${b.h},95%,60%,0.9)`;
        c.shadowBlur = 16;
        c.beginPath();
        if (c.roundRect) c.roundRect(b.x + pad, y, b.w - pad * 2, hgt, 4); else c.rect(b.x + pad, y, b.w - pad * 2, hgt);
        c.fill();
      }
      c.shadowBlur = 0;

      for (let i = sparks.length - 1; i >= 0; i--) {
        const p = sparks[i];
        p.x += p.vx * dt; p.y += p.vy * dt; p.vy *= 0.995; p.life -= p.decay * dt;
        if (p.life <= 0) { sparks.splice(i, 1); continue; }
        c.fillStyle = `hsla(${p.h},100%,72%,${p.life})`;
        c.beginPath(); c.arc(p.x, p.y, p.s, 0, Math.PI * 2); c.fill();
      }

      // lueur au ras des touches
      const glow = c.createLinearGradient(0, H - 30, 0, H);
      glow.addColorStop(0, 'rgba(216,180,106,0)');
      glow.addColorStop(1, 'rgba(216,180,106,0.07)');
      c.fillStyle = glow; c.fillRect(0, H - 30, W, 30);

      c.globalCompositeOperation = 'source-over';
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    new ResizeObserver(measure).observe(cv);
    return { on, off, measure };
  })();

  /* =========================================================
     Clavier d'ordinateur
     ========================================================= */
  const pressed = new Map(); // code -> midi

  window.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) { sustainSpace = true; setSustain(); } return; }
    if (e.code === 'ArrowLeft') { e.preventDefault(); shiftOctave(-1); return; }
    if (e.code === 'ArrowRight') { e.preventDefault(); shiftOctave(1); return; }

    const off = KEYMAP[e.code];
    if (off === undefined) return;
    e.preventDefault();

    // apprend la vraie disposition du clavier au fil de la frappe
    if (e.key && e.key.length === 1) {
      const k = e.key.toUpperCase();
      if (labels[e.code] !== k) { labels[e.code] = k; updateLabels(); }
    }
    if (e.repeat || pressed.has(e.code)) return;
    const midi = baseMidi() + off;
    pressed.set(e.code, midi);
    noteOn(midi, 'k:' + e.code, 0.8);
  });

  window.addEventListener('keyup', e => {
    if (e.code === 'Space') { e.preventDefault(); sustainSpace = false; setSustain(); return; }
    if (!pressed.has(e.code)) return;
    noteOff(pressed.get(e.code), 'k:' + e.code);
    pressed.delete(e.code);
  });

  window.addEventListener('blur', () => {
    for (const [code, midi] of pressed) noteOff(midi, 'k:' + code);
    pressed.clear();
    sustainSpace = false; setSustain();
  });

  if (navigator.keyboard && navigator.keyboard.getLayoutMap) {
    navigator.keyboard.getLayoutMap().then(map => {
      for (const code in KEYMAP) { const k = map.get(code); if (k) labels[code] = k.toUpperCase(); }
      updateLabels();
    }).catch(() => {});
  }

  /* =========================================================
     Souris / tactile (avec glissando)
     ========================================================= */
  const pointers = new Map(); // pointerId -> midi | null

  function handlePointer(e) {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const key = el && el.closest('.key');
    const midi = key && pianoEl.contains(key) ? +key.dataset.midi : null;
    const prev = pointers.get(e.pointerId);
    if (prev === midi) return;
    if (prev != null) noteOff(prev, 'p' + e.pointerId);
    pointers.set(e.pointerId, midi);
    if (midi != null) {
      const r = key.getBoundingClientRect();
      const vel = 0.45 + 0.55 * clamp((e.clientY - r.top) / r.height, 0, 1);
      noteOn(midi, 'p' + e.pointerId, vel);
    }
  }

  pianoEl.addEventListener('pointerdown', e => {
    e.preventDefault();
    pianoEl.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, null);
    handlePointer(e);
  });
  pianoEl.addEventListener('pointermove', e => { if (pointers.has(e.pointerId)) handlePointer(e); });
  const endPointer = e => {
    const m = pointers.get(e.pointerId);
    if (m != null) noteOff(m, 'p' + e.pointerId);
    pointers.delete(e.pointerId);
  };
  pianoEl.addEventListener('pointerup', endPointer);
  pianoEl.addEventListener('pointercancel', endPointer);
  pianoEl.addEventListener('contextmenu', e => e.preventDefault());

  /* =========================================================
     Enregistreur
     ========================================================= */
  const recBtn = document.getElementById('recBtn');
  const playBtn = document.getElementById('playBtn');
  const dlBtn = document.getElementById('dlBtn');
  let recording = null, take = null;
  let mediaDest = null, mediaRec = null, chunks = [], audioBlob = null, audioExt = 'wav';

  function flash(main, sub) { dispMain.textContent = main; dispSub.textContent = sub; }

  // Lecteur générique : joue une liste d'événements {t(ms), on, midi, vel, id}
  function makePlayer(prefix, onEnd) {
    let timers = [];
    const live = new Map(); // source -> midi
    function stop(silent) {
      timers.forEach(clearTimeout);
      timers = [];
      for (const [src, m] of live) noteOff(m, src);
      live.clear();
      if (!silent) onEnd();
    }
    function play(events) {
      stop(true);
      audio();
      const total = events.length ? events[events.length - 1].t : 0;
      for (const ev of events) {
        timers.push(setTimeout(() => {
          const src = prefix + ev.id;
          if (ev.on) { live.set(src, ev.midi); noteOn(ev.midi, src, ev.vel); }
          else { live.delete(src); noteOff(ev.midi, src); }
        }, ev.t));
      }
      timers.push(setTimeout(() => stop(), total + 300));
      return total + 300;
    }
    return { play, stop, get playing() { return timers.length > 0; } };
  }

  function record(on, midi, vel, src) {
    const r = recording;
    if (!r || src.startsWith('pb')) return;
    const t = performance.now() - r.t0;
    if (r.open.has(midi)) { r.events.push({ t, on: false, midi, id: r.open.get(midi) }); r.open.delete(midi); }
    if (on) { const id = ++r.n; r.open.set(midi, id); r.events.push({ t, on: true, midi, vel, id }); }
  }

  function startRecording() {
    audio();
    takePlayer.stop();
    recording = { t0: performance.now(), events: [], open: new Map(), n: 0 };
    recBtn.classList.add('on');
    recBtn.textContent = '■ Arrêter';
    flash('● Enregistrement…', 'Jouez ! Cliquez sur Arrêter quand vous avez fini');
    if (window.MediaRecorder) {
      if (!mediaDest) { mediaDest = ctx.createMediaStreamDestination(); comp.connect(mediaDest); }
      chunks = [];
      mediaRec = new MediaRecorder(mediaDest.stream);
      mediaRec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      mediaRec.onstop = finalizeAudio;
      mediaRec.start();
    }
  }

  function stopRecording() {
    const r = recording;
    recording = null;
    const t = performance.now() - r.t0;
    for (const [m, id] of r.open) r.events.push({ t, on: false, midi: m, id });
    if (r.events.length) {
      const first = r.events[0].t;
      take = r.events.map(e => ({ ...e, t: e.t - first }));
      playBtn.disabled = false;
    }
    recBtn.classList.remove('on');
    if (mediaRec && mediaRec.state === 'recording') {
      recBtn.textContent = '… Finalisation';
      recBtn.disabled = true;
      setTimeout(() => mediaRec.stop(), 900); // laisse résonner la réverbération
    } else {
      recBtn.textContent = '● Enregistrer';
    }
  }

  async function finalizeAudio() {
    const raw = new Blob(chunks, { type: mediaRec.mimeType || 'audio/webm' });
    try {
      const buf = await ctx.decodeAudioData(await raw.arrayBuffer());
      audioBlob = encodeWav(buf);
      audioExt = 'wav';
    } catch (e) {
      audioBlob = raw;
      audioExt = raw.type.includes('ogg') ? 'ogg' : 'webm';
    }
    dlBtn.disabled = false;
    recBtn.disabled = false;
    recBtn.textContent = '● Enregistrer';
    flash('Enregistrement prêt ✓', 'Lire pour réécouter · Télécharger pour sauvegarder');
  }

  // Encode un AudioBuffer en WAV 16 bits (en coupant le silence du début)
  function encodeWav(buf) {
    const ch = Math.min(2, buf.numberOfChannels), sr = buf.sampleRate;
    const data = [];
    for (let i = 0; i < ch; i++) data.push(buf.getChannelData(i));
    let start = 0;
    scan: for (; start < buf.length; start++) for (const d of data) if (Math.abs(d[start]) > 0.002) break scan;
    if (start >= buf.length) start = 0;
    start = Math.max(0, start - Math.floor(sr * 0.05));
    const n = buf.length - start, bytes = n * ch * 2;
    const v = new DataView(new ArrayBuffer(44 + bytes));
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + bytes, true); w(8, 'WAVE'); w(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * ch * 2, true); v.setUint16(32, ch * 2, true);
    v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, bytes, true);
    let o = 44;
    for (let i = start; i < buf.length; i++) {
      for (const d of data) { const s = clamp(d[i], -1, 1); v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); o += 2; }
    }
    return new Blob([v.buffer], { type: 'audio/wav' });
  }

  const takePlayer = makePlayer('pb', () => { playBtn.textContent = '▶ Lire'; playBtn.classList.remove('on'); });

  recBtn.addEventListener('click', () => { if (recording) stopRecording(); else startRecording(); });

  playBtn.addEventListener('click', () => {
    if (takePlayer.playing) return takePlayer.stop();
    if (!take) return;
    songPlayer.stop();
    takePlayer.play(take);
    playBtn.textContent = '■ Stop';
    playBtn.classList.add('on');
  });

  dlBtn.addEventListener('click', () => {
    if (!audioBlob) return;
    const d = new Date(), p = x => String(x).padStart(2, '0');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(audioBlob);
    a.download = `piano-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.${audioExt}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });

  /* =========================================================
     Morceaux prêts à jouer
     Notation : NOTE:durée (en unités) · accords avec + · r = silence
     ========================================================= */
  const C_ = 'C3 G3 E4 G3', G_ = 'G2 D3 B3 D3';
  const brahmsRH = 'G5:2 E5:0.5 E5:0.5 | G5:2 E5:0.5 G5:0.5 | C6:1 B5:1.5 A5:0.5 | A5:1 G5:1 D5:0.5 E5:0.5 | F5:1 D5:1 D5:0.5 E5:0.5 | F5:2 D5:0.5 F5:0.5 | B5:0.5 A5:0.5 G5:1 B5:1';
  const bC = 'C3 G3+E4 G3+E4', bF = 'F2 A3+C4 A3+C4', bG = 'G2 F3+B3 F3+B3';
  const brahmsLH = `${bC} | ${bC} | ${bF} | ${bC} | ${bG} | ${bG} | ${bG}`;
  const canonBass = 'D3+A3:2 A2+E3:2 B2+F#3:2 F#2+C#3:2 G2+D3:2 D2+A2:2 G2+D3:2 A2+E3:2';
  const lune = 'C5 C5 C5 D5 | E5:2 D5:2 | C5 E5 D5 D5 | C5:4';
  const luneLH = 'C3+G3:4 | C3+G3:2 G2+D3:2 | C3+G3:2 G2+D3:2 | C3+G3+E4:4';

  const SONGS = [
    {
      title: 'Lettre à Élise', by: 'Beethoven', unit: 0.14,
      voices: [
        { vel: 0.75, notes: 'E5 D#5 | E5 D#5 E5 B4 D5 C5 | A4:2 r C4 E4 A4 | B4:2 r E4 G#4 B4 | C5:2 r E4 E5 D#5 | E5 D#5 E5 B4 D5 C5 | A4:2 r C4 E4 A4 | B4:2 r E4 C5 B4 | A4:2 r B4 C5 D5 | E5:3 G4 F5 E5 | D5:3 F4 E5 D5 | C5:3 E4 D5 C5 | B4:2 r E4 E5 D#5 | E5 D#5 E5 B4 D5 C5 | A4:2 r C4 E4 A4 | B4:2 r E4 G#4 B4 | C5:2 r E4 E5 D#5 | E5 D#5 E5 B4 D5 C5 | A4:2 r C4 E4 A4 | B4:2 r E4 C5 B4 | A4:8' },
        { vel: 0.5, ring: 5, notes: 'r:8 | A2 E3 A3 r:3 | E2 E3 G#3 r:3 | A2 E3 A3 r:3 | r:6 | A2 E3 A3 r:3 | E2 E3 G#3 r:3 | A2 E3 A3 r:3 | C3 G3 C4 r:3 | G2 G3 B3 r:3 | A2 E3 A3 r:3 | E2 E3 E4 r:3 | r:6 | A2 E3 A3 r:3 | E2 E3 G#3 r:3 | A2 E3 A3 r:3 | r:6 | A2 E3 A3 r:3 | E2 E3 G#3 r:3 | A2+E3+A3:8' },
      ],
    },
    {
      title: 'Canon en Ré', by: 'Pachelbel', unit: 0.6,
      voices: [
        { vel: 0.7, notes: 'F#5:2 E5:2 D5:2 C#5:2 B4:2 A4:2 B4:2 C#5:2 | D5:2 C#5:2 B4:2 A4:2 G4:2 F#4:2 G4:2 E4:2 | D4 F#4 A4 G4 F#4 D4 F#4 E4 D4 B3 D4 A4 G4 B4 A4 G4 | F#5+A5:2 E5+A5:2 D5+F#5:2 C#5+F#5:2 B4+D5:2 A4+D5:2 B4+D5:2 C#5+E5:2 | D5+F#5+A5:6' },
        { vel: 0.5, notes: `${canonBass} | ${canonBass} | ${canonBass} | ${canonBass} | D2+A2+D3:6` },
      ],
    },
    {
      title: 'Berceuse', by: 'Brahms', unit: 0.55,
      voices: [
        { vel: 0.65, notes: `E5:0.5 E5:0.5 | ${brahmsRH} | C6:2 E5:0.5 E5:0.5 | ${brahmsRH} | C6:4` },
        { vel: 0.4, ring: 2, notes: `r:1 | ${brahmsLH} | ${bC} | ${brahmsLH} | C3+G3+E4:4` },
      ],
    },
    {
      title: 'Hymne à la joie', by: 'Beethoven', unit: 0.42,
      voices: [
        { vel: 0.75, notes: 'E5 E5 F5 G5 | G5 F5 E5 D5 | C5 C5 D5 E5 | E5:1.5 D5:0.5 D5:2 | E5 E5 F5 G5 | G5 F5 E5 D5 | C5 C5 D5 E5 | D5:1.5 C5:0.5 C5:2 | D5 D5 E5 C5 | D5 E5:0.5 F5:0.5 E5 C5 | D5 E5:0.5 F5:0.5 E5 D5 | C5 D5 G4:2 | E5 E5 F5 G5 | G5 F5 E5 D5 | C5 C5 D5 E5 | D5:1.5 C5:0.5 C5:4' },
        { vel: 0.42, ring: 2, notes: `${C_} | ${G_} | ${C_} | ${G_} | ${C_} | ${G_} | ${C_} | G2 D3 C3 G3 | ${G_} | ${G_} | ${G_} | C3 G3 G2 D3 | ${C_} | ${G_} | ${C_} | G2 D3 C3+G3+E4:4` },
      ],
    },
    {
      title: 'Au clair de la lune', by: 'Traditionnel', unit: 0.45,
      voices: [
        { vel: 0.72, notes: `${lune} | ${lune} | D5 D5 D5 D5 | A4:2 A4:2 | D5 C5 B4 A4 | G4:4 | ${lune}` },
        { vel: 0.4, notes: `${luneLH} | ${luneLH} | G2+D3:4 | D3+A3:4 | G2+F3:4 | G2+D3+B3:4 | ${luneLH}` },
      ],
    },
  ];

  const SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  function parseNote(s) {
    const m = /^([A-G])(#|b)?(\d)$/.exec(s);
    return 12 * (+m[3] + 1) + SEMI[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  }

  function songEvents(song) {
    const evs = [];
    let id = 0;
    const ms = song.unit * 1000;
    for (const v of song.voices) {
      let t = 0;
      for (const tok of v.notes.split(/\s+/)) {
        if (!tok || tok === '|') continue;
        const [n, d] = tok.split(':');
        const dur = d ? +d : 1;
        if (n !== 'r') {
          const hold = Math.max(dur, v.ring || 0) * 0.95;
          for (const p of n.split('+')) {
            const midi = parseNote(p), i = ++id;
            const vel = clamp(v.vel + (Math.random() - 0.5) * 0.1, 0.2, 1);
            evs.push({ t: t * ms, on: true, midi, vel, id: i }, { t: (t + hold) * ms, on: false, midi, id: i });
          }
        }
        t += dur;
      }
    }
    return evs.sort((a, b) => a.t - b.t || a.on - b.on);
  }

  // choisit l'octave affichée qui montre le plus de notes du morceau
  function fitOctave(evs) {
    const notes = evs.filter(e => e.on).map(e => e.midi);
    let best = octave, bestN = -1;
    for (let o = 1; o <= 5; o++) {
      const b = 12 * (o + 1);
      const n = notes.filter(m => m >= b && m <= b + 36).length;
      if (n > bestN) { bestN = n; best = o; }
    }
    if (best !== octave) { octave = best; buildPiano(); }
  }

  let currentSong = null, songStart = 0, songTotal = 1, progTok = 0;
  const songPlayer = makePlayer('demo', () => {
    if (!currentSong) return;
    currentSong.btn.classList.remove('on');
    currentSong.btn.style.setProperty('--p', '0%');
    currentSong.btn.querySelector('.ic').textContent = '▶';
    currentSong = null;
  });

  function progress(tok) {
    if (tok !== progTok || !currentSong) return;
    const p = clamp((performance.now() - songStart) / songTotal, 0, 1) * 100;
    currentSong.btn.style.setProperty('--p', p + '%');
    requestAnimationFrame(() => progress(tok));
  }

  const songsEl = document.getElementById('songs');
  for (const s of SONGS) {
    const b = document.createElement('button');
    b.className = 'song';
    b.innerHTML = `<span class="ic">▶</span><span><strong>${s.title}</strong><small>${s.by}</small></span>`;
    s.btn = b;
    b.addEventListener('click', () => {
      const same = currentSong === s;
      songPlayer.stop();
      if (same) return;
      takePlayer.stop();
      const evs = songEvents(s);
      fitOctave(evs);
      currentSong = s;
      b.classList.add('on');
      b.querySelector('.ic').textContent = '■';
      songStart = performance.now();
      songTotal = songPlayer.play(evs);
      progress(++progTok);
    });
    songsEl.appendChild(b);
  }

  window.addEventListener('keydown', e => {
    if (e.code === 'Escape') { songPlayer.stop(); takePlayer.stop(); }
  });

  /* =========================================================
     Contrôles
     ========================================================= */
  const sustainBtn = document.getElementById('sustainBtn');
  const labelsBtn = document.getElementById('labelsBtn');

  document.getElementById('instr').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    instrument = b.dataset.i;
    document.querySelectorAll('#instr button').forEach(x => x.classList.toggle('on', x === b));
  });

  function bindRange(id, fn) {
    const r = document.getElementById(id);
    const upd = () => { r.style.setProperty('--p', (r.value * 100) + '%'); fn(+r.value); };
    r.addEventListener('input', upd);
    upd();
  }
  bindRange('vol', v => { volume = v; if (ctx) master.gain.setTargetAtTime(v, ctx.currentTime, 0.03); });
  bindRange('rev', v => { reverb = v; applyReverb(); });

  document.getElementById('octDown').addEventListener('click', () => shiftOctave(-1));
  document.getElementById('octUp').addEventListener('click', () => shiftOctave(1));

  sustainBtn.addEventListener('click', () => { sustainLatch = !sustainLatch; setSustain(); });
  labelsBtn.addEventListener('click', () => {
    const on = !labelsBtn.classList.contains('on');
    labelsBtn.classList.toggle('on', on);
    document.body.classList.toggle('no-labels', !on);
  });

  // évite qu'Espace / Entrée réactivent le dernier bouton cliqué
  document.querySelectorAll('button').forEach(b => b.addEventListener('mouseup', () => b.blur()));

  buildPiano();
})();
