#![cfg(target_os = "android")]

//! Shows the running Tockery timer as an ongoing Android notification.
//! The notification's chronometer is driven by the system, so the elapsed
//! time stays current while the app is paused or closed.

use serde::{Deserialize, Serialize};
use tauri::{
    Manager, Runtime,
    plugin::{Builder, PluginHandle, TauriPlugin},
};

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunningTimer {
    pub title: String,
    pub text: String,
    pub since: String,
    /// Start of the timer in milliseconds since the Unix epoch.
    pub start: i64,
    /// Accent color as `#rrggbb`.
    pub color: Option<String>,
}

pub struct TimerNotification<R: Runtime>(PluginHandle<R>);

impl<R: Runtime> TimerNotification<R> {
    pub async fn show(&self, timer: RunningTimer) -> Result<(), String> {
        self.0
            .run_mobile_plugin_async::<()>("show", timer)
            .await
            .map_err(|error| error.to_string())
    }

    pub async fn hide(&self) -> Result<(), String> {
        self.0
            .run_mobile_plugin_async::<()>("hide", ())
            .await
            .map_err(|error| error.to_string())
    }
}

pub trait TimerNotificationExt<R: Runtime> {
    fn timer_notification(&self) -> &TimerNotification<R>;
}

impl<R: Runtime, T: Manager<R>> TimerNotificationExt<R> for T {
    fn timer_notification(&self) -> &TimerNotification<R> {
        self.state::<TimerNotification<R>>().inner()
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("timer-notification")
        .setup(|app, api| {
            let handle = api.register_android_plugin(
                "com.vulpery.tockery.timernotification",
                "TimerNotificationPlugin",
            )?;
            app.manage(TimerNotification(handle));
            Ok(())
        })
        .build()
}
