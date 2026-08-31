package com.frogworkouttracker.app

import android.app.AlarmManager
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class FrogNotificationAccessModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName() = "FrogNotificationAccess"

  @ReactMethod(isBlockingSynchronousMethod = true)
  fun canScheduleExactAlarms(): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
      return true
    }

    return try {
      val alarmManager = reactContext.getSystemService(AlarmManager::class.java)
      alarmManager?.canScheduleExactAlarms() == true
    } catch (_: SecurityException) {
      false
    }
  }

  @ReactMethod
  fun openExactAlarmSettings(promise: Promise) {
    try {
      val packageUri = Uri.parse("package:${reactContext.packageName}")
      val requestIntent = Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, packageUri).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      val intent = if (requestIntent.resolveActivity(reactContext.packageManager) != null) {
        requestIntent
      } else {
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, packageUri).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
      }
      reactContext.startActivity(intent)
      promise.resolve(null)
    } catch (error: Exception) {
      promise.reject("E_EXACT_ALARM_SETTINGS", error.message, error)
    }
  }
}
