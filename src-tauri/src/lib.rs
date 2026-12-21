use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::TrayIconBuilder,
    Emitter, Manager, PhysicalPosition, WebviewWindow,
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

fn position_top_center(window: &WebviewWindow) {
    if let Ok(Some(monitor)) = window.primary_monitor() {
        let mon_size = monitor.size();
        let mon_pos = monitor.position();
        let win_size = window.outer_size().unwrap_or(tauri::PhysicalSize {
            width: 680,
            height: 440,
        });
        let x = mon_pos.x + (mon_size.width as i32 - win_size.width as i32) / 2;
        let y = mon_pos.y;
        let _ = window.set_position(PhysicalPosition::new(x, y));
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let hit_state: SharedHitState = Arc::new(Mutex::new(HitState::default()));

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
        ])
        .setup(move |app| {
            let window = app.get_webview_window("main").expect("main window missing");
            position_top_center(&window);

            #[cfg(target_os = "windows")]
            {
                if let Ok(hwnd) = window.hwnd() {
                    platform::apply_overlay_styles(hwnd.0 as isize);
                }
                platform::start_watchers(app.handle().clone(), window.clone(), hit_state.clone());
            }

            // System Tray menu (since there is no taskbar/control deck clutter in desktop mode)
            let toggle_form =
                MenuItem::with_id(app, "toggle-form", "Đổi kiểu Pill / Notch", true, None::<&str>)?;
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
                MenuItem::with_id(app, "toggle-game", "Chế độ Game (Ẩn cứng)", true, None::<&str>)?;
            let reset_pos =
                MenuItem::with_id(app, "reset-pos", "Căn giữa đỉnh màn hình", true, None::<&str>)?;
            let sep3 = PredefinedMenuItem::separator(app)?;
            let quit_item =
                MenuItem::with_id(app, "quit", "Thoát Dynamic Island", true, None::<&str>)?;

            let menu = Menu::with_items(
                app,
                &[
                    &toggle_form,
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
                .tooltip("Dynamic Island for Windows")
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
