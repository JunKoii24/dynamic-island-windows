use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use std::sync::{Arc, Mutex};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem, Submenu},
    tray::TrayIconBuilder,
    DragDropEvent, Emitter, Manager, PhysicalPosition, WebviewWindow, WindowEvent,
};

#[cfg(target_os = "windows")]
mod platform;

#[derive(Debug, Clone, Deserialize)]
pub struct HitRect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

#[derive(Default)]
pub struct HitState {
    pub rects: Vec<HitRect>,
    pub fullscreen_peek_zone: bool,
    pub game_mode: bool,
    pub ignoring: bool,
}

pub type SharedHitState = Arc<Mutex<HitState>>;

#[derive(Debug, Clone, Serialize)]
pub struct TrayActionPayload {
    pub action: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ShelfFilePayload {
    pub name: String,
    pub size: u64,
    pub ext: String,
    pub mime: String,
    pub path: String,
    pub data_url: Option<String>,
}

pub fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(((input.len() + 2) / 3) * 4);
    let mut i = 0;
    while i < input.len() {
        let b0 = input[i];
        let b1 = if i + 1 < input.len() { input[i + 1] } else { 0 };
        let b2 = if i + 2 < input.len() { input[i + 2] } else { 0 };
        out.push(TABLE[(b0 >> 2) as usize] as char);
        out.push(TABLE[(((b0 & 0x03) << 4) | (b1 >> 4)) as usize] as char);
        if i + 1 < input.len() {
            out.push(TABLE[(((b1 & 0x0f) << 2) | (b2 >> 6)) as usize] as char);
        } else {
            out.push('=');
        }
        if i + 2 < input.len() {
            out.push(TABLE[(b2 & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
        i += 3;
    }
    out
}

pub fn guess_mime(ext: &str) -> &'static str {
    match ext {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        "svg" => "image/svg+xml",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "mkv" => "video/x-matroska",
        "pdf" => "application/pdf",
        "zip" | "rar" | "7z" => "application/zip",
        "txt" | "md" | "log" => "text/plain",
        _ => "application/octet-stream",
    }
}

pub fn build_shelf_file(path_str: &str, with_thumb: bool) -> Option<ShelfFilePayload> {
    let path = Path::new(path_str);
    let meta = fs::metadata(path).ok()?;
    if meta.is_dir() {
        return None;
    }
    let name = path.file_name()?.to_string_lossy().to_string();
    let ext = path
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    let mime = guess_mime(&ext).to_string();
    let data_url = if with_thumb
        && mime.starts_with("image/")
        && !ext.eq("svg")
        && meta.len() <= 2_500_000
    {
        fs::read(path)
            .ok()
            .map(|bytes| format!("data:{};base64,{}", mime, encode_base64(&bytes)))
    } else {
        None
    };
    Some(ShelfFilePayload {
        name,
        size: meta.len(),
        ext,
        mime,
        path: path_str.to_string(),
        data_url,
    })
}

#[tauri::command]
fn update_hit_rects(
    state: tauri::State<'_, SharedHitState>,
    rects: Vec<HitRect>,
    fullscreen_peek_zone: bool,
    game_mode: bool,
) {
    if let Ok(mut guard) = state.lock() {
        guard.rects = rects;
        guard.fullscreen_peek_zone = fullscreen_peek_zone;
        guard.game_mode = game_mode;
    }
}

#[tauri::command]
fn set_volume(delta: f32) {
    #[cfg(target_os = "windows")]
    platform::adjust_system_volume(delta);
    #[cfg(not(target_os = "windows"))]
    let _ = delta;
}

#[tauri::command]
fn media_action(action: String) {
    #[cfg(target_os = "windows")]
    platform::send_media_action(&action);
    #[cfg(not(target_os = "windows"))]
    let _ = action;
}

#[tauri::command]
fn read_shelf_files(paths: Vec<String>) -> Vec<ShelfFilePayload> {
    paths
        .iter()
        .filter_map(|p| build_shelf_file(p, true))
        .collect()
}

fn position_top_center(window: &WebviewWindow) {
    if let Ok(Some(monitor)) = window.primary_monitor() {
        let mon_size = monitor.size();
        let mon_pos = monitor.position();
        let win_size = window.outer_size().unwrap_or(tauri::PhysicalSize {
            width: 880,
            height: 560,
        });
        let x = mon_pos.x + (mon_size.width as i32 - win_size.width as i32) / 2;
        let y = mon_pos.y;
        let _ = window.set_position(PhysicalPosition::new(x, y));
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let hit_state: SharedHitState = Arc::new(Mutex::new(HitState {
        ignoring: true,
        ..Default::default()
    }));

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
            }
        }))
        .manage(hit_state.clone())
        .invoke_handler(tauri::generate_handler![
            update_hit_rects,
            set_volume,
            media_action,
            read_shelf_files,
        ])
        .on_window_event(|window, event| {
            if let WindowEvent::DragDrop(dd) = event {
                let app = window.app_handle();
                match dd {
                    DragDropEvent::Enter { .. } => {
                        let _ = app.emit("island://drag-enter", true);
                    }
                    DragDropEvent::Leave => {
                        let _ = app.emit("island://drag-leave", true);
                    }
                    DragDropEvent::Drop { paths, .. } => {
                        let files: Vec<ShelfFilePayload> = paths
                            .iter()
                            .filter_map(|p| build_shelf_file(&p.to_string_lossy(), true))
                            .collect();
                        let _ = app.emit("island://drag-drop", files);
                    }
                    _ => {}
                }
            }
        })
        .setup(move |app| {
            let window = app.get_webview_window("main").expect("main window missing");
            position_top_center(&window);
            // Start click-through immediately so nothing on desktop is ever blocked on launch
            let _ = window.set_ignore_cursor_events(true);

            #[cfg(target_os = "windows")]
            {
                if let Ok(hwnd) = window.hwnd() {
                    platform::apply_overlay_styles(hwnd.0 as isize);
                }
                platform::start_watchers(app.handle().clone(), window.clone(), hit_state.clone());
            }

            // Size / Scale submenu (75% .. 130%)
            let s75 = MenuItem::with_id(app, "scale-75", "75% (Nhỏ gọn)", true, None::<&str>)?;
            let s90 = MenuItem::with_id(app, "scale-90", "90%", true, None::<&str>)?;
            let s100 = MenuItem::with_id(app, "scale-100", "100% (Mặc định)", true, None::<&str>)?;
            let s115 = MenuItem::with_id(app, "scale-115", "115%", true, None::<&str>)?;
            let s130 = MenuItem::with_id(app, "scale-130", "130% (Lớn)", true, None::<&str>)?;
            let scale_menu = Submenu::with_items(
                app,
                "Cỡ đảo (To / Nhỏ)",
                true,
                &[&s75, &s90, &s100, &s115, &s130],
            )?;

            let toggle_form =
                MenuItem::with_id(app, "toggle-form", "Đổi kiểu Pill / Notch", true, None::<&str>)?;
            let toggle_slim = MenuItem::with_id(
                app,
                "toggle-slim",
                "Ẩn dạng thanh gạch (Nusa · H)",
                true,
                None::<&str>,
            )?;
            let toggle_hover =
                MenuItem::with_id(app, "toggle-hover", "Bật/Tắt Hover mở rộng", true, None::<&str>)?;
            let toggle_sound =
                MenuItem::with_id(app, "toggle-sound", "Bật/Tắt âm hiệu ứng", true, None::<&str>)?;
            let sep1 = PredefinedMenuItem::separator(app)?;
            let open_music =
                MenuItem::with_id(app, "open-music", "Mở Nhạc", true, None::<&str>)?;
            let open_shelf =
                MenuItem::with_id(app, "open-shelf", "Mở Shelf", true, None::<&str>)?;
            let open_pomo =
                MenuItem::with_id(app, "open-pomodoro", "Mở Pomodoro", true, None::<&str>)?;
            let open_timer =
                MenuItem::with_id(app, "open-timer", "Mở Đồng hồ", true, None::<&str>)?;
            let sep2 = PredefinedMenuItem::separator(app)?;
            let toggle_game =
                MenuItem::with_id(app, "toggle-game", "Chế độ Game (Ẩn cứng · J)", true, None::<&str>)?;
            let reset_pos =
                MenuItem::with_id(app, "reset-pos", "Căn giữa đỉnh màn hình", true, None::<&str>)?;
            let sep3 = PredefinedMenuItem::separator(app)?;
            let quit_item =
                MenuItem::with_id(app, "quit", "Thoát Dynamic Island", true, None::<&str>)?;

            let menu = Menu::with_items(
                app,
                &[
                    &toggle_form,
                    &toggle_slim,
                    &scale_menu,
                    &toggle_hover,
                    &toggle_sound,
                    &sep1,
                    &open_music,
                    &open_shelf,
                    &open_pomo,
                    &open_timer,
                    &sep2,
                    &toggle_game,
                    &reset_pos,
                    &sep3,
                    &quit_item,
                ],
            )?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("Dynamic Island for Windows v1.1")
                .on_menu_event(|app, event| {
                    let id = event.id().as_ref();
                    if id == "quit" {
                        app.exit(0);
                        return;
                    }
                    if id == "reset-pos" {
                        if let Some(w) = app.get_webview_window("main") {
                            position_top_center(&w);
                        }
                        return;
                    }
                    let _ = app.emit(
                        "island://tray",
                        TrayActionPayload {
                            action: id.to_string(),
                        },
                    );
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }

            let _tray = tray_builder.build(app)?;

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Dynamic Island");
}
