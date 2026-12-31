package com.vulpery.tockery.timernotification

import android.Manifest
import android.app.Activity
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Build
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import app.tauri.PermissionState
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin

private const val CHANNEL = "running-timer"
private const val NOTIFICATION_ID = 1
private const val PERMISSION = "notifications"

@InvokeArg
class RunningTimer {
    lateinit var title: String
    lateinit var text: String
    lateinit var since: String
    var start: Long = 0
    var color: String? = null
}

@TauriPlugin(permissions = [Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = PERMISSION)])
class TimerNotificationPlugin(private val activity: Activity) : Plugin(activity) {
    private val context: Context get() = activity.applicationContext
    private var latest: RunningTimer? = null
    private var asking = false

    @Command
    fun show(invoke: Invoke) {
        val timer = invoke.parseArgs(RunningTimer::class.java)
        latest = timer
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && getPermissionState(PERMISSION) != PermissionState.GRANTED) {
            if (asking) invoke.resolve()
            else {
                asking = true
                requestPermissionForAlias(PERMISSION, invoke, "permissionAnswered")
            }
            return
        }
        post(timer)
        invoke.resolve()
    }

    @Command
    fun hide(invoke: Invoke) {
        latest = null
        NotificationManagerCompat.from(context).cancel(NOTIFICATION_ID)
        invoke.resolve()
    }

    @PermissionCallback
    private fun permissionAnswered(invoke: Invoke) {
        asking = false
        latest?.let { if (getPermissionState(PERMISSION) == PermissionState.GRANTED) post(it) }
        invoke.resolve()
    }

    private fun post(timer: RunningTimer) {
        val manager = NotificationManagerCompat.from(context)
        if (!manager.areNotificationsEnabled()) return
        manager.createNotificationChannel(
            NotificationChannelCompat.Builder(CHANNEL, NotificationManagerCompat.IMPORTANCE_DEFAULT)
                .setName(context.getString(R.string.tockery_timer_channel))
                .setDescription(context.getString(R.string.tockery_timer_channel_description))
                .setShowBadge(false)
                .build()
        )
        val color = timer.color?.let { runCatching { Color.parseColor(it) }.getOrNull() }
        // Hides project details on a locked screen when the user's settings ask for it.
        val publicVersion = builder(timer, color).setContentTitle(context.getString(R.string.tockery_timer_running)).build()
        val notification = builder(timer, color)
            .setContentTitle(timer.title)
            .setContentText(timer.text)
            .setSubText(timer.since)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(publicVersion)
            .build()
        try {
            manager.notify(NOTIFICATION_ID, notification)
        } catch (_: SecurityException) {
        }
    }

    private fun builder(timer: RunningTimer, color: Int?): NotificationCompat.Builder {
        val builder = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.tockery_timer_notification)
            .setWhen(timer.start)
            .setShowWhen(true)
            .setUsesChronometer(true)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_STOPWATCH)
            .setContentIntent(openApp())
        color?.let { builder.setColor(it) }
        return builder
    }

    private fun openApp(): PendingIntent? {
        val intent = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
        intent.flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED
        return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
}
