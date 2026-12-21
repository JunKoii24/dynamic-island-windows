/**
 * Dynamic Island for Windows — 2-Layer Apple Liquid-Ink Interactive Controller
 * Layer 1: HiDPI <canvas> renders pure #000000 silhouette, seamless Notch ears & metaball bridge
 * Layer 2: GPU-only clip-path & translate3d DOM panels (zero layout thrash, zero squishing)
 */
(function () {
  'use strict';

  const { SPRING_PRESETS, SpringGroup, LiquidInk, SoundFX, prefersReducedMotion } = window;
  const sfx = new SoundFX();

  const STAGE_W = 680;
  const STAGE_H = 440;
  const CENTER_X = STAGE_W / 2;

  /* =========================================================================
     Helper: Album Art Data-URI SVGs (zero duplicate gradient IDs in DOM!)
     ========================================================================= */
  function makeArtUri(c1, c2, c3, ringColor) {
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">` +
      `<defs>` +
      `<radialGradient id="g1" cx="35%" cy="30%" r="80%">` +
      `<stop offset="0%" stop-color="${c1}"/>` +
      `<stop offset="55%" stop-color="${c2}"/>` +
      `<stop offset="100%" stop-color="${c3}"/>` +
      `</radialGradient>` +
      `<radialGradient id="g2" cx="62%" cy="62%" r="45%">` +
      `<stop offset="0%" stop-color="${ringColor}" stop-opacity="0.88"/>` +
      `<stop offset="100%" stop-color="${c2}" stop-opacity="0"/>` +
      `</radialGradient>` +
      `</defs>` +
      `<rect width="120" height="120" rx="18" fill="url(#g1)"/>` +
      `<circle cx="64" cy="62" r="40" fill="url(#g2)"/>` +
      `<circle cx="60" cy="60" r="24" fill="none" stroke="rgba(255,255,255,0.28)" stroke-width="1.6"/>` +
      `<circle cx="60" cy="60" r="8" fill="rgba(255,255,255,0.85)"/>` +
      `</svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }

  const TRACKS = [
    {
      id: 'the-move',
      title: 'THE MOVE',
      artist: 'Space Rangers',
      duration: 188,
      accent: '#FF6B4A',
      art: makeArtUri('#ff8a5b', '#c92a4b', '#1c0f2b', '#ffd166'),
    },
    {
      id: 'dem-trang',
      title: 'Đêm Trắng',
      artist: 'Vũ & Indie Lab',
      duration: 214,
      accent: '#9D7BFF',
      art: makeArtUri('#b692ff', '#4c35b8', '#090918', '#56ccf2'),
    },
    {
      id: 'sai-gon',
      title: 'Sài Gòn Mưa Nhẹ',
      artist: 'Nắng Acoustic',
      duration: 196,
      accent: '#30D158',
      art: makeArtUri('#4de39d', '#0f7a68', '#061a1c', '#a8ff78'),
    },
  ];

  const POMO_MODES = {
    focus: { key: 'focus', label: 'Tập trung', short: 'Focus', duration: 25 * 60, accent: '#FF453A', colorClass: 'coral' },
    short: { key: 'short', label: 'Nghỉ ngắn', short: 'Nghỉ', duration: 5 * 60, accent: '#30D158', colorClass: 'green' },
    long:  { key: 'long',  label: 'Nghỉ dài',  short: 'Nghỉ dài', duration: 15 * 60, accent: '#32ADE6', colorClass: 'sky' },
  };

  /* =========================================================================
     Application State
     ========================================================================= */
  const state = {
    formFactor: 'pill', // 'pill' | 'notch'
    expanded: false,
    activeTab: 'music', // 'music' | 'shelf' | 'pomodoro' | 'timer' | 'call'
    hoverExpand: false,
    fullscreen: false,
    gameMode: false,
    slimBar: false,
    slimHover: false,
    fsPeek: false,
    hovered: false,
    pressed: false,
    dragActive: false,

    // Active Pop-up Alert (takes visual priority over compact/expanded)
    alert: null, // { type: 'call'|'msg'|'sys'|'faceid'|'timer-done', ... }
    alertTimerId: null,
    alertAutoStart: 0,
    alertDuration: 0,
    alertRemaining: 0,
    alertPaused: false,
    replyOpen: false,
    replySent: false,
    sysToggle: 0, // alternates AirPods (0) / Low Battery (1)
    faceIdVerified: false,
    faceIdPhaseTimer: null,
    alertPhaseTimer: null,

    // Nusa / iOS / Skiper2 Windows System HUD State
    brightness: 1.0,
    charging: false,
    silentMode: false,
    capsLockOn: false,
    numLockOn: true,
    kbdLevel: 0, // 0 = off, 1..3 = backlight levels
    airplaneOn: false,
    netMode: 'off', // cycles: 'wifi' | 'lan' | 'off'
    inputLang: 'VIE', // 'VIE' | 'ENG'
    clipIndex: 0,
    clipPreview: '',
    lastScreenshotName: '',
    lastScreenshotUrl: '',
    clipboardHistory: [
      { id: 'c1', text: 'https://github.com/rama2555/nusa', time: 'Vừa xong' },
      { id: 'c2', text: 'npm run tauri dev', time: '2 phút trước' },
      { id: 'c3', text: 'Dynamic Island 120fps Liquid-Ink', time: '8 phút trước' },
    ],

    // Most Recently Used (MRU) ordering: index 0 = Main Pill, index 1 = Split Satellite
    activityOrder: ['music'],

    // Music
    music: {
      active: false,
      playing: false,
      trackIndex: 0,
      elapsed: 85, // starts at 1:25 like classic Apple reveal demo!
      volume: 0.72,
      scrubbing: false,
    },

    // Active Call
    call: {
      active: false,
      name: 'Minh Anh',
      sub: 'iPhone · Windows Link',
      seconds: 0,
      muted: false,
      speaker: false,
    },

    // Screen Recording (iOS Live Activity)
    record: {
      active: false,
      paused: false,
      seconds: 0,
    },

    // Capture Banner mode ('screenshot' | 'record')
    lastCaptureType: 'screenshot',

    // Clock Hub Mode ('countdown' | 'stopwatch' | 'alarm')
    clockMode: 'countdown',

    // Timer (Countdown)
    timer: {
      active: false,
      running: false,
      total: 5 * 60,
      remaining: 5 * 60,
      lastSet: 5 * 60,
    },

    // Stopwatch
    stopwatch: {
      active: false,
      running: false,
      elapsedMs: 0,
      startPerf: 0,
      laps: [], // array of lap split durations in ms (newest first)
    },

    // Alarm
    alarm: {
      hour: 7,
      minute: 30,
      enabled: true,
      ringing: false,
      label: 'Báo thức sáng',
      lastTriggeredKey: '',
    },

    // Pomodoro
    pomo: {
      active: false,
      running: false,
      mode: 'focus',
      remaining: POMO_MODES.focus.duration,
      total: POMO_MODES.focus.duration,
      cycle: 1, // 1..4
      speed30x: false,
    },

    // Shelf Files & Integrated Clipboard Sub-tab
    shelf: {
      subTab: 'files', // 'files' | 'clipboard'
      files: [
        { id: 'f1', name: 'Bao_cao_Q4.pdf', size: 2480000, ext: 'PDF', kind: 'pdf', content: 'Nội dung mẫu: Báo cáo tổng kết Quý 4/2026.' },
        { id: 'f2', name: 'UI_Mockup.png', size: 1320000, ext: 'PNG', kind: 'img', content: 'Dữ liệu ảnh mẫu UI Mockup Dynamic Island.' },
        { id: 'f3', name: 'Ghi_chu.txt', size: 14200, ext: 'TXT', kind: 'txt', content: 'Ghi chú nhanh: Hoàn thiện demo Dynamic Island Liquid-Ink.' },
      ],
      toast: '',
      toastTimer: null,
    },
  };

  /* =========================================================================
     DOM Refs
     ========================================================================= */
  const islandStage = document.getElementById('island-stage');
  const canvas = document.getElementById('island-canvas');
  const ctx = canvas.getContext('2d');
  const islandHit = document.getElementById('island-hit');
  const islandViewport = document.getElementById('island-viewport');
  const splitHit = document.getElementById('split-hit');
  const statusChip = document.getElementById('status-chip');
  const fileInput = document.getElementById('shelf-file-input');
  const btnHoverExpand = document.getElementById('btn-hover-expand');
  const btnFullscreen = document.getElementById('btn-fullscreen');
  const btnGameMode = document.getElementById('btn-game-mode');
  const fsLabelText = document.getElementById('fs-label-text');
  const btnSound = document.getElementById('btn-sound');
  const btnCharge = document.getElementById('btn-charge');
  const btnSilent = document.getElementById('btn-silent');
  const btnRecord = document.getElementById('btn-record');
  const btnKbdLight = document.getElementById('btn-kbd-light');
  const btnAirplane = document.getElementById('btn-airplane');
  const btnNetwork = document.getElementById('btn-network');
  const btnCaps = document.getElementById('btn-caps');
  const btnNum = document.getElementById('btn-num');
  const btnLang = document.getElementById('btn-lang');
  const tbLang = document.getElementById('tb-lang');
  const brightnessDimmer = document.getElementById('brightness-dimmer');
  const screenshotFlash = document.getElementById('screenshot-flash');
  const fsExitBtn = document.getElementById('fs-exit-btn');
  const fsPeekStrip = document.getElementById('fs-peek-strip');
  const tbTime = document.getElementById('tb-time');
  const tbDate = document.getElementById('tb-date');

  /* =========================================================================
     HiDPI Canvas Setup
     ========================================================================= */
  let currentDpr = 0;
  function syncCanvasDpr() {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    if (dpr === currentDpr) return;
    currentDpr = dpr;
    canvas.width = Math.round(STAGE_W * dpr);
    canvas.height = Math.round(STAGE_H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  syncCanvasDpr();
  window.addEventListener('resize', () => {
    syncCanvasDpr();
    renderFrame(springs.values, false);
  });

  /* =========================================================================
     Format Helpers
     ========================================================================= */
  function fmtMMSS(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function fmtM_SS(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, '0')}`;
  }

  function fmtBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function esc(str) {
    return String(str).replace(/[&<>"']/g, (m) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[m]);
  }

  function classifyFile(name) {
    const ext = (name.includes('.') ? name.split('.').pop() : 'FILE').toUpperCase().slice(0, 4);
    let kind = 'doc';
    if (ext === 'PDF') kind = 'pdf';
    else if (['PNG', 'JPG', 'JPEG', 'WEBP', 'GIF', 'SVG'].includes(ext)) kind = 'img';
    else if (['TXT', 'MD', 'JSON', 'CSV', 'LOG'].includes(ext)) kind = 'txt';
    else if (['ZIP', 'RAR', '7Z', 'TAR'].includes(ext)) kind = 'zip';
    return { ext, kind };
  }

  function ringSvg(size, stroke, radius, progress, color) {
    const c = 2 * Math.PI * radius;
    const clamped = Math.max(0, Math.min(1, progress));
    const offset = c * (1 - clamped);
    const half = size / 2;
    return (
      `<svg class="ring-svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">` +
      `<circle class="ring-track" cx="${half}" cy="${half}" r="${radius}" stroke-width="${stroke}"/>` +
      `<circle class="ring-fill" cx="${half}" cy="${half}" r="${radius}" stroke-width="${stroke}" ` +
      `stroke="${color}" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"/>` +
      `</svg>`
    );
  }

  function animatedRingSvg(progress, color, animClass) {
    const r = 11;
    const c = 2 * Math.PI * r;
    const clamped = Math.max(0, Math.min(1, progress));
    const offset = c * (1 - clamped);
    return (
      `<svg class="ring-svg" width="24" height="24" viewBox="0 0 26 26">` +
      `<circle class="ring-track" cx="13" cy="13" r="${r}" stroke-width="2.6"/>` +
      `<circle class="ring-fill ${animClass}" cx="13" cy="13" r="${r}" stroke-width="2.6" ` +
      `stroke="${color}" style="--ring-target:${offset.toFixed(2)}"/>` +
      `</svg>`
    );
  }

  function waveHtml(color, playing, large = false) {
    const cls = `wave${large ? ' wave-lg' : ''} ${playing ? 'playing' : 'paused'}`;
    return `<span class="${cls}" style="--wave-color:${color}" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></span>`;
  }

  function fmtStopwatch(ms, withCenti = true) {
    const totalCs = Math.max(0, Math.floor(ms / 10));
    const cs = totalCs % 100;
    const totalS = Math.floor(totalCs / 100);
    const s = totalS % 60;
    const m = Math.floor(totalS / 60);
    const core = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return withCenti ? `${core}.${String(cs).padStart(2, '0')}` : core;
  }

  function fmtAlarmHHMM(h, m) {
    return `${String(((h % 24) + 24) % 24).padStart(2, '0')}:${String(((m % 60) + 60) % 60).padStart(2, '0')}`;
  }

  function getAlarmEtaText(h, m) {
    const now = new Date();
    if (now.getHours() === h && now.getMinutes() === m) return 'Trong phút này';
    const target = new Date(now);
    target.setHours(h, m, 0, 0);
    if (target.getTime() <= now.getTime()) target.setDate(target.getDate() + 1);
    const diffMin = Math.max(1, Math.round((target.getTime() - now.getTime()) / 60000));
    const hrs = Math.floor(diffMin / 60);
    const mins = diffMin % 60;
    if (hrs === 0) return `Còn ${mins} phút`;
    if (mins === 0) return `Còn ${hrs} giờ`;
    return `Còn ${hrs}g ${mins}p`;
  }

  function getLiveStopwatchMs() {
    return state.stopwatch.running
      ? state.stopwatch.elapsedMs + (performance.now() - state.stopwatch.startPerf)
      : state.stopwatch.elapsedMs;
  }

  function pushClipboardHistory(text) {
    const clean = String(text || '').trim();
    if (!clean) return;
    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const existingIdx = state.clipboardHistory.findIndex((item) => item.text === clean);
    if (existingIdx !== -1) state.clipboardHistory.splice(existingIdx, 1);
    state.clipboardHistory.unshift({
      id: `cl_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      text: clean,
      time: timeStr,
    });
    if (state.clipboardHistory.length > 12) state.clipboardHistory.length = 12;
  }

  /* =========================================================================
     Active Live Activities & Split Logic (MRU Ordering)
     ========================================================================= */
  function touchActivity(type) {
    if (!['call', 'record', 'timer', 'stopwatch', 'pomodoro', 'music'].includes(type)) return;
    const idx = state.activityOrder.indexOf(type);
    if (idx !== -1) state.activityOrder.splice(idx, 1);
    state.activityOrder.unshift(type);
  }

  function isActivityActive(type) {
    if (type === 'call') return state.call.active;
    if (type === 'record') return state.record.active;
    if (type === 'timer') return state.timer.active;
    if (type === 'stopwatch') return state.stopwatch.active;
    if (type === 'pomodoro') return state.pomo.active;
    if (type === 'music') return state.music.active;
    return false;
  }

  function getLiveActivities() {
    const ordered = state.activityOrder.filter((t) => isActivityActive(t));
    for (const t of ['call', 'record', 'timer', 'stopwatch', 'pomodoro', 'music']) {
      if (isActivityActive(t) && !ordered.includes(t)) ordered.push(t);
    }
    return ordered;
  }

  /* =========================================================================
     Compute Exact Silhouette Target (w, h, r, topY, topR, earSize, split...)
     ========================================================================= */
  function computeTarget() {
    const isNotch = state.formFactor === 'notch';
    const baseTopY = isNotch ? 0 : 12;
    const baseEar = isNotch ? 18 : 0;
    const baseH = isNotch ? 34 : 36;
    const hidden = state.gameMode;
    const hideY = hidden ? -64 : 0;

    let key = 'idle';
    let w = isNotch ? 196 : 162;
    let h = baseH;
    let botR = h / 2;
    let preset = SPRING_PRESETS.collapse;
    let split = null;
    let scrim = false;
    let rimMode = 'normal'; // 'normal' | 'drag' | 'amber' | 'green'

    // 1. Real file drag overlay takes highest priority
    if (state.dragActive) {
      key = 'dropzone';
      w = 404;
      h = 132;
      botR = 36;
      preset = SPRING_PRESETS.expand;
      scrim = true;
      rimMode = 'drag';
    }
    // 2. Pop-up Alerts (Call, Msg, AirPods/Bat, Face ID, Timer Done)
    else if (state.alert) {
      const a = state.alert;
      preset = SPRING_PRESETS.alert;
      if (a.type === 'call') {
        key = 'alert:call';
        w = 396;
        h = 84;
        botR = 40;
        scrim = true;
      } else if (a.type === 'msg') {
        key = 'alert:msg';
        w = 396;
        h = state.replyOpen ? 128 : 84;
        botR = state.replyOpen ? 30 : 38;
        scrim = true;
      } else if (a.type === 'sys') {
        key = `alert:sys:${a.variant}`;
        w = 254;
        h = 40;
        botR = 20;
        scrim = false;
      } else if (a.type === 'faceid') {
        key = 'alert:faceid';
        w = 156;
        h = 156;
        botR = 40;
        scrim = true;
        rimMode = state.faceIdVerified ? 'green' : 'normal';
      } else if (a.type === 'timer-done') {
        key = 'alert:timer-done';
        w = 366;
        h = 82;
        botR = 38;
        scrim = true;
        rimMode = 'amber';
      } else if (a.type === 'alarm-ring') {
        key = 'alert:alarm-ring';
        w = 384;
        h = 86;
        botR = 38;
        scrim = true;
        rimMode = 'amber';
      } else if (a.type === 'volume') {
        key = 'alert:volume';
        w = 252;
        h = 42;
        botR = 21;
        scrim = false;
      } else if (a.type === 'brightness') {
        key = 'alert:brightness';
        w = 252;
        h = 42;
        botR = 21;
        scrim = false;
      } else if (a.type === 'charge') {
        key = 'alert:charge';
        w = 276;
        h = 46;
        botR = 23;
        scrim = false;
        rimMode = state.charging ? 'green' : 'normal';
      } else if (a.type === 'screenshot') {
        key = 'alert:screenshot';
        w = 486;
        h = 64;
        botR = 32;
        scrim = false;
        rimMode = 'drag';
        preset = SPRING_PRESETS.shotStretch;
      } else if (a.type === 'clipboard') {
        key = 'alert:clipboard';
        w = 304;
        h = 54;
        botR = 27;
        scrim = false;
      } else if (a.type === 'silent') {
        key = 'alert:silent';
        w = 228;
        h = 42;
        botR = 21;
        scrim = false;
      } else if (a.type === 'capslock') {
        key = 'alert:capslock';
        w = 216;
        h = 44;
        botR = 22;
        scrim = false;
        rimMode = state.capsLockOn ? 'green' : 'normal';
      } else if (a.type === 'numlock') {
        key = 'alert:numlock';
        w = 216;
        h = 44;
        botR = 22;
        scrim = false;
        rimMode = state.numLockOn ? 'drag' : 'normal';
      } else if (a.type === 'kbdlight') {
        key = 'alert:kbdlight';
        w = 258;
        h = 46;
        botR = 23;
        scrim = false;
        rimMode = state.kbdLevel > 0 ? 'amber' : 'normal';
      } else if (a.type === 'airplane') {
        key = 'alert:airplane';
        w = 248;
        h = 46;
        botR = 23;
        scrim = false;
        rimMode = state.airplaneOn ? 'amber' : 'normal';
      } else if (a.type === 'network') {
        key = 'alert:network';
        w = 266;
        h = 52;
        botR = 26;
        scrim = false;
        rimMode = state.netMode === 'wifi' ? 'green' : 'normal';
      } else if (a.type === 'lang') {
        key = 'alert:lang';
        w = 224;
        h = 42;
        botR = 21;
        scrim = false;
      }
    }
    // 3. Expanded Hub Tabs
    else if (state.expanded) {
      preset = SPRING_PRESETS.expand;
      scrim = true;
      const tab = state.activeTab;
      if (tab === 'call' && state.call.active) {
        key = 'exp:call';
        w = 404;
        h = 138;
        botR = 34;
      } else if (tab === 'record' && state.record.active) {
        key = 'exp:record';
        w = 420;
        h = 166;
        botR = 36;
      } else if (tab === 'timer') {
        key = 'exp:timer';
        w = 432;
        h = 258;
        botR = 38;
      } else if (tab === 'pomodoro') {
        key = 'exp:pomodoro';
        w = 432;
        h = 276;
        botR = 38;
      } else if (tab === 'shelf') {
        key = 'exp:shelf';
        w = 456;
        h = 262;
        botR = 38;
      } else {
        key = 'exp:music';
        w = 420;
        h = 208;
        botR = 38;
      }
    }
    // 4. Compact Live Activities (+ Automatic Split Satellite)
    else {
      const activities = getLiveActivities();
      if (activities.length > 0) {
        const primary = activities[0];
        if (primary === 'call') {
          key = 'cmp:call';
          w = isNotch ? 236 : 216;
        } else if (primary === 'record') {
          key = 'cmp:record';
          w = isNotch ? 214 : 194;
        } else if (primary === 'timer') {
          key = 'cmp:timer';
          w = isNotch ? 202 : 182;
        } else if (primary === 'stopwatch') {
          key = 'cmp:stopwatch';
          w = isNotch ? 212 : 194;
        } else if (primary === 'pomodoro') {
          key = 'cmp:pomodoro';
          w = isNotch ? 256 : 238;
        } else if (primary === 'music') {
          key = 'cmp:music';
          w = isNotch ? 206 : 186;
        }
        h = primary === 'pomodoro' ? 44 : 36;
        botR = h / 2;

        if (activities.length >= 2 && !hidden) {
          split = activities[1];
          preset = SPRING_PRESETS.split;
        }
      }
    }

    const topR = isNotch ? 0 : Math.min(botR, h * 0.5);
    const scale = state.pressed ? 0.97 : state.hovered && !state.expanded && !state.alert ? 1.03 : 1.0;

    // Nusa-style Slim Bar collapse: flush at very top edge (y=0), pops out only on direct touch
    const wantSlim = (state.slimBar || state.fullscreen)
      && !state.slimHover
      && !state.fsPeek
      && !state.expanded
      && !state.alert
      && !state.dragActive
      && !state.gameMode;
    if (wantSlim) {
      return {
        key: 'slim',
        w: 120,
        h: 4,
        botR: 4,
        topR: 0,
        topY: 0,
        earSize: 0,
        mainX: 0,
        splitOffset: -19,
        splitSize: 0,
        scale: 1.0,
        hideY: 0,
        split: null,
        scrim: false,
        rimMode: 'normal',
        preset: SPRING_PRESETS.collapse,
      };
    }

    // Optical horizontal centering when Split Satellite detaches
    const splitGap = 11;
    const splitDiameter = 38;
    const mainX = split ? -((splitGap + splitDiameter) / 2) : 0;
    const splitOffset = split ? splitGap + splitDiameter / 2 : -19;
    const splitSize = split ? splitDiameter : 0;

    return {
      key,
      w,
      h,
      botR,
      topR,
      topY: baseTopY,
      earSize: baseEar,
      mainX,
      splitOffset,
      splitSize,
      scale,
      hideY,
      split,
      scrim,
      rimMode,
      preset,
    };
  }

  /* =========================================================================
     Initial Load Reveal Rim Sweep (0:01–0:02 Apple Reveal Homage)
     ========================================================================= */
  const SWEEP_DURATION_MS = 920;
  let sweepStartTime = prefersReducedMotion() ? 0 : performance.now();
  let lastTarget = computeTarget();

  /* =========================================================================
     Layer 1 + Layer 2 Synchronized Spring Render Loop
     ========================================================================= */
  let lastLiveBounds = { main: null, sat: null };

  function renderFrame(v, anyActive) {
    const now = performance.now();

    // Determine if continuous loop is needed (sweep or pulsing rim)
    let sweepProgress = 1;
    let needsLoop = false;
    if (sweepStartTime > 0) {
      sweepProgress = Math.min(1, (now - sweepStartTime) / SWEEP_DURATION_MS);
      if (sweepProgress < 1) needsLoop = true;
      else sweepStartTime = 0;
    }

    const isRimPulsing = lastTarget.rimMode === 'amber' || lastTarget.rimMode === 'green';
    if (isRimPulsing && !prefersReducedMotion()) {
      needsLoop = true;
    }

    // Live silhouette coordinates
    const s = Math.max(0.5, v.scale);
    const liveW = Math.max(20, v.w);
    const liveH = Math.max(16, v.h);
    const sw = liveW * s;
    const sh = liveH * s;
    const sx = CENTER_X + v.mainX - sw * 0.5;
    // Keep Notch flush at top bezel (y=0) even when hover-scaled
    const isNotchLike = v.earSize > 0.35;
    const sy = isNotchLike ? v.hideY : v.topY + v.hideY - (sh - liveH) * 0.5;
    const br = Math.min(v.botR * s, sh * 0.5, sw * 0.5);
    const tr = isNotchLike ? 0 : Math.min(v.topR * s, sh * 0.5, sw * 0.5);
    const ear = v.earSize * s;

    // Satellite circle coordinates (relative to live main right edge)
    const satSize = Math.max(0, v.splitSize) * s;
    const satR = satSize * 0.5;
    const satCX = sx + sw + v.splitOffset * s;
    const satCY = isNotchLike && v.hideY >= -1 ? Math.max(satR + 1, sy + sh * 0.5) : sy + sh * 0.5;

    // Anchor circle on main pill right cap for metaball liquid bridge
    const capR = Math.min(sh * 0.5, Math.max(br, tr || br));
    const capCX = sx + sw - capR;
    const capCY = sy + sh * 0.5;

    // ---- LAYER 1: Clear & Paint Pure #000000 Liquid-Ink Canvas ----
    ctx.clearRect(0, 0, STAGE_W, STAGE_H);

    // Subtle soft ambient drop shadow strictly below the pill silhouette (zero neon mud!)
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.52)';
    ctx.shadowBlur = lastTarget.scrim ? 36 : 18;
    ctx.shadowOffsetY = lastTarget.scrim ? 14 : 6;
    ctx.fillStyle = '#000000';
    LiquidInk.traceIslandPath(ctx, sx, sy, sw, sh, tr, br, ear);
    ctx.fill();
    ctx.restore();

    // Draw liquid metaball bridge ONLY transiently during split/merge motion (gap < 7.5px; zero bridge at resting 11px gap)
    if (satR > 2.5) {
      ctx.fillStyle = '#000000';
      const drewBridge = LiquidInk.traceMetaballBridge(ctx, capCX, capCY, capR, satCX, satCY, satR, 7.5);
      if (drewBridge) ctx.fill();

      // Draw crisp pure-black satellite circle
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = 14;
      ctx.shadowOffsetY = 4;
      ctx.beginPath();
      ctx.arc(satCX, satCY, satR, 0, Math.PI * 2);
      ctx.fillStyle = '#000000';
      ctx.fill();
      ctx.restore();

      // Ultra-subtle OLED specular hairline on satellite
      if (satR > 8) {
        ctx.beginPath();
        ctx.arc(satCX, satCY, satR - 0.5, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    // Crisp interior tint for drag dropzone
    if (lastTarget.rimMode === 'drag') {
      ctx.save();
      LiquidInk.traceIslandPath(ctx, sx, sy, sw, sh, tr, br, ear);
      ctx.fillStyle = 'rgba(10, 132, 255, 0.10)';
      ctx.fill();
      ctx.restore();
    }

    // Subtle OLED 1px Specular Rim (below ears only in Notch mode)
    ctx.save();
    LiquidInk.traceRimPath(ctx, sx + 0.5, sy + 0.5, sw - 1, sh - 1, Math.max(0, tr - 0.5), Math.max(0, br - 0.5), ear);
    ctx.lineWidth = 1;
    if (lastTarget.rimMode === 'drag') {
      ctx.strokeStyle = 'rgba(10, 132, 255, 0.92)';
      ctx.lineWidth = 1.6;
    } else if (lastTarget.rimMode === 'amber') {
      const p = 0.45 + 0.45 * Math.sin(now * 0.008);
      ctx.strokeStyle = `rgba(255, 159, 10, ${p.toFixed(3)})`;
      ctx.lineWidth = 1.4;
    } else if (lastTarget.rimMode === 'green') {
      ctx.strokeStyle = 'rgba(48, 209, 88, 0.65)';
      ctx.lineWidth = 1.3;
    } else {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.095)';
    }
    ctx.stroke();
    ctx.restore();

    // Sleek 0.9s Purple-Silver Reveal Rim Sweep on Initial Load (0:01–0:02 homage)
    if (sweepStartTime > 0 && sweepProgress < 1) {
      const eased = 1 - Math.pow(1 - sweepProgress, 2.2);
      const sweepX = sx - 40 + (sw + 80) * eased;
      const alpha = Math.sin(sweepProgress * Math.PI);
      const grad = ctx.createLinearGradient(sweepX - 72, sy, sweepX + 72, sy + sh);
      grad.addColorStop(0, 'rgba(138, 107, 255, 0)');
      grad.addColorStop(0.32, `rgba(155, 118, 255, ${(0.88 * alpha).toFixed(3)})`);
      grad.addColorStop(0.52, `rgba(245, 240, 255, ${(1.0 * alpha).toFixed(3)})`);
      grad.addColorStop(0.74, `rgba(198, 146, 255, ${(0.72 * alpha).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(138, 107, 255, 0)');

      ctx.save();
      LiquidInk.traceRimPath(ctx, sx + 0.5, sy + 0.5, sw - 1, sh - 1, Math.max(0, tr - 0.5), Math.max(0, br - 0.5), ear);
      ctx.strokeStyle = grad;
      ctx.lineWidth = 1.7;
      ctx.stroke();
      ctx.restore();
    }

    // ---- LAYER 2: GPU-Only Clip-Path & Transform Sync (ZERO Layout Thrash) ----
    const topClip = Math.max(0, sy);
    const leftClip = Math.max(0, sx);
    const rightClip = Math.max(0, STAGE_W - (sx + sw));
    const bottomClip = Math.max(0, STAGE_H - (sy + sh));

    islandHit.style.clipPath =
      `inset(${topClip.toFixed(1)}px ${rightClip.toFixed(1)}px ${bottomClip.toFixed(1)}px ${leftClip.toFixed(1)}px ` +
      `round ${tr.toFixed(1)}px ${tr.toFixed(1)}px ${br.toFixed(1)}px ${br.toFixed(1)}px)`;

    islandHit.style.pointerEvents = v.hideY < -42 ? 'none' : 'auto';
    islandViewport.style.transform = `translate3d(${(sx + sw * 0.5).toFixed(2)}px, ${sy.toFixed(2)}px, 0)`;

    const splitBtnScale = Math.max(0.01, (v.splitSize / 38) * s);
    splitHit.style.pointerEvents = v.hideY < -42 || satR < 10 ? 'none' : 'auto';
    splitHit.style.transform =
      `translate3d(${(satCX - 20).toFixed(2)}px, ${(satCY - 20).toFixed(2)}px, 0) scale(${splitBtnScale.toFixed(3)})`;

    lastLiveBounds = {
      main: v.hideY < -42 ? null : { x: sx, y: sy, w: sw, h: sh },
      sat: v.hideY < -42 || satR < 10 ? null : { x: satCX - satR, y: satCY - satR, w: satR * 2, h: satR * 2 },
    };

    return needsLoop;
  }

  const springs = new SpringGroup(
    {
      w: lastTarget.w,
      h: lastTarget.h,
      botR: lastTarget.botR,
      topR: lastTarget.topR,
      topY: lastTarget.topY,
      earSize: lastTarget.earSize,
      mainX: { value: lastTarget.mainX, precision: 0.05 },
      splitOffset: { value: lastTarget.splitOffset, precision: 0.05 },
      splitSize: { value: lastTarget.splitSize, precision: 0.05 },
      scale: { value: lastTarget.scale, precision: 0.002 },
      hideY: { value: lastTarget.hideY, precision: 0.1 },
    },
    renderFrame
  );

  /* =========================================================================
     Panel Choreography Engine (Fixed Target Dimensions, Zero Squishing)
     ========================================================================= */
  let currentPanelKey = null;
  let currentPanelEl = null;
  let currentSplitKey = null;
  let wasExpandedOrAlert = false;

  function applyLayoutAndRender(overridePreset) {
    const target = computeTarget();
    const isNowExpandedOrAlert = state.expanded || Boolean(state.alert) || state.dragActive;
    lastTarget = target;

    // Backdrop scrim coupling
    document.body.classList.toggle('scrim-on', target.scrim);
    document.body.classList.toggle('drag-active', state.dragActive);
    document.body.classList.toggle('fullscreen-mode', state.fullscreen || state.gameMode);
    document.body.classList.toggle('game-mode', state.gameMode);
    document.body.classList.toggle('form-pill', state.formFactor === 'pill');
    document.body.classList.toggle('form-notch', state.formFactor === 'notch');

    // Spring silhouette
    const p = overridePreset || target.preset;
    springs.set(
      {
        w: target.w,
        h: target.h,
        botR: target.botR,
        topR: target.topR,
        topY: target.topY,
        earSize: target.earSize,
        mainX: target.mainX,
        splitOffset: target.splitOffset,
        splitSize: target.splitSize,
        scale: target.scale,
        hideY: target.hideY,
      },
      {
        w: p,
        h: p,
        botR: p,
        topR: p,
        topY: SPRING_PRESETS.morph,
        earSize: SPRING_PRESETS.morph,
        mainX:
          overridePreset === SPRING_PRESETS.splitSwap
            ? p
            : target.split
              ? SPRING_PRESETS.split
              : SPRING_PRESETS.morph,
        splitOffset: overridePreset === SPRING_PRESETS.splitSwap ? p : SPRING_PRESETS.split,
        splitSize: overridePreset === SPRING_PRESETS.splitSwap ? p : SPRING_PRESETS.split,
        scale: SPRING_PRESETS.peek,
        hideY: SPRING_PRESETS.hide,
      }
    );

    if (target.rimMode === 'amber' || target.rimMode === 'green') {
      springs.kick();
    }

    // Panel swap vs in-place surgical update
    if (target.key !== currentPanelKey) {
      swapPanel(target, wasExpandedOrAlert && !isNowExpandedOrAlert);
      currentPanelKey = target.key;
      syncStopwatchLoop();
    } else if (currentPanelEl) {
      // Keep target size updated for dynamic height (e.g. Message Reply open)
      currentPanelEl.style.width = `${target.w}px`;
      currentPanelEl.style.height = `${target.h}px`;
      updateCurrentPanelInPlace();
      syncStopwatchLoop();
    }

    // Split satellite bubble content & visibility
    syncSplitBubble(target.split);

    // Status chip & taskbar running dots
    updateStatusIndicators();

    wasExpandedOrAlert = isNowExpandedOrAlert;
  }

  function swapPanel(target, collapsingFromLarge) {
    const oldEl = currentPanelEl;
    if (oldEl) {
      oldEl.classList.remove('panel-active');
      oldEl.classList.add('panel-exit');
      setTimeout(() => {
        if (oldEl.parentNode) oldEl.parentNode.removeChild(oldEl);
      }, 110);
    }

    const newEl = buildPanel(target);
    newEl.style.width = `${target.w}px`;
    newEl.style.height = `${target.h}px`;
    newEl.classList.add('panel-enter');
    islandViewport.appendChild(newEl);

    // Trigger choreographed fade+scale-in on next frame (35ms lead-in delay in CSS)
    requestAnimationFrame(() => {
      if (newEl !== currentPanelEl) return;
      if (collapsingFromLarge) newEl.classList.add('panel-from-expand');
      newEl.classList.add('panel-active');
    });

    currentPanelEl = newEl;
  }

  function syncSplitBubble(splitType) {
    if (!splitType) {
      splitHit.classList.remove('visible');
      currentSplitKey = null;
      return;
    }

    splitHit.classList.add('visible');
    const splitName =
      splitType === 'music' ? 'Nhạc' :
      splitType === 'record' ? 'Ghi màn hình' :
      splitType === 'timer' ? 'Đếm giờ' :
      splitType === 'stopwatch' ? 'Bấm giờ' :
      splitType === 'pomodoro' ? 'Pomodoro' :
      'Cuộc gọi';
    splitHit.title = `Nhấn để chuyển ${splitName} lên viên lớn`;
    splitHit.setAttribute('aria-label', `Nhấn để chuyển ${splitName} lên viên lớn`);

    if (splitType !== currentSplitKey) {
      currentSplitKey = splitType;
      if (splitType === 'music') {
        const track = TRACKS[state.music.trackIndex];
        splitHit.innerHTML = `<img class="split-art" src="${track.art}" alt="" />`;
      } else if (splitType === 'timer') {
        const p = state.timer.total > 0 ? state.timer.remaining / state.timer.total : 0;
        splitHit.innerHTML = ringSvg(22, 2.4, 8.5, p, '#FF9F0A');
      } else if (splitType === 'stopwatch') {
        splitHit.innerHTML =
          `<svg class="split-icon" viewBox="0 0 24 24" fill="none" stroke="#30D158" stroke-width="2.2" stroke-linecap="round">` +
          `<circle cx="12" cy="13" r="7.5"/><path d="M12 13V9.2M9.5 3h5"/></svg>`;
      } else if (splitType === 'pomodoro') {
        const m = POMO_MODES[state.pomo.mode];
        const p = state.pomo.total > 0 ? state.pomo.remaining / state.pomo.total : 0;
        splitHit.innerHTML = ringSvg(22, 2.4, 8.5, p, m.accent);
      } else if (splitType === 'record') {
        splitHit.innerHTML =
          `<span class="rec-dot-wrap ${state.record.paused ? 'paused' : ''}" aria-hidden="true">` +
          `<span class="rec-dot-ring"></span><span class="rec-dot-core"></span>` +
          `</span>`;
      } else if (splitType === 'call') {
        splitHit.innerHTML =
          `<svg class="split-icon" viewBox="0 0 24 24" fill="#30D158">` +
          `<path d="M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2a1 1 0 0 1 1.01-.24c1.12.37 2.33.57 3.58.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.46.57 3.58a1 1 0 0 1-.25 1.01l-2.2 2.2Z"/></svg>`;
      }
    } else {
      // Surgical in-place ring update for split satellite
      if (splitType === 'timer') {
        const fill = splitHit.querySelector('.ring-fill');
        if (fill) {
          const c = 2 * Math.PI * 8.5;
          const p = state.timer.total > 0 ? state.timer.remaining / state.timer.total : 0;
          fill.setAttribute('stroke-dashoffset', (c * (1 - p)).toFixed(2));
        }
      } else if (splitType === 'pomodoro') {
        const m = POMO_MODES[state.pomo.mode];
        const fill = splitHit.querySelector('.ring-fill');
        if (fill) {
          const c = 2 * Math.PI * 8.5;
          const p = state.pomo.total > 0 ? state.pomo.remaining / state.pomo.total : 0;
          fill.setAttribute('stroke', m.accent);
          fill.setAttribute('stroke-dashoffset', (c * (1 - p)).toFixed(2));
        }
      } else if (splitType === 'record') {
        const wrap = splitHit.querySelector('.rec-dot-wrap');
        if (wrap) wrap.classList.toggle('paused', state.record.paused);
      } else if (splitType === 'music') {
        const img = splitHit.querySelector('.split-art');
        const track = TRACKS[state.music.trackIndex];
        if (img && img.getAttribute('src') !== track.art) img.setAttribute('src', track.art);
      }
    }
  }

  /* =========================================================================
     Panel Builders
     ========================================================================= */
  function buildTabsHtml(activeTab) {
    const callTab = state.call.active
      ? `<button type="button" class="tab-btn tab-call ${activeTab === 'call' ? 'active' : ''}" data-panel-action="tab" data-tab="call">Gọi</button>`
      : '';
    const recTab = state.record.active
      ? `<button type="button" class="tab-btn ${activeTab === 'record' ? 'active' : ''}" style="${activeTab === 'record' ? 'color:#ff6961' : ''}" data-panel-action="tab" data-tab="record">Ghi</button>`
      : '';
    return (
      `<div class="hub-tabs">` +
      `<div class="tab-list">` +
      callTab +
      recTab +
      `<button type="button" class="tab-btn ${activeTab === 'music' ? 'active' : ''}" data-panel-action="tab" data-tab="music">Nhạc</button>` +
      `<button type="button" class="tab-btn ${activeTab === 'shelf' ? 'active' : ''}" data-panel-action="tab" data-tab="shelf">Shelf</button>` +
      `<button type="button" class="tab-btn ${activeTab === 'pomodoro' ? 'active' : ''}" data-panel-action="tab" data-tab="pomodoro">Pomodoro</button>` +
      `<button type="button" class="tab-btn ${activeTab === 'timer' ? 'active' : ''}" data-panel-action="tab" data-tab="timer">Đồng hồ</button>` +
      `</div>` +
      `<button type="button" class="collapse-btn" data-panel-action="collapse" aria-label="Thu gọn" title="Thu gọn (Esc)">` +
      `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>` +
      `</button>` +
      `</div>`
    );
  }

  function buildPanel(target) {
    const el = document.createElement('div');
    el.className = 'panel';

    switch (target.key) {
      case 'slim':
        el.classList.add('slim-panel');
        el.innerHTML = `<span class="slim-bar-handle" aria-hidden="true"></span>`;
        break;

      case 'idle': {
        const wInfo = state.weather || { temp: 29, label: 'Quang đãng' };
        el.classList.add('idle-panel');
        el.innerHTML =
          `<span class="idle-weather" data-ref="idle-weather" title="${wInfo.temp}°C · ${wInfo.label}">` +
          `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">` +
          `<circle cx="12" cy="12" r="5"/>` +
          `<path d="M12 2v2.4M12 19.6V22M4.93 4.93l1.7 1.7M17.37 17.37l1.7 1.7M2 12h2.4M19.6 12H22M4.93 19.07l1.7-1.7M17.37 6.63l1.7-1.7" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/>` +
          `</svg>` +
          `<span data-ref="idle-temp">${wInfo.temp}°</span>` +
          `</span>` +
          `<span class="idle-sep" aria-hidden="true"></span>` +
          `<span class="idle-clock" data-ref="idle-clock">${getHHMM()}</span>`;
        break;
      }

      case 'dropzone':
        el.classList.add('dropzone-panel');
        el.innerHTML =
          `<div class="dropzone-icon">` +
          `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">` +
          `<path d="M12 16V4m0 0-4 4m4-4 4 4"/><path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg></div>` +
          `<div class="dropzone-title">Thả file vào Shelf</div>` +
          `<div class="dropzone-sub">Đang giữ ${state.shelf.files.length} tệp · Kéo thả để lưu tạm</div>`;
        break;

      case 'cmp:music': {
        const track = TRACKS[state.music.trackIndex];
        el.classList.add('compact-row');
        el.innerHTML =
          `<div class="compact-left"><img class="compact-art" data-ref="art" src="${track.art}" alt=""/></div>` +
          `<div class="compact-right" data-ref="wave">${waveHtml(track.accent, state.music.playing)}</div>`;
        break;
      }

      case 'cmp:call':
        el.classList.add('compact-row');
        el.innerHTML =
          `<div class="compact-left">` +
          `<span class="call-dot"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2a1 1 0 0 1 1.01-.24c1.12.37 2.33.57 3.58.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.46.57 3.58a1 1 0 0 1-.25 1.01l-2.2 2.2Z"/></svg></span>` +
          `<span class="compact-time green" data-ref="call-time">${fmtMMSS(state.call.seconds)}</span>` +
          `</div>` +
          `<div class="compact-right">${waveHtml('#30D158', true)}</div>`;
        break;

      case 'cmp:record':
        el.classList.add('compact-row');
        el.innerHTML =
          `<div class="compact-left">` +
          `<span class="rec-dot-wrap ${state.record.paused ? 'paused' : ''}" data-ref="rec-cmp-dot" aria-hidden="true">` +
          `<span class="rec-dot-ring"></span><span class="rec-dot-core"></span></span>` +
          `<span class="compact-label">REC</span>` +
          `</div>` +
          `<div class="compact-right"><span class="compact-time red" data-ref="rec-cmp-time">${fmtMMSS(state.record.seconds)}</span></div>`;
        break;

      case 'cmp:timer': {
        const p = state.timer.total > 0 ? state.timer.remaining / state.timer.total : 0;
        el.classList.add('compact-row');
        el.innerHTML =
          `<div class="compact-left" data-ref="timer-ring">${ringSvg(20, 2.5, 7.5, p, '#FF9F0A')}</div>` +
          `<div class="compact-right"><span class="compact-time amber" data-ref="timer-time">${fmtMMSS(state.timer.remaining)}</span></div>`;
        break;
      }

      case 'cmp:stopwatch':
        el.classList.add('compact-row');
        el.innerHTML =
          `<div class="compact-left">` +
          `<span class="call-dot"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="13" r="7.5"/><path d="M12 13V9.2M9.5 3h5"/></svg></span>` +
          `<span class="compact-label">Bấm giờ</span>` +
          `</div>` +
          `<div class="compact-right"><span class="compact-time green" data-ref="sw-cmp-time">${fmtStopwatch(getLiveStopwatchMs(), false)}</span></div>`;
        break;

      case 'cmp:pomodoro': {
        const m = POMO_MODES[state.pomo.mode];
        const p = state.pomo.total > 0 ? state.pomo.remaining / state.pomo.total : 0;
        const pDone = Math.max(0, Math.min(1, 1 - p));
        el.classList.add('pomo-cmp-panel');
        if (state.pomo.running) el.classList.add('is-running');
        el.style.setProperty('--pomo-accent', m.accent);
        el.innerHTML =
          `<div class="pomo-cmp-top">` +
          `<div class="pomo-cmp-left">` +
          `<span class="pomo-cmp-dot" aria-hidden="true"></span>` +
          `<span class="compact-label" data-ref="pomo-label">${m.short}</span>` +
          `</div>` +
          `<span class="compact-time ${m.colorClass}" data-ref="pomo-time">${fmtMMSS(state.pomo.remaining)}</span>` +
          `</div>` +
          `<div class="pomo-cmp-track" aria-hidden="true">` +
          `<div class="pomo-cmp-bar-bg"><div class="pomo-cmp-bar-fill" data-ref="pomo-cmp-fill" style="transform:scaleX(${pDone.toFixed(4)})"></div></div>` +
          `<div class="pomo-cmp-runner-pos"><div class="pomo-runner-anchor" data-ref="pomo-cmp-runner" style="transform:translate3d(${(pDone * 100).toFixed(2)}%,0,0)">${buildRunnerSpriteHtml(false)}</div></div>` +
          `</div>`;
        break;
      }

      case 'alert:call':
        el.classList.add('alert-panel');
        el.innerHTML =
          `<div class="alert-row">` +
          `<div class="alert-meta">` +
          `<div class="call-halo-wrap">` +
          `<span class="call-halo" aria-hidden="true"></span>` +
          `<span class="call-halo delay" aria-hidden="true"></span>` +
          `<div class="avatar avatar-call">MA</div>` +
          `</div>` +
          `<div class="alert-text">` +
          `<div class="alert-kicker msg-enter">iPhone · Windows Link</div>` +
          `<div class="alert-title msg-enter">Minh Anh</div>` +
          `</div>` +
          `</div>` +
          `<div class="call-actions">` +
          `<button type="button" class="circle-btn red" data-panel-action="call-decline" aria-label="Từ chối">` +
          `<svg viewBox="0 0 24 24" fill="currentColor" style="transform:rotate(135deg)"><path d="M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2a1 1 0 0 1 1.01-.24c1.12.37 2.33.57 3.58.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.46.57 3.58a1 1 0 0 1-.25 1.01l-2.2 2.2Z"/></svg>` +
          `</button>` +
          `<button type="button" class="circle-btn green" data-panel-action="call-accept" aria-label="Nghe máy">` +
          `<svg class="call-accept-ring" viewBox="0 0 24 24" fill="currentColor"><path d="M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2a1 1 0 0 1 1.01-.24c1.12.37 2.33.57 3.58.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.46.57 3.58a1 1 0 0 1-.25 1.01l-2.2 2.2Z"/></svg>` +
          `</button>` +
          `</div>` +
          `</div>`;
        break;

      case 'alert:msg':
        el.classList.add('alert-panel');
        el.innerHTML =
          `<div class="alert-row">` +
          `<div class="alert-meta">` +
          `<div class="avatar avatar-msg">HT</div>` +
          `<div class="alert-text">` +
          `<div class="alert-kicker msg-enter">Tin nhắn · vừa xong</div>` +
          `<div class="alert-title msg-enter">Hải Trang</div>` +
          `<div class="alert-preview msg-enter" data-ref="msg-preview">Chiều nay 5h cafe nhé, mình mang slide qua!</div>` +
          `</div>` +
          `</div>` +
          `<div class="msg-actions" data-ref="msg-btns">` +
          `<button type="button" class="pill-btn ghost" data-panel-action="alert-dismiss">Bỏ qua</button>` +
          `<button type="button" class="pill-btn primary" data-panel-action="msg-reply-open">Trả lời</button>` +
          `</div>` +
          `</div>` +
          `<form class="msg-reply-form" data-ref="reply-form" style="display:none">` +
          `<input type="text" class="msg-reply-input" placeholder="Nhập tin nhắn trả lời..." autocomplete="off" />` +
          `<button type="submit" class="pill-btn primary">Gửi</button>` +
          `</form>` +
          `<div class="alert-progress-track"><div class="alert-progress-bar" data-ref="alert-bar"></div></div>`;
        break;

      case 'alert:sys:airpods': {
        const devName = (state.alert && state.alert.deviceName) ? String(state.alert.deviceName) : 'AirPods Pro';
        const isConn = !(state.alert && state.alert.connected === false);
        const batVal = state.alert && typeof state.alert.battery === 'number' ? state.alert.battery : null;
        const rightHtml = !isConn
          ? `<span class="bat-pct red">Đã ngắt</span>`
          : batVal !== null
            ? `<span class="bat-pct ${batVal <= 20 ? 'red' : 'green'}">${batVal}%</span><span class="bat-ring-wrap">${animatedRingSvg(batVal / 100, batVal <= 20 ? '#FF453A' : '#30D158', 'airpods-ring-draw')}</span>`
            : `<span class="bat-pct green">Đã kết nối</span>`;
        el.classList.add('compact-row');
        el.style.padding = '0 14px';
        el.innerHTML =
          `<div class="compact-left">` +
          `<div class="airpods-wrap">` +
          `<span class="airpods-wave" aria-hidden="true"></span>` +
          `<svg class="airpods-icon airpods-bob" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">` +
          `<path d="M7 5a3.5 3.5 0 0 0-3.5 3.5v3a3 3 0 0 0 2.5 2.95V19a1.4 1.4 0 0 0 2.8 0v-6.2a1.4 1.4 0 0 0-2.8 0v.6a.9.9 0 0 1-.5-.8v-4a1.5 1.5 0 0 1 3 0h2A3.5 3.5 0 0 0 7 5Zm10 0a3.5 3.5 0 0 0-3.5 3.5h2a1.5 1.5 0 0 1 3 0v4a.9.9 0 0 1-.5.8v-.6a1.4 1.4 0 0 0-2.8 0V19a1.4 1.4 0 0 0 2.8 0v-4.55A3 3 0 0 0 20.5 11.5v-3A3.5 3.5 0 0 0 17 5Z"/>` +
          `</svg>` +
          `</div>` +
          `<span class="compact-label" style="max-width:128px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(devName)}</span>` +
          `</div>` +
          `<div class="compact-right">${rightHtml}</div>`;
        break;
      }

      case 'alert:sys:battery': {
        const bp = Number.isFinite(state.battery) ? Math.max(0, Math.min(100, Math.round(state.battery))) : 15;
        el.classList.add('compact-row');
        el.style.padding = '0 14px';
        el.innerHTML =
          `<div class="compact-left">` +
          `<svg class="airpods-icon" viewBox="0 0 24 24" fill="none" stroke="#FF453A" stroke-width="2" aria-hidden="true">` +
          `<rect x="2" y="7" width="18" height="10" rx="2.5"/><path d="M22 10.5v3" stroke-linecap="round"/>` +
          `<rect class="bat-low-pulse" x="4.5" y="9.5" width="3.5" height="5" rx="0.8" fill="#FF453A" stroke="none"/></svg>` +
          `<span class="compact-label">Pin yếu</span>` +
          `</div>` +
          `<div class="compact-right">` +
          `<span class="bat-pct red">${bp}%</span>` +
          `<span class="bat-ring-wrap">${animatedRingSvg(bp / 100, '#FF453A', 'bat-ring-draw')}</span>` +
          `</div>`;
        break;
      }

      case 'alert:faceid':
        el.classList.add('faceid-panel');
        if (state.faceIdVerified) el.classList.add('verified');
        el.innerHTML =
          `<svg class="faceid-svg" viewBox="0 0 64 64" aria-hidden="true">` +
          `<g class="fid-brackets">` +
          `<path d="M12 22V16a4 4 0 0 1 4-4h6M42 12h6a4 4 0 0 1 4 4v6M52 42v6a4 4 0 0 1-4 4h-6M22 52h-6a4 4 0 0 1-4-4v-6"/>` +
          `</g>` +
          `<line class="fid-scan-bar" x1="16" y1="32" x2="48" y2="32"/>` +
          `<g class="fid-face">` +
          `<path d="M23 25v4M41 25v4M32 25v9a2 2 0 0 1-2 2h-1M24 41c2.2 2.4 5 3.5 8 3.5s5.8-1.1 8-3.5"/>` +
          `</g>` +
          `<circle class="fid-ring" cx="32" cy="32" r="21"/>` +
          `<path class="fid-check" d="M23 32.5 29.2 38.7 41.5 25.5"/>` +
          `</svg>` +
          `<span class="faceid-label" data-ref="fid-label">${state.faceIdVerified ? 'Đã xác thực' : 'Face ID'}</span>`;
        break;

      case 'alert:timer-done':
        el.classList.add('alert-panel');
        el.innerHTML =
          `<div class="alert-row">` +
          `<div class="alert-meta">` +
          `<div class="alarm-ring-wrap">` +
          `<span class="alarm-halo" aria-hidden="true"></span>` +
          `<span class="alarm-halo delay" aria-hidden="true"></span>` +
          `<div class="alarm-icon-wrap">` +
          `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">` +
          `<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M5 3 2 6M19 3l3 3"/></svg>` +
          `</div>` +
          `</div>` +
          `<div class="alert-text">` +
          `<div class="alert-kicker">Đếm giờ</div>` +
          `<div class="alert-title" style="color:var(--apple-amber)">Hết giờ!</div>` +
          `</div>` +
          `</div>` +
          `<div class="msg-actions">` +
          `<button type="button" class="pill-btn ghost" data-panel-action="timer-repeat">Lặp lại</button>` +
          `<button type="button" class="pill-btn amber" data-panel-action="timer-stop-alarm">Dừng</button>` +
          `</div>` +
          `</div>`;
        break;

      case 'alert:volume': {
        const isMuted = Boolean(state.music.muted) || Math.round(state.music.volume * 100) === 0;
        const pct = isMuted ? 0 : Math.round(state.music.volume * 100);
        const effVol = isMuted ? 0 : state.music.volume;
        el.classList.add('hud-panel');
        el.innerHTML =
          `<span class="hud-icon hud-icon-pop ${isMuted ? 'muted' : ''}" data-ref="vol-hud-icon">${volumeHudSvg(effVol)}</span>` +
          `<div class="hud-bar-track"><div class="hud-bar-fill ${isMuted ? 'muted' : ''}" data-ref="vol-hud-fill" style="transform:scaleX(${effVol.toFixed(3)})"></div></div>` +
          `<span class="hud-pct ${isMuted ? 'muted' : ''}" data-ref="vol-hud-pct">${isMuted ? 'Tắt' : `${pct}%`}</span>`;
        break;
      }

      case 'alert:brightness': {
        const pct = Math.round(state.brightness * 100);
        const deg = Math.round(state.brightness * 180);
        el.classList.add('hud-panel');
        el.innerHTML =
          `<span class="hud-icon hud-icon-pop amber" data-ref="bright-hud-icon">` +
          `<svg class="hud-sun-svg" data-ref="bright-hud-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" style="transform:rotate(${deg}deg)">` +
          `<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg></span>` +
          `<div class="hud-bar-track"><div class="hud-bar-fill sun" data-ref="bright-hud-fill" style="transform:scaleX(${state.brightness.toFixed(3)})"></div></div>` +
          `<span class="hud-pct amber" data-ref="bright-hud-pct">${pct}%</span>`;
        break;
      }

      case 'alert:charge': {
        const on = state.charging;
        const pct = Number.isFinite(state.battery) ? Math.max(0, Math.min(100, Math.round(state.battery))) : (on ? 86 : 85);
        el.classList.add('hud-panel');
        el.innerHTML =
          `<div class="charge-pulse-wrap" data-ref="charge-wrap">` +
          (on ? `<span class="charge-pulse-ring" aria-hidden="true"></span>` : '') +
          `<span class="hud-icon ${on ? 'green' : ''}">` +
          `<svg class="${on ? 'charge-bolt-pop' : ''}" data-ref="charge-bolt" viewBox="0 0 24 24" fill="currentColor"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/></svg></span>` +
          `</div>` +
          `<div class="hud-charge-meta">` +
          `<div class="hud-charge-top">` +
          `<span class="hud-label ${on ? 'green' : ''}" data-ref="charge-label">${on ? 'Đang sạc' : 'Đã rút sạc'}</span>` +
          `<span class="hud-pct ${on ? 'green' : ''}" data-ref="charge-pct">${pct}%</span>` +
          `</div>` +
          `<div class="hud-bar-track"><div class="hud-bar-fill ${on ? 'green charge-shimmer' : ''}" data-ref="charge-fill" style="transform:scaleX(${(pct / 100).toFixed(2)})"></div></div>` +
          `</div>`;
        break;
      }

      case 'alert:alarm-ring':
        el.classList.add('alert-panel');
        el.innerHTML =
          `<div class="alert-row">` +
          `<div class="alert-meta">` +
          `<div class="alarm-ring-wrap alarm-dial-wrap ringing">` +
          `<span class="alarm-halo" aria-hidden="true"></span>` +
          `<span class="alarm-halo delay" aria-hidden="true"></span>` +
          `<div class="alarm-icon-wrap" style="background:rgba(50,173,230,0.22);color:var(--apple-sky)">` +
          `<svg class="alarm-bell-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">` +
          `<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M5 3 2 6M19 3l3 3"/></svg>` +
          `</div>` +
          `</div>` +
          `<div class="alert-text">` +
          `<div class="alert-kicker">Báo thức · ${fmtAlarmHHMM(state.alarm.hour, state.alarm.minute)}</div>` +
          `<div class="alert-title" style="color:var(--apple-sky)">${esc(state.alarm.label)}</div>` +
          `</div>` +
          `</div>` +
          `<div class="msg-actions">` +
          `<button type="button" class="pill-btn ghost" data-panel-action="alarm-snooze">Báo lại 5p</button>` +
          `<button type="button" class="pill-btn primary" data-panel-action="alarm-stop">Tắt</button>` +
          `</div>` +
          `</div>`;
        break;

      case 'alert:screenshot': {
        const isRec = state.lastCaptureType === 'record';
        const iconSvg = isRec
          ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="14" height="12" rx="2.5"/><path d="m16 10 6-3v10l-6-3"/></svg>`
          : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>`;
        el.classList.add('shot-banner-panel');
        el.innerHTML =
          `<div class="shot-banner-left">` +
          `<span class="shot-cam-badge" data-ref="shot-cam-badge" aria-hidden="true">` +
          iconSvg +
          `<span class="shot-cam-shutter"></span>` +
          `<span class="shot-check-badge">` +
          `<svg viewBox="0 0 16 16" width="9" height="9" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">` +
          `<path class="shot-check-path" d="M3.2 8.2 6.6 11.6 12.8 4.8"/></svg>` +
          `</span></span>` +
          `<div class="shot-banner-text">` +
          `<span class="shot-banner-title">${isRec ? 'Đã lưu bản ghi màn hình' : 'Đã chụp màn hình'}</span>` +
          `<span class="shot-banner-sub">${esc(state.lastScreenshotName || 'Screenshot.png')} · Đã lưu vào Shelf</span>` +
          `</div>` +
          `</div>` +
          `<button type="button" class="pill-btn primary shot-banner-cta" data-panel-action="open-shelf-from-hud">Mở Shelf</button>` +
          `<div class="alert-progress-track"><div class="alert-progress-bar" data-ref="alert-bar"></div></div>`;
        break;
      }

      case 'alert:clipboard':
        el.classList.add('hud-panel');
        el.innerHTML =
          `<span class="hud-clip-badge" aria-hidden="true">` +
          `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">` +
          `<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>` +
          `<path class="clip-check-draw" d="m9 13.5 2 2 4.2-4.4"/></svg></span>` +
          `<div class="hud-two-line">` +
          `<span class="hud-title msg-enter">Đã sao chép vào Clipboard</span>` +
          `<span class="hud-sub msg-enter" data-ref="clip-preview">${esc(state.clipPreview)}</span>` +
          `</div>`;
        break;

      case 'alert:silent': {
        const muted = state.silentMode;
        el.classList.add('hud-panel');
        el.innerHTML =
          `<span class="hud-icon ${muted ? 'muted' : 'green'}">` +
          `<svg class="hud-bell ${muted ? 'shaking' : ''}" data-ref="silent-bell" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">` +
          (muted
            ? `<path d="M13.73 21a2 2 0 0 1-3.46 0M18.63 13A17.89 17.89 0 0 1 18 8M6.26 6.26A5.86 5.86 0 0 0 6 8c0 7-3 9-3 9h14M18 8a6 6 0 0 0-9.33-5"/><path class="bell-slash-draw" d="M2 2l20 20"/>`
            : `<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/><path class="bell-wave" d="M4.5 6.8a8.5 8.5 0 0 0 0 10.4M19.5 6.8a8.5 8.5 0 0 1 0 10.4"/>`) +
          `</svg></span>` +
          `<span class="hud-label ${muted ? 'muted' : ''}" data-ref="silent-label">${muted ? 'Im lặng' : 'Chuông bật'}</span>` +
          `<span class="hud-silent-pill ${muted ? '' : 'on'}" data-ref="silent-pill">${muted ? 'TẮT' : 'BẬT'}</span>`;
        break;
      }

      case 'alert:capslock': {
        const on = state.capsLockOn;
        el.classList.add('hud-panel');
        el.innerHTML =
          `<span class="hud-keycap ${on ? 'on' : ''}" data-ref="caps-keycap">⇪A</span>` +
          `<span class="hud-label">Caps Lock</span>` +
          `<span class="hud-caps-badge ${on ? 'on' : ''}" data-ref="caps-badge">${on ? 'BẬT' : 'TẮT'}</span>`;
        break;
      }

      case 'alert:numlock': {
        const on = state.numLockOn;
        el.classList.add('hud-panel');
        el.innerHTML =
          `<span class="hud-keycap num ${on ? 'on' : ''}" data-ref="num-keycap">123</span>` +
          `<span class="hud-label">Num Lock</span>` +
          `<span class="hud-caps-badge ${on ? 'on' : ''}" data-ref="num-badge">${on ? 'BẬT' : 'TẮT'}</span>`;
        break;
      }

      case 'alert:kbdlight': {
        const lvl = state.kbdLevel;
        const labels = ['Tắt', 'Thấp', 'Vừa', 'Cao'];
        el.classList.add('hud-panel');
        el.innerHTML =
          `<span class="kbl-icon-wrap lvl-${lvl}" data-ref="kbl-icon">` +
          `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">` +
          `<rect x="2" y="10" width="20" height="10" rx="2"/><path d="M6 14h.01M10 14h.01M14 14h.01M18 14h.01M8 17h8"/>` +
          `<g class="kbl-rays" style="opacity:${lvl === 0 ? 0.12 : 0.35 + lvl * 0.22}">` +
          `<path d="M12 3v3M6.5 4.8l1.6 1.8M17.5 4.8l-1.6 1.8"/></g></svg></span>` +
          `<div class="kbl-steps" data-ref="kbl-steps">` +
          `<span class="kbl-seg ${lvl >= 1 ? 'lit' : ''} ${lvl === 3 ? 'max' : ''}"></span>` +
          `<span class="kbl-seg ${lvl >= 2 ? 'lit' : ''} ${lvl === 3 ? 'max' : ''}"></span>` +
          `<span class="kbl-seg ${lvl >= 3 ? 'lit max' : ''}"></span>` +
          `</div>` +
          `<span class="hud-pct ${lvl > 0 ? 'amber' : ''}" data-ref="kbl-label">${labels[lvl]}</span>`;
        break;
      }

      case 'alert:airplane': {
        const on = state.airplaneOn;
        el.classList.add('hud-panel');
        el.innerHTML =
          `<span class="plane-icon-wrap ${on ? 'on' : 'off'}" data-ref="plane-icon">` +
          `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5Z"/></svg></span>` +
          `<span class="hud-label ${on ? 'amber' : ''}" data-ref="plane-label">Chế độ máy bay</span>` +
          `<span class="hud-caps-badge ${on ? 'on' : ''}" style="${on ? 'background:rgba(255,159,10,0.22);color:#ffd06b' : ''}" data-ref="plane-badge">${on ? 'BẬT' : 'TẮT'}</span>`;
        break;
      }

      case 'alert:network': {
        el.classList.add('hud-panel');
        el.innerHTML = buildNetworkHudInner(state.netMode);
        break;
      }

      case 'alert:lang': {
        const isVie = state.inputLang === 'VIE';
        el.classList.add('hud-panel');
        el.innerHTML =
          `<span class="lang-globe-wrap ${isVie ? 'vie' : 'eng'}" data-ref="lang-globe" aria-hidden="true">` +
          `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">` +
          `<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>` +
          `</span>` +
          `<span class="lang-label" data-ref="lang-title">${isVie ? 'Tiếng Việt' : 'English'}</span>` +
          `<span class="lang-code-pill ${isVie ? 'vie' : 'eng'}" data-ref="lang-code">${state.inputLang}</span>`;
        break;
      }

      case 'exp:music': {
        const track = TRACKS[state.music.trackIndex];
        const ratio = track.duration > 0 ? state.music.elapsed / track.duration : 0;
        el.classList.add('hub-panel', 'music-panel');
        el.innerHTML =
          buildTabsHtml('music') +
          `<div class="music-media-row">` +
          `<img class="music-cover ${state.music.playing ? '' : 'is-paused'}" data-ref="cover" src="${track.art}" alt=""/>` +
          `<div class="music-info">` +
          `<div class="music-title" data-ref="title">${esc(track.title)}</div>` +
          `<div class="music-artist" data-ref="artist">${esc(track.artist)}</div>` +
          `</div>` +
          `<div data-ref="exp-wave">${waveHtml(track.accent, state.music.playing, true)}</div>` +
          `</div>` +
          `<div class="music-progress-wrap">` +
          `<div class="scrub-bar" data-ref="scrub-bar" role="slider" aria-label="Tiến độ bài hát" aria-valuemin="0" aria-valuemax="${track.duration}" aria-valuenow="${Math.floor(state.music.elapsed)}">` +
          `<div class="scrub-track"><div class="scrub-fill" data-ref="scrub-fill" style="transform:scaleX(${ratio.toFixed(4)})"></div></div>` +
          `<div class="scrub-thumb" data-ref="scrub-thumb" style="left:${(ratio * 100).toFixed(2)}%"></div>` +
          `</div>` +
          `<div class="music-times">` +
          `<span data-ref="time-elapsed">${fmtM_SS(state.music.elapsed)}</span>` +
          `<span data-ref="time-remain">-${fmtM_SS(track.duration - state.music.elapsed)}</span>` +
          `</div>` +
          `</div>` +
          `<div class="music-controls-row">` +
          `<button type="button" class="music-airplay-btn" data-panel-action="music-airplay" title="Thiết bị phát (AirPods)" aria-label="Thiết bị phát AirPods">` +
          `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 17H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-1"/><path d="m12 15 5 6H7Z"/></svg>` +
          `</button>` +
          `<div class="transport">` +
          `<button type="button" class="t-btn" data-panel-action="music-prev" aria-label="Bài trước">` +
          `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h2v12H6zm3.5 6 8.5 6V6z"/></svg>` +
          `</button>` +
          `<button type="button" class="t-btn play-btn" data-panel-action="music-play" data-ref="play-btn" aria-label="Phát / Tạm dừng">` +
          playPauseSvg(state.music.playing) +
          `</button>` +
          `<button type="button" class="t-btn" data-panel-action="music-next" aria-label="Bài tiếp">` +
          `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M16 6h2v12h-2zM6 18l8.5-6L6 6z"/></svg>` +
          `</button>` +
          `</div>` +
          `<div class="vol-wrap">` +
          `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3Zm12.5 3a3.5 3.5 0 0 0-2-3.15v6.3a3.5 3.5 0 0 0 2-3.15Z"/></svg>` +
          `<input type="range" class="vol-slider" data-ref="vol-slider" min="0" max="1" step="0.02" value="${state.music.volume}" aria-label="Âm lượng" />` +
          `</div>` +
          `</div>`;
        bindScrubBar(el.querySelector('[data-ref="scrub-bar"]'));
        break;
      }

      case 'exp:call':
        el.classList.add('hub-panel');
        el.innerHTML =
          buildTabsHtml('call') +
          `<div class="call-exp-body">` +
          `<div class="alert-meta">` +
          `<div class="avatar avatar-call">MA</div>` +
          `<div class="alert-text">` +
          `<div class="alert-kicker">${esc(state.call.sub)} · <span class="tabular" data-ref="exp-call-time" style="color:var(--apple-green)">${fmtMMSS(state.call.seconds)}</span></div>` +
          `<div class="alert-title">${esc(state.call.name)}</div>` +
          `</div>` +
          `</div>` +
          `${waveHtml('#30D158', true, true)}` +
          `</div>` +
          `<div class="call-exp-actions">` +
          `<button type="button" class="call-exp-btn ${state.call.muted ? 'active' : ''}" data-panel-action="call-mute" data-ref="mute-btn">` +
          `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>` +
          `<span data-ref="mute-lbl">${state.call.muted ? 'Đã tắt mic' : 'Tắt mic'}</span>` +
          `</button>` +
          `<button type="button" class="call-exp-btn ${state.call.speaker ? 'active' : ''}" data-panel-action="call-speaker" data-ref="spk-btn">` +
          `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3Zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02Z"/></svg>` +
          `<span>Loa ngoài</span>` +
          `</button>` +
          `<button type="button" class="call-exp-btn end" data-panel-action="call-end">` +
          `<svg viewBox="0 0 24 24" fill="currentColor" style="transform:rotate(135deg)"><path d="M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2a1 1 0 0 1 1.01-.24c1.12.37 2.33.57 3.58.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.46.57 3.58a1 1 0 0 1-.25 1.01l-2.2 2.2Z"/></svg>` +
          `<span>Kết thúc</span>` +
          `</button>` +
          `</div>`;
        break;

      case 'exp:record':
        el.classList.add('hub-panel');
        el.innerHTML =
          buildTabsHtml('record') +
          `<div class="rec-exp-body">` +
          `<div class="rec-exp-left">` +
          `<div class="rec-dot-wrap lg ${state.record.paused ? 'paused' : ''}" data-ref="rec-exp-dot" aria-hidden="true">` +
          `<span class="rec-dot-ring"></span><span class="rec-dot-ring delay"></span><span class="rec-dot-core"></span>` +
          `</div>` +
          `<div>` +
          `<div style="display:flex;align-items:center;gap:7px;margin-bottom:3px">` +
          `<span class="rec-live-badge ${state.record.paused ? 'paused' : ''}" data-ref="rec-badge">${state.record.paused ? 'TẠM DỪNG' : 'ĐANG GHI'}</span>` +
          `<span class="clock-sub" style="margin:0">Màn hình chính · 60fps</span>` +
          `</div>` +
          `<div class="rec-exp-time" data-ref="rec-exp-time">${fmtMMSS(state.record.seconds)}</div>` +
          `</div>` +
          `</div>` +
          `<div class="rec-wave-strip ${state.record.paused ? 'paused' : ''}" data-ref="rec-wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>` +
          `</div>` +
          `<div class="rec-exp-actions">` +
          `<button type="button" class="pill-btn ghost" data-panel-action="record-pause" data-ref="rec-pause-btn">${state.record.paused ? 'Tiếp tục' : 'Tạm dừng'}</button>` +
          `<button type="button" class="pill-btn" style="background:var(--apple-red);color:#fff" data-panel-action="record-stop">Dừng & Lưu</button>` +
          `</div>`;
        break;

      case 'exp:timer': {
        el.classList.add('hub-panel');
        el.innerHTML =
          buildTabsHtml('timer') +
          `<div class="clock-modes" role="tablist" aria-label="Chế độ đồng hồ">` +
          `<button type="button" class="clock-mode-btn ${state.clockMode === 'countdown' ? 'active' : ''}" data-panel-action="clock-mode" data-clock-mode="countdown">` +
          `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 22h14M5 2h14M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2"/></svg>` +
          `<span>Đếm ngược</span></button>` +
          `<button type="button" class="clock-mode-btn ${state.clockMode === 'stopwatch' ? 'active' : ''}" data-panel-action="clock-mode" data-clock-mode="stopwatch">` +
          `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M10 2h4"/></svg>` +
          `<span>Bấm giờ</span></button>` +
          `<button type="button" class="clock-mode-btn ${state.clockMode === 'alarm' ? 'active' : ''}" data-panel-action="clock-mode" data-clock-mode="alarm">` +
          `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M5 3 2 6M19 3l3 3"/></svg>` +
          `<span>Hẹn giờ</span></button>` +
          `</div>` +
          `<div data-ref="clock-body" style="display:flex;flex-direction:column;gap:8px;flex:1">${buildClockModeBodyHtml()}</div>`;
        break;
      }

      case 'exp:pomodoro': {
        const m = POMO_MODES[state.pomo.mode];
        const p = state.pomo.total > 0 ? state.pomo.remaining / state.pomo.total : 0;
        const donePct = Math.round((1 - p) * 100);
        el.classList.add('hub-panel');
        el.style.setProperty('--pomo-accent', m.accent);
        el.innerHTML =
          buildTabsHtml('pomodoro') +
          `<div class="pomo-modes">` +
          `<button type="button" class="pomo-mode-btn ${state.pomo.mode === 'focus' ? 'active' : ''}" data-panel-action="pomo-mode" data-mode="focus">Tập trung 25p</button>` +
          `<button type="button" class="pomo-mode-btn ${state.pomo.mode === 'short' ? 'active' : ''}" data-panel-action="pomo-mode" data-mode="short">Nghỉ ngắn 5p</button>` +
          `<button type="button" class="pomo-mode-btn ${state.pomo.mode === 'long' ? 'active' : ''}" data-panel-action="pomo-mode" data-mode="long">Nghỉ dài 15p</button>` +
          `</div>` +
          `<div class="clock-main-row">` +
          `<div class="clock-left">` +
          `<div class="clock-ring-box">` +
          `<span data-ref="exp-pomo-ring">${ringSvg(54, 4.2, 23, p, m.accent)}</span>` +
          `<span class="clock-ring-center" data-ref="exp-pomo-cycle">${state.pomo.cycle}/4</span>` +
          `</div>` +
          `<div>` +
          `<div class="clock-digits sm" data-ref="exp-pomo-digits" style="color:${m.accent}">${fmtMMSS(state.pomo.remaining)}</div>` +
          `<div class="pomo-dots" data-ref="exp-pomo-dots">${buildPomoDots()}</div>` +
          `</div>` +
          `</div>` +
          `<div class="clock-btns">` +
          `<button type="button" class="circle-btn gray" data-panel-action="pomo-reset" aria-label="Đặt lại" title="Đặt lại">` +
          `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>` +
          `</button>` +
          `<button type="button" class="circle-btn" data-panel-action="pomo-toggle" data-ref="pomo-play-btn" style="background:${m.accent};color:${state.pomo.mode === 'short' ? '#000' : '#fff'}" aria-label="Bắt đầu / Tạm dừng">` +
          playPauseSvg(state.pomo.running) +
          `</button>` +
          `</div>` +
          `</div>` +
          `<div class="pomo-track-wrap ${state.pomo.running ? 'is-running' : ''}" data-ref="pomo-track">` +
          `<div class="pomo-track-meta">` +
          `<span data-ref="pomo-runner-status">${state.pomo.running ? (state.pomo.mode === 'focus' ? 'Đang chạy tập trung…' : 'Đang thư giãn…') : 'Đã tạm dừng'}</span>` +
          `<span class="pomo-track-pct" data-ref="pomo-done-pct">${donePct}%</span>` +
          `</div>` +
          `<div class="pomo-lane">` +
          `<span class="pomo-flag-start" aria-hidden="true"></span>` +
          `<div class="pomo-exp-runner-rail" aria-hidden="true">` +
          `<div class="pomo-exp-runner-tip" data-ref="pomo-exp-runner" style="transform:translate3d(${((1 - p) * 100).toFixed(2)}%,0,0)">${buildRunnerSpriteHtml(true)}</div>` +
          `</div>` +
          `<svg class="pomo-flag-end" viewBox="0 0 14 18" fill="none" aria-hidden="true">` +
          `<line x1="2.5" y1="2" x2="2.5" y2="17" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>` +
          `<path d="M3 2.5h9l-2 3.2 2 3.2H3Z" fill="currentColor" opacity="0.78"/></svg>` +
          `<div class="pomo-lane-ground"><div class="pomo-lane-fill" data-ref="pomo-lane-fill" style="transform:scaleX(${(1 - p).toFixed(4)})"></div></div>` +
          `</div>` +
          `</div>` +
          `<div class="pomo-footer">` +
          `<button type="button" class="speed-toggle ${state.pomo.speed30x ? 'active' : ''}" data-panel-action="pomo-speed" data-ref="pomo-speed-btn">` +
          `<span>Demo 30×</span>` +
          `</button>` +
          `<button type="button" class="pill-btn ghost" data-panel-action="pomo-skip">Chuyển phiên →</button>` +
          `</div>`;
        break;
      }

      case 'exp:shelf':
        el.classList.add('hub-panel');
        el.innerHTML =
          buildTabsHtml('shelf') +
          `<div class="shelf-header">` +
          `<div class="shelf-seg" role="tablist" aria-label="Shelf và Clipboard">` +
          `<button type="button" class="shelf-seg-btn ${state.shelf.subTab === 'files' ? 'active' : ''}" data-panel-action="shelf-sub" data-sub="files">` +
          `<span>Tệp</span><span class="shelf-badge-cnt" data-ref="shelf-file-cnt">${state.shelf.files.length}</span></button>` +
          `<button type="button" class="shelf-seg-btn ${state.shelf.subTab === 'clipboard' ? 'active' : ''}" data-panel-action="shelf-sub" data-sub="clipboard">` +
          `<span>Clipboard</span><span class="shelf-badge-cnt" data-ref="shelf-clip-cnt">${state.clipboardHistory.length}</span></button>` +
          `</div>` +
          `<div class="shelf-tools" data-ref="shelf-tools">${buildShelfToolsHtml()}</div>` +
          `</div>` +
          `<div class="shelf-body-wrap" data-ref="shelf-body">${buildShelfBodyHtml()}</div>` +
          `<div class="shelf-toast" data-ref="shelf-toast"></div>`;
        break;
    }

    return el;
  }

  function playPauseSvg(playing) {
    return playing
      ? `<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4.2" height="14" rx="1.2"/><rect x="13.8" y="5" width="4.2" height="14" rx="1.2"/></svg>`
      : `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.2v13.6a.8.8 0 0 0 1.2.69l11.2-6.8a.8.8 0 0 0 0-1.38L9.2 4.51A.8.8 0 0 0 8 5.2Z"/></svg>`;
  }

  function buildRunnerSpriteHtml(isLarge) {
    // Crisp 4-pose athletic side-view running cycle (Contact → Passing → Push-off → Flight)
    // Solid rounded strokes, consistent hip/shoulder anatomy, swapped via steps(1,end)
    const cls = `runner-sprite${isLarge ? ' lg' : ''}`;
    return (
      `<span class="${cls}" aria-hidden="true">` +
      `<svg class="r-pose-1" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">` +
      `<circle cx="15.2" cy="4.8" r="2.2" fill="currentColor" stroke="none"/>` +
      `<path d="M13.6 7.8 11.2 13.6"/>` +
      `<path d="M13 8.8 16.5 10.6 18 9"/>` +
      `<path d="M12.5 9.2 9.2 10.4 7.8 12.2"/>` +
      `<path d="M11.2 13.6 14.8 16.8 16.2 21.4"/>` +
      `<path d="M11.2 13.6 8.2 17.2 5.4 20"/>` +
      `</svg>` +
      `<svg class="r-pose-2" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">` +
      `<circle cx="15" cy="5.6" r="2.2" fill="currentColor" stroke="none"/>` +
      `<path d="M13.5 8.6 11.5 14.4"/>` +
      `<path d="M12.8 9.8 15.2 12.4 13.6 13.8"/>` +
      `<path d="M12.4 9.8 10 12.2 11.6 13.8"/>` +
      `<path d="M11.5 14.4 12.4 18.2 11.2 22"/>` +
      `<path d="M11.5 14.4 14.2 17.4 10.8 19.8"/>` +
      `</svg>` +
      `<svg class="r-pose-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">` +
      `<circle cx="15.6" cy="4.4" r="2.2" fill="currentColor" stroke="none"/>` +
      `<path d="M13.8 7.5 11.2 13.2"/>` +
      `<path d="M13.2 8.4 16.8 9.2 18.4 7.2"/>` +
      `<path d="M12.6 8.8 8.8 10.8 6.8 9.6"/>` +
      `<path d="M11.2 13.2 15.6 14.6 17.6 18.6"/>` +
      `<path d="M11.2 13.2 7.4 16.8 4.4 19.2"/>` +
      `</svg>` +
      `<svg class="r-pose-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">` +
      `<circle cx="15.3" cy="3.8" r="2.2" fill="currentColor" stroke="none"/>` +
      `<path d="M13.6 7 11 12.6"/>` +
      `<path d="M13 8 16.6 9.8 18.2 8.2"/>` +
      `<path d="M12.4 8.2 8.6 9.8 7.2 11.8"/>` +
      `<path d="M11 12.6 14.8 15.4 12.6 19.2"/>` +
      `<path d="M11 12.6 7.8 15.4 5.2 13.8"/>` +
      `</svg>` +
      `</span>`
    );
  }

  function buildPomoDots() {
    let html = '';
    for (let i = 1; i <= 4; i++) {
      const cls = i < state.pomo.cycle ? 'done' : i === state.pomo.cycle ? 'current' : '';
      html += `<span class="pomo-dot ${cls}"></span>`;
    }
    return html;
  }

  /* =========================================================================
     3 Distinct Clock Illustrations: Countdown · Stopwatch · Alarm
     ========================================================================= */
  function buildClockTicksSvg(cx, cy, rOuter, count, majorEvery, color = 'rgba(255,255,255,0.28)') {
    let out = '';
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 - Math.PI / 2;
      const isMajor = i % majorEvery === 0;
      const rInner = rOuter - (isMajor ? 5 : 2.6);
      const x1 = cx + Math.cos(ang) * rInner;
      const y1 = cy + Math.sin(ang) * rInner;
      const x2 = cx + Math.cos(ang) * rOuter;
      const y2 = cy + Math.sin(ang) * rOuter;
      out += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${isMajor ? 'rgba(255,255,255,0.62)' : color}" stroke-width="${isMajor ? 1.5 : 1}" stroke-linecap="round"/>`;
    }
    return out;
  }

  function buildCountdownDialSvg(p) {
    const r = 34;
    const c = 2 * Math.PI * r;
    const clamped = Math.max(0, Math.min(1, p));
    const offset = c * (1 - clamped);
    const tipAng = -Math.PI / 2 + clamped * Math.PI * 2;
    const tx = 43 + Math.cos(tipAng) * r;
    const ty = 43 + Math.sin(tipAng) * r;
    return (
      `<svg class="clock-dial-svg" viewBox="0 0 86 86" aria-hidden="true">` +
      `<circle cx="43" cy="43" r="40" fill="rgba(255,159,10,0.06)" stroke="rgba(255,255,255,0.10)" stroke-width="1"/>` +
      buildClockTicksSvg(43, 43, 39, 12, 3) +
      `<circle cx="43" cy="43" r="${r}" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="4.5"/>` +
      `<circle data-ref="cd-arc" cx="43" cy="43" r="${r}" fill="none" stroke="#FF9F0A" stroke-width="4.5" stroke-linecap="round" ` +
      `stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}" transform="rotate(-90 43 43)"/>` +
      `<circle data-ref="cd-dot" cx="${tx.toFixed(1)}" cy="${ty.toFixed(1)}" r="4" fill="#fff" stroke="#FF9F0A" stroke-width="2"/>` +
      `</svg>`
    );
  }

  function buildStopwatchDialSvg(ms) {
    const secDeg = ((ms / 1000) % 60) * 6;
    const minDeg = ((ms / 60000) % 30) * 12;
    return (
      `<svg class="clock-dial-svg" viewBox="0 0 86 86" aria-hidden="true">` +
      `<rect x="38" y="2" width="10" height="4" rx="2" fill="rgba(255,255,255,0.55)"/>` +
      `<circle cx="43" cy="43" r="39" fill="rgba(48,209,88,0.05)" stroke="rgba(255,255,255,0.14)" stroke-width="1.2"/>` +
      buildClockTicksSvg(43, 43, 37.5, 60, 5, 'rgba(255,255,255,0.18)') +
      `<circle cx="43" cy="29" r="10.5" fill="rgba(255,255,255,0.04)" stroke="rgba(255,255,255,0.18)" stroke-width="1"/>` +
      `<g class="sw-sub-hand" data-ref="sw-sub-hand" style="transform:rotate(${minDeg.toFixed(1)}deg)">` +
      `<line x1="43" y1="29" x2="43" y2="21.5" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/>` +
      `</g>` +
      `<g class="sw-hand-pivot" data-ref="sw-main-hand" style="transform:rotate(${secDeg.toFixed(1)}deg)">` +
      `<line x1="43" y1="50" x2="43" y2="10" stroke="#30D158" stroke-width="2" stroke-linecap="round"/>` +
      `<circle cx="43" cy="43" r="3.4" fill="#30D158" stroke="#000" stroke-width="1.2"/>` +
      `</g>` +
      `</svg>`
    );
  }

  function buildAlarmDialSvg(hour, minute, enabled) {
    const now = new Date();
    const curMinDeg = (now.getMinutes() + now.getSeconds() / 60) * 6;
    const curHrDeg = ((now.getHours() % 12) + now.getMinutes() / 60) * 30;
    const alarmDeg = ((hour % 12) + minute / 60) * 30;
    const alarmRad = (alarmDeg - 90) * (Math.PI / 180);
    const px = 43 + Math.cos(alarmRad) * 31;
    const py = 43 + Math.sin(alarmRad) * 31;
    const accent = enabled ? '#32ADE6' : 'rgba(255,255,255,0.35)';
    return (
      `<svg class="clock-dial-svg" viewBox="0 0 86 86" aria-hidden="true">` +
      `<g class="alarm-bells" stroke="${accent}" stroke-width="3.2" stroke-linecap="round" fill="none">` +
      `<path d="M12 18a12 12 0 0 1 13-11"/>` +
      `<path d="M74 18a12 12 0 0 0-13-11"/>` +
      `<line x1="17" y1="77" x2="23" y2="70" stroke-width="2.6"/>` +
      `<line x1="69" y1="77" x2="63" y2="70" stroke-width="2.6"/>` +
      `</g>` +
      `<circle cx="43" cy="43" r="35" fill="rgba(50,173,230,0.06)" stroke="${enabled ? 'rgba(50,173,230,0.45)' : 'rgba(255,255,255,0.16)'}" stroke-width="1.5"/>` +
      buildClockTicksSvg(43, 43, 33, 12, 3) +
      `<line x1="43" y1="43" x2="${px.toFixed(1)}" y2="${py.toFixed(1)}" stroke="${accent}" stroke-width="1.4" stroke-dasharray="2.5 2.5" opacity="0.8"/>` +
      `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="3.4" fill="${accent}"/>` +
      `<g class="alarm-hour-hand" style="transform:rotate(${curHrDeg.toFixed(1)}deg)">` +
      `<line x1="43" y1="43" x2="43" y2="25" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/>` +
      `</g>` +
      `<g class="alarm-min-hand" style="transform:rotate(${curMinDeg.toFixed(1)}deg)">` +
      `<line x1="43" y1="43" x2="43" y2="17" stroke="rgba(255,255,255,0.88)" stroke-width="1.8" stroke-linecap="round"/>` +
      `</g>` +
      `<circle cx="43" cy="43" r="3" fill="#fff"/>` +
      `</svg>`
    );
  }

  function buildClockModeBodyHtml() {
    if (state.clockMode === 'stopwatch') {
      const ms = getLiveStopwatchMs();
      const str = fmtStopwatch(ms, true);
      const [mainPart, centiPart] = str.split('.');
      const fastest = state.stopwatch.laps.length > 0 ? Math.min(...state.stopwatch.laps) : Infinity;
      const lapsHtml = state.stopwatch.laps.length === 0
        ? `<span class="sw-lap-empty">Nhấn cờ để ghi vòng (Lap)</span>`
        : state.stopwatch.laps
            .slice(0, 6)
            .map((lapMs, i) => {
              const lapNo = state.stopwatch.laps.length - i;
              const isFast = state.stopwatch.laps.length > 1 && lapMs === fastest;
              return `<span class="sw-lap-chip ${isFast ? 'fastest' : ''}"><span>V${lapNo}</span><span>${fmtStopwatch(lapMs, true)}</span></span>`;
            })
            .join('');
      return (
        `<div class="clock-stage-row">` +
        `<div class="clock-dial-wrap">${buildStopwatchDialSvg(ms)}</div>` +
        `<div class="clock-info-col">` +
        `<div class="clock-digits sm green" data-ref="sw-digits"><span data-ref="sw-main">${mainPart}</span><span class="clock-centi" data-ref="sw-centi">.${centiPart}</span></div>` +
        `<div class="clock-sub" data-ref="sw-sub">${state.stopwatch.running ? 'Đang bấm giờ' : ms > 0 ? 'Đã tạm dừng' : 'Sẵn sàng bấm giờ'}</div>` +
        `</div>` +
        `<div class="clock-btns">` +
        `<button type="button" class="circle-btn gray" data-panel-action="sw-lap-reset" data-ref="sw-sec-btn" title="${state.stopwatch.running ? 'Ghi vòng' : 'Đặt lại'}" aria-label="${state.stopwatch.running ? 'Ghi vòng' : 'Đặt lại'}">` +
        (state.stopwatch.running
          ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 22V4M4 4h11l-2 4 2 4H4"/></svg>`
          : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>`) +
        `</button>` +
        `<button type="button" class="circle-btn" style="background:${state.stopwatch.running ? 'var(--apple-red)' : 'var(--apple-green)'};color:${state.stopwatch.running ? '#fff' : '#000'}" data-panel-action="sw-toggle" data-ref="sw-play-btn" aria-label="Bắt đầu / Dừng">` +
        playPauseSvg(state.stopwatch.running) +
        `</button>` +
        `</div>` +
        `</div>` +
        `<div class="sw-laps-bar" data-ref="sw-laps">${lapsHtml}</div>`
      );
    }

    if (state.clockMode === 'alarm') {
      const hhmm = fmtAlarmHHMM(state.alarm.hour, state.alarm.minute);
      const eta = state.alarm.enabled ? getAlarmEtaText(state.alarm.hour, state.alarm.minute) : 'Đã tắt báo thức';
      return (
        `<div class="clock-stage-row">` +
        `<div class="clock-dial-wrap alarm-dial-wrap ${state.alarm.ringing ? 'ringing' : ''}">${buildAlarmDialSvg(state.alarm.hour, state.alarm.minute, state.alarm.enabled)}</div>` +
        `<div class="clock-info-col">` +
        `<div class="clock-digits sm ${state.alarm.enabled ? 'sky' : ''}" data-ref="alarm-digits" style="${state.alarm.enabled ? '' : 'opacity:0.48'}">${hhmm}</div>` +
        `<div class="clock-sub" data-ref="alarm-sub">${eta}</div>` +
        `<div class="alarm-controls-inline">` +
        `<div class="alarm-step-grp">` +
        `<button type="button" class="alarm-step-btn" data-panel-action="alarm-step-h" data-delta="-1" aria-label="Giảm giờ">−</button>` +
        `<span class="alarm-step-lbl">Giờ</span>` +
        `<button type="button" class="alarm-step-btn" data-panel-action="alarm-step-h" data-delta="1" aria-label="Tăng giờ">+</button>` +
        `</div>` +
        `<div class="alarm-step-grp">` +
        `<button type="button" class="alarm-step-btn" data-panel-action="alarm-step-m" data-delta="-5" aria-label="Giảm 5 phút">−</button>` +
        `<span class="alarm-step-lbl">Phút</span>` +
        `<button type="button" class="alarm-step-btn" data-panel-action="alarm-step-m" data-delta="5" aria-label="Tăng 5 phút">+</button>` +
        `</div>` +
        `</div>` +
        `</div>` +
        `<div style="display:flex;flex-direction:column;align-items:flex-end;gap:10px">` +
        `<button type="button" class="ios-switch ${state.alarm.enabled ? 'on' : ''}" data-panel-action="alarm-toggle" role="switch" aria-checked="${state.alarm.enabled}" aria-label="Bật tắt báo thức"><span class="ios-switch-knob"></span></button>` +
        `<button type="button" class="shelf-tool-btn" data-panel-action="alarm-test" title="Thử chuông báo thức">Thử chuông</button>` +
        `</div>` +
        `</div>` +
        `<div class="preset-row">` +
        `<button type="button" class="chip-btn" data-panel-action="alarm-preset" data-h="6" data-m="30">06:30</button>` +
        `<button type="button" class="chip-btn" data-panel-action="alarm-preset" data-h="7" data-m="0">07:00</button>` +
        `<button type="button" class="chip-btn" data-panel-action="alarm-preset" data-h="8" data-m="0">08:00</button>` +
        `<button type="button" class="chip-btn" data-panel-action="alarm-preset" data-h="12" data-m="30">12:30</button>` +
        `<button type="button" class="chip-btn" data-panel-action="alarm-preset" data-h="22" data-m="30">22:30</button>` +
        `</div>`
      );
    }

    // Default: Countdown mode
    const p = state.timer.total > 0 ? state.timer.remaining / state.timer.total : 0;
    const pct = Math.round(p * 100);
    return (
      `<div class="clock-stage-row">` +
      `<div class="clock-dial-wrap">` +
      `<span data-ref="exp-timer-ring">${buildCountdownDialSvg(p)}</span>` +
      `<span class="clock-dial-center" data-ref="exp-timer-pct">` +
      `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 22h14M5 2h14M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2"/></svg>` +
      `<span>${pct}%</span></span>` +
      `</div>` +
      `<div class="clock-info-col">` +
      `<div class="clock-digits sm amber" data-ref="exp-timer-digits">${fmtMMSS(state.timer.remaining)}</div>` +
      `<div class="clock-sub" data-ref="exp-timer-sub">${state.timer.running ? 'Đang đếm ngược' : state.timer.active ? 'Đang tạm dừng' : 'Chọn mức thời gian'}</div>` +
      `</div>` +
      `<div class="clock-btns">` +
      `<button type="button" class="circle-btn gray" data-panel-action="timer-cancel" aria-label="Hủy" title="Hủy">` +
      `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>` +
      `</button>` +
      `<button type="button" class="circle-btn amber" data-panel-action="timer-toggle" data-ref="timer-play-btn" aria-label="Bắt đầu / Tạm dừng">` +
      playPauseSvg(state.timer.running) +
      `</button>` +
      `</div>` +
      `</div>` +
      `<div class="preset-row">` +
      `<button type="button" class="chip-btn" data-panel-action="timer-add" data-sec="-60">-1m</button>` +
      `<button type="button" class="chip-btn accent" data-panel-action="timer-set" data-sec="15">15s</button>` +
      `<button type="button" class="chip-btn" data-panel-action="timer-set" data-sec="60">1m</button>` +
      `<button type="button" class="chip-btn" data-panel-action="timer-set" data-sec="300">5m</button>` +
      `<button type="button" class="chip-btn" data-panel-action="timer-set" data-sec="600">10m</button>` +
      `<button type="button" class="chip-btn" data-panel-action="timer-add" data-sec="60">+1m</button>` +
      `</div>`
    );
  }

  function buildShelfToolsHtml() {
    if (state.shelf.subTab === 'clipboard') {
      return (
        `<button type="button" class="shelf-tool-btn danger" data-panel-action="clip-clear">Xóa lịch sử</button>`
      );
    }
    return (
      `<button type="button" class="shelf-tool-btn primary" data-panel-action="shelf-pick">+ Thêm tệp</button>` +
      `<button type="button" class="shelf-tool-btn" data-panel-action="shelf-sample">+ Mẫu</button>` +
      `<button type="button" class="shelf-tool-btn danger icon-sm" data-panel-action="shelf-clear" title="Xóa hết" aria-label="Xóa hết">` +
      `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg></button>`
    );
  }

  function buildShelfBodyHtml() {
    if (state.shelf.subTab === 'clipboard') {
      if (state.clipboardHistory.length === 0) {
        return (
          `<div class="shelf-empty">` +
          `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/></svg>` +
          `<span>Chưa có mục nào · Thử nhấn Ctrl+C hoặc phím V</span>` +
          `</div>`
        );
      }
      return (
        `<div class="clip-list">` +
        state.clipboardHistory
          .map(
            (c) =>
              `<div class="clip-row">` +
              `<span class="clip-row-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/></svg></span>` +
              `<div class="clip-row-text"><span class="clip-row-val" title="${esc(c.text)}">${esc(c.text)}</span><span class="clip-row-time">${esc(c.time)}</span></div>` +
              `<div class="clip-row-actions">` +
              `<button type="button" class="fa-btn" data-panel-action="clip-copy" data-id="${c.id}" title="Chép lại" aria-label="Chép lại"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg></button>` +
              `<button type="button" class="fa-btn del" data-panel-action="clip-del" data-id="${c.id}" title="Xóa" aria-label="Xóa"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg></button>` +
              `</div>` +
              `</div>`
          )
          .join('') +
        `</div>` +
        `<div class="shelf-footer-tip"><span>Lịch sử sao chép tự động (kiểu Nusa)</span><span>Ctrl+C</span></div>`
      );
    }

    if (state.shelf.files.length === 0) {
      return (
        `<button type="button" class="shelf-empty" data-panel-action="shelf-pick" style="width:100%">` +
        `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 16V4m0 0-4 4m4-4 4 4"/><path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>` +
        `<span>Kéo file vào Dynamic Island hoặc nhấn để chọn</span>` +
        `</button>`
      );
    }

    const cardsHtml = state.shelf.files
      .map((f) => {
        const previewSrc = f.blobUrl || f.dataUrl;
        const hasPreview = f.kind === 'img' && previewSrc;
        const thumbHtml = hasPreview
          ? `<img class="shelf-thumb-img" src="${previewSrc}" alt="" /><span class="file-ext-pill">${esc(f.ext)}</span>`
          : `<div class="file-badge ${f.kind}">${esc(f.ext)}</div>`;
        return (
          `<div class="shelf-item">` +
          `<div class="shelf-thumb-box kind-${f.kind}">${thumbHtml}</div>` +
          `<div class="shelf-meta">` +
          `<div class="file-name" title="${esc(f.name)}">${esc(f.name)}</div>` +
          `<div class="file-size">${fmtBytes(f.size)}</div>` +
          `</div>` +
          `<div class="file-actions">` +
          `<button type="button" class="fa-btn" data-panel-action="shelf-dl" data-id="${f.id}" title="Tải xuống" aria-label="Tải xuống">` +
          `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 4v12m0 0-4-4m4 4 4-4M4 18h16"/></svg></button>` +
          `<button type="button" class="fa-btn" data-panel-action="shelf-copy" data-id="${f.id}" title="Chép tên" aria-label="Chép tên">` +
          `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg></button>` +
          `<button type="button" class="fa-btn del" data-panel-action="shelf-del" data-id="${f.id}" title="Xóa" aria-label="Xóa">` +
          `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg></button>` +
          `</div>` +
          `</div>`
        );
      })
      .join('');

    const dropCta =
      state.shelf.files.length < 3
        ? `<button type="button" class="shelf-drop-cta" data-panel-action="shelf-pick">` +
          `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>` +
          `<span>Thả tệp</span></button>`
        : '';

    return (
      `<div class="shelf-grid">${cardsHtml}${dropCta}</div>` +
      `<div class="shelf-footer-tip"><span>Kéo thả file trực tiếp lên Island để lưu nhanh</span><span>${state.shelf.files.length} tệp</span></div>`
    );
  }

  /* =========================================================================
     Surgical In-Place DOM Updaters (Zero Unmount, Zero Flash!)
     ========================================================================= */
  function updateCurrentPanelInPlace() {
    if (!currentPanelEl) return;
    const key = currentPanelKey;
    if (key === 'exp:music') updateMusicDOM();
    else if (key === 'cmp:music') updateCompactMusicDOM();
    else if (key === 'exp:timer') updateTimerDOM();
    else if (key === 'cmp:timer') updateCompactTimerDOM();
    else if (key === 'cmp:stopwatch') updateCompactStopwatchDOM();
    else if (key === 'exp:record' || key === 'cmp:record') updateRecordDOM();
    else if (key === 'exp:pomodoro') updatePomodoroDOM();
    else if (key === 'cmp:pomodoro') updateCompactPomodoroDOM();
    else if (key === 'exp:call' || key === 'cmp:call') updateCallDOM();
    else if (key === 'exp:shelf') updateShelfDOM();
    else if (key === 'alert:faceid') updateFaceIdDOM();
    else if (key === 'alert:msg') updateMsgDOM();
    else if (key === 'alert:screenshot') updateScreenshotBannerDOM();
    else if (key === 'alert:volume') updateVolumeHudDOM();
    else if (key === 'alert:brightness') updateBrightnessHudDOM();
    else if (key === 'alert:charge') updateChargeHudDOM();
    else if (key === 'alert:clipboard') updateClipboardHudDOM();
    else if (key === 'alert:silent') updateSilentHudDOM();
    else if (key === 'alert:capslock') updateCapsLockHudDOM();
    else if (key === 'alert:numlock') updateNumLockHudDOM();
    else if (key === 'alert:kbdlight') updateKbdLightHudDOM();
    else if (key === 'alert:airplane') updateAirplaneHudDOM();
    else if (key === 'alert:network') updateNetworkHudDOM();
    else if (key === 'alert:lang') updateLangHudDOM();
  }

  function retriggerClass(el, cls) {
    if (!el) return;
    el.classList.remove(cls);
    void el.getBoundingClientRect();
    el.classList.add(cls);
  }

  function volumeHudSvg(vol) {
    if (vol <= 0.001) {
      return `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M16.5 12A4.5 4.5 0 0 0 14 7.97v2.21l2.45 2.45c.03-.2.05-.41.05-.63Zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.8 8.8 0 0 0 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71ZM4.27 3 3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a8.99 8.99 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3ZM12 4 9.91 6.09 12 8.18V4Z"/></svg>`;
    }
    if (vol < 0.38) {
      return `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 9v6h4l5 5V4l-5 5H7Z"/></svg>`;
    }
    if (vol < 0.72) {
      return `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3Zm13.5 3a4.5 4.5 0 0 0-2.5-4.03v8.05A4.5 4.5 0 0 0 16.5 12Z"/></svg>`;
    }
    return `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3Zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02ZM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77Z"/></svg>`;
  }

  function updateVolumeHudDOM() {
    if (!currentPanelEl || currentPanelKey !== 'alert:volume') return;
    const isMuted = Boolean(state.music.muted) || Math.round(state.music.volume * 100) === 0;
    const pct = isMuted ? 0 : Math.round(state.music.volume * 100);
    const effVol = isMuted ? 0 : state.music.volume;
    const icon = currentPanelEl.querySelector('[data-ref="vol-hud-icon"]');
    const fill = currentPanelEl.querySelector('[data-ref="vol-hud-fill"]');
    const pctEl = currentPanelEl.querySelector('[data-ref="vol-hud-pct"]');
    if (icon) {
      icon.classList.toggle('muted', isMuted);
      const wantLevel = isMuted ? '0' : pct < 38 ? '1' : pct < 72 ? '2' : '3';
      if (icon.dataset.lvl !== wantLevel) {
        icon.dataset.lvl = wantLevel;
        icon.innerHTML = volumeHudSvg(effVol);
      }
      retriggerClass(icon, 'hud-icon-pop');
    }
    if (fill) {
      fill.classList.toggle('muted', isMuted);
      fill.style.transform = `scaleX(${effVol.toFixed(3)})`;
    }
    if (pctEl) {
      pctEl.classList.toggle('muted', isMuted);
      pctEl.textContent = isMuted ? 'Tắt' : `${pct}%`;
    }
  }

  function updateBrightnessHudDOM() {
    if (!currentPanelEl || currentPanelKey !== 'alert:brightness') return;
    const pct = Math.round(state.brightness * 100);
    const deg = Math.round(state.brightness * 180);
    const icon = currentPanelEl.querySelector('[data-ref="bright-hud-icon"]');
    const sun = currentPanelEl.querySelector('[data-ref="bright-hud-sun"]');
    const fill = currentPanelEl.querySelector('[data-ref="bright-hud-fill"]');
    const pctEl = currentPanelEl.querySelector('[data-ref="bright-hud-pct"]');
    if (icon) retriggerClass(icon, 'hud-icon-pop');
    if (sun) sun.style.transform = `rotate(${deg}deg)`;
    if (fill) fill.style.transform = `scaleX(${state.brightness.toFixed(3)})`;
    if (pctEl) pctEl.textContent = `${pct}%`;
  }

  function updateChargeHudDOM() {
    if (!currentPanelEl || currentPanelKey !== 'alert:charge') return;
    const on = state.charging;
    const pct = Number.isFinite(state.battery) ? Math.max(0, Math.min(100, Math.round(state.battery))) : (on ? 86 : 85);
    const wrap = currentPanelEl.querySelector('[data-ref="charge-wrap"]');
    const icon = currentPanelEl.querySelector('.hud-icon');
    const bolt = currentPanelEl.querySelector('[data-ref="charge-bolt"]');
    const lbl = currentPanelEl.querySelector('[data-ref="charge-label"]');
    const pctEl = currentPanelEl.querySelector('[data-ref="charge-pct"]');
    const fill = currentPanelEl.querySelector('[data-ref="charge-fill"]');
    if (wrap) {
      const ring = wrap.querySelector('.charge-pulse-ring');
      if (on && !ring) {
        wrap.insertAdjacentHTML('afterbegin', '<span class="charge-pulse-ring" aria-hidden="true"></span>');
      } else if (!on && ring) {
        ring.remove();
      }
    }
    if (icon) icon.className = `hud-icon ${on ? 'green' : ''}`;
    if (bolt) {
      bolt.classList.remove('charge-bolt-pop');
      if (on) {
        void bolt.getBoundingClientRect();
        bolt.classList.add('charge-bolt-pop');
      }
    }
    if (lbl) {
      lbl.className = `hud-label ${on ? 'green' : ''}`;
      lbl.textContent = on ? 'Đang sạc' : 'Đã rút sạc';
    }
    if (pctEl) {
      pctEl.className = `hud-pct ${on ? 'green' : ''}`;
      pctEl.textContent = `${pct}%`;
    }
    if (fill) {
      fill.className = `hud-bar-fill ${on ? 'green charge-shimmer' : ''}`;
      fill.style.transform = `scaleX(${(pct / 100).toFixed(2)})`;
    }
  }

  function updateClipboardHudDOM() {
    if (!currentPanelEl || currentPanelKey !== 'alert:clipboard') return;
    const prev = currentPanelEl.querySelector('[data-ref="clip-preview"]');
    if (prev) prev.textContent = state.clipPreview;
  }

  function updateSilentHudDOM() {
    if (!currentPanelEl || currentPanelKey !== 'alert:silent') return;
    const muted = state.silentMode;
    const icon = currentPanelEl.querySelector('.hud-icon');
    const bell = currentPanelEl.querySelector('[data-ref="silent-bell"]');
    const lbl = currentPanelEl.querySelector('[data-ref="silent-label"]');
    const pill = currentPanelEl.querySelector('[data-ref="silent-pill"]');
    if (icon) icon.className = `hud-icon ${muted ? 'muted' : 'green'}`;
    if (bell) {
      bell.innerHTML = muted
        ? `<path d="M13.73 21a2 2 0 0 1-3.46 0M18.63 13A17.89 17.89 0 0 1 18 8M6.26 6.26A5.86 5.86 0 0 0 6 8c0 7-3 9-3 9h14M18 8a6 6 0 0 0-9.33-5"/><path class="bell-slash-draw" d="M2 2l20 20"/>`
        : `<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/><path class="bell-wave" d="M4.5 6.8a8.5 8.5 0 0 0 0 10.4M19.5 6.8a8.5 8.5 0 0 1 0 10.4"/>`;
      bell.classList.remove('shaking');
      void bell.getBoundingClientRect();
      if (muted) bell.classList.add('shaking');
    }
    if (lbl) {
      lbl.className = `hud-label ${muted ? 'muted' : ''}`;
      lbl.textContent = muted ? 'Im lặng' : 'Chuông bật';
    }
    if (pill) {
      pill.className = `hud-silent-pill ${muted ? '' : 'on'}`;
      pill.textContent = muted ? 'TẮT' : 'BẬT';
    }
  }

  function updateCapsLockHudDOM() {
    if (!currentPanelEl || currentPanelKey !== 'alert:capslock') return;
    const on = state.capsLockOn;
    const keycap = currentPanelEl.querySelector('[data-ref="caps-keycap"]');
    const badge = currentPanelEl.querySelector('[data-ref="caps-badge"]');
    if (keycap) {
      keycap.classList.remove('on');
      if (on) {
        void keycap.getBoundingClientRect();
        keycap.classList.add('on');
      }
    }
    if (badge) {
      badge.classList.toggle('on', on);
      badge.textContent = on ? 'BẬT' : 'TẮT';
    }
  }

  function updateNumLockHudDOM() {
    if (!currentPanelEl || currentPanelKey !== 'alert:numlock') return;
    const on = state.numLockOn;
    const keycap = currentPanelEl.querySelector('[data-ref="num-keycap"]');
    const badge = currentPanelEl.querySelector('[data-ref="num-badge"]');
    if (keycap) {
      keycap.classList.remove('on');
      if (on) {
        void keycap.getBoundingClientRect();
        keycap.classList.add('on');
      }
    }
    if (badge) {
      badge.classList.toggle('on', on);
      badge.textContent = on ? 'BẬT' : 'TẮT';
    }
  }

  function updateKbdLightHudDOM() {
    if (!currentPanelEl || currentPanelKey !== 'alert:kbdlight') return;
    const lvl = state.kbdLevel;
    const labels = ['Tắt', 'Thấp', 'Vừa', 'Cao'];
    const icon = currentPanelEl.querySelector('[data-ref="kbl-icon"]');
    const rays = currentPanelEl.querySelector('.kbl-rays');
    const steps = currentPanelEl.querySelector('[data-ref="kbl-steps"]');
    const lbl = currentPanelEl.querySelector('[data-ref="kbl-label"]');
    if (icon) icon.className = `kbl-icon-wrap lvl-${lvl}`;
    if (rays) rays.style.opacity = String(lvl === 0 ? 0.12 : 0.35 + lvl * 0.22);
    if (steps) {
      steps.querySelectorAll('.kbl-seg').forEach((seg, i) => {
        seg.classList.toggle('lit', i < lvl);
        seg.classList.toggle('max', i < lvl && lvl === 3);
      });
    }
    if (lbl) {
      lbl.className = `hud-pct ${lvl > 0 ? 'amber' : ''}`;
      lbl.textContent = labels[lvl];
    }
  }

  function buildNetworkHudInner(mode) {
    if (mode === 'wifi') {
      return (
        `<span class="net-icon-wrap wifi" aria-hidden="true">` +
        `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round">` +
        `<path class="wifi-arc-3" d="M2.5 9.2a15.5 15.5 0 0 1 19 0"/>` +
        `<path class="wifi-arc-2" d="M5.6 12.7a10.6 10.6 0 0 1 12.8 0"/>` +
        `<path class="wifi-arc-1" d="M8.8 16.2a5.8 5.8 0 0 1 6.4 0"/>` +
        `<circle class="wifi-dot" cx="12" cy="19.3" r="1.4" fill="currentColor" stroke="none"/>` +
        `</svg></span>` +
        `<span class="net-text"><span class="net-title">Wi-Fi đã kết nối</span><span class="net-sub">Home_5G · Tín hiệu mạnh</span></span>` +
        `<span class="net-badge wifi">5G</span>`
      );
    }
    if (mode === 'lan') {
      return (
        `<span class="net-icon-wrap lan" aria-hidden="true">` +
        `<svg class="lan-port" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">` +
        `<rect x="4" y="4" width="16" height="14" rx="2.5"/>` +
        `<path d="M8.5 8v2.5M12 8v2.5M15.5 8v2.5M9 18v2.5h6V18"/>` +
        `<circle class="lan-led-link" cx="8.2" cy="14.5" r="1.35" stroke="none"/>` +
        `<circle class="lan-led-act" cx="15.8" cy="14.5" r="1.35" stroke="none"/>` +
        `</svg></span>` +
        `<span class="net-text"><span class="net-title">Ethernet (LAN)</span><span class="net-sub">Đã cắm cáp · 1 Gbps</span></span>` +
        `<span class="net-badge lan">1G</span>`
      );
    }
    return (
      `<span class="net-icon-wrap off" aria-hidden="true">` +
      `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">` +
      `<path opacity="0.38" d="M2.5 9.2a15.5 15.5 0 0 1 19 0M5.6 12.7a10.6 10.6 0 0 1 12.8 0M8.8 16.2a5.8 5.8 0 0 1 6.4 0"/>` +
      `<circle opacity="0.38" cx="12" cy="19.3" r="1.3" fill="currentColor" stroke="none"/>` +
      `<path class="net-slash" d="M4 4l16 16" stroke="#ff453a" stroke-width="2.2"/>` +
      `</svg></span>` +
      `<span class="net-text"><span class="net-title">Mất kết nối mạng</span><span class="net-sub">Không có Wi-Fi / LAN</span></span>` +
      `<span class="net-badge off">OFF</span>`
    );
  }

  function updateNetworkHudDOM() {
    if (!currentPanelEl || currentPanelKey !== 'alert:network') return;
    currentPanelEl.innerHTML = buildNetworkHudInner(state.netMode);
  }

  function updateAirplaneHudDOM() {
    if (!currentPanelEl || currentPanelKey !== 'alert:airplane') return;
    const on = state.airplaneOn;
    const icon = currentPanelEl.querySelector('[data-ref="plane-icon"]');
    const lbl = currentPanelEl.querySelector('[data-ref="plane-label"]');
    const badge = currentPanelEl.querySelector('[data-ref="plane-badge"]');
    if (icon) {
      icon.className = 'plane-icon-wrap';
      void icon.getBoundingClientRect();
      icon.classList.add(on ? 'on' : 'off');
    }
    if (lbl) lbl.className = `hud-label ${on ? 'amber' : ''}`;
    if (badge) {
      badge.className = `hud-caps-badge ${on ? 'on' : ''}`;
      badge.style.cssText = on ? 'background:rgba(255,159,10,0.22);color:#ffd06b' : '';
      badge.textContent = on ? 'BẬT' : 'TẮT';
    }
  }

  function updateLangHudDOM() {
    if (!currentPanelEl || currentPanelKey !== 'alert:lang') return;
    const isVie = state.inputLang === 'VIE';
    const globe = currentPanelEl.querySelector('[data-ref="lang-globe"]');
    const title = currentPanelEl.querySelector('[data-ref="lang-title"]');
    const code = currentPanelEl.querySelector('[data-ref="lang-code"]');
    if (globe) {
      globe.className = `lang-globe-wrap ${isVie ? 'vie' : 'eng'}`;
      globe.style.animation = 'none';
      void globe.getBoundingClientRect();
      globe.style.animation = '';
    }
    if (title) {
      title.textContent = isVie ? 'Tiếng Việt' : 'English';
      title.style.animation = 'none';
      void title.getBoundingClientRect();
      title.style.animation = '';
    }
    if (code) {
      code.className = `lang-code-pill ${isVie ? 'vie' : 'eng'}`;
      code.textContent = state.inputLang;
    }
  }

  function updateCompactMusicDOM() {
    if (!currentPanelEl || currentPanelKey !== 'cmp:music') return;
    const track = TRACKS[state.music.trackIndex];
    const art = currentPanelEl.querySelector('[data-ref="art"]');
    const wave = currentPanelEl.querySelector('.wave');
    if (art && art.getAttribute('src') !== track.art) art.setAttribute('src', track.art);
    if (wave) {
      wave.style.setProperty('--wave-color', track.accent);
      wave.classList.toggle('playing', state.music.playing);
      wave.classList.toggle('paused', !state.music.playing);
    }
  }

  function updateMusicDOM() {
    if (!currentPanelEl || currentPanelKey !== 'exp:music') return;
    const track = TRACKS[state.music.trackIndex];
    const ratio = track.duration > 0 ? Math.max(0, Math.min(1, state.music.elapsed / track.duration)) : 0;

    const cover = currentPanelEl.querySelector('[data-ref="cover"]');
    if (cover) {
      if (cover.getAttribute('src') !== track.art) cover.setAttribute('src', track.art);
      cover.classList.toggle('is-paused', !state.music.playing);
    }

    const title = currentPanelEl.querySelector('[data-ref="title"]');
    const artist = currentPanelEl.querySelector('[data-ref="artist"]');
    if (title && title.textContent !== track.title) title.textContent = track.title;
    if (artist && artist.textContent !== track.artist) artist.textContent = track.artist;

    const wave = currentPanelEl.querySelector('.wave');
    if (wave) {
      wave.style.setProperty('--wave-color', track.accent);
      wave.classList.toggle('playing', state.music.playing);
      wave.classList.toggle('paused', !state.music.playing);
    }

    const fill = currentPanelEl.querySelector('[data-ref="scrub-fill"]');
    const thumb = currentPanelEl.querySelector('[data-ref="scrub-thumb"]');
    const bar = currentPanelEl.querySelector('[data-ref="scrub-bar"]');
    if (fill) fill.style.transform = `scaleX(${ratio.toFixed(4)})`;
    if (thumb) thumb.style.left = `${(ratio * 100).toFixed(2)}%`;
    if (bar) {
      bar.setAttribute('aria-valuemax', track.duration);
      bar.setAttribute('aria-valuenow', Math.floor(state.music.elapsed));
    }

    const tEl = currentPanelEl.querySelector('[data-ref="time-elapsed"]');
    const tRm = currentPanelEl.querySelector('[data-ref="time-remain"]');
    if (tEl) tEl.textContent = fmtM_SS(state.music.elapsed);
    if (tRm) tRm.textContent = `-${fmtM_SS(track.duration - state.music.elapsed)}`;

    const playBtn = currentPanelEl.querySelector('[data-ref="play-btn"]');
    if (playBtn) {
      const wantPlaying = state.music.playing ? '1' : '0';
      if (playBtn.dataset.playing !== wantPlaying) {
        playBtn.dataset.playing = wantPlaying;
        playBtn.innerHTML = playPauseSvg(state.music.playing);
      }
    }
  }

  function updateCompactTimerDOM() {
    if (!currentPanelEl || currentPanelKey !== 'cmp:timer') return;
    const timeEl = currentPanelEl.querySelector('[data-ref="timer-time"]');
    const fill = currentPanelEl.querySelector('.ring-fill');
    if (timeEl) timeEl.textContent = fmtMMSS(state.timer.remaining);
    if (fill) {
      const c = 2 * Math.PI * 7.5;
      const p = state.timer.total > 0 ? state.timer.remaining / state.timer.total : 0;
      fill.setAttribute('stroke-dashoffset', (c * (1 - p)).toFixed(2));
    }
  }

  function updateCompactStopwatchDOM() {
    if (!currentPanelEl || currentPanelKey !== 'cmp:stopwatch') return;
    const el = currentPanelEl.querySelector('[data-ref="sw-cmp-time"]');
    if (el) el.textContent = fmtStopwatch(getLiveStopwatchMs(), false);
  }

  function updateRecordDOM() {
    if (!currentPanelEl) return;
    const t = fmtMMSS(state.record.seconds);
    const cmpT = currentPanelEl.querySelector('[data-ref="rec-cmp-time"]');
    const cmpDot = currentPanelEl.querySelector('[data-ref="rec-cmp-dot"]');
    const expT = currentPanelEl.querySelector('[data-ref="rec-exp-time"]');
    const expDot = currentPanelEl.querySelector('[data-ref="rec-exp-dot"]');
    const wave = currentPanelEl.querySelector('[data-ref="rec-wave"]');
    const badge = currentPanelEl.querySelector('[data-ref="rec-badge"]');
    const pauseBtn = currentPanelEl.querySelector('[data-ref="rec-pause-btn"]');
    if (cmpT) cmpT.textContent = t;
    if (cmpDot) cmpDot.classList.toggle('paused', state.record.paused);
    if (expT) expT.textContent = t;
    if (expDot) expDot.classList.toggle('paused', state.record.paused);
    if (wave) wave.classList.toggle('paused', state.record.paused);
    if (badge) {
      badge.classList.toggle('paused', state.record.paused);
      badge.textContent = state.record.paused ? 'TẠM DỪNG' : 'ĐANG GHI';
    }
    if (pauseBtn) pauseBtn.textContent = state.record.paused ? 'Tiếp tục' : 'Tạm dừng';
  }

  function updateScreenshotBannerDOM() {
    if (!currentPanelEl || currentPanelKey !== 'alert:screenshot') return;
    const isRec = state.lastCaptureType === 'record';
    const titleEl = currentPanelEl.querySelector('.shot-banner-title');
    const subEl = currentPanelEl.querySelector('.shot-banner-sub');
    const badgeEl = currentPanelEl.querySelector('[data-ref="shot-cam-badge"]');
    if (titleEl) titleEl.textContent = isRec ? 'Đã lưu bản ghi màn hình' : 'Đã chụp màn hình';
    if (subEl) subEl.textContent = `${state.lastScreenshotName || 'Screenshot.png'} · Đã lưu vào Shelf`;
    if (badgeEl) {
      const iconSvg = isRec
        ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="14" height="12" rx="2.5"/><path d="m16 10 6-3v10l-6-3"/></svg>`
        : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>`;
      const oldSvg = badgeEl.querySelector(':scope > svg');
      if (oldSvg) oldSvg.outerHTML = iconSvg;
      const shutter = badgeEl.querySelector('.shot-cam-shutter');
      if (shutter) {
        shutter.style.animation = 'none';
        void shutter.getBoundingClientRect();
        shutter.style.animation = '';
      }
    }
  }

  function updateStopwatchVisuals() {
    if (!currentPanelEl || currentPanelKey !== 'exp:timer' || state.clockMode !== 'stopwatch') return;
    const ms = getLiveStopwatchMs();
    const [mainPart, centiPart] = fmtStopwatch(ms, true).split('.');
    const mainEl = currentPanelEl.querySelector('[data-ref="sw-main"]');
    const centiEl = currentPanelEl.querySelector('[data-ref="sw-centi"]');
    if (mainEl) mainEl.textContent = mainPart;
    if (centiEl) centiEl.textContent = `.${centiPart}`;
    const mainHand = currentPanelEl.querySelector('[data-ref="sw-main-hand"]');
    const subHand = currentPanelEl.querySelector('[data-ref="sw-sub-hand"]');
    if (mainHand) mainHand.style.transform = `rotate(${(((ms / 1000) % 60) * 6).toFixed(1)}deg)`;
    if (subHand) subHand.style.transform = `rotate(${(((ms / 60000) % 30) * 12).toFixed(1)}deg)`;
  }

  let stopwatchRafId = null;
  function syncStopwatchLoop() {
    const need =
      state.stopwatch.running &&
      ((currentPanelKey === 'exp:timer' && state.clockMode === 'stopwatch') || currentPanelKey === 'cmp:stopwatch');
    if (need && stopwatchRafId === null) {
      const tick = () => {
        if (!state.stopwatch.running) {
          stopwatchRafId = null;
          return;
        }
        if (currentPanelKey === 'exp:timer' && state.clockMode === 'stopwatch') {
          updateStopwatchVisuals();
          stopwatchRafId = requestAnimationFrame(tick);
        } else if (currentPanelKey === 'cmp:stopwatch') {
          updateCompactStopwatchDOM();
          stopwatchRafId = requestAnimationFrame(tick);
        } else {
          stopwatchRafId = null;
        }
      };
      stopwatchRafId = requestAnimationFrame(tick);
    }
  }

  function updateTimerDOM() {
    if (!currentPanelEl || currentPanelKey !== 'exp:timer') return;
    if (state.clockMode === 'stopwatch') {
      updateStopwatchVisuals();
      return;
    }
    if (state.clockMode === 'alarm') {
      const body = currentPanelEl.querySelector('[data-ref="clock-body"]');
      if (body) body.innerHTML = buildClockModeBodyHtml();
      return;
    }
    const p = state.timer.total > 0 ? state.timer.remaining / state.timer.total : 0;
    const r = 34;
    const c = 2 * Math.PI * r;
    const arc = currentPanelEl.querySelector('[data-ref="cd-arc"]');
    const dot = currentPanelEl.querySelector('[data-ref="cd-dot"]');
    const pct = currentPanelEl.querySelector('[data-ref="exp-timer-pct"] span');
    const digits = currentPanelEl.querySelector('[data-ref="exp-timer-digits"]');
    const sub = currentPanelEl.querySelector('[data-ref="exp-timer-sub"]');
    const playBtn = currentPanelEl.querySelector('[data-ref="timer-play-btn"]');
    if (arc) arc.setAttribute('stroke-dashoffset', (c * (1 - p)).toFixed(2));
    if (dot) {
      const tipAng = -Math.PI / 2 + Math.max(0, Math.min(1, p)) * Math.PI * 2;
      dot.setAttribute('cx', (43 + Math.cos(tipAng) * r).toFixed(1));
      dot.setAttribute('cy', (43 + Math.sin(tipAng) * r).toFixed(1));
    }
    if (pct) pct.textContent = `${Math.round(p * 100)}%`;
    if (digits) digits.textContent = fmtMMSS(state.timer.remaining);
    if (sub) sub.textContent = state.timer.running ? 'Đang đếm ngược' : state.timer.active ? 'Đang tạm dừng' : 'Chọn mức thời gian';
    if (playBtn) {
      const want = state.timer.running ? '1' : '0';
      if (playBtn.dataset.playing !== want) {
        playBtn.dataset.playing = want;
        playBtn.innerHTML = playPauseSvg(state.timer.running);
      }
    }
  }

  function updateCompactPomodoroDOM() {
    if (!currentPanelEl || currentPanelKey !== 'cmp:pomodoro') return;
    const m = POMO_MODES[state.pomo.mode];
    const p = state.pomo.total > 0 ? state.pomo.remaining / state.pomo.total : 0;
    const pDone = Math.max(0, Math.min(1, 1 - p));
    currentPanelEl.classList.toggle('is-running', state.pomo.running);
    currentPanelEl.style.setProperty('--pomo-accent', m.accent);
    const label = currentPanelEl.querySelector('[data-ref="pomo-label"]');
    const timeEl = currentPanelEl.querySelector('[data-ref="pomo-time"]');
    const fill = currentPanelEl.querySelector('[data-ref="pomo-cmp-fill"]');
    const runner = currentPanelEl.querySelector('[data-ref="pomo-cmp-runner"]');
    if (label) label.textContent = m.short;
    if (timeEl) {
      timeEl.textContent = fmtMMSS(state.pomo.remaining);
      timeEl.className = `compact-time ${m.colorClass}`;
    }
    if (fill) fill.style.transform = `scaleX(${pDone.toFixed(4)})`;
    if (runner) runner.style.transform = `translate3d(${(pDone * 100).toFixed(2)}%,0,0)`;
  }

  function updatePomodoroDOM() {
    if (!currentPanelEl || currentPanelKey !== 'exp:pomodoro') return;
    const m = POMO_MODES[state.pomo.mode];
    const p = state.pomo.total > 0 ? state.pomo.remaining / state.pomo.total : 0;
    const pDone = Math.max(0, Math.min(1, 1 - p));
    const c = 2 * Math.PI * 23;
    currentPanelEl.style.setProperty('--pomo-accent', m.accent);

    const fill = currentPanelEl.querySelector('.ring-fill');
    const cyc = currentPanelEl.querySelector('[data-ref="exp-pomo-cycle"]');
    const digits = currentPanelEl.querySelector('[data-ref="exp-pomo-digits"]');
    const dots = currentPanelEl.querySelector('[data-ref="exp-pomo-dots"]');
    const playBtn = currentPanelEl.querySelector('[data-ref="pomo-play-btn"]');
    const speedBtn = currentPanelEl.querySelector('[data-ref="pomo-speed-btn"]');
    const track = currentPanelEl.querySelector('[data-ref="pomo-track"]');
    const laneFill = currentPanelEl.querySelector('[data-ref="pomo-lane-fill"]');
    const expRunner = currentPanelEl.querySelector('[data-ref="pomo-exp-runner"]');
    const donePct = currentPanelEl.querySelector('[data-ref="pomo-done-pct"]');
    const runnerStatus = currentPanelEl.querySelector('[data-ref="pomo-runner-status"]');

    if (fill) {
      fill.setAttribute('stroke', m.accent);
      fill.setAttribute('stroke-dashoffset', (c * (1 - p)).toFixed(2));
    }
    if (cyc) cyc.textContent = `${state.pomo.cycle}/4`;
    if (digits) {
      digits.textContent = fmtMMSS(state.pomo.remaining);
      digits.style.color = m.accent;
    }
    if (dots) dots.innerHTML = buildPomoDots();
    currentPanelEl.querySelectorAll('.pomo-mode-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === state.pomo.mode);
    });
    if (playBtn) {
      playBtn.style.background = m.accent;
      playBtn.style.color = state.pomo.mode === 'short' ? '#000' : '#fff';
      const want = state.pomo.running ? '1' : '0';
      if (playBtn.dataset.playing !== want) {
        playBtn.dataset.playing = want;
        playBtn.innerHTML = playPauseSvg(state.pomo.running);
      }
    }
    if (speedBtn) speedBtn.classList.toggle('active', state.pomo.speed30x);
    if (track) track.classList.toggle('is-running', state.pomo.running);
    if (laneFill) laneFill.style.transform = `scaleX(${pDone.toFixed(4)})`;
    if (expRunner) expRunner.style.transform = `translate3d(${(pDone * 100).toFixed(2)}%,0,0)`;
    if (donePct) donePct.textContent = `${Math.round(pDone * 100)}%`;
    if (runnerStatus) {
      runnerStatus.textContent = state.pomo.running
        ? (state.pomo.mode === 'focus' ? 'Đang chạy tập trung…' : 'Đang thư giãn…')
        : 'Đã tạm dừng';
    }
  }

  function updateCallDOM() {
    if (!currentPanelEl) return;
    const t = fmtMMSS(state.call.seconds);
    const cmpT = currentPanelEl.querySelector('[data-ref="call-time"]');
    const expT = currentPanelEl.querySelector('[data-ref="exp-call-time"]');
    if (cmpT) cmpT.textContent = t;
    if (expT) expT.textContent = t;

    const muteBtn = currentPanelEl.querySelector('[data-ref="mute-btn"]');
    const muteLbl = currentPanelEl.querySelector('[data-ref="mute-lbl"]');
    const spkBtn = currentPanelEl.querySelector('[data-ref="spk-btn"]');
    if (muteBtn) muteBtn.classList.toggle('active', state.call.muted);
    if (muteLbl) muteLbl.textContent = state.call.muted ? 'Đã tắt mic' : 'Tắt mic';
    if (spkBtn) spkBtn.classList.toggle('active', state.call.speaker);
  }

  function updateShelfDOM() {
    if (!currentPanelEl || currentPanelKey !== 'exp:shelf') return;
    const fCnt = currentPanelEl.querySelector('[data-ref="shelf-file-cnt"]');
    const cCnt = currentPanelEl.querySelector('[data-ref="shelf-clip-cnt"]');
    const tools = currentPanelEl.querySelector('[data-ref="shelf-tools"]');
    const body = currentPanelEl.querySelector('[data-ref="shelf-body"]');
    if (fCnt) fCnt.textContent = String(state.shelf.files.length);
    if (cCnt) cCnt.textContent = String(state.clipboardHistory.length);
    currentPanelEl.querySelectorAll('.shelf-seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.sub === state.shelf.subTab);
    });
    if (tools) tools.innerHTML = buildShelfToolsHtml();
    if (body) body.innerHTML = buildShelfBodyHtml();
  }

  function updateFaceIdDOM() {
    if (!currentPanelEl || currentPanelKey !== 'alert:faceid') return;
    currentPanelEl.classList.toggle('verified', state.faceIdVerified);
    const lbl = currentPanelEl.querySelector('[data-ref="fid-label"]');
    if (lbl) lbl.textContent = state.faceIdVerified ? 'Đã xác thực' : 'Face ID';
  }

  function updateMsgDOM() {
    if (!currentPanelEl || currentPanelKey !== 'alert:msg') return;
    const form = currentPanelEl.querySelector('[data-ref="reply-form"]');
    const btns = currentPanelEl.querySelector('[data-ref="msg-btns"]');
    const prev = currentPanelEl.querySelector('[data-ref="msg-preview"]');
    if (state.replySent) {
      if (form) form.style.display = 'none';
      if (btns) btns.style.display = 'none';
      if (prev) {
        prev.textContent = 'Đã gửi trả lời!';
        prev.style.color = '#30D158';
      }
      return;
    }
    if (form) form.style.display = state.replyOpen ? 'flex' : 'none';
    if (btns) btns.style.display = state.replyOpen ? 'none' : 'flex';
  }

  function showShelfToast(msg) {
    state.shelf.toast = msg;
    const toast = currentPanelEl && currentPanelEl.querySelector('[data-ref="shelf-toast"]');
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(state.shelf.toastTimer);
    state.shelf.toastTimer = setTimeout(() => {
      toast.classList.remove('show');
    }, 1600);
  }

  function updateStatusIndicators() {
    const formText = state.formFactor === 'notch' ? 'Notch' : 'Pill';
    const actCount = getLiveActivities().length;
    const detail = state.gameMode
      ? 'Game · Đã ẩn'
      : state.fullscreen
        ? 'Tràn màn hình'
        : state.alert
          ? 'Pop-up'
          : state.expanded
            ? 'Đang mở'
            : actCount >= 2
              ? `Split · ${actCount} hoạt động`
              : actCount === 1
                ? '1 hoạt động'
                : 'Sẵn sàng';
    statusChip.textContent = `${formText} · ${detail}`;

    document.querySelectorAll('.ft-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.form === state.formFactor);
    });
    btnHoverExpand.classList.toggle('active', state.hoverExpand);
    btnFullscreen.classList.toggle('active', state.fullscreen);
    if (btnGameMode) btnGameMode.classList.toggle('active', state.gameMode);
    if (fsLabelText) {
      fsLabelText.textContent = state.gameMode
        ? 'Chế độ chơi game — Đã ẩn hoàn toàn & chặn pop-up'
        : 'Tràn màn hình — Rê chuột lên cạnh trên để hiện Island';
    }
    if (fsExitBtn) {
      fsExitBtn.textContent = state.gameMode ? 'Thoát Game (J)' : 'Thoát Fullscreen (F)';
    }
    btnSound.classList.toggle('muted', !sfx.enabled);
    if (btnCharge) btnCharge.classList.toggle('active', state.charging);
    if (btnSilent) btnSilent.classList.toggle('muted', state.silentMode);
    if (btnRecord) btnRecord.classList.toggle('active', state.record.active);
    if (btnKbdLight) btnKbdLight.classList.toggle('active', state.kbdLevel > 0);
    if (btnAirplane) btnAirplane.classList.toggle('active', state.airplaneOn);
    if (btnNetwork) {
      btnNetwork.classList.remove('active-wifi', 'active-lan', 'active-off');
      if (state.alert && state.alert.type === 'network') {
        btnNetwork.classList.add(`active-${state.netMode}`);
      } else if (state.netMode === 'wifi') {
        btnNetwork.classList.add('active-wifi');
      } else if (state.netMode === 'lan') {
        btnNetwork.classList.add('active-lan');
      }
    }
    if (btnCaps) btnCaps.classList.toggle('active', state.capsLockOn);
    if (btnNum) btnNum.classList.toggle('active', state.numLockOn);
    if (btnLang) btnLang.classList.toggle('active', state.inputLang === 'ENG');
    if (tbLang) tbLang.textContent = state.inputLang;

    document.querySelectorAll('.tb-icon[data-action="toggle-music"]').forEach((b) =>
      b.classList.toggle('running', state.music.active)
    );
    document.querySelectorAll('.tb-icon[data-action="open-shelf"]').forEach((b) =>
      b.classList.toggle('running', state.shelf.files.length > 0)
    );
    document.querySelectorAll('.tb-icon[data-action="open-pomodoro"]').forEach((b) =>
      b.classList.toggle('running', state.pomo.active)
    );
    document.querySelectorAll('.tb-icon[data-action="open-timer"]').forEach((b) =>
      b.classList.toggle('running', state.timer.active)
    );
  }

  /* =========================================================================
     Alert Lifecycle & Auto-Dismiss Progress
     ========================================================================= */
  let alertRafId = null;

  function clearAlertTimers() {
    clearTimeout(state.alertTimerId);
    clearTimeout(state.faceIdPhaseTimer);
    clearTimeout(state.alertPhaseTimer);
    state.alertTimerId = null;
    state.faceIdPhaseTimer = null;
    state.alertPhaseTimer = null;
    if (alertRafId !== null) {
      cancelAnimationFrame(alertRafId);
      alertRafId = null;
    }
  }

  function setOverlayMode(mode) {
    state.fullscreen = mode === 'fullscreen';
    state.gameMode = mode === 'game';
    state.fsPeek = false;
    if (mode !== 'none') state.expanded = false;
    if (mode === 'game' && state.alert) dismissAlert();
    sfx.pop();
    applyLayoutAndRender(mode === 'none' ? SPRING_PRESETS.collapse : SPRING_PRESETS.hide);
  }

  function showAlert(alertObj, autoMs = 0) {
    if (state.gameMode) return;
    clearAlertTimers();
    state.alert = alertObj;
    state.replyOpen = false;
    state.replySent = false;
    state.faceIdVerified = false;
    state.alertDuration = autoMs;
    state.alertRemaining = autoMs;
    state.alertPaused = false;

    if (autoMs > 0) {
      state.alertAutoStart = performance.now();
      scheduleAlertDismiss(autoMs);
      if (['msg', 'screenshot'].includes(alertObj.type)) {
        startAlertProgressLoop();
      }
    }
    applyLayoutAndRender(SPRING_PRESETS.alert);
  }

  function scheduleAlertDismiss(ms) {
    clearTimeout(state.alertTimerId);
    state.alertTimerId = setTimeout(() => {
      dismissAlert();
    }, ms);
  }

  function pauseAlertTimer() {
    if (!state.alert || state.alertDuration <= 0 || state.alertPaused) return;
    const elapsed = performance.now() - state.alertAutoStart;
    state.alertRemaining = Math.max(400, state.alertRemaining - elapsed);
    state.alertPaused = true;
    clearTimeout(state.alertTimerId);
  }

  function resumeAlertTimer() {
    if (!state.alert || state.alertDuration <= 0 || !state.alertPaused || state.replyOpen) return;
    state.alertPaused = false;
    state.alertAutoStart = performance.now();
    scheduleAlertDismiss(state.alertRemaining);
    startAlertProgressLoop();
  }

  function startAlertProgressLoop() {
    if (alertRafId !== null) cancelAnimationFrame(alertRafId);
    const tick = () => {
      if (!state.alert || state.alertDuration <= 0) {
        alertRafId = null;
        return;
      }
      const bar = currentPanelEl && currentPanelEl.querySelector('[data-ref="alert-bar"]');
      if (bar) {
        const rem = state.alertPaused
          ? state.alertRemaining
          : Math.max(0, state.alertRemaining - (performance.now() - state.alertAutoStart));
        bar.style.transform = `scaleX(${(rem / state.alertDuration).toFixed(4)})`;
      }
      if (!state.alertPaused) {
        alertRafId = requestAnimationFrame(tick);
      } else {
        alertRafId = null;
      }
    };
    alertRafId = requestAnimationFrame(tick);
  }

  function showOrUpdateHud(alertObj, autoMs) {
    if (state.gameMode) return;
    if (state.alert && state.alert.type === alertObj.type) {
      state.alert = alertObj;
      state.alertDuration = autoMs;
      state.alertRemaining = autoMs;
      state.alertPaused = false;
      state.alertAutoStart = performance.now();
      scheduleAlertDismiss(autoMs);
      updateCurrentPanelInPlace();
      if (['msg', 'screenshot'].includes(alertObj.type)) {
        startAlertProgressLoop();
      }
      lastTarget = computeTarget();
      springs.kick();
      return;
    }
    showAlert(alertObj, autoMs);
  }

  const CLIP_SAMPLES = [
    'https://github.com/rama2555/nusa',
    'npm run tauri dev',
    'Dynamic Island 120fps',
  ];

  function adjustVolume(delta) {
    const next = Math.max(0, Math.min(1, Math.round((state.music.volume + delta) * 100) / 100));
    state.music.volume = next;
    sfx.volume = Math.max(0.12, next);
    sfx.tick();
    const volSlider = currentPanelEl && currentPanelEl.querySelector('[data-ref="vol-slider"]');
    if (volSlider) volSlider.value = String(next);
    showOrUpdateHud({ type: 'volume' }, 1800);
  }

  function adjustBrightness(delta) {
    const next = Math.max(0.2, Math.min(1, Math.round((state.brightness + delta) * 100) / 100));
    state.brightness = next;
    if (brightnessDimmer) {
      brightnessDimmer.style.opacity = ((1 - next) * 0.62).toFixed(3);
    }
    sfx.tick();
    showOrUpdateHud({ type: 'brightness' }, 1800);
  }

  function toggleCharging() {
    state.charging = !state.charging;
    if (state.charging) sfx.charge();
    else sfx.decline();
    showOrUpdateHud({ type: 'charge' }, 2600);
    updateStatusIndicators();
  }

  function makeScreenshotFile() {
    const now = new Date();
    const stamp =
      String(now.getHours()).padStart(2, '0') +
      String(now.getMinutes()).padStart(2, '0') +
      String(now.getSeconds()).padStart(2, '0');
    const name = `Screenshot_${stamp}.png`;
    const fileObj = {
      id: `shot_${Date.now()}`,
      name,
      size: 642000,
      ext: 'PNG',
      kind: 'img',
      content: `Ảnh chụp màn hình mô phỏng lúc ${now.toLocaleTimeString('vi-VN')}`,
    };
    try {
      const c = document.createElement('canvas');
      c.width = 640;
      c.height = 360;
      const g = c.getContext('2d');
      if (g) {
        const grad = g.createRadialGradient(320, 120, 20, 320, 180, 420);
        grad.addColorStop(0, '#5a38b8');
        grad.addColorStop(0.55, '#191030');
        grad.addColorStop(1, '#05030a');
        g.fillStyle = grad;
        g.fillRect(0, 0, 640, 360);
        g.fillStyle = '#000000';
        g.beginPath();
        g.roundRect(256, 14, 128, 34, 17);
        g.fill();
        g.fillStyle = 'rgba(255,255,255,0.72)';
        g.font = '600 18px system-ui, sans-serif';
        g.textAlign = 'center';
        g.fillText(`Dynamic Island · ${name}`, 320, 200);
        try {
          fileObj.dataUrl = c.toDataURL('image/png');
        } catch {
          // ignore
        }
        c.toBlob((blob) => {
          if (blob && !fileObj._deleted) {
            fileObj.blobUrl = URL.createObjectURL(blob);
            fileObj.size = blob.size;
          }
        }, 'image/png');
      }
    } catch {
      // Fallback to text content blob on download
    }
    return fileObj;
  }

  function triggerScreenshot() {
    sfx.shutter();
    if (screenshotFlash) {
      screenshotFlash.classList.remove('flashing');
      void screenshotFlash.offsetWidth;
      screenshotFlash.classList.add('flashing');
    }
    const shotFile = makeScreenshotFile();
    state.shelf.files.unshift(shotFile);
    state.lastCaptureType = 'screenshot';
    state.lastScreenshotName = shotFile.name;
    state.lastScreenshotUrl = shotFile.dataUrl || '';
    updateStatusIndicators();
    if (!prefersReducedMotion()) {
      sweepStartTime = performance.now();
    }
    showAlert({ type: 'screenshot' }, 3000);
    springs.impulse({ w: 860 });
  }

  function toggleRecordScreen() {
    if (!state.record.active) {
      state.record.active = true;
      state.record.paused = false;
      state.record.seconds = 0;
      touchActivity('record');
      state.expanded = false;
      sfx.pop();
      applyLayoutAndRender(SPRING_PRESETS.split);
      springs.impulse({ w: 260, scale: 0.14 });
    } else {
      stopRecordAndSave();
    }
  }

  function stopRecordAndSave() {
    if (!state.record.active) return;
    const durStr = fmtMMSS(state.record.seconds);
    state.record.active = false;
    state.record.paused = false;
    state.record.seconds = 0;
    if (state.activeTab === 'record') state.activeTab = 'music';
    state.expanded = false;

    const now = new Date();
    const stamp =
      String(now.getHours()).padStart(2, '0') +
      String(now.getMinutes()).padStart(2, '0') +
      String(now.getSeconds()).padStart(2, '0');
    const name = `Recording_${stamp}.mp4`;
    state.shelf.files.unshift({
      id: `rec_${Date.now()}`,
      name,
      size: 1840000 + Math.floor(Math.random() * 620000),
      ext: 'MP4',
      kind: 'doc',
      content: `Bản ghi màn hình mô phỏng (${durStr}) lúc ${now.toLocaleTimeString('vi-VN')}`,
    });
    state.lastCaptureType = 'record';
    state.lastScreenshotName = `${name} (${durStr})`;
    state.lastScreenshotUrl = '';
    sfx.connect();
    updateStatusIndicators();
    if (!prefersReducedMotion()) {
      sweepStartTime = performance.now();
    }
    showAlert({ type: 'screenshot' }, 3000);
    springs.impulse({ w: 860 });
  }

  function triggerClipboardPopup(customText) {
    let text = customText;
    if (!text) {
      text = CLIP_SAMPLES[state.clipIndex % CLIP_SAMPLES.length];
      state.clipIndex += 1;
    }
    pushClipboardHistory(text);
    state.clipPreview = text.length > 42 ? `${text.slice(0, 42)}…` : text;
    if (currentPanelKey === 'exp:shelf') updateShelfDOM();
    sfx.pop();
    showOrUpdateHud({ type: 'clipboard' }, 2400);
  }

  function toggleSilentMode() {
    state.silentMode = !state.silentMode;
    sfx.silent(state.silentMode);
    showOrUpdateHud({ type: 'silent' }, 2000);
    updateStatusIndicators();
  }

  function triggerCapsLockHud(isOn) {
    state.capsLockOn = isOn;
    sfx.tick();
    updateStatusIndicators();
    showOrUpdateHud({ type: 'capslock' }, 1500);
  }

  function triggerNumLockHud(isOn) {
    state.numLockOn = isOn;
    sfx.tick();
    updateStatusIndicators();
    showOrUpdateHud({ type: 'numlock' }, 1500);
  }

  function cycleKbdLight() {
    state.kbdLevel = (state.kbdLevel + 1) % 4;
    sfx.tick();
    updateStatusIndicators();
    showOrUpdateHud({ type: 'kbdlight' }, 1900);
  }

  function toggleAirplaneMode() {
    state.airplaneOn = !state.airplaneOn;
    if (state.airplaneOn) sfx.pop();
    else sfx.decline();
    updateStatusIndicators();
    showOrUpdateHud({ type: 'airplane' }, 2100);
  }

  function cycleNetworkMode() {
    const order = ['wifi', 'lan', 'off'];
    state.netMode = order[(order.indexOf(state.netMode) + 1) % order.length];
    if (state.netMode === 'off') sfx.decline();
    else sfx.connect();
    updateStatusIndicators();
    showOrUpdateHud({ type: 'network' }, 2200);
  }

  function toggleInputLang() {
    state.inputLang = state.inputLang === 'VIE' ? 'ENG' : 'VIE';
    sfx.pop();
    updateStatusIndicators();
    showOrUpdateHud({ type: 'lang' }, 1700);
  }

  function dismissAlert() {
    if (!state.alert) return;
    clearAlertTimers();
    state.alert = null;
    state.replyOpen = false;
    state.replySent = false;
    state.faceIdVerified = false;
    applyLayoutAndRender(SPRING_PRESETS.collapse);
  }

  /* =========================================================================
     Feature Triggers
     ========================================================================= */
  function triggerCall() {
    sfx.ring();
    showAlert({ type: 'call' }, 0);
  }

  function triggerMessage() {
    sfx.notify();
    showAlert({ type: 'msg' }, 3000);
  }

  function triggerSysPopup() {
    const variant = state.sysToggle % 2 === 0 ? 'airpods' : 'battery';
    state.sysToggle += 1;
    if (variant === 'airpods') sfx.connect();
    else sfx.decline();
    showAlert({ type: 'sys', variant }, 3000);
  }

  function triggerFaceId() {
    sfx.pop();
    showAlert({ type: 'faceid' }, 0);
    state.faceIdPhaseTimer = setTimeout(() => {
      if (!state.alert || state.alert.type !== 'faceid') return;
      state.faceIdVerified = true;
      sfx.faceId();
      updateFaceIdDOM();
      lastTarget = computeTarget();
      springs.kick();
      state.faceIdPhaseTimer = setTimeout(() => {
        if (state.alert && state.alert.type === 'faceid') {
          dismissAlert();
        }
      }, 780);
    }, 900);
  }

  function openHubTab(tab) {
    if (state.alert && state.alert.type !== 'timer-done' && state.alert.type !== 'alarm-ring') {
      dismissAlert();
    }
    if (isActivityActive(tab)) touchActivity(tab);
    state.expanded = true;
    state.activeTab = tab;
    sfx.pop();
    applyLayoutAndRender(SPRING_PRESETS.expand);
    if (tab === 'timer') syncStopwatchLoop();
  }

  function toggleMusicShortcut() {
    if (!state.music.active) {
      state.music.active = true;
      state.music.playing = true;
      touchActivity('music');
      openHubTab('music');
      return;
    }
    if (state.expanded && state.activeTab === 'music') {
      state.expanded = false;
      applyLayoutAndRender(SPRING_PRESETS.collapse);
    } else {
      openHubTab('music');
    }
  }

  function toggleMusicPlay() {
    if (!state.music.active) state.music.active = true;
    state.music.playing = !state.music.playing;
    if (state.music.playing) touchActivity('music');
    sfx.pop();
    if (currentPanelKey === 'exp:music') updateMusicDOM();
    else if (currentPanelKey === 'cmp:music') updateCompactMusicDOM();
    else applyLayoutAndRender();
  }

  function switchTrack(delta) {
    state.music.trackIndex = (state.music.trackIndex + delta + TRACKS.length) % TRACKS.length;
    state.music.elapsed = 0;
    state.music.playing = true;
    state.music.active = true;
    touchActivity('music');
    sfx.pop();
    if (currentPanelKey === 'exp:music') updateMusicDOM();
    else updateCurrentPanelInPlace();
    syncSplitBubble(computeTarget().split);
  }

  function startTimerWithSeconds(sec) {
    const clean = Math.max(5, Math.min(3600, Math.round(sec)));
    state.timer.total = clean;
    state.timer.remaining = clean;
    state.timer.lastSet = clean;
    state.timer.active = true;
    state.timer.running = true;
    touchActivity('timer');
    sfx.pop();
    if (currentPanelKey === 'exp:timer') updateTimerDOM();
    else applyLayoutAndRender();
  }

  function openTimerAction() {
    if (state.clockMode === 'countdown' && !state.timer.active) {
      state.timer.total = 300;
      state.timer.remaining = 300;
      state.timer.lastSet = 300;
      state.timer.active = true;
      state.timer.running = true;
      touchActivity('timer');
    }
    openHubTab('timer');
    syncStopwatchLoop();
  }

  function setPomoMode(modeKey, autoStart = false) {
    const m = POMO_MODES[modeKey];
    if (!m) return;
    state.pomo.mode = modeKey;
    state.pomo.total = m.duration;
    state.pomo.remaining = m.duration;
    state.pomo.running = autoStart;
    if (autoStart) state.pomo.active = true;
    if (state.pomo.active) touchActivity('pomodoro');
    sfx.pop();
    if (currentPanelKey === 'exp:pomodoro') updatePomodoroDOM();
    else applyLayoutAndRender();
  }

  function advancePomoPhase(notify = true) {
    if (state.pomo.mode === 'focus') {
      if (state.pomo.cycle >= 4) {
        state.pomo.mode = 'long';
        state.pomo.cycle = 1;
      } else {
        state.pomo.mode = 'short';
      }
      if (notify) sfx.pomodoroShift(true);
    } else {
      if (state.pomo.mode === 'short') state.pomo.cycle = Math.min(4, state.pomo.cycle + 1);
      state.pomo.mode = 'focus';
      if (notify) sfx.pomodoroShift(false);
    }
    const m = POMO_MODES[state.pomo.mode];
    state.pomo.total = m.duration;
    state.pomo.remaining = m.duration;
    state.pomo.active = true;
    touchActivity('pomodoro');
    if (currentPanelKey === 'exp:pomodoro') updatePomodoroDOM();
    else if (currentPanelKey === 'cmp:pomodoro') updateCompactPomodoroDOM();
    syncSplitBubble(computeTarget().split);
  }

  function addShelfFiles(fileList) {
    const added = Array.from(fileList);
    if (!added.length) return;
    added.forEach((f) => {
      const { ext, kind } = classifyFile(f.name);
      state.shelf.files.unshift({
        id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: f.name,
        size: f.size,
        ext,
        kind,
        blobUrl: URL.createObjectURL(f),
      });
    });
    sfx.drop();
    state.expanded = true;
    state.activeTab = 'shelf';
    applyLayoutAndRender(SPRING_PRESETS.expand);
    setTimeout(() => showShelfToast(`Đã thêm ${added.length} tệp`), 120);
  }

  function addSampleFile() {
    const samples = [
      { name: 'Thiet_ke_LiquidInk.fig', size: 4820000, content: 'File thiết kế mẫu Liquid-Ink.' },
      { name: 'Ke_hoach_2027.docx', size: 368000, content: 'Kế hoạch mẫu 2027.' },
      { name: 'Assets_Bundle.zip', size: 12400000, content: 'Gói tài nguyên mẫu.' },
      { name: 'Notes_Meeting.md', size: 8400, content: '# Ghi chú cuộc họp\n- Hoàn thành demo Dynamic Island' },
    ];
    const pick = samples[Math.floor(Math.random() * samples.length)];
    const { ext, kind } = classifyFile(pick.name);
    state.shelf.files.unshift({
      id: `s_${Date.now()}`,
      name: pick.name,
      size: pick.size,
      ext,
      kind,
      content: pick.content,
    });
    sfx.drop();
    updateShelfDOM();
    showShelfToast(`Đã thêm ${pick.name}`);
  }

  /* =========================================================================
     Scrub Bar Drag Handling
     ========================================================================= */
  function bindScrubBar(bar) {
    if (!bar) return;
    const seekAtClientX = (clientX) => {
      const rect = bar.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const track = TRACKS[state.music.trackIndex];
      state.music.elapsed = ratio * track.duration;
      updateMusicDOM();
    };
    bar.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      state.music.scrubbing = true;
      bar.setPointerCapture(e.pointerId);
      seekAtClientX(e.clientX);
    });
    bar.addEventListener('pointermove', (e) => {
      if (!state.music.scrubbing) return;
      seekAtClientX(e.clientX);
    });
    bar.addEventListener('pointerup', () => {
      state.music.scrubbing = false;
    });
  }

  /* =========================================================================
     Live 1-Second Heartbeat (Music, Call, Timer, Pomodoro, Taskbar Clock)
     ========================================================================= */
  function getHHMM(now = new Date()) {
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  }
  function updateClock() {
    const now = new Date();
    const hhmm = getHHMM(now);
    tbTime.textContent = hhmm;
    tbDate.textContent = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
    if (currentPanelEl && currentPanelKey === 'idle') {
      const idleClock = currentPanelEl.querySelector('[data-ref="idle-clock"]');
      if (idleClock && idleClock.textContent !== hhmm) idleClock.textContent = hhmm;
    }
  }
  updateClock();

  setInterval(() => {
    updateClock();

    if (state.call.active) {
      state.call.seconds += 1;
      if (currentPanelKey === 'cmp:call' || currentPanelKey === 'exp:call') updateCallDOM();
    }

    if (state.record.active && !state.record.paused) {
      state.record.seconds += 1;
      if (currentPanelKey === 'cmp:record' || currentPanelKey === 'exp:record') updateRecordDOM();
    }

    if (state.alarm.enabled && !state.alarm.ringing) {
      const now = new Date();
      const key = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}-${now.getHours()}:${now.getMinutes()}`;
      if (
        now.getHours() === state.alarm.hour &&
        now.getMinutes() === state.alarm.minute &&
        state.alarm.lastTriggeredKey !== key
      ) {
        state.alarm.lastTriggeredKey = key;
        state.alarm.ringing = true;
        sfx.timerDone();
        showAlert({ type: 'alarm-ring' }, 0);
      } else if (currentPanelEl && currentPanelKey === 'exp:timer' && state.clockMode === 'alarm') {
        const sub = currentPanelEl.querySelector('[data-ref="alarm-sub"]');
        if (sub) sub.textContent = getAlarmEtaText(state.alarm.hour, state.alarm.minute);
        const hrHand = currentPanelEl.querySelector('.alarm-hour-hand');
        const minHand = currentPanelEl.querySelector('.alarm-min-hand');
        if (hrHand) hrHand.style.transform = `rotate(${(((now.getHours() % 12) + now.getMinutes() / 60) * 30).toFixed(1)}deg)`;
        if (minHand) minHand.style.transform = `rotate(${((now.getMinutes() + now.getSeconds() / 60) * 6).toFixed(1)}deg)`;
      }
    }

    if (state.music.active && state.music.playing && !state.music.scrubbing) {
      const track = TRACKS[state.music.trackIndex];
      state.music.elapsed += 1;
      if (state.music.elapsed >= track.duration) {
        switchTrack(1);
      } else if (currentPanelKey === 'exp:music') {
        updateMusicDOM();
      }
    }

    if (state.timer.active && state.timer.running) {
      state.timer.remaining = Math.max(0, state.timer.remaining - 1);
      if (state.timer.remaining === 0) {
        state.timer.running = false;
        state.timer.active = false;
        sfx.timerDone();
        showAlert({ type: 'timer-done' }, 0);
      } else {
        if (currentPanelKey === 'exp:timer') updateTimerDOM();
        else if (currentPanelKey === 'cmp:timer') updateCompactTimerDOM();
        syncSplitBubble(computeTarget().split);
      }
    }

    if (state.pomo.active && state.pomo.running) {
      const step = state.pomo.speed30x ? 30 : 1;
      state.pomo.remaining = Math.max(0, state.pomo.remaining - step);
      if (state.pomo.remaining === 0) {
        advancePomoPhase(true);
      } else {
        if (currentPanelKey === 'exp:pomodoro') updatePomodoroDOM();
        else if (currentPanelKey === 'cmp:pomodoro') updateCompactPomodoroDOM();
        syncSplitBubble(computeTarget().split);
      }
    }
  }, 1000);

  /* =========================================================================
     Panel Click / Form Delegation
     ========================================================================= */
  islandViewport.addEventListener('submit', (e) => {
    const form = e.target.closest('[data-ref="reply-form"]');
    if (!form) return;
    e.preventDefault();
    const input = form.querySelector('.msg-reply-input');
    if (!input || !input.value.trim()) return;
    state.replySent = true;
    state.replyOpen = false;
    sfx.connect();
    applyLayoutAndRender(SPRING_PRESETS.morph);
    updateMsgDOM();
    scheduleAlertDismiss(1400);
  });

  islandViewport.addEventListener('input', (e) => {
    if (e.target.matches('[data-ref="vol-slider"]')) {
      state.music.volume = parseFloat(e.target.value);
      sfx.volume = Math.max(0.1, state.music.volume);
    }
  });

  islandViewport.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-panel-action]');
    if (!btn) return;
    e.stopPropagation();
    const action = btn.dataset.panelAction;

    switch (action) {
      case 'tab':
        openHubTab(btn.dataset.tab);
        break;
      case 'collapse':
        state.expanded = false;
        sfx.pop();
        applyLayoutAndRender(SPRING_PRESETS.collapse);
        break;
      case 'alert-dismiss':
        dismissAlert();
        break;
      case 'open-shelf-from-hud':
        state.shelf.subTab = 'files';
        dismissAlert();
        openHubTab('shelf');
        break;
      case 'record-pause':
        state.record.paused = !state.record.paused;
        sfx.pop();
        updateRecordDOM();
        syncSplitBubble(computeTarget().split);
        break;
      case 'record-stop':
        stopRecordAndSave();
        break;
      case 'clock-mode':
        state.clockMode = btn.dataset.clockMode;
        sfx.pop();
        if (currentPanelEl && currentPanelKey === 'exp:timer') {
          currentPanelEl.querySelectorAll('.clock-mode-btn').forEach((b) => {
            b.classList.toggle('active', b.dataset.clockMode === state.clockMode);
          });
          const body = currentPanelEl.querySelector('[data-ref="clock-body"]');
          if (body) body.innerHTML = buildClockModeBodyHtml();
          syncStopwatchLoop();
        }
        break;
      case 'sw-toggle':
        state.stopwatch.active = true;
        if (state.stopwatch.running) {
          state.stopwatch.elapsedMs = getLiveStopwatchMs();
          state.stopwatch.running = false;
        } else {
          state.stopwatch.startPerf = performance.now();
          state.stopwatch.running = true;
          touchActivity('stopwatch');
        }
        sfx.pop();
        if (currentPanelEl && currentPanelKey === 'exp:timer') {
          const body = currentPanelEl.querySelector('[data-ref="clock-body"]');
          if (body) body.innerHTML = buildClockModeBodyHtml();
        }
        syncStopwatchLoop();
        updateStatusIndicators();
        break;
      case 'sw-lap-reset':
        if (state.stopwatch.running) {
          const total = getLiveStopwatchMs();
          const prevSum = state.stopwatch.laps.reduce((a, b) => a + b, 0);
          state.stopwatch.laps.unshift(Math.max(10, total - prevSum));
          sfx.tick();
        } else {
          state.stopwatch.active = false;
          state.stopwatch.elapsedMs = 0;
          state.stopwatch.laps = [];
          sfx.decline();
        }
        if (currentPanelEl && currentPanelKey === 'exp:timer') {
          const body = currentPanelEl.querySelector('[data-ref="clock-body"]');
          if (body) body.innerHTML = buildClockModeBodyHtml();
        }
        updateStatusIndicators();
        break;
      case 'alarm-toggle':
        state.alarm.enabled = !state.alarm.enabled;
        state.alarm.lastTriggeredKey = '';
        sfx.pop();
        updateTimerDOM();
        break;
      case 'alarm-step-h':
        state.alarm.hour = (state.alarm.hour + Number(btn.dataset.delta) + 24) % 24;
        state.alarm.enabled = true;
        state.alarm.lastTriggeredKey = '';
        sfx.tick();
        updateTimerDOM();
        break;
      case 'alarm-step-m': {
        const nextM = state.alarm.minute + Number(btn.dataset.delta);
        if (nextM >= 60) state.alarm.hour = (state.alarm.hour + 1) % 24;
        else if (nextM < 0) state.alarm.hour = (state.alarm.hour + 23) % 24;
        state.alarm.minute = ((nextM % 60) + 60) % 60;
        state.alarm.enabled = true;
        state.alarm.lastTriggeredKey = '';
        sfx.tick();
        updateTimerDOM();
        break;
      }
      case 'alarm-preset':
        state.alarm.hour = Number(btn.dataset.h);
        state.alarm.minute = Number(btn.dataset.m);
        state.alarm.enabled = true;
        state.alarm.lastTriggeredKey = '';
        sfx.pop();
        updateTimerDOM();
        break;
      case 'alarm-test':
        state.alarm.ringing = true;
        sfx.timerDone();
        showAlert({ type: 'alarm-ring' }, 0);
        break;
      case 'alarm-snooze': {
        const now = new Date();
        now.setMinutes(now.getMinutes() + 5);
        state.alarm.hour = now.getHours();
        state.alarm.minute = now.getMinutes();
        state.alarm.enabled = true;
        state.alarm.ringing = false;
        state.alarm.lastTriggeredKey = '';
        sfx.pop();
        dismissAlert();
        break;
      }
      case 'alarm-stop':
        state.alarm.ringing = false;
        sfx.decline();
        dismissAlert();
        break;
      case 'shelf-sub':
        state.shelf.subTab = btn.dataset.sub;
        sfx.pop();
        updateShelfDOM();
        break;
      case 'clip-copy': {
        const item = state.clipboardHistory.find((c) => c.id === btn.dataset.id);
        if (!item) break;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(item.text).catch(() => {});
        }
        pushClipboardHistory(item.text);
        sfx.pop();
        updateShelfDOM();
        showShelfToast('Đã chép lại nội dung');
        break;
      }
      case 'clip-del': {
        const idx = state.clipboardHistory.findIndex((c) => c.id === btn.dataset.id);
        if (idx >= 0) {
          state.clipboardHistory.splice(idx, 1);
          sfx.decline();
          updateShelfDOM();
        }
        break;
      }
      case 'clip-clear':
        state.clipboardHistory = [];
        sfx.decline();
        updateShelfDOM();
        showShelfToast('Đã xóa lịch sử Clipboard');
        break;
      case 'call-accept':
        state.call.active = true;
        state.call.seconds = 0;
        state.call.muted = false;
        state.call.speaker = false;
        touchActivity('call');
        sfx.connect();
        dismissAlert();
        break;
      case 'call-decline':
        sfx.decline();
        dismissAlert();
        break;
      case 'call-mute':
        state.call.muted = !state.call.muted;
        sfx.pop();
        updateCallDOM();
        break;
      case 'call-speaker':
        state.call.speaker = !state.call.speaker;
        sfx.pop();
        updateCallDOM();
        break;
      case 'call-end':
        state.call.active = false;
        state.call.seconds = 0;
        if (state.activeTab === 'call') state.activeTab = 'music';
        state.expanded = false;
        sfx.decline();
        applyLayoutAndRender(SPRING_PRESETS.collapse);
        break;
      case 'msg-reply-open':
        state.replyOpen = true;
        pauseAlertTimer();
        applyLayoutAndRender(SPRING_PRESETS.expand);
        updateMsgDOM();
        setTimeout(() => {
          const inp = currentPanelEl && currentPanelEl.querySelector('.msg-reply-input');
          if (inp) inp.focus();
        }, 90);
        break;
      case 'music-play':
        toggleMusicPlay();
        break;
      case 'music-prev':
        switchTrack(-1);
        break;
      case 'music-next':
        switchTrack(1);
        break;
      case 'music-airplay':
        sfx.connect();
        showAlert({ type: 'sys', variant: 'airpods' }, 2800);
        break;
      case 'timer-set':
        startTimerWithSeconds(Number(btn.dataset.sec));
        break;
      case 'timer-add': {
        const delta = Number(btn.dataset.sec);
        const next = Math.max(10, Math.min(3600, state.timer.remaining + delta));
        state.timer.remaining = next;
        state.timer.total = Math.max(state.timer.total, next);
        sfx.pop();
        updateTimerDOM();
        break;
      }
      case 'timer-toggle':
        if (!state.timer.active) {
          startTimerWithSeconds(state.timer.remaining || 300);
        } else {
          state.timer.running = !state.timer.running;
          if (state.timer.running) touchActivity('timer');
          sfx.pop();
          updateTimerDOM();
        }
        break;
      case 'timer-cancel':
        state.timer.active = false;
        state.timer.running = false;
        state.timer.remaining = state.timer.lastSet;
        state.timer.total = state.timer.lastSet;
        sfx.decline();
        updateTimerDOM();
        updateStatusIndicators();
        break;
      case 'timer-repeat':
        dismissAlert();
        startTimerWithSeconds(state.timer.lastSet || 15);
        break;
      case 'timer-stop-alarm':
        sfx.decline();
        dismissAlert();
        break;
      case 'pomo-mode':
        setPomoMode(btn.dataset.mode, state.pomo.running);
        break;
      case 'pomo-toggle':
        state.pomo.active = true;
        state.pomo.running = !state.pomo.running;
        if (state.pomo.running) touchActivity('pomodoro');
        sfx.pop();
        updatePomodoroDOM();
        updateStatusIndicators();
        break;
      case 'pomo-reset': {
        const m = POMO_MODES[state.pomo.mode];
        state.pomo.active = false;
        state.pomo.running = false;
        state.pomo.remaining = m.duration;
        state.pomo.total = m.duration;
        sfx.pop();
        updatePomodoroDOM();
        updateStatusIndicators();
        break;
      }
      case 'pomo-speed':
        state.pomo.speed30x = !state.pomo.speed30x;
        sfx.pop();
        updatePomodoroDOM();
        break;
      case 'pomo-skip':
        advancePomoPhase(true);
        break;
      case 'shelf-pick':
        fileInput.click();
        break;
      case 'shelf-sample':
        addSampleFile();
        break;
      case 'shelf-clear':
        state.shelf.files.forEach((f) => {
          f._deleted = true;
          if (f.blobUrl) URL.revokeObjectURL(f.blobUrl);
        });
        state.shelf.files = [];
        sfx.decline();
        updateShelfDOM();
        showShelfToast('Đã dọn sạch Shelf');
        break;
      case 'shelf-dl': {
        const file = state.shelf.files.find((f) => f.id === btn.dataset.id);
        if (!file) break;
        const a = document.createElement('a');
        if (file.blobUrl || file.dataUrl) {
          a.href = file.blobUrl || file.dataUrl;
        } else {
          const blob = new Blob([file.content || file.name], { type: 'text/plain;charset=utf-8' });
          a.href = URL.createObjectURL(blob);
          setTimeout(() => URL.revokeObjectURL(a.href), 1500);
        }
        a.download = file.name;
        a.click();
        showShelfToast(`Đang tải ${file.name}`);
        break;
      }
      case 'shelf-copy': {
        const file = state.shelf.files.find((f) => f.id === btn.dataset.id);
        if (!file) break;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(file.name).catch(() => {});
        }
        if (state.expanded) {
          pushClipboardHistory(file.name);
          sfx.pop();
          updateShelfDOM();
          showShelfToast('Đã chép tên tệp');
        } else {
          triggerClipboardPopup(file.name);
        }
        break;
      }
      case 'shelf-del': {
        const idx = state.shelf.files.findIndex((f) => f.id === btn.dataset.id);
        if (idx >= 0) {
          const [removed] = state.shelf.files.splice(idx, 1);
          removed._deleted = true;
          if (removed.blobUrl) URL.revokeObjectURL(removed.blobUrl);
          sfx.decline();
          updateShelfDOM();
          showShelfToast('Đã xóa tệp');
        }
        break;
      }
    }
  });

  /* =========================================================================
     Island Click / Hover / Press / Split Satellite Interaction
     ========================================================================= */
  islandHit.addEventListener('click', (e) => {
    if (e.target.closest('[data-panel-action]') || e.target.closest('.scrub-bar') || e.target.closest('.vol-slider') || e.target.closest('.msg-reply-input')) {
      return;
    }
    if (state.alert || state.dragActive) return;

    if (!state.expanded) {
      const activities = getLiveActivities();
      state.activeTab = activities.length > 0 ? activities[0] : 'music';
      state.expanded = true;
      sfx.pop();
      applyLayoutAndRender(SPRING_PRESETS.expand);
    } else {
      state.expanded = false;
      sfx.pop();
      applyLayoutAndRender(SPRING_PRESETS.collapse);
    }
  });

  islandHit.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button, input, .scrub-bar')) return;
    state.pressed = true;
    springs.set({ scale: 0.97 }, SPRING_PRESETS.peek);
  });

  window.addEventListener('pointerup', () => {
    if (!state.pressed) return;
    state.pressed = false;
    const t = computeTarget();
    springs.set({ scale: t.scale }, SPRING_PRESETS.peek);
  });

  let hoverOpenTimer = null;
  let slimHideTimer = null;
  let autoCollapseTimer = null;
  const HOVER_RETURN_MS = 1500;

  function scheduleAutoCollapse() {
    clearTimeout(autoCollapseTimer);
    if (!state.expanded || state.dragActive || state.alert) return;
    autoCollapseTimer = setTimeout(() => {
      if (state.hovered || !state.expanded || state.dragActive || state.alert) return;
      const activeEl = document.activeElement;
      if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')) return;
      state.expanded = false;
      applyLayoutAndRender(SPRING_PRESETS.collapse);
    }, HOVER_RETURN_MS);
  }

  islandHit.addEventListener('pointerenter', () => {
    state.hovered = true;
    clearTimeout(slimHideTimer);
    clearTimeout(autoCollapseTimer);
    if ((state.slimBar || state.fullscreen) && !state.slimHover && !state.gameMode) {
      state.slimHover = true;
      applyLayoutAndRender(SPRING_PRESETS.peek);
      return;
    }
    if (state.alert) pauseAlertTimer();
    const t = computeTarget();
    springs.set({ scale: t.scale }, SPRING_PRESETS.peek);

    if (state.hoverExpand && !state.expanded && !state.alert && !state.fullscreen && !state.gameMode) {
      clearTimeout(hoverOpenTimer);
      hoverOpenTimer = setTimeout(() => {
        if (!state.hovered || state.expanded || state.alert) return;
        const activities = getLiveActivities();
        state.activeTab = activities.length > 0 ? activities[0] : 'music';
        state.expanded = true;
        applyLayoutAndRender(SPRING_PRESETS.expand);
      }, 220);
    }
  });

  let fsHideTimer = null;
  islandHit.addEventListener('pointerleave', (e) => {
    state.hovered = false;
    clearTimeout(hoverOpenTimer);
    if (state.alert) resumeAlertTimer();
    const to = e.relatedTarget;
    if (to && (to === splitHit || to === fsPeekStrip || splitHit.contains(to))) {
      return;
    }
    if (state.expanded) {
      scheduleAutoCollapse();
      return;
    }
    if ((state.slimBar || state.fullscreen) && state.slimHover && !state.expanded) {
      clearTimeout(slimHideTimer);
      slimHideTimer = setTimeout(() => {
        if (!state.hovered && (state.slimBar || state.fullscreen) && state.slimHover && !state.expanded) {
          state.slimHover = false;
          applyLayoutAndRender(SPRING_PRESETS.collapse);
        }
      }, HOVER_RETURN_MS);
    }
    if (state.fullscreen && state.fsPeek && !state.expanded) {
      clearTimeout(fsHideTimer);
      fsHideTimer = setTimeout(() => {
        if (!state.hovered && state.fullscreen && state.fsPeek && !state.expanded) {
          state.fsPeek = false;
          const t = computeTarget();
          springs.set({ scale: t.scale, hideY: t.hideY }, SPRING_PRESETS.peek);
        }
      }, HOVER_RETURN_MS);
      return;
    }
    const t = computeTarget();
    springs.set({ scale: t.scale, hideY: t.hideY }, SPRING_PRESETS.peek);
  });

  splitHit.addEventListener('pointerenter', () => {
    clearTimeout(fsHideTimer);
    clearTimeout(autoCollapseTimer);
    clearTimeout(slimHideTimer);
  });

  splitHit.addEventListener('pointerleave', (e) => {
    const to = e.relatedTarget;
    if (to && (to === islandHit || islandHit.contains(to) || to === fsPeekStrip)) return;
    if (state.fullscreen && state.fsPeek && !state.expanded) {
      clearTimeout(fsHideTimer);
      fsHideTimer = setTimeout(() => {
        if (!state.hovered && state.fullscreen && state.fsPeek && !state.expanded) {
          state.fsPeek = false;
          const t = computeTarget();
          springs.set({ scale: t.scale, hideY: t.hideY }, SPRING_PRESETS.peek);
        }
      }, 140);
    }
  });

  // Mouse wheel over compact/idle Island adjusts Volume HUD (macOS/Nusa feel!)
  islandHit.addEventListener(
    'wheel',
    (e) => {
      if (state.expanded || state.dragActive || state.fullscreen || state.gameMode) return;
      if (state.alert && state.alert.type !== 'volume') return;
      e.preventDefault();
      adjustVolume(e.deltaY < 0 ? 0.08 : -0.08);
    },
    { passive: false }
  );

  // Single click swaps satellite activity into Main Pill with bouncy iOS spring overshoot
  splitHit.addEventListener('click', (e) => {
    e.stopPropagation();
    const splitType = computeTarget().split;
    if (!splitType) return;
    touchActivity(splitType);
    state.activeTab = splitType;
    state.expanded = false;
    sfx.pop();
    applyLayoutAndRender(SPRING_PRESETS.splitSwap);
    springs.impulse({
      splitOffset: -280,
      mainX: 110,
      w: -220,
      scale: -0.32,
      splitSize: -240,
    });
    syncStopwatchLoop();
  });

  fsPeekStrip.addEventListener('pointerenter', () => {
    if (!state.fullscreen || state.gameMode) return;
    state.fsPeek = true;
    applyLayoutAndRender(SPRING_PRESETS.peek);
  });

  /* =========================================================================
     Control Deck + Taskbar + Form Toggle Wiring
     ========================================================================= */
  document.addEventListener('click', (e) => {
    const formBtn = e.target.closest('.ft-btn[data-form]');
    if (formBtn) {
      state.formFactor = formBtn.dataset.form;
      sfx.pop();
      applyLayoutAndRender(SPRING_PRESETS.morph);
      return;
    }

    const deckBtn = e.target.closest('[data-action]');
    if (!deckBtn) return;
    const action = deckBtn.dataset.action;

    switch (action) {
      case 'notify-call':
        triggerCall();
        break;
      case 'notify-msg':
        triggerMessage();
        break;
      case 'notify-sys':
        triggerSysPopup();
        break;
      case 'notify-faceid':
        triggerFaceId();
        break;
      case 'cycle-kbd-light':
        cycleKbdLight();
        break;
      case 'toggle-airplane':
        toggleAirplaneMode();
        break;
      case 'cycle-network':
        cycleNetworkMode();
        break;
      case 'toggle-capslock':
        triggerCapsLockHud(!state.capsLockOn);
        break;
      case 'toggle-numlock':
        triggerNumLockHud(!state.numLockOn);
        break;
      case 'toggle-input-lang':
        toggleInputLang();
        break;
      case 'toggle-music':
        toggleMusicShortcut();
        break;
      case 'open-shelf':
        openHubTab('shelf');
        break;
      case 'open-pomodoro':
        if (!state.pomo.active) {
          state.pomo.active = true;
          state.pomo.running = true;
          touchActivity('pomodoro');
        }
        openHubTab('pomodoro');
        break;
      case 'open-timer':
        openTimerAction();
        break;
      case 'vol-down':
        adjustVolume(-0.1);
        break;
      case 'vol-up':
        adjustVolume(0.1);
        break;
      case 'bright-down':
        adjustBrightness(-0.1);
        break;
      case 'bright-up':
        adjustBrightness(0.1);
        break;
      case 'toggle-charge':
        toggleCharging();
        break;
      case 'take-screenshot':
        triggerScreenshot();
        break;
      case 'toggle-record':
        toggleRecordScreen();
        break;
      case 'notify-clipboard':
        triggerClipboardPopup();
        break;
      case 'toggle-silent':
        toggleSilentMode();
        break;
      case 'toggle-hover-expand':
        state.hoverExpand = !state.hoverExpand;
        sfx.pop();
        updateStatusIndicators();
        break;
      case 'toggle-fullscreen':
        setOverlayMode(state.fullscreen ? 'none' : 'fullscreen');
        break;
      case 'toggle-game-mode':
        setOverlayMode(state.gameMode ? 'none' : 'game');
        break;
      case 'toggle-sound':
        sfx.enabled = !sfx.enabled;
        if (sfx.enabled) sfx.pop();
        updateStatusIndicators();
        break;
    }
  });

  fsExitBtn.addEventListener('click', () => {
    setOverlayMode('none');
  });

  fileInput.addEventListener('change', (e) => {
    if (e.target.files && e.target.files.length) {
      addShelfFiles(e.target.files);
      e.target.value = '';
    }
  });

  /* =========================================================================
     Real HTML5 Drag & Drop Anywhere on Viewport
     ========================================================================= */
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types).includes('Files')) return;
    e.preventDefault();
    dragDepth += 1;
    if (state.gameMode) return;
    if (!state.dragActive) {
      state.dragActive = true;
      applyLayoutAndRender(SPRING_PRESETS.expand);
    }
  });
  window.addEventListener('dragover', (e) => {
    if (state.dragActive) e.preventDefault();
  });
  window.addEventListener('dragleave', () => {
    if (!state.dragActive) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) {
      state.dragActive = false;
      applyLayoutAndRender(SPRING_PRESETS.collapse);
    }
  });
  window.addEventListener('drop', (e) => {
    if (!state.dragActive) return;
    e.preventDefault();
    dragDepth = 0;
    state.dragActive = false;
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
      addShelfFiles(e.dataTransfer.files);
    } else {
      applyLayoutAndRender(SPRING_PRESETS.collapse);
    }
  });

  /* =========================================================================
     Click Outside Expanded Island to Collapse
     ========================================================================= */
  document.addEventListener('pointerdown', (e) => {
    if (!state.expanded) return;
    if (e.target.closest('#island-hit, #split-hit, .control-deck, .win-taskbar')) return;
    state.expanded = false;
    applyLayoutAndRender(SPRING_PRESETS.collapse);
  });

  /* =========================================================================
     Real Document Copy Listener (Clipboard HUD)
     ========================================================================= */
  document.addEventListener('copy', () => {
    const sel = window.getSelection ? String(window.getSelection()).trim() : '';
    triggerClipboardPopup(sel || 'Nội dung đã sao chép');
  });

  /* =========================================================================
     Keyboard Shortcuts
     ========================================================================= */
  document.addEventListener('keydown', (e) => {
    if (e.key === 'CapsLock' && !e.repeat) {
      const isOn = e.getModifierState ? e.getModifierState('CapsLock') : !state.capsLockOn;
      triggerCapsLockHud(isOn);
      return;
    }
    if (e.key === 'NumLock' && !e.repeat) {
      const isOn = e.getModifierState ? e.getModifierState('NumLock') : !state.numLockOn;
      triggerNumLockHud(isOn);
      return;
    }
    if (e.code === 'Space' && (e.metaKey || e.altKey)) {
      e.preventDefault();
      toggleInputLang();
      return;
    }

    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') {
      if (e.key === 'Escape') {
        dismissAlert();
      }
      return;
    }

    if (e.key === '1') triggerCall();
    else if (e.key === '2') triggerMessage();
    else if (e.key === '3') triggerSysPopup();
    else if (e.key === '4') triggerFaceId();
    else if (e.key.toLowerCase() === 'b' && !e.ctrlKey && !e.metaKey) cycleKbdLight();
    else if (e.key.toLowerCase() === 'a' && !e.ctrlKey && !e.metaKey) toggleAirplaneMode();
    else if (e.key.toLowerCase() === 'w' && !e.ctrlKey && !e.metaKey) cycleNetworkMode();
    else if (e.key.toLowerCase() === 'u' && !e.ctrlKey && !e.metaKey) triggerNumLockHud(!state.numLockOn);
    else if (e.key.toLowerCase() === 'g' && !e.ctrlKey && !e.metaKey) toggleInputLang();
    else if (e.key === '-') adjustVolume(-0.1);
    else if (e.key === '=' || e.key === '+') adjustVolume(0.1);
    else if (e.key === '[') adjustBrightness(-0.1);
    else if (e.key === ']') adjustBrightness(0.1);
    else if (e.key.toLowerCase() === 'c' && !e.ctrlKey && !e.metaKey) toggleCharging();
    else if (e.key.toLowerCase() === 'k') triggerScreenshot();
    else if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey) toggleRecordScreen();
    else if (e.key.toLowerCase() === 'v' && !e.ctrlKey && !e.metaKey) triggerClipboardPopup();
    else if (e.key.toLowerCase() === 'd') toggleSilentMode();
    else if (e.code === 'Space') {
      e.preventDefault();
      if (!state.music.active) {
        state.music.active = true;
        state.music.playing = true;
        touchActivity('music');
        applyLayoutAndRender(SPRING_PRESETS.morph);
      } else {
        toggleMusicPlay();
      }
    } else if (e.key.toLowerCase() === 'm') toggleMusicShortcut();
    else if (e.key.toLowerCase() === 's') openHubTab('shelf');
    else if (e.key.toLowerCase() === 'p') {
      if (!state.pomo.active) {
        state.pomo.active = true;
        state.pomo.running = true;
        touchActivity('pomodoro');
      }
      openHubTab('pomodoro');
    } else if (e.key.toLowerCase() === 't') openTimerAction();
    else if (e.key.toLowerCase() === 'f') {
      setOverlayMode(state.fullscreen ? 'none' : 'fullscreen');
    } else if (e.key.toLowerCase() === 'h' && !e.ctrlKey && !e.metaKey) {
      state.slimBar = !state.slimBar;
      state.slimHover = false;
      if (state.slimBar) state.expanded = false;
      sfx.pop();
      applyLayoutAndRender(SPRING_PRESETS.collapse);
    } else if (e.key.toLowerCase() === 'j') {
      setOverlayMode(state.gameMode ? 'none' : 'game');
    } else if (e.key.toLowerCase() === 'n') {
      state.formFactor = state.formFactor === 'pill' ? 'notch' : 'pill';
      sfx.pop();
      applyLayoutAndRender(SPRING_PRESETS.morph);
    } else if (e.key === 'Escape') {
      if (state.alert) dismissAlert();
      else if (state.expanded) {
        state.expanded = false;
        applyLayoutAndRender(SPRING_PRESETS.collapse);
      } else if (state.fullscreen || state.gameMode) {
        setOverlayMode('none');
      }
    }
  });

  /* =========================================================================
     Desktop Bridge API (used by ui/tauri-bridge.js when running inside Tauri)
     ========================================================================= */
  window.__islandAPI = {
    state,
    sfx,
    getHitTargets: () => ({ islandHit, splitHit }),
    getLiveHitRects: () => {
      if (!islandStage) return [];
      const sr = islandStage.getBoundingClientRect();
      const k = sr.width / STAGE_W;
      const out = [];
      if (lastLiveBounds.main) {
        const m = lastLiveBounds.main;
        out.push({
          x: sr.left + m.x * k,
          y: sr.top + m.y * k,
          w: m.w * k,
          h: m.h * k,
        });
      }
      if (lastLiveBounds.sat) {
        const st = lastLiveBounds.sat;
        out.push({
          x: sr.left + st.x * k,
          y: sr.top + st.y * k,
          w: st.w * k,
          h: st.h * k,
        });
      }
      return out;
    },
    applyLayoutAndRender,
    updateStatusIndicators,
    showOrUpdateHud,
    showAlert,
    setOverlayMode,
    openHubTab,
    openTimerAction,
    triggerCapsLockHud,
    triggerNumLockHud,
    touchActivity,
    updateMusicDOM,
    updateCompactMusicDOM,
    setWeather(temp, label) {
      state.weather = { temp, label };
      if (currentPanelEl && currentPanelKey === 'idle') {
        const wrap = currentPanelEl.querySelector('[data-ref="idle-weather"]');
        const t = currentPanelEl.querySelector('[data-ref="idle-temp"]');
        if (wrap) wrap.title = `${temp}°C · ${label}`;
        if (t) t.textContent = `${temp}°`;
      }
    },
    setRealKbdLight(level) {
      state.kbdLevel = Math.max(0, Math.min(3, Number(level) || 0));
      if (state.kbdLevel > 0) sfx.tick();
      else sfx.decline();
      updateStatusIndicators();
      showOrUpdateHud({ type: 'kbdlight' }, 1900);
    },
    setRealInputLang(lang) {
      state.inputLang = lang === 'VIE' ? 'VIE' : 'ENG';
      sfx.pop();
      updateStatusIndicators();
      showOrUpdateHud({ type: 'lang' }, 1700);
    },
    setRealVolume(level, muted) {
      const pct = Math.max(0, Math.min(100, Number(level) || 0));
      state.music.volume = pct / 100;
      state.music.muted = Boolean(muted);
      showOrUpdateHud({ type: 'volume' }, 1800);
    },
    setRealPower(charging, percent) {
      state.charging = Boolean(charging);
      state.battery = Math.max(0, Math.min(100, Number(percent) || 0));
      if (state.charging) sfx.charge();
      else sfx.decline();
      updateStatusIndicators();
      showOrUpdateHud({ type: 'charge' }, 2600);
    },
    setRealLowBattery(percent) {
      state.battery = Math.max(0, Math.min(100, Number(percent) || 0));
      showOrUpdateHud({ type: 'sys', variant: 'battery' }, 3000);
    },
    setRealNetwork(mode) {
      if (!['wifi', 'lan', 'off'].includes(mode)) return;
      state.netMode = mode;
      if (mode === 'off') sfx.decline();
      else sfx.connect();
      updateStatusIndicators();
      showOrUpdateHud({ type: 'network' }, 2200);
    },
    setRealMedia(payload) {
      if (!payload) return;
      if (!payload.active) {
        if (state.music.active) {
          state.music.active = false;
          state.music.playing = false;
          updateStatusIndicators();
          applyLayoutAndRender(SPRING_PRESETS.collapse);
        }
        return;
      }
      state.music.trackIndex = 0;
      const track = TRACKS[0];
      if (!state.music._demoArt) state.music._demoArt = track.art;
      if (payload.title) track.title = payload.title;
      track.artist = payload.artist || 'Đang phát trên Windows';
      if (payload.track_changed) {
        track.art = payload.thumbnail || state.music._demoArt;
      }
      if (typeof payload.duration === 'number' && payload.duration > 0) {
        track.duration = payload.duration;
      }
      if (typeof payload.position === 'number') {
        state.music.elapsed = Math.min(track.duration || payload.position, Math.max(0, payload.position));
      }
      state.music.active = true;
      state.music.playing = Boolean(payload.playing);
      touchActivity('music');
      updateStatusIndicators();
      if (currentPanelKey === 'exp:music') updateMusicDOM();
      else if (currentPanelKey === 'cmp:music') updateCompactMusicDOM();
      else if (payload.track_changed || !currentPanelKey.includes('music')) applyLayoutAndRender(SPRING_PRESETS.morph);
    },
    setRealBrightness(level) {
      const pct = Math.max(0, Math.min(100, Number(level) || 0));
      state.brightness = pct / 100;
      showOrUpdateHud({ type: 'brightness' }, 1800);
    },
    setRealBluetooth(payload) {
      if (!payload || !payload.name) return;
      const isUpdateSame = Boolean(
        state.alert &&
        state.alert.type === 'sys' &&
        state.alert.variant === 'airpods' &&
        state.alert.deviceName === payload.name
      );
      if (!isUpdateSame) {
        if (payload.connected) sfx.connect();
        else sfx.decline();
      }
      // Force fresh render so newly arrived HFP battery % replaces "Đã kết nối"
      currentPanelKey = null;
      showAlert({
        type: 'sys',
        variant: 'airpods',
        deviceName: payload.name,
        connected: Boolean(payload.connected),
        battery: typeof payload.battery === 'number' ? payload.battery : null,
      }, 3000);
    },
    pushRealShelfFiles(files) {
      if (!Array.isArray(files) || !files.length) return;
      files.forEach((f) => {
        if (!f || !f.name) return;
        const isImg = f.mime && f.mime.startsWith('image/');
        state.shelf.files.unshift({
          id: `real-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: f.name,
          size: Number(f.size) || 0,
          type: f.mime || 'application/octet-stream',
          ext: (f.ext || '').toUpperCase() || 'FILE',
          kind: isImg ? 'image' : (f.mime && f.mime.startsWith('video/') ? 'video' : 'file'),
          dataUrl: f.data_url || '',
          blobUrl: '',
          path: f.path || '',
        });
      });
      sfx.drop();
      state.dragActive = false;
      state.activeTab = 'shelf';
      state.expanded = true;
      updateStatusIndicators();
      if (currentPanelKey === 'exp:shelf') updateShelfDOM();
      else applyLayoutAndRender(SPRING_PRESETS.expand);
    },
    setDragActive(active) {
      if (state.gameMode) return;
      const next = Boolean(active);
      if (state.dragActive === next) return;
      state.dragActive = next;
      applyLayoutAndRender(next ? SPRING_PRESETS.expand : SPRING_PRESETS.collapse);
    },
    triggerRealScreenshot(payload) {
      if (state.gameMode) return;
      sfx.shutter();
      const name = (payload && payload.name) || 'Screenshot.png';
      if (payload && payload.file) {
        const f = payload.file;
        state.shelf.files.unshift({
          id: `shot-${Date.now()}`,
          name: f.name,
          size: Number(f.size) || 0,
          type: f.mime || 'image/png',
          ext: (f.ext || 'png').toUpperCase(),
          kind: 'image',
          dataUrl: f.data_url || '',
          blobUrl: '',
          path: f.path || '',
        });
      }
      state.lastCaptureType = 'screenshot';
      state.lastScreenshotName = name;
      state.lastScreenshotUrl = (payload && payload.file && payload.file.data_url) || '';
      updateStatusIndicators();
      if (!prefersReducedMotion()) sweepStartTime = performance.now();
      showAlert({ type: 'screenshot' }, 3000);
      springs.impulse({ w: 860 });
    },
    setRealRecordState(payload) {
      if (!payload || state.gameMode) return;
      if (payload.active) {
        state.record.active = true;
        state.record.paused = false;
        state.record.seconds = 0;
        touchActivity('record');
        updateStatusIndicators();
        applyLayoutAndRender(SPRING_PRESETS.morph);
      } else {
        state.record.active = false;
        state.record.paused = false;
        if (payload.file) {
          const f = payload.file;
          state.shelf.files.unshift({
            id: `rec-${Date.now()}`,
            name: f.name,
            size: Number(f.size) || 0,
            type: f.mime || 'video/mp4',
            ext: (f.ext || 'mp4').toUpperCase(),
            kind: 'video',
            dataUrl: '',
            blobUrl: '',
            path: f.path || '',
          });
        }
        state.lastCaptureType = 'record';
        state.lastScreenshotName = payload.name || 'Recording.mp4';
        updateStatusIndicators();
        showAlert({ type: 'screenshot' }, 3000);
        springs.impulse({ w: 820 });
      }
    },
    toggleSlimBar() {
      state.slimBar = !state.slimBar;
      state.slimHover = false;
      if (state.slimBar) state.expanded = false;
      sfx.pop();
      applyLayoutAndRender(SPRING_PRESETS.collapse);
    },
    setScale(factor) {
      const s = Math.max(0.7, Math.min(1.35, Number(factor) || 1));
      document.documentElement.style.setProperty('--island-scale', String(s));
      try { localStorage.setItem('islandScale', String(s)); } catch (_) {}
      sfx.tick();
    },
    toggleFormFactor() {
      state.formFactor = state.formFactor === 'pill' ? 'notch' : 'pill';
      sfx.pop();
      applyLayoutAndRender(SPRING_PRESETS.morph);
    },
    toggleHoverExpand() {
      state.hoverExpand = !state.hoverExpand;
      sfx.pop();
      updateStatusIndicators();
    },
    toggleSound() {
      sfx.enabled = !sfx.enabled;
      if (sfx.enabled) sfx.pop();
      updateStatusIndicators();
    },
  };

  /* =========================================================================
     Initial Boot — Idle Pill with 0.9s Apple Purple-Silver Rim Reveal Sweep
     ========================================================================= */
  applyLayoutAndRender();
  if (!prefersReducedMotion()) {
    springs.kick();
  }
})();
