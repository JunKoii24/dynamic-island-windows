use crate::{build_shelf_file, encode_base64, SharedHitState, ShelfFilePayload};
use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, SystemTime};
use tauri::{AppHandle, Emitter, WebviewWindow};
use windows::core::Interface;
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSessionManager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus,
};
use windows::Storage::Streams::DataReader;
use windows::Win32::Foundation::{BOOL, HWND, POINT, RECT};
use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
use windows::Win32::Media::Audio::{eConsole, eRender, IMMDeviceEnumerator, MMDeviceEnumerator};
use windows::Win32::NetworkManagement::IpHelper::{
    FreeMibTable, GetIfTable2, IF_TYPE_ETHERNET_CSMACD, IF_TYPE_IEEE80211, MIB_IF_TABLE2,
};
use windows::Win32::NetworkManagement::Ndis::IfOperStatusUp;
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED,
};
use windows::Win32::System::DataExchange::{GetClipboardSequenceNumber, IsClipboardFormatAvailable};
use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, GetKeyState, GetKeyboardLayout, VK_CAPITAL, VK_LBUTTON, VK_NUMLOCK,
    VK_SNAPSHOT,
};
use windows::Win32::UI::Shell::{SHQueryUserNotificationState, QUNS_RUNNING_D3D_FULL_SCREEN};
use windows::Win32::UI::WindowsAndMessaging::{
    GetClassNameW, GetCursorPos, GetForegroundWindow, GetWindowLongPtrW, GetWindowRect,
    GetWindowThreadProcessId, SetWindowLongPtrW, SetWindowPos, GWL_EXSTYLE, HWND_TOPMOST,
    SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const CF_BITMAP: u32 = 2;
const CF_DIB: u32 = 8;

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
struct BrightnessPayload {
    level: u8,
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
struct BluetoothPayload {
    connected: bool,
    name: String,
    battery: Option<u8>,
}

#[derive(Debug, Clone, Serialize)]
struct OverlayStatePayload {
    mode: String, // "none" | "fullscreen" | "game"
}

#[derive(Debug, Clone, Serialize)]
struct MediaPayload {
    active: bool,
    playing: bool,
    title: String,
    artist: String,
    position: u32,
    duration: u32,
    thumbnail: Option<String>,
    track_changed: bool,
}

#[derive(Debug, Clone, Serialize)]
struct ScreenshotPayload {
    name: String,
    file: Option<ShelfFilePayload>,
}

#[derive(Debug, Clone, Serialize)]
struct RecordStatePayload {
    active: bool,
    name: String,
    file: Option<ShelfFilePayload>,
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
        if lang_id == 0x042A {
            Some("VIE".to_string())
        } else {
            Some("ENG".to_string())
        }
    }
}

// Strict fullscreen check: never hides when closing apps to desktop / shell!
fn read_fullscreen_state(self_hwnd: isize) -> String {
    unsafe {
        if let Ok(state) = SHQueryUserNotificationState() {
            if state == QUNS_RUNNING_D3D_FULL_SCREEN {
                return "game".to_string();
            }
        }

        let fg = GetForegroundWindow();
        if fg.0.is_null() || fg.0 as isize == self_hwnd {
            return "none".to_string();
        }

        let mut buf = [0u16; 128];
        let len = GetClassNameW(fg, &mut buf);
        if len <= 0 {
            return "none".to_string();
        }
        let cls = String::from_utf16_lossy(&buf[..len as usize]);
        let is_shell = matches!(
            cls.as_str(),
            "Progman"
                | "WorkerW"
                | "Shell_TrayWnd"
                | "Shell_SecondaryTrayWnd"
                | "Windows.UI.Core.CoreWindow"
                | "ForegroundStaging"
                | "MultitaskingViewFrame"
                | "NotifyIconOverflowWindow"
                | "TopLevelWindowForOverflowXamlIsland"
                | "XamlExplorerHostIslandWindow"
        );
        if is_shell {
            return "none".to_string();
        }

        let mut wr = RECT::default();
        if GetWindowRect(fg, &mut wr).is_err() {
            return "none".to_string();
        }
        let mon = MonitorFromWindow(fg, MONITOR_DEFAULTTONEAREST);
        let mut mi = MONITORINFO {
            cbSize: core::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if !GetMonitorInfoW(mon, &mut mi).as_bool() {
            return "none".to_string();
        }
        let mr = mi.rcMonitor;
        let covers_monitor = wr.left <= mr.left + 2
            && wr.top <= mr.top + 2
            && wr.right >= mr.right - 2
            && wr.bottom >= mr.bottom - 2;

        if covers_monitor {
            "fullscreen".to_string()
        } else {
            "none".to_string()
        }
    }
}

fn read_thumbnail_data_url(
    props: &windows::Media::Control::GlobalSystemMediaTransportControlsSessionMediaProperties,
) -> Option<String> {
    let thumb_ref = props.Thumbnail().ok()?;
    let stream = thumb_ref.OpenReadAsync().ok()?.get().ok()?;
    let size = stream.Size().ok()?;
    if size == 0 || size > 650_000 {
        return None;
    }
    let content_type = stream
        .ContentType()
        .ok()
        .map(|s| s.to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "image/png".to_string());
    let input = stream.GetInputStreamAt(0).ok()?;
    let reader = DataReader::CreateDataReader(&input).ok()?;
    let loaded = reader.LoadAsync(size as u32).ok()?.get().ok()? as usize;
    if loaded == 0 {
        return None;
    }
    let mut buf = vec![0u8; loaded];
    reader.ReadBytes(&mut buf).ok()?;
    Some(format!("data:{};base64,{}", content_type, encode_base64(&buf)))
}

fn read_smtc_media(
    manager: &GlobalSystemMediaTransportControlsSessionManager,
    last_track_key: &mut String,
    cached_thumb: &mut Option<String>,
) -> MediaPayload {
    let Some(session) = manager.GetCurrentSession().ok() else {
        *last_track_key = String::new();
        *cached_thumb = None;
        return MediaPayload {
            active: false,
            playing: false,
            title: String::new(),
            artist: String::new(),
            position: 0,
            duration: 0,
            thumbnail: None,
            track_changed: false,
        };
    };

    let playing = session
        .GetPlaybackInfo()
        .ok()
        .and_then(|i| i.PlaybackStatus().ok())
        .map(|s| s == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing)
        .unwrap_or(false);

    let props = match session.TryGetMediaPropertiesAsync().ok().and_then(|o| o.get().ok()) {
        Some(p) => p,
        None => {
            return MediaPayload {
                active: false,
                playing: false,
                title: String::new(),
                artist: String::new(),
                position: 0,
                duration: 0,
                thumbnail: None,
                track_changed: false,
            };
        }
    };

    let title = props.Title().ok().map(|s| s.to_string()).unwrap_or_default();
    let artist = props.Artist().ok().map(|s| s.to_string()).unwrap_or_default();
    if title.is_empty() && artist.is_empty() {
        *last_track_key = String::new();
        *cached_thumb = None;
        return MediaPayload {
            active: false,
            playing: false,
            title,
            artist,
            position: 0,
            duration: 0,
            thumbnail: None,
            track_changed: false,
        };
    }

    let (position, duration) = session
        .GetTimelineProperties()
        .ok()
        .map(|tl| {
            let start = tl.StartTime().ok().map(|t| t.Duration).unwrap_or(0);
            let end = tl.EndTime().ok().map(|t| t.Duration).unwrap_or(0);
            let pos = tl.Position().ok().map(|t| t.Duration).unwrap_or(0);
            let dur_s = ((end - start).max(0) / 10_000_000) as u32;
            let pos_s = ((pos - start).max(0) / 10_000_000) as u32;
            (pos_s.min(dur_s.max(pos_s)), dur_s)
        })
        .unwrap_or((0, 0));

    let key = format!("{}||{}", title, artist);
    let track_changed = key != *last_track_key;
    if track_changed {
        *last_track_key = key;
        *cached_thumb = read_thumbnail_data_url(&props);
    }

    MediaPayload {
        active: true,
        playing,
        title,
        artist,
        position,
        duration,
        thumbnail: if track_changed {
            cached_thumb.clone()
        } else {
            None
        },
        track_changed,
    }
}

// Single hidden PowerShell+C# helper process:
//  1) C# ManagementEventWatcher for HID_EVENT20 (keyboard backlight 0..3, zero Admin)
//  2) C# ManagementEventWatcher for WmiMonitorBrightnessEvent (real brightness 0..100)
//  3) Bluetooth connected device + real battery % poll (DEVPKEY_Bluetooth_Battery)
fn spawn_unified_sensor_helper(app: AppHandle) {
    let script_path = std::env::temp_dir().join("dynamic_island_sensor.ps1");
    if fs::write(&script_path, include_str!("sensor.ps1")).is_err() {
        return;
    }

    let parent_pid = std::process::id().to_string();
    thread::spawn(move || {
        let mut child = match Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
                &script_path.to_string_lossy(),
                &parent_pid,
            ])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
        {
            Ok(c) => c,
            Err(_) => return,
        };

        if let Some(stdout) = child.stdout.take() {
            let mut reader = BufReader::new(stdout);
            let mut buf = Vec::with_capacity(256);
            loop {
                buf.clear();
                match reader.read_until(b'\n', &mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(_) => {}
                }
                let line = String::from_utf8_lossy(&buf);
                let t = line.trim();
                if let Some(val) = t.strip_prefix("KBL:") {
                    if let Ok(level) = val.parse::<u8>() {
                        let _ = app.emit(
                            "island://kbd-light",
                            KbdLightPayload {
                                level: level.min(3),
                            },
                        );
                    }
                } else if let Some(val) = t.strip_prefix("BRI:") {
                    if let Ok(level) = val.parse::<u8>() {
                        let _ = app.emit(
                            "island://brightness",
                            BrightnessPayload {
                                level: level.min(100),
                            },
                        );
                    }
                } else if let Some(val) = t.strip_prefix("BT:") {
                    let parts: Vec<&str> = val.splitn(3, '|').collect();
                    if parts.len() == 3 {
                        let connected = parts[0] == "1";
                        let name = parts[1].to_string();
                        let battery = parts[2].parse::<i16>().ok().and_then(|v| {
                            if (0..=100).contains(&v) {
                                Some(v as u8)
                            } else {
                                None
                            }
                        });
                        let _ = app.emit(
                            "island://bluetooth",
                            BluetoothPayload {
                                connected,
                                name,
                                battery,
                            },
                        );
                    }
                }
            }
        }
        let _ = child.wait();
    });
}

fn find_capture_dirs() -> (Vec<PathBuf>, Vec<PathBuf>) {
    let mut shot_dirs = Vec::new();
    let mut rec_dirs = Vec::new();
    if let Ok(profile) = std::env::var("USERPROFILE") {
        let p = Path::new(&profile);
        for d in [
            p.join("Pictures").join("Screenshots"),
            p.join("OneDrive").join("Pictures").join("Screenshots"),
        ] {
            if d.is_dir() {
                shot_dirs.push(d);
            }
        }
        for d in [
            p.join("Videos").join("NVIDIA"),
            p.join("Videos").join("Screen Recordings"),
            p.join("Videos").join("Captures"),
            p.join("Videos").join("Radeon ReLive"),
            p.join("OneDrive").join("Videos").join("Screen Recordings"),
        ] {
            if d.is_dir() {
                rec_dirs.push(d);
            }
        }
    }
    (shot_dirs, rec_dirs)
}

fn scan_dir_files(dir: &Path, exts: &[&str], depth: u8, map: &mut HashMap<String, (u64, SystemTime)>) {
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                // Scan 1 level deep so NVIDIA ShadowPlay subfolders (Videos\NVIDIA\Desktop\, Videos\NVIDIA\<Game>\) are tracked
                if depth > 0 {
                    scan_dir_files(&path, exts, depth - 1, map);
                }
                continue;
            }
            if !path.is_file() {
                continue;
            }
            let ext = path
                .extension()
                .map(|e| e.to_string_lossy().to_lowercase())
                .unwrap_or_default();
            if !exts.contains(&ext.as_str()) {
                continue;
            }
            if let Ok(meta) = entry.metadata() {
                let mtime = meta.modified().unwrap_or(SystemTime::UNIX_EPOCH);
                map.insert(path.to_string_lossy().to_string(), (meta.len(), mtime));
            }
        }
    }
}

fn list_dir_files(dirs: &[PathBuf], exts: &[&str], max_depth: u8) -> HashMap<String, (u64, SystemTime)> {
    let mut map = HashMap::new();
    for dir in dirs {
        scan_dir_files(dir, exts, max_depth, &mut map);
    }
    map
}

fn spawn_capture_watcher(app: AppHandle) {
    thread::spawn(move || {
        let (shot_dirs, rec_dirs) = find_capture_dirs();
        let shot_exts = ["png", "jpg", "jpeg", "bmp"];
        let rec_exts = ["mp4", "mkv", "webm"];

        let mut known_shots = list_dir_files(&shot_dirs, &shot_exts, 0);
        let mut known_recs = list_dir_files(&rec_dirs, &rec_exts, 1);
        let mut active_rec: Option<(String, u64, u8)> = None; // (path, last_size, idle_ticks)
        let mut last_clip_seq = unsafe { GetClipboardSequenceNumber() };
        let mut last_shot_emit = SystemTime::UNIX_EPOCH;
        let mut last_prtsc = false;

        loop {
            // 1. Real PrintScreen key / Clipboard image capture (Win+Shift+S, PrtSc)
            let prtsc_down = unsafe { (GetAsyncKeyState(VK_SNAPSHOT.0 as i32) & 0x8000u16 as i16) != 0 };
            let clip_seq = unsafe { GetClipboardSequenceNumber() };
            let has_clip_img = unsafe {
                IsClipboardFormatAvailable(CF_DIB).is_ok()
                    || IsClipboardFormatAvailable(CF_BITMAP).is_ok()
            };

            let mut emitted_shot_this_tick = false;

            // Check new file in Pictures\Screenshots first (gives real filename & thumbnail)
            let cur_shots = list_dir_files(&shot_dirs, &shot_exts, 0);
            for (path, (_size, _mtime)) in &cur_shots {
                if !known_shots.contains_key(path) {
                    let file = build_shelf_file(path, true);
                    let name = Path::new(path)
                        .file_name()
                        .map(|n| n.to_string_lossy().to_string())
                        .unwrap_or_else(|| "Screenshot.png".to_string());
                    let _ = app.emit("island://screenshot", ScreenshotPayload { name, file });
                    last_shot_emit = SystemTime::now();
                    emitted_shot_this_tick = true;
                }
            }
            known_shots = cur_shots;

            if !emitted_shot_this_tick
                && ((clip_seq != last_clip_seq && has_clip_img) || (prtsc_down && !last_prtsc))
            {
                let since = SystemTime::now()
                    .duration_since(last_shot_emit)
                    .unwrap_or(Duration::from_secs(10));
                if since >= Duration::from_millis(1200) {
                    let _ = app.emit(
                        "island://screenshot",
                        ScreenshotPayload {
                            name: "Screenshot (Clipboard).png".to_string(),
                            file: None,
                        },
                    );
                    last_shot_emit = SystemTime::now();
                }
            }
            last_clip_seq = clip_seq;
            last_prtsc = prtsc_down;

            // 2. Real Screen Recording detection (NVIDIA ShadowPlay / Snipping Tool / Game Bar)
            let cur_recs = list_dir_files(&rec_dirs, &rec_exts, 1);
            if let Some((ref rpath, last_size, idle_ticks)) = active_rec.clone() {
                if let Some(&(cur_size, _)) = cur_recs.get(rpath) {
                    if cur_size > last_size {
                        active_rec = Some((rpath.clone(), cur_size, 0));
                    } else if idle_ticks >= 4 {
                        let name = Path::new(rpath)
                            .file_name()
                            .map(|n| n.to_string_lossy().to_string())
                            .unwrap_or_else(|| "Recording.mp4".to_string());
                        let file = build_shelf_file(rpath, false);
                        let _ = app.emit(
                            "island://record-state",
                            RecordStatePayload {
                                active: false,
                                name,
                                file,
                            },
                        );
                        active_rec = None;
                    } else {
                        active_rec = Some((rpath.clone(), cur_size, idle_ticks + 1));
                    }
                } else {
                    active_rec = None;
                }
            } else {
                for (path, (size, _)) in &cur_recs {
                    if !known_recs.contains_key(path) {
                        let name = Path::new(path)
                            .file_name()
                            .map(|n| n.to_string_lossy().to_string())
                            .unwrap_or_else(|| "Recording.mp4".to_string());
                        let _ = app.emit(
                            "island://record-state",
                            RecordStatePayload {
                                active: true,
                                name,
                                file: None,
                            },
                        );
                        active_rec = Some((path.clone(), *size, 0));
                        break;
                    }
                }
            }
            known_recs = cur_recs;

            thread::sleep(Duration::from_millis(650));
        }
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
        let win_w = (wr.right - wr.left) as f64 / scale;
        let lx = (pt.x - wr.left) as f64 / scale;
        let ly = (pt.y - wr.top) as f64 / scale;
        let lbtn_down = unsafe { (GetAsyncKeyState(VK_LBUTTON.0 as i32) & 0x8000u16 as i16) != 0 };

        let should_ignore = if let Ok(mut guard) = hit_state.lock() {
            let inside = if guard.game_mode {
                false
            } else {
                let in_rect = guard.rects.iter().any(|r| {
                    lx >= r.x && lx <= r.x + r.w && ly >= r.y && ly <= r.y + r.h
                });
                // Slim bar / fullscreen peek: ONLY activate when pointer touches the very top 6px strip
                let in_peek = guard.fullscreen_peek_zone
                    && lx >= win_w * 0.5 - 66.0
                    && lx <= win_w * 0.5 + 66.0
                    && ly >= 0.0
                    && ly <= 6.0;
                // Narrow top-edge drop trigger ONLY when dragging right up to the top 14px bezel
                // (never blocks clicking desktop files, browser tabs, or title bars below)
                let in_drag_zone = lbtn_down
                    && lx >= win_w * 0.5 - 110.0
                    && lx <= win_w * 0.5 + 110.0
                    && ly >= 0.0
                    && ly <= 14.0;
                in_rect || in_peek || in_drag_zone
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
    let self_hwnd = window.hwnd().map(|h| h.0 as isize).unwrap_or(0);
    spawn_hit_test_loop(window, hit_state);
    spawn_unified_sensor_helper(app.clone());
    spawn_capture_watcher(app.clone());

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

            thread::sleep(Duration::from_millis(90));
        }
    });

    // Slow sensor loop (Power, Network, Fullscreen/Game, SMTC Media w/ thumbnail + timeline)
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
        let mut net_off_streak: u8 = 0;
        let mut last_overlay: Option<String> = None;
        let mut last_track_key = String::new();
        let mut cached_thumb: Option<String> = None;
        let mut last_media_sig = String::new();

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
            if net == "off" {
                net_off_streak = net_off_streak.saturating_add(1);
            } else {
                net_off_streak = 0;
            }
            // Debounce "off" for ~2.5s (3 ticks) so combo Wi-Fi/BT cards (e.g. Realtek 8852BE)
            // toggling Bluetooth don't trigger false "Wi-Fi disconnected" HUD alerts.
            let should_apply_net = net != "off" || net_off_streak >= 3;
            if should_apply_net {
                if let Some(ref prev) = last_net {
                    if *prev != net {
                        let _ = app.emit("island://network", NetworkPayload { mode: net.clone() });
                    }
                }
                last_net = Some(net);
            }

            let ov = read_fullscreen_state(self_hwnd);
            if let Some(ref prev) = last_overlay {
                if *prev != ov {
                    let _ = app.emit(
                        "island://overlay-state",
                        OverlayStatePayload { mode: ov.clone() },
                    );
                }
            }
            last_overlay = Some(ov);

            if let Some(ref mgr) = smtc_manager {
                let m = read_smtc_media(mgr, &mut last_track_key, &mut cached_thumb);
                let sig = format!(
                    "{}|{}|{}|{}|{}|{}",
                    m.active, m.playing, m.title, m.artist, m.position, m.duration
                );
                if sig != last_media_sig {
                    let _ = app.emit("island://media", m);
                    last_media_sig = sig;
                }
            }

            thread::sleep(Duration::from_millis(850));
        }
    });
}
