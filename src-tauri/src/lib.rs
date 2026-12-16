/// Uygulama "Birlikte aç" / çift tıklama ile başlatıldıysa komut satırındaki dosya yolları.
#[tauri::command]
fn launch_files() -> Vec<String> {
    std::env::args()
        .skip(1)
        .filter(|a| !a.starts_with('-') && std::path::Path::new(a).is_file())
        .collect()
}

#[tauri::command]
fn read_file_bytes(path: String) -> Result<tauri::ipc::Response, String> {
    std::fs::read(&path).map(tauri::ipc::Response::new).map_err(|e| e.to_string())
}

static FRONT_READY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Arayüz yüklendi: bundan sonra pencere kapatma isteği önce arayüze sorulur (kaydedilmemiş belgeler listesi).
#[tauri::command]
fn frontend_ready() {
    FRONT_READY.store(true, std::sync::atomic::Ordering::SeqCst);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .on_window_event(|window, event| {
            // Çarpı ile kapatma: arayüz hazırsa kapatmayı durdur, arayüze sor (hazır değilse normal kapan)
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if FRONT_READY.load(std::sync::atomic::Ordering::SeqCst) {
                    api.prevent_close();
                    let _ = tauri::Emitter::emit(window, "aw-close-request", ());
                }
            }
        })
        .invoke_handler(tauri::generate_handler![launch_files, read_file_bytes, frontend_ready])
        .run(tauri::generate_context!())
        .expect("Tauri uygulaması başlatılırken hata oluştu");
}
