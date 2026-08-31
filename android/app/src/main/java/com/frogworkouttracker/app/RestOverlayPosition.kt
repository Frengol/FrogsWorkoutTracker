package com.frogworkouttracker.app

import kotlin.math.max

internal data class RestOverlayBounds(
  val left: Int,
  val top: Int,
  val right: Int,
  val bottom: Int,
)

internal data class RestOverlayPosition(
  val x: Int,
  val y: Int,
)

internal fun clampRestOverlayPosition(
  requestedX: Int,
  requestedY: Int,
  overlayWidth: Int,
  overlayHeight: Int,
  bounds: RestOverlayBounds,
): RestOverlayPosition {
  val maxX = max(bounds.left, bounds.right - overlayWidth)
  val maxY = max(bounds.top, bounds.bottom - overlayHeight)
  return RestOverlayPosition(
    x = requestedX.coerceIn(bounds.left, maxX),
    y = requestedY.coerceIn(bounds.top, maxY),
  )
}
