/**
 * Apple Liquid-Ink Physics Spring Engine + Metaball Geometry + SoundFX
 * Zero dependencies. Modeled after iOS Dynamic Island (response, damping) springs.
 */
(function (global) {
  'use strict';

  const reducedMotionQuery =
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;

  function prefersReducedMotion() {
    return Boolean(reducedMotionQuery && reducedMotionQuery.matches);
  }

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  /**
   * Tuned Apple iOS 16/17/18 Dynamic Island spring presets:
   * - response: natural period in seconds
   * - damping: damping ratio (< 1.0 = organic elastic bloom, 1.0 = critical)
   */
  const SPRING_PRESETS = {
    expand:      { response: 0.31, damping: 0.78 },
    collapse:    { response: 0.24, damping: 0.90 },
    morph:       { response: 0.27, damping: 0.82 },
    alert:       { response: 0.29, damping: 0.74 },
    shotStretch: { response: 0.32, damping: 0.68 },
    split:       { response: 0.36, damping: 0.56 },
    splitSwap:   { response: 0.38, damping: 0.52 },
    peek:        { response: 0.18, damping: 0.85 },
    hide:        { response: 0.24, damping: 0.94 },
  };

  class SpringValue {
    constructor(initialValue = 0, preset = SPRING_PRESETS.morph) {
      this.value = initialValue;
      this.target = initialValue;
      this.velocity = 0;
      this.response = preset.response;
      this.damping = preset.damping;
      this.precision = 0.01;
      this.settled = true;
    }

    setTarget(target, preset) {
      if (preset) {
        this.response = preset.response;
        this.damping = preset.damping;
      }
      this.target = target;
      if (prefersReducedMotion()) {
        this.value = target;
        this.velocity = 0;
        this.settled = true;
        return;
      }
      if (
        Math.abs(this.target - this.value) > this.precision ||
        Math.abs(this.velocity) > this.precision * 2
      ) {
        this.settled = false;
      }
    }

    snap(value) {
      this.value = value;
      this.target = value;
      this.velocity = 0;
      this.settled = true;
    }

    impulse(velocityDelta) {
      if (prefersReducedMotion()) return;
      this.velocity += velocityDelta;
      this.settled = false;
    }

    step(dt) {
      if (this.settled) return false;
      if (prefersReducedMotion()) {
        this.value = this.target;
        this.velocity = 0;
        this.settled = true;
        return true;
      }

      const omega = (2 * Math.PI) / Math.max(0.08, this.response);
      const stiffness = omega * omega;
      const dampingCoeff = 2 * this.damping * omega;

      // Sub-step semi-implicit Euler at 240Hz for rock-solid high-refresh stability
      const maxStep = 1 / 240;
      let remaining = Math.min(dt, 0.05);
      while (remaining > 0) {
        const h = Math.min(remaining, maxStep);
        const displacement = this.value - this.target;
        const accel = -stiffness * displacement - dampingCoeff * this.velocity;
        this.velocity += accel * h;
        this.value += this.velocity * h;
        remaining -= h;
      }

      const dist = Math.abs(this.target - this.value);
      const speed = Math.abs(this.velocity);
      if (dist <= this.precision && speed <= this.precision * 4) {
        this.value = this.target;
        this.velocity = 0;
        this.settled = true;
      }
      return true;
    }
  }

  class SpringGroup {
    constructor(initialMap, onFrame) {
      this.springs = {};
      this.onFrame = onFrame;
      this.rafId = null;
      this.lastTime = 0;
      this._valuesCache = {};

      for (const key of Object.keys(initialMap)) {
        const cfg = initialMap[key];
        const value = typeof cfg === 'number' ? cfg : cfg.value;
        const s = new SpringValue(value, SPRING_PRESETS.morph);
        if (typeof cfg === 'object' && cfg.precision != null) {
          s.precision = cfg.precision;
        }
        this.springs[key] = s;
        this._valuesCache[key] = value;
      }
    }

    get values() {
      const out = this._valuesCache;
      for (const key of Object.keys(this.springs)) {
        out[key] = this.springs[key].value;
      }
      return out;
    }

    set(targets, presetOrMap) {
      let needsLoop = false;
      for (const key of Object.keys(targets)) {
        if (!this.springs[key]) continue;
        const preset =
          presetOrMap && presetOrMap.response
            ? presetOrMap
            : presetOrMap && presetOrMap[key]
              ? presetOrMap[key]
              : undefined;
        this.springs[key].setTarget(targets[key], preset);
        if (!this.springs[key].settled) needsLoop = true;
      }

      if (prefersReducedMotion()) {
        this.onFrame(this.values, false);
        return;
      }

      if (needsLoop) this._ensureLoop();
      else this.onFrame(this.values, false);
    }

    snap(values) {
      for (const key of Object.keys(values)) {
        if (this.springs[key]) this.springs[key].snap(values[key]);
      }
      this.onFrame(this.values, false);
    }

    impulse(velocities) {
      let active = false;
      for (const key of Object.keys(velocities)) {
        if (this.springs[key]) {
          this.springs[key].impulse(velocities[key]);
          if (!this.springs[key].settled) active = true;
        }
      }
      if (active) this._ensureLoop();
    }

    kick() {
      this._ensureLoop();
    }

    _ensureLoop() {
      if (this.rafId !== null) return;
      this.lastTime = performance.now();
      const tick = (now) => {
        const dt = Math.max(0.001, (now - this.lastTime) / 1000);
        this.lastTime = now;

        let anyActive = false;
        for (const key of Object.keys(this.springs)) {
          const s = this.springs[key];
          if (!s.settled) {
            s.step(dt);
            if (!s.settled) anyActive = true;
          }
        }

        const keepGoing = this.onFrame(this.values, anyActive);

        if (anyActive || keepGoing) {
          this.rafId = requestAnimationFrame(tick);
        } else {
          this.rafId = null;
        }
      };
      this.rafId = requestAnimationFrame(tick);
    }

    destroy() {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    }
  }

  /**
   * Pure Canvas Path Geometry for Seamless Notch Ears & Liquid Metaball Bridge
   */
  const LiquidInk = {
    /**
     * Traces a single continuous closed path for Pill, Squircle, OR Attached Notch
     * with concave quarter-circle ears flush at y = 0. Zero seam gaps ever!
     */
    traceIslandPath(ctx, x, y, w, h, topR, botR, earSize) {
      const safeW = Math.max(1, w);
      const safeH = Math.max(1, h);
      const maxR = Math.min(safeW * 0.5, safeH * 0.5);
      const br = clamp(botR, 0, maxR);
      const ear = clamp(earSize, 0, Math.max(0, safeH - br));
      const tr = ear > 0.35 ? clamp(topR, 0, Math.max(0, maxR - ear * 0.9)) : clamp(topR, 0, maxR);

      // Continuous corner handle factor (0.55228 = circle, 0.60 = subtle Apple squircle)
      const isPillCap = Math.abs(br - safeH * 0.5) < 1.5;
      const kBot = isPillCap ? 0.55228475 : 0.60;
      const kTop = isPillCap ? 0.55228475 : 0.60;
      const kEar = 0.55228475;

      ctx.beginPath();

      if (ear > 0.35) {
        // Flush-top Notch silhouette with concave fillets as part of the exact same path
        ctx.moveTo(x - ear, y);
        // Left concave fillet: curves smoothly from top monitor bezel down into left wall
        ctx.bezierCurveTo(
          x - ear + ear * kEar, y,
          x, y + ear - ear * kEar,
          x, y + ear
        );
      } else {
        ctx.moveTo(x, y + tr);
        if (tr > 0.1) {
          ctx.bezierCurveTo(
            x, y + tr * (1 - kTop),
            x + tr * (1 - kTop), y,
            x + tr, y
          );
        }
        ctx.lineTo(x + safeW - tr, y);
        if (tr > 0.1) {
          ctx.bezierCurveTo(
            x + safeW - tr * (1 - kTop), y,
            x + safeW, y + tr * (1 - kTop),
            x + safeW, y + tr
          );
        }
      }

      // Left wall? Wait: for notch we went down from left ear directly to bottom-left.
      if (ear > 0.35) {
        // Left wall down to bottom-left corner
        ctx.lineTo(x, y + safeH - br);
        // Bottom-left corner
        if (br > 0.1) {
          ctx.bezierCurveTo(
            x, y + safeH - br * (1 - kBot),
            x + br * (1 - kBot), y + safeH,
            x + br, y + safeH
          );
        }
        // Bottom edge
        ctx.lineTo(x + safeW - br, y + safeH);
        // Bottom-right corner
        if (br > 0.1) {
          ctx.bezierCurveTo(
            x + safeW - br * (1 - kBot), y + safeH,
            x + safeW, y + safeH - br * (1 - kBot),
            x + safeW, y + safeH - br
          );
        }
        // Right wall up to right ear start
        ctx.lineTo(x + safeW, y + ear);
        // Right concave fillet curving out flush to top bezel
        ctx.bezierCurveTo(
          x + safeW, y + ear - ear * kEar,
          x + safeW + ear - ear * kEar, y,
          x + safeW + ear, y
        );
        ctx.closePath();
      } else {
        // For Pill/Squircle, we started at left-top moving clockwise across top edge,
        // now down right wall -> bottom -> left wall.
        ctx.lineTo(x + safeW, y + safeH - br);
        if (br > 0.1) {
          ctx.bezierCurveTo(
            x + safeW, y + safeH - br * (1 - kBot),
            x + safeW - br * (1 - kBot), y + safeH,
            x + safeW - br, y + safeH
          );
        }
        ctx.lineTo(x + br, y + safeH);
        if (br > 0.1) {
          ctx.bezierCurveTo(
            x + br * (1 - kBot), y + safeH,
            x, y + safeH - br * (1 - kBot),
            x, y + safeH - br
          );
        }
        ctx.closePath();
      }
    },

    /**
     * Traces ONLY the visible outer rim stroke path (skips flat top bezel in Notch mode)
     */
    traceRimPath(ctx, x, y, w, h, topR, botR, earSize) {
      const safeW = Math.max(1, w);
      const safeH = Math.max(1, h);
      const maxR = Math.min(safeW * 0.5, safeH * 0.5);
      const br = clamp(botR, 0, maxR);
      const ear = clamp(earSize, 0, Math.max(0, safeH - br));
      const kBot = Math.abs(br - safeH * 0.5) < 1.5 ? 0.55228475 : 0.60;
      const kEar = 0.55228475;

      if (ear > 0.35) {
        ctx.beginPath();
        ctx.moveTo(x - ear, y);
        ctx.bezierCurveTo(
          x - ear + ear * kEar, y,
          x, y + ear - ear * kEar,
          x, y + ear
        );
        ctx.lineTo(x, y + safeH - br);
        if (br > 0.1) {
          ctx.bezierCurveTo(
            x, y + safeH - br * (1 - kBot),
            x + br * (1 - kBot), y + safeH,
            x + br, y + safeH
          );
        }
        ctx.lineTo(x + safeW - br, y + safeH);
        if (br > 0.1) {
          ctx.bezierCurveTo(
            x + safeW - br * (1 - kBot), y + safeH,
            x + safeW, y + safeH - br * (1 - kBot),
            x + safeW, y + safeH - br
          );
        }
        ctx.lineTo(x + safeW, y + ear);
        ctx.bezierCurveTo(
          x + safeW, y + ear - ear * kEar,
          x + safeW + ear - ear * kEar, y,
          x + safeW + ear, y
        );
      } else {
        LiquidInk.traceIslandPath(ctx, x, y, safeW, safeH, topR, br, 0);
      }
    },

    /**
     * Authentic 2D Metaball tangent-arc cubic-Bézier liquid bridge (Hiroyuki Sato algorithm)
     * Connects circle (cx1, cy1, r1) with satellite (cx2, cy2, r2) whenever edge gap < maxGap.
     * Returns true if bridge was drawn.
     */
    traceMetaballBridge(ctx, cx1, cy1, r1, cx2, cy2, r2, maxGap = 14) {
      if (r1 <= 1 || r2 <= 1) return false;
      const dx = cx2 - cx1;
      const dy = cy2 - cy1;
      const d = Math.hypot(dx, dy);
      const gap = d - (r1 + r2);

      if (d < 0.001 || gap >= maxGap || d <= Math.abs(r1 - r2)) {
        return false;
      }

      // Normalized closeness: 1 when kissing/overlapping, 0 right at snap threshold
      const closeness = gap <= 0 ? 1 : clamp(1 - gap / maxGap, 0, 1);
      // Smooth waist pinch: wide organic meniscus when close, thin droplet neck before snapping
      const v = 0.20 + 0.30 * Math.pow(closeness, 0.72);
      const handleLenRate = 2.4;

      let u1 = 0;
      let u2 = 0;
      if (d < r1 + r2) {
        u1 = Math.acos(clamp((r1 * r1 + d * d - r2 * r2) / (2 * r1 * d), -1, 1));
        u2 = Math.acos(clamp((r2 * r2 + d * d - r1 * r1) / (2 * r2 * d), -1, 1));
      }

      const angleBetween = Math.atan2(dy, dx);
      const maxSpread = Math.acos(clamp((r1 - r2) / d, -1, 1));

      const angle1a = angleBetween + u1 + (maxSpread - u1) * v;
      const angle1b = angleBetween - u1 - (maxSpread - u1) * v;
      const angle2a = angleBetween + Math.PI - u2 - (Math.PI - u2 - maxSpread) * v;
      const angle2b = angleBetween - Math.PI + u2 + (Math.PI - u2 - maxSpread) * v;

      const p1aX = cx1 + Math.cos(angle1a) * r1;
      const p1aY = cy1 + Math.sin(angle1a) * r1;
      const p1bX = cx1 + Math.cos(angle1b) * r1;
      const p1bY = cy1 + Math.sin(angle1b) * r1;
      const p2aX = cx2 + Math.cos(angle2a) * r2;
      const p2aY = cy2 + Math.sin(angle2a) * r2;
      const p2bX = cx2 + Math.cos(angle2b) * r2;
      const p2bY = cy2 + Math.sin(angle2b) * r2;

      const totalRadius = r1 + r2;
      const p1p2Dist = Math.hypot(p1aX - p2aX, p1aY - p2aY);
      const d2Base = Math.min(v * handleLenRate, p1p2Dist / totalRadius);
      const d2 = d2Base * Math.min(1, (d * 2) / totalRadius);

      const h1 = Math.min(r1 * d2, p1p2Dist * 0.49);
      const h2 = Math.min(r2 * d2, p1p2Dist * 0.49);

      const cp1aX = p1aX + Math.cos(angle1a - Math.PI / 2) * h1;
      const cp1aY = p1aY + Math.sin(angle1a - Math.PI / 2) * h1;
      const cp2aX = p2aX + Math.cos(angle2a + Math.PI / 2) * h2;
      const cp2aY = p2aY + Math.sin(angle2a + Math.PI / 2) * h2;
      const cp2bX = p2bX + Math.cos(angle2b - Math.PI / 2) * h2;
      const cp2bY = p2bY + Math.sin(angle2b - Math.PI / 2) * h2;
      const cp1bX = p1bX + Math.cos(angle1b + Math.PI / 2) * h1;
      const cp1bY = p1bY + Math.sin(angle1b + Math.PI / 2) * h1;

      ctx.beginPath();
      ctx.moveTo(p1aX, p1aY);
      ctx.bezierCurveTo(cp1aX, cp1aY, cp2aX, cp2aY, p2aX, p2aY);
      ctx.lineTo(p2bX, p2bY);
      ctx.bezierCurveTo(cp2bX, cp2bY, cp1bX, cp1bY, p1bX, p1bY);
      ctx.closePath();
      return true;
    },
  };

  /**
   * Subtle Web Audio synthesizer for crisp Apple-inspired tactile feedback.
   */
  class SoundFX {
    constructor() {
      this.ctx = null;
      this.enabled = true;
      this.volume = 0.65;
    }

    _ensureContext() {
      if (!this.enabled) return null;
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.ctx) {
        try {
          this.ctx = new AudioCtx();
        } catch {
          return null;
        }
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    _tone(freq, startOffset, duration, gainPeak = 0.065, type = 'sine', endFreq = null) {
      const ctx = this._ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime + startOffset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
      }

      const peak = Math.max(0.0001, gainPeak * this.volume);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(peak, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    pop() {
      this._tone(440, 0, 0.06, 0.04, 'sine', 660);
    }

    notify() {
      this._tone(587.33, 0, 0.16, 0.055, 'sine');
      this._tone(880.0, 0.085, 0.26, 0.05, 'sine');
    }

    ring() {
      this._tone(659.25, 0, 0.19, 0.05, 'triangle');
      this._tone(783.99, 0.13, 0.24, 0.045, 'triangle');
    }

    connect() {
      this._tone(523.25, 0, 0.13, 0.048, 'sine');
      this._tone(659.25, 0.075, 0.15, 0.048, 'sine');
      this._tone(1046.5, 0.15, 0.32, 0.052, 'sine');
    }

    faceId() {
      this._tone(698.46, 0, 0.12, 0.04, 'sine');
      this._tone(1046.5, 0.09, 0.26, 0.05, 'sine');
    }

    decline() {
      this._tone(360, 0, 0.11, 0.045, 'sine', 240);
    }

    drop() {
      this._tone(380, 0, 0.09, 0.05, 'sine', 720);
    }

    timerDone() {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, i) => {
        this._tone(n, i * 0.11, 0.4, 0.065, 'sine');
      });
    }

    pomodoroShift(isBreak) {
      if (isBreak) {
        this._tone(440, 0, 0.22, 0.055, 'sine');
        this._tone(659.25, 0.13, 0.42, 0.055, 'sine');
      } else {
        this._tone(659.25, 0, 0.18, 0.055, 'sine');
        this._tone(523.25, 0.11, 0.32, 0.055, 'sine');
      }
    }

    /** Ultra-short tactile click for Volume / Brightness step adjustments */
    tick() {
      this._tone(820, 0, 0.028, 0.026, 'sine', 520);
    }

    /** Warm ascending 2-note Apple charging chime */
    charge() {
      this._tone(523.25, 0, 0.16, 0.055, 'sine');
      this._tone(783.99, 0.09, 0.34, 0.06, 'sine');
    }

    /** Crisp camera shutter (short filtered white-noise burst + mechanical click) */
    shutter() {
      const ctx = this._ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const dur = 0.05;
      const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.26));
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;

      const filter = ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(1400, now);

      const gain = ctx.createGain();
      const peak = Math.max(0.0001, 0.16 * this.volume);
      gain.gain.setValueAtTime(peak, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now);

      // Subtle mechanical snap
      this._tone(1350, 0, 0.026, 0.032, 'triangle', 320);
    }

    /** Tactile double-thud when muting / bright ping when unmuting */
    silent(isMuted) {
      if (isMuted) {
        this._tone(210, 0, 0.055, 0.075, 'triangle', 120);
        this._tone(165, 0.07, 0.065, 0.065, 'triangle', 95);
      } else {
        this._tone(880, 0, 0.12, 0.05, 'sine', 1046.5);
      }
    }

    /** Airy two-tone shimmer when starting AirDrop, crystalline triad on complete */
    airdrop(isDone = false) {
      if (isDone) {
        this._tone(783.99, 0, 0.14, 0.046, 'sine');
        this._tone(1046.5, 0.075, 0.18, 0.05, 'sine');
        this._tone(1318.51, 0.15, 0.34, 0.052, 'sine');
      } else {
        this._tone(587.33, 0, 0.14, 0.04, 'sine', 740);
        this._tone(880.0, 0.07, 0.2, 0.036, 'sine', 1046.5);
      }
    }

    /** Crisp mechanical latch thud (lock) or snappy ascending release (unlock) */
    lock(isLocked = true) {
      if (isLocked) {
        this._tone(310, 0, 0.048, 0.058, 'triangle', 180);
        this._tone(210, 0.055, 0.062, 0.065, 'triangle', 115);
      } else {
        this._tone(392, 0, 0.045, 0.045, 'triangle', 660);
        this._tone(987.77, 0.045, 0.095, 0.038, 'sine');
      }
    }

    /** Bright Apple Pay-inspired rising major-fifth + octave chime */
    payDone() {
      this._tone(659.25, 0, 0.16, 0.05, 'sine');
      this._tone(987.77, 0.095, 0.32, 0.056, 'sine');
      this._tone(1318.51, 0.16, 0.42, 0.038, 'sine');
    }
  }

  global.SPRING_PRESETS = SPRING_PRESETS;
  global.SpringValue = SpringValue;
  global.SpringGroup = SpringGroup;
  global.LiquidInk = LiquidInk;
  global.SoundFX = SoundFX;
  global.prefersReducedMotion = prefersReducedMotion;
})(window);
