use crate::SharedHitState;
use serde::Serialize;
use std::io::{BufRead, BufReader};
use std::os::windows::process::CommandExt;
use std::process::{Command, Stdio};
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter, WebviewWindow};
use windows::core::Interface;
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSessionManager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus,
};
use windows::Win32::Foundation::{BOOL, HWND, POINT, RECT};
use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
use windows::Win32::Media::Audio::{eConsole, eRender, IMMDeviceEnumerator, MMDeviceEnumerator};
use windows::Win32::NetworkManagement::IpHelper::{
    FreeMibTable, GetIfTable2, IF_TYPE_ETHERNET_CSMACD, IF_TYPE_IEEE80211, MIB_IF_TABLE2,
};
use windows::Win32::NetworkManagement::Ndis::IfOperStatusUp;
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED,
};
use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetKeyState, GetKeyboardLayout, VK_CAPITAL, VK_NUMLOCK,
};
use windows::Win32::UI::Shell::{
    SHQueryUserNotificationState, QUNS_BUSY, QUNS_RUNNING_D3D_FULL_SCREEN,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GetCursorPos, GetForegroundWindow, GetWindowLongPtrW, GetWindowRect, GetWindowThreadProcessId,
    SetWindowLongPtrW, SetWindowPos, GWL_EXSTYLE, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE,
    SWP_NOSIZE, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Serialize)]
struct PowerPayload {
    charging: bool,
    percent: u8,
}

#[derive(Debug, Clone, Serialize)]
struct VolumePayload {
    level: u8,
    muted: bool,
}

#[derive(Debug, Clone, Serialize)]
struct LockKeyPayload {
    on: bool,
}

#[derive(Debug, Clone, Serialize)]
struct LangPayload {
    lang: String,
}

#[derive(Debug, Clone, Serialize)]
struct NetworkPayload {
    mode: String, // "wifi" | "lan" | "off"
}

#[derive(Debug, Clone, Serialize)]
struct KbdLightPayload {
    level: u8, // 0..=3
}

#[derive(Debug, Clone, Serialize)]
struct OverlayStatePayload {
    mode: String, // "none" | "fullscreen" | "game"
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
struct MediaPayload {
    active: bool,
    playing: bool,
    title: String,
    artist: String,
}

pub fn apply_overlay_styles(raw_hwnd: isize) {
    unsafe {
        let hwnd = HWND(raw_hwnd as *mut core::ffi::c_void);
        let style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let new_style = style | (WS_EX_NOACTIVATE.0 as isize) | (WS_EX_TOOLWINDOW.0 as isize);
        let _ = SetWindowLongPtrW(hwnd, GWL_EXSTYLE, new_style);
        let _ = SetWindowPos(
            hwnd,
            HWND_TOPMOST,
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
        );
    }
}

fn read_power() -> Option<PowerPayload> {
    let mut sps = SYSTEM_POWER_STATUS::default();
    unsafe {
        GetSystemPowerStatus(&mut sps).ok()?;
    }
    let charging = sps.ACLineStatus == 1;
    let percent = if sps.BatteryLifePercent == 255 {
        100
    } else {
        sps.BatteryLifePercent.min(100)
    };
    Some(PowerPayload { charging, percent })
}

fn read_volume() -> Option<VolumePayload> {
    unsafe {
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok()?;
        let device = enumerator.GetDefaultAudioEndpoint(eRender, eConsole).ok()?;
        let endpoint: IAudioEndpointVolume = device.Activate(CLSCTX_ALL, None).ok()?;
        let scalar = endpoint.GetMasterVolumeLevelScalar().ok()?;
        let muted = endpoint.GetMute().ok()?.as_bool();
        let level = (scalar * 100.0).round().clamp(0.0, 100.0) as u8;
        Some(VolumePayload { level, muted })
    }
}

pub fn adjust_system_volume(delta: f32) {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let enumerator: Result<IMMDeviceEnumerator, _> =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL);
        if let Ok(en) = enumerator {
            if let Ok(device) = en.GetDefaultAudioEndpoint(eRender, eConsole) {
                if let Ok(endpoint) = device.Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None) {
                    if let Ok(cur) = endpoint.GetMasterVolumeLevelScalar() {
                        let next = (cur + delta).clamp(0.0, 1.0);
                        let _ = endpoint.SetMasterVolumeLevelScalar(next, std::ptr::null());
                        if next > 0.0 {
                            let _ = endpoint.SetMute(BOOL(0), std::ptr::null());
                        }
                    }
                }
            }
        }
    }
}

pub fn send_media_action(action: &str) {
    let action = action.to_string();
    thread::spawn(move || unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let Ok(op) = GlobalSystemMediaTransportControlsSessionManager::RequestAsync() else {
            return;
        };
        let Ok(manager) = op.get() else {
            return;
        };
        let Ok(session) = manager.GetCurrentSession() else {
            return;
        };
        match action.as_str() {
            "toggle" => {
                if let Ok(op) = session.TryTogglePlayPauseAsync() {
                    let _ = op.get();
                }
            }
            "next" => {
                if let Ok(op) = session.TrySkipNextAsync() {
                    let _ = op.get();
                }
            }
            "prev" => {
                if let Ok(op) = session.TrySkipPreviousAsync() {
                    let _ = op.get();
                }
            }
            _ => {}
        }
    });
}

fn read_network_mode() -> String {
    unsafe {
        let mut table_ptr: *mut MIB_IF_TABLE2 = std::ptr::null_mut();
        if GetIfTable2(&mut table_ptr).0 != 0 || table_ptr.is_null() {
            return "off".to_string();
        }
        let mut has_lan = false;
        let mut has_wifi = false;
        let count = (*table_ptr).NumEntries as usize;
        let rows = std::slice::from_raw_parts((*table_ptr).Table.as_ptr(), count);

        for row in rows {
            if row.OperStatus != IfOperStatusUp {
                continue;
            }
            let desc_end = row
                .Description
                .iter()
                .position(|&c| c == 0)
                .unwrap_or(row.Description.len());
            let desc = String::from_utf16_lossy(&row.Description[..desc_end]).to_lowercase();
            let is_virtual = desc.contains("virtual")
                || desc.contains("hyper-v")
                || desc.contains("vmware")
                || desc.contains("vbox")
                || desc.contains("loopback")
                || desc.contains("teredo")
                || desc.contains("isatap")
                || desc.contains("wan miniport")
                || desc.contains("bluetooth")
                || desc.contains("npcap")
                || desc.contains("tailscale")
                || desc.contains("wireguard")
                || desc.contains("tap-windows");
            if is_virtual {
                continue;
            }
            if row.Type == IF_TYPE_IEEE80211 {
                has_wifi = true;
            } else if row.Type == IF_TYPE_ETHERNET_CSMACD && row.TransmitLinkSpeed > 0 {
                has_lan = true;
            }
        }

        FreeMibTable(table_ptr as *const core::ffi::c_void);

        if has_lan {
            "lan".to_string()
        } else if has_wifi {
            "wifi".to_string()
        } else {
            "off".to_string()
        }
    }
}

fn read_input_lang() -> Option<String> {
    unsafe {
        let fg = GetForegroundWindow();
        if fg.0.is_null() {
            return None;
        }
        let tid = GetWindowThreadProcessId(fg, None);
        if tid == 0 {
            return None;
        }
        let hkl = GetKeyboardLayout(tid);
        let lang_id = (hkl.0 as usize) & 0xFFFF;
        // 0x042A = Vietnamese (vi-VN)
        if lang_id == 0x042A {
            Some("VIE".to_string())
        } else {
            Some("ENG".to_string())
        }
    }
}

fn read_fullscreen_state() -> String {
    unsafe {
        if let Ok(state) = SHQueryUserNotificationState() {
            if state == QUNS_RUNNING_D3D_FULL_SCREEN {
                return "game".to_string();
            }
            if state == QUNS_BUSY {
                return "fullscreen".to_string();
            }
        }
    }
    "none".to_string()
}

fn read_smtc_media(
    manager: &GlobalSystemMediaTransportControlsSessionManager,
) -> Option<MediaPayload> {
    let session = manager.GetCurrentSession().ok()?;
    let info = session.GetPlaybackInfo().ok()?;
    let status = info.PlaybackStatus().ok()?;
    let playing = status == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing;
    let props = session.TryGetMediaPropertiesAsync().ok()?.get().ok()?;
    let title = props.Title().ok()?.to_string();
    let artist = props.Artist().ok()?.to_string();
    if title.is_empty() && artist.is_empty() {
        return None;
    }
    Some(MediaPayload {
        active: true,
        playing,
        title,
        artist,
    })
}

fn spawn_kbd_backlight_watcher(app: AppHandle) {
    // Listens to root\WMI -> HID_EVENT20 (verified on Lecoo Bellator N176B:
    // bytes[0]=0x01, bytes[1]=0x05, bytes[2]=level 0..3, no Admin required).
    // Safely no-ops on laptops without HID_EVENT20.
    let ps_script = r#"
try {
  $scope = New-Object System.Management.ManagementScope('\\.\root\WMI')
  $query = New-Object System.Management.EventQuery('SELECT * FROM HID_EVENT20')
  $w = New-Object System.Management.ManagementEventWatcher($scope, $query)
  $w.EventArrived.Add({
    param($s, $e)
    $b = $e.NewEvent['EventDetail']
    if ($b -is [byte[]] -and $b.Length -ge 3 -and $b[0] -eq 1 -and $b[1] -eq 5) {
      [Console]::Out.WriteLine("KBL:$($b[2])")
      [Console]::Out.Flush()
    }
  }) | Out-Null
  $w.Start()
  while ($null -ne [Console]::In.ReadLine()) {}
  $w.Stop()
  $w.Dispose()
} catch { }
"#;

    thread::spawn(move || {
        let mut child = match Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                ps_script,
            ])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
        {
            Ok(c) => c,
            Err(_) => return,
        };

        // Keep stdin open for lifetime of the watcher thread
        let _stdin = child.stdin.take();
        if let Some(stdout) = child.stdout.take() {
            let reader = BufReader::new(stdout);
            for line in reader.lines().map_while(Result::ok) {
                if let Some(val) = line.trim().strip_prefix("KBL:") {
                    if let Ok(level) = val.parse::<u8>() {
                        let _ = app.emit(
                            "island://kbd-light",
                            KbdLightPayload {
                                level: level.min(3),
                            },
                        );
                    }
                }
            }
        }
        let _ = child.wait();
    });
}

fn spawn_hit_test_loop(window: WebviewWindow, hit_state: SharedHitState) {
    let raw_hwnd = match window.hwnd() {
        Ok(h) => h.0 as isize,
        Err(_) => return,
    };

    thread::spawn(move || loop {
        thread::sleep(Duration::from_millis(32));
        let mut pt = POINT::default();
        let mut wr = RECT::default();
        let ok = unsafe {
            let hwnd = HWND(raw_hwnd as *mut core::ffi::c_void);
            GetCursorPos(&mut pt).is_ok() && GetWindowRect(hwnd, &mut wr).is_ok()
        };
        if !ok {
            continue;
        }

        let scale = window.scale_factor().unwrap_or(1.0);
        let lx = (pt.x - wr.left) as f64 / scale;
        let ly = (pt.y - wr.top) as f64 / scale;

        let should_ignore = if let Ok(mut guard) = hit_state.lock() {
            let inside = if guard.game_mode {
                false
            } else {
                let in_rect = guard.rects.iter().any(|r| {
                    lx >= r.x && lx <= r.x + r.w && ly >= r.y && ly <= r.y + r.h
                });
                let in_peek = guard.fullscreen_peek_zone
                    && lx >= 170.0
                    && lx <= 510.0
                    && ly >= 0.0
                    && ly <= 16.0;
                in_rect || in_peek
            };
            let ignore = !inside;
            if ignore != guard.ignoring {
                guard.ignoring = ignore;
                Some(ignore)
            } else {
                None
            }
        } else {
            None
        };

        if let Some(ignore) = should_ignore {
            let _ = window.set_ignore_cursor_events(ignore);
        }
    });
}

pub fn start_watchers(app: AppHandle, window: WebviewWindow, hit_state: SharedHitState) {
    spawn_hit_test_loop(window, hit_state);
    spawn_kbd_backlight_watcher(app.clone());

    // Fast sensor loop (Caps, Num, Volume, Language)
    let app_fast = app.clone();
    thread::spawn(move || {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }
        let mut last_caps: Option<bool> = None;
        let mut last_num: Option<bool> = None;
        let mut last_vol: Option<(u8, bool)> = None;
        let mut last_lang: Option<String> = None;

        loop {
            let caps = unsafe { (GetKeyState(VK_CAPITAL.0 as i32) & 1) != 0 };
            if let Some(prev) = last_caps {
                if prev != caps {
                    let _ = app_fast.emit("island://capslock", LockKeyPayload { on: caps });
                }
            }
            last_caps = Some(caps);

            let num = unsafe { (GetKeyState(VK_NUMLOCK.0 as i32) & 1) != 0 };
            if let Some(prev) = last_num {
                if prev != num {
                    let _ = app_fast.emit("island://numlock", LockKeyPayload { on: num });
                }
            }
            last_num = Some(num);

            if let Some(vol) = read_volume() {
                let cur = (vol.level, vol.muted);
                if let Some(prev) = last_vol {
                    if prev != cur {
                        let _ = app_fast.emit("island://volume", vol);
                    }
                }
                last_vol = Some(cur);
            }

            if let Some(lang) = read_input_lang() {
                if let Some(ref prev) = last_lang {
                    if *prev != lang {
                        let _ = app_fast.emit("island://lang", LangPayload { lang: lang.clone() });
                    }
                }
                last_lang = Some(lang);
            }

            thread::sleep(Duration::from_millis(120));
        }
    });

    // Slow sensor loop (Power, Network, Fullscreen/Game, SMTC Media)
    thread::spawn(move || {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }
        let smtc_manager = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
            .ok()
            .and_then(|op| op.get().ok());

        let mut last_charging: Option<bool> = None;
        let mut last_low_bat_warned = false;
        let mut last_net: Option<String> = None;
        let mut last_overlay: Option<String> = None;
        let mut last_media: Option<MediaPayload> = None;

        loop {
            if let Some(pwr) = read_power() {
                if let Some(prev) = last_charging {
                    if prev != pwr.charging {
                        let _ = app.emit("island://power", pwr.clone());
                    }
                }
                if !pwr.charging && pwr.percent <= 20 && !last_low_bat_warned {
                    last_low_bat_warned = true;
                    let _ = app.emit("island://low-battery", pwr.clone());
                } else if pwr.charging || pwr.percent > 25 {
                    last_low_bat_warned = false;
                }
                last_charging = Some(pwr.charging);
            }

            let net = read_network_mode();
            if let Some(ref prev) = last_net {
                if *prev != net {
                    let _ = app.emit("island://network", NetworkPayload { mode: net.clone() });
                }
            }
            last_net = Some(net);

            let ov = read_fullscreen_state();
            if let Some(ref prev) = last_overlay {
                if *prev != ov {
                    let _ = app.emit("island://overlay-state", OverlayStatePayload { mode: ov.clone() });
                }
            }
            last_overlay = Some(ov);

            if let Some(ref mgr) = smtc_manager {
                let cur_media = read_smtc_media(mgr);
                if cur_media != last_media {
                    if let Some(ref m) = cur_media {
                        let _ = app.emit("island://media", m.clone());
                    }
                    last_media = cur_media;
                }
            }

            thread::sleep(Duration::from_millis(900));
        }
    });
}
