(() => {
  'use strict';

  const tauri = window.__TAURI__;
  const api = window.__islandAPI;
  if (!tauri || !api) return;

  const { invoke } = tauri.core;
  const { listen } = tauri.event;

  // 1. Live hit-rect sync so the transparent overlay passes clicks through outside the Island
  const { islandHit, splitHit } = api.getHitTargets();
  let lastSig = '';
  function syncHitRects() {
    const rects = [];
    if (islandHit && islandHit.style.pointerEvents !== 'none') {
      const r = islandHit.getBoundingClientRect();
      if (r.width > 4 && r.height > 4) {
        rects.push({ x: r.left - 4, y: r.top - 4, w: r.width + 8, h: r.height + 8 });
      }
    }
    if (splitHit && splitHit.style.pointerEvents !== 'none') {
      const r = splitHit.getBoundingClientRect();
      if (r.width > 8 && r.height > 8) {
        rects.push({ x: r.left - 4, y: r.top - 4, w: r.width + 8, h: r.height + 8 });
      }
    }
    const peek = Boolean(api.state.fullscreen && !api.state.gameMode);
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
  setInterval(syncHitRects, 60);
  syncHitRects();

  // 2. Wire System Tray menu events
  listen('island://tray', ({ payload }) => {
    const action = payload && payload.action;
    if (!action) return;
    switch (action) {
      case 'toggle-form':
        api.toggleFormFactor();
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

  // 4. Forward mouse wheel volume & music controls back to Windows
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

  // 5. Live weather for Idle Pill (Open-Meteo, zero API key, 15-min refresh, silent offline fallback)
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
      } catch (_) {
        // Fallback coordinates (Hanoi)
      }
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code&timezone=auto`;
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      const cur = data && data.current;
      if (!cur || typeof cur.temperature_2m !== 'number') return;
      const temp = Math.round(cur.temperature_2m);
      const label = WMO_VI[cur.weather_code] || 'Thời tiết';
      api.setWeather(temp, label);
    } catch (_) {
      // Keep default mock if offline
    }
  }
  refreshWeather();
  setInterval(refreshWeather, 15 * 60 * 1000);
})();
