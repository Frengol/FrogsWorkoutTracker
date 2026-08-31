package com.frogworkouttracker.app

import android.content.ComponentCallbacks
import android.content.Context
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowInsets
import android.view.WindowManager
import android.view.WindowMetrics
import android.widget.LinearLayout
import android.widget.TextView
import java.util.Locale
import kotlin.math.abs
import kotlin.math.max

class RestOverlayManager(
  private val context: Context,
  private val onDismissed: () -> Unit,
  private val onPressed: (String?, String?) -> Unit,
) : ComponentCallbacks {
  companion object {
    private const val TAG = "RestOverlayManager"
    private const val SURFACE_COLOR = "#101826"
    private const val BORDER_COLOR = "#1B2A3D"
    private const val LABEL_COLOR = "#B4C0D4"
    private const val TEXT_COLOR = "#F5F8FF"
    private const val PRIMARY_COLOR = "#2F7DFF"
    private const val MAGENTA_COLOR = "#D14FFF"
    private const val ENDED_TEXT = "Encerrado, toque para voltar"
    const val DEFAULT_REST_TIMER_DISPLAY_FORMAT = "seconds"
    const val MINUTES_SECONDS_REST_TIMER_DISPLAY_FORMAT = "minutes_seconds"

    private fun normalizeRestTimerDisplayFormat(value: String?): String {
      return if (value == MINUTES_SECONDS_REST_TIMER_DISPLAY_FORMAT) {
        MINUTES_SECONDS_REST_TIMER_DISPLAY_FORMAT
      } else {
        DEFAULT_REST_TIMER_DISPLAY_FORMAT
      }
    }

    fun formatRemainingSeconds(remainingSeconds: Int, displayFormat: String?): String {
      val normalizedSeconds = max(0, remainingSeconds)
      if (normalizeRestTimerDisplayFormat(displayFormat) == DEFAULT_REST_TIMER_DISPLAY_FORMAT) {
        return "${normalizedSeconds}s"
      }

      val minutes = normalizedSeconds / 60
      val seconds = normalizedSeconds % 60
      return String.format(Locale.US, "%02d:%02d", minutes, seconds)
    }
  }

  private val windowManager = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
  private val mainHandler = Handler(Looper.getMainLooper())

  private var overlayView: LinearLayout? = null
  private var valueView: TextView? = null
  private var openButtonView: TextView? = null
  private var layoutParams: WindowManager.LayoutParams? = null
  private var workoutId: String? = null
  private var sourceSetId: String? = null
  private var endsAtMs: Long = 0L
  private var isFinished = false
  private var restTimerDisplayFormat = DEFAULT_REST_TIMER_DISPLAY_FORMAT
  private var currentX = dp(20)
  private var currentY = dp(180)
  private var updateRunnable: Runnable? = null
  private var overlayAttached = false
  private var componentCallbacksRegistered = false

  init {
    context.registerComponentCallbacks(this)
    componentCallbacksRegistered = true
  }

  fun canDrawOverlays(): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
      return true
    }

    return Settings.canDrawOverlays(context)
  }

  fun show(
    workoutId: String,
    sourceSetId: String?,
    endsAtMs: Long,
    isFinished: Boolean,
    restTimerDisplayFormat: String?,
  ) {
    this.workoutId = workoutId
    this.sourceSetId = sourceSetId
    this.endsAtMs = endsAtMs
    this.isFinished = isFinished
    this.restTimerDisplayFormat = normalizeRestTimerDisplayFormat(restTimerDisplayFormat)
    runOnMainThread {
      if (!canDrawOverlays()) {
        return@runOnMainThread
      }

      showInternal()
    }
  }

  fun update(
    workoutId: String,
    sourceSetId: String?,
    endsAtMs: Long,
    isFinished: Boolean,
    restTimerDisplayFormat: String?,
  ) {
    this.workoutId = workoutId
    this.sourceSetId = sourceSetId
    this.endsAtMs = endsAtMs
    this.isFinished = isFinished
    this.restTimerDisplayFormat = normalizeRestTimerDisplayFormat(restTimerDisplayFormat)
    runOnMainThread {
      if (!canDrawOverlays()) {
        return@runOnMainThread
      }

      if (!isOverlayAttached()) {
        showInternal()
        return@runOnMainThread
      }

      updateOverlayContent()
      if (this.isFinished || remainingSeconds() <= 0) {
        stopTicker()
      } else {
        startTicker()
      }
    }
  }

  fun hide() {
    runOnMainThread {
      hideInternal()
    }
  }

  fun destroy() {
    runOnMainThread {
      hideInternal()
      resetOverlayViewState()
    }
    if (componentCallbacksRegistered) {
      context.unregisterComponentCallbacks(this)
      componentCallbacksRegistered = false
    }
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    runOnMainThread {
      clampOverlayToVisibleBounds()
    }
  }

  @Deprecated("Deprecated in Android")
  override fun onLowMemory() = Unit

  private fun ensureOverlayView(): LinearLayout {
    overlayView?.let { return it }

    val container = LinearLayout(context).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      setPadding(dp(12), dp(10), dp(12), dp(10))
      background = GradientDrawable().apply {
        shape = GradientDrawable.RECTANGLE
        cornerRadius = dp(20).toFloat()
        setColor(Color.parseColor(SURFACE_COLOR))
        setStroke(dp(1), Color.parseColor(BORDER_COLOR))
      }
      elevation = dp(10).toFloat()
    }

    val dragArea = LinearLayout(context).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER_VERTICAL
      setOnTouchListener(createTouchListener())
    }

    val label = TextView(context).apply {
      text = "Descanso"
      setTextColor(Color.parseColor(LABEL_COLOR))
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
      setTypeface(Typeface.DEFAULT)
    }

    val valueTextView = TextView(context).apply {
      setTextColor(Color.parseColor(TEXT_COLOR))
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 30f)
      setTypeface(Typeface.DEFAULT_BOLD)
    }
    valueView = valueTextView

    dragArea.addView(label)
    dragArea.addView(valueTextView)

    val actionsRow = LinearLayout(context).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
    }

    val openButton = buildActionButton("↑", Color.parseColor(PRIMARY_COLOR), 19f).apply {
      setOnClickListener {
        onPressed(workoutId, sourceSetId)
      }
    }
    openButtonView = openButton
    val closeButton = buildActionButton("X", Color.parseColor(MAGENTA_COLOR), 15f).apply {
      setOnClickListener {
        hide()
        onDismissed()
      }
    }

    actionsRow.addView(openButton)
    actionsRow.addView(
      closeButton,
      LinearLayout.LayoutParams(dp(38), dp(38)).apply {
        leftMargin = dp(8)
      },
    )

    container.addView(dragArea)
    container.addView(
      actionsRow,
      LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
        leftMargin = dp(8)
      },
    )

    overlayView = container
    return container
  }

  private fun ensureLayoutParams(): WindowManager.LayoutParams {
    layoutParams?.let {
      it.x = currentX
      it.y = currentY
      return it
    }

    val created = WindowManager.LayoutParams(
      WindowManager.LayoutParams.WRAP_CONTENT,
      WindowManager.LayoutParams.WRAP_CONTENT,
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
      } else {
        @Suppress("DEPRECATION")
        WindowManager.LayoutParams.TYPE_PHONE
      },
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
        WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
      PixelFormat.TRANSLUCENT,
    ).apply {
      gravity = Gravity.TOP or Gravity.START
      x = currentX
      y = currentY
    }

    layoutParams = created
    return created
  }

  private fun createTouchListener(): View.OnTouchListener {
    return object : View.OnTouchListener {
      private var initialTouchX = 0f
      private var initialTouchY = 0f
      private var initialWindowX = 0
      private var initialWindowY = 0
      private var hasMoved = false

      override fun onTouch(view: View, event: MotionEvent): Boolean {
        when (event.actionMasked) {
          MotionEvent.ACTION_DOWN -> {
            initialTouchX = event.rawX
            initialTouchY = event.rawY
            initialWindowX = currentX
            initialWindowY = currentY
            hasMoved = false
            return true
          }

          MotionEvent.ACTION_MOVE -> {
            val overlay = overlayView
            if (overlay == null || !isOverlayAttached()) {
              return true
            }

            val deltaX = event.rawX - initialTouchX
            val deltaY = event.rawY - initialTouchY
            if (abs(deltaX) < dp(4) && abs(deltaY) < dp(4)) {
              return true
            }

            currentX = max(0, initialWindowX + deltaX.toInt())
            currentY = max(0, initialWindowY + deltaY.toInt())
            hasMoved = true
            clampOverlayToVisibleBounds()
            return true
          }

          MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
            if (event.actionMasked == MotionEvent.ACTION_UP && !hasMoved && isFinished) {
              onPressed(workoutId, sourceSetId)
            }
            return true
          }
        }

        return false
      }
    }
  }

  private fun startTicker() {
    stopTicker()
    val runnable = object : Runnable {
      override fun run() {
        if (!isOverlayAttached()) {
          stopTicker()
          return
        }

        updateOverlayContent()
        if (remainingSeconds() <= 0) {
          isFinished = true
          updateOverlayContent()
          stopTicker()
          return
        }

        if (isOverlayAttached()) {
          mainHandler.postDelayed(this, 1000L)
        }
      }
    }

    updateRunnable = runnable
    mainHandler.post(runnable)
  }

  private fun stopTicker() {
    updateRunnable?.let(mainHandler::removeCallbacks)
    updateRunnable = null
  }

  private fun updateOverlayContent() {
    if (remainingSeconds() <= 0) {
      isFinished = true
    }

    valueView?.apply {
      if (isFinished) {
        text = ENDED_TEXT
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
        setMaxWidth(dp(112))
        maxLines = 2
      } else {
        text = formatRemainingSeconds(remainingSeconds(), restTimerDisplayFormat)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 30f)
        setMaxWidth(dp(120))
        maxLines = 1
      }
    }
    openButtonView?.visibility = if (isFinished) View.GONE else View.VISIBLE
  }

  private fun showInternal() {
    val view = ensureOverlayView()
    val params = ensureLayoutParams()

    updateOverlayContent()
    if (isFinished || remainingSeconds() <= 0) {
      stopTicker()
    } else {
      startTicker()
    }

    if (!isOverlayAttached()) {
      safelyAddView(view, params)
      return
    }

    safelyUpdateViewLayout(view, params)
    clampOverlayToVisibleBounds()
  }

  private fun hideInternal() {
    stopTicker()
    val view = overlayView
    overlayAttached = false
    if (view != null && view.parent != null) {
      safelyRemoveView(view)
    }
    resetOverlayViewState()
  }

  private fun safelyAddView(view: View, params: WindowManager.LayoutParams) {
    try {
      windowManager.addView(view, params)
      overlayAttached = true
      view.post { clampOverlayToVisibleBounds() }
    } catch (error: WindowManager.BadTokenException) {
      overlayAttached = false
      stopTicker()
      resetOverlayViewState()
      Log.w(TAG, "Failed to add overlay view", error)
    } catch (error: IllegalArgumentException) {
      overlayAttached = false
      stopTicker()
      resetOverlayViewState()
      Log.w(TAG, "Invalid overlay add operation", error)
    } catch (error: RuntimeException) {
      overlayAttached = false
      stopTicker()
      resetOverlayViewState()
      Log.w(TAG, "Unexpected error while adding overlay view", error)
    }
  }

  private fun safelyUpdateViewLayout(view: View, params: WindowManager.LayoutParams) {
    if (!isOverlayAttached()) {
      return
    }

    try {
      windowManager.updateViewLayout(view, params)
      overlayAttached = true
    } catch (error: IllegalArgumentException) {
      overlayAttached = false
      stopTicker()
      if (view.parent != null) {
        safelyRemoveView(view)
      }
      resetOverlayViewState()
      Log.w(TAG, "Invalid overlay update operation", error)
    } catch (error: RuntimeException) {
      overlayAttached = false
      stopTicker()
      if (view.parent != null) {
        safelyRemoveView(view)
      }
      resetOverlayViewState()
      Log.w(TAG, "Unexpected error while updating overlay view", error)
    }
  }

  private fun safelyRemoveView(view: View) {
    try {
      windowManager.removeView(view)
    } catch (error: IllegalArgumentException) {
      Log.w(TAG, "Invalid overlay remove operation", error)
    } catch (error: RuntimeException) {
      Log.w(TAG, "Unexpected error while removing overlay view", error)
    }
  }

  private fun clampOverlayToVisibleBounds() {
    val view = overlayView ?: return
    if (!isOverlayAttached()) {
      return
    }
    if (view.width <= 0 || view.height <= 0) {
      view.post { clampOverlayToVisibleBounds() }
      return
    }

    val position = clampRestOverlayPosition(
      requestedX = currentX,
      requestedY = currentY,
      overlayWidth = view.width,
      overlayHeight = view.height,
      bounds = getVisibleOverlayBounds(),
    )
    currentX = position.x
    currentY = position.y
    safelyUpdateViewLayout(
      view,
      ensureLayoutParams().apply {
        x = currentX
        y = currentY
      },
    )
  }

  private fun getVisibleOverlayBounds(): RestOverlayBounds {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
      val metrics = context.resources.displayMetrics
      return RestOverlayBounds(left = 0, top = 0, right = metrics.widthPixels, bottom = metrics.heightPixels)
    }

    val windowMetrics: WindowMetrics = windowManager.currentWindowMetrics
    val systemBars = windowMetrics.windowInsets.getInsetsIgnoringVisibility(
      WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout(),
    )
    val windowBounds = windowMetrics.bounds
    return RestOverlayBounds(
      left = windowBounds.left + systemBars.left,
      top = windowBounds.top + systemBars.top,
      right = max(windowBounds.left + systemBars.left, windowBounds.right - systemBars.right),
      bottom = max(windowBounds.top + systemBars.top, windowBounds.bottom - systemBars.bottom),
    )
  }

  private fun isOverlayAttached(): Boolean {
    val attached = overlayAttached && overlayView?.parent != null
    if (!attached) {
      overlayAttached = false
    }
    return attached
  }

  private fun resetOverlayViewState() {
    overlayView = null
    valueView = null
    openButtonView = null
    layoutParams = null
  }

  private fun runOnMainThread(action: () -> Unit) {
    if (Looper.myLooper() == Looper.getMainLooper()) {
      action()
      return
    }

    mainHandler.post(action)
  }

  private fun buildActionButton(label: String, backgroundColor: Int, textSizeSp: Float): TextView {
    return TextView(context).apply {
      text = label
      gravity = Gravity.CENTER
      setTypeface(Typeface.DEFAULT_BOLD)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, textSizeSp)
      setTextColor(Color.parseColor(TEXT_COLOR))
      minWidth = dp(38)
      minHeight = dp(38)
      background = GradientDrawable().apply {
        shape = GradientDrawable.RECTANGLE
        cornerRadius = dp(14).toFloat()
        setColor(backgroundColor)
      }
    }
  }

  private fun remainingSeconds(): Int {
    return max(0L, (endsAtMs - System.currentTimeMillis() + 999L) / 1000L).toInt()
  }

  private fun dp(value: Int): Int {
    return TypedValue.applyDimension(
      TypedValue.COMPLEX_UNIT_DIP,
      value.toFloat(),
      context.resources.displayMetrics,
    ).toInt()
  }
}
