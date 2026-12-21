(() => {
  'use strict';

  const tauri = window.__TAURI__;
  const api = window.__islandAPI;
  if (!tauri || !api) return;

  const { invoke } = tauri.core;
  const { listen } = tauri.event;

  // Restore saved scale (75% .. 130%)
  try {
    const saved = parseFloat(localStorage.getItem('islandScale') || '1');
    if (Number.isFinite(saved) && saved >= 0.7 && saved <= 1.35) {
      document.documentElement.style.setProperty('--island-scale', String(saved));
    }
  } catch (_) {}

  // 1. Live hit-rect sync using exact Canvas silhouette bounds (NOT clip-path element box!)
  //    so 100% of transparent area outside the pill passes mouse clicks straight through.
  const { islandHit } = api.getHitTargets();
  let lastSig = '';
  function syncHitRects() {
    const inSlimCollapsed = Boolean(
      (api.state.slimBar || api.state.fullscreen) &&
      !api.state.slimHover &&
      !api.state.fsPeek &&
      !api.state.expanded &&
      !api.state.alert &&
      !api.state.dragActive &&
      !api.state.gameMode
    );
    const live = api.getLiveHitRects ? api.getLiveHitRects() : [];
    const rects = live.map((r) => {
      if (inSlimCollapsed) {
        return { x: Math.round(r.x), y: 0, w: Math.round(r.w), h: 6 };
      }
      return {
        x: Math.round(r.x - 2),
        y: Math.max(0, Math.round(r.y - 2)),
        w: Math.round(r.w + 4),
        h: Math.round(r.h + 4),
      };
    });
    const peek = inSlimCollapsed;
    const gm = Boolean(api.state.gameMode);
    const sig = JSON.stringify([rects, peek, gm]);
    if (sig === lastSig) return;
    lastSig = sig;
    invoke('update_hit_rects', {
      rects,
      fullscreenPeekZone: peek,
      gameMode: gm,
    }).catch(() => {});
  }
  setInterval(syncHitRects, 55);
  syncHitRects();

  // 2. Wire System Tray menu events
  listen('island://tray', ({ payload }) => {
    const action = payload && payload.action;
    if (!action) return;
    if (action.startsWith('scale-')) {
      const pct = parseInt(action.replace('scale-', ''), 10);
      if (Number.isFinite(pct)) api.setScale(pct / 100);
      return;
    }
    switch (action) {
      case 'toggle-form':
        api.toggleFormFactor();
        break;
      case 'toggle-slim':
        api.toggleSlimBar();
        break;
      case 'toggle-hover':
        api.toggleHoverExpand();
        break;
      case 'toggle-sound':
        api.toggleSound();
        break;
      case 'open-music':
        api.openHubTab('music');
        break;
      case 'open-shelf':
        api.openHubTab('shelf');
        break;
      case 'open-pomodoro':
        if (!api.state.pomo.active) {
          api.state.pomo.active = true;
          api.state.pomo.running = true;
          api.touchActivity('pomodoro');
        }
        api.openHubTab('pomodoro');
        break;
      case 'open-timer':
        api.openTimerAction();
        break;
      case 'toggle-game':
        api.setOverlayMode(api.state.gameMode ? 'none' : 'game');
        break;
    }
  });

  // 3. Wire real Windows hardware & OS sensors from Rust backend
  listen('island://kbd-light', ({ payload }) => {
    if (payload) api.setRealKbdLight(payload.level);
  });
  listen('island://brightness', ({ payload }) => {
    if (payload) api.setRealBrightness(payload.level);
  });
  listen('island://bluetooth', ({ payload }) => {
    if (payload) api.setRealBluetooth(payload);
  });
  listen('island://capslock', ({ payload }) => {
    if (payload) api.triggerCapsLockHud(Boolean(payload.on));
  });
  listen('island://numlock', ({ payload }) => {
    if (payload) api.triggerNumLockHud(Boolean(payload.on));
  });
  listen('island://lang', ({ payload }) => {
    if (payload && payload.lang) api.setRealInputLang(payload.lang);
  });
  listen('island://volume', ({ payload }) => {
    if (payload) api.setRealVolume(payload.level, payload.muted);
  });
  listen('island://power', ({ payload }) => {
    if (payload) api.setRealPower(payload.charging, payload.percent);
  });
  listen('island://low-battery', ({ payload }) => {
    if (payload) api.setRealLowBattery(payload.percent);
  });
  listen('island://network', ({ payload }) => {
    if (payload && payload.mode) api.setRealNetwork(payload.mode);
  });
  listen('island://overlay-state', ({ payload }) => {
    if (payload && payload.mode) api.setOverlayMode(payload.mode);
  });
  listen('island://media', ({ payload }) => {
    if (payload) api.setRealMedia(payload);
  });
  listen('island://screenshot', ({ payload }) => {
    if (payload) api.triggerRealScreenshot(payload);
  });
  listen('island://record-state', ({ payload }) => {
    if (payload) api.setRealRecordState(payload);
  });

  // 4. Native Tauri v2 Drag & Drop events into Shelf
  listen('island://drag-enter', () => api.setDragActive(true));
  listen('island://drag-leave', () => api.setDragActive(false));
  listen('island://drag-drop', ({ payload }) => api.pushRealShelfFiles(payload));

  // 5. Forward mouse wheel volume & music controls back to Windows
  document.addEventListener(
    'click',
    (e) => {
      const btn = e.target.closest('[data-panel-action]');
      if (!btn) return;
      const act = btn.dataset.panelAction;
      if (act === 'music-play') invoke('media_action', { action: 'toggle' }).catch(() => {});
      else if (act === 'music-next') invoke('media_action', { action: 'next' }).catch(() => {});
      else if (act === 'music-prev') invoke('media_action', { action: 'prev' }).catch(() => {});
    },
    true
  );

  islandHit.addEventListener(
    'wheel',
    (e) => {
      if (api.state.expanded || api.state.gameMode) return;
      const delta = e.deltaY < 0 ? 0.04 : -0.04;
      invoke('set_volume', { delta }).catch(() => {});
    },
    { passive: true }
  );

  // 6. Live weather for Idle Pill (Open-Meteo, zero API key, 15-min refresh, silent offline fallback)
  const WMO_VI = {
    0: 'Quang đãng',
    1: 'Ít mây',
    2: 'Có mây',
    3: 'Nhiều mây',
    45: 'Sương mù',
    51: 'Mưa phùn',
    61: 'Mưa nhẹ',
    63: 'Mưa vừa',
    65: 'Mưa to',
    80: 'Mưa rào',
    95: 'Dông sét',
  };
  async function refreshWeather() {
    try {
      let lat = 21.0285;
      let lon = 105.8542;
      try {
        const locRes = await fetch('https://ipwho.is/', { cache: 'no-store' });
        if (locRes.ok) {
          const loc = await locRes.json();
          if (loc && typeof loc.latitude === 'number' && typeof loc.longitude === 'number') {
            lat = loc.latitude;
            lon = loc.longitude;
          }
        }
      } catch (_) {}
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code&timezone=auto`;
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      const cur = data && data.current;
      if (!cur || typeof cur.temperature_2m !== 'number') return;
      api.setWeather(Math.round(cur.temperature_2m), WMO_VI[cur.weather_code] || 'Thời tiết');
    } catch (_) {}
  }
  refreshWeather();
  setInterval(refreshWeather, 15 * 60 * 1000);
})();
