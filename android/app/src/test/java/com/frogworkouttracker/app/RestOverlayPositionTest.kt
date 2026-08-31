package com.frogworkouttracker.app

import org.junit.Assert.assertEquals
import org.junit.Test

class RestOverlayPositionTest {
  @Test
  fun `keeps the overlay inside the visible window after rotation or resize`() {
    val position = clampRestOverlayPosition(
      requestedX = 600,
      requestedY = 900,
      overlayWidth = 260,
      overlayHeight = 96,
      bounds = RestOverlayBounds(left = 0, top = 24, right = 720, bottom = 400),
    )

    assertEquals(460, position.x)
    assertEquals(304, position.y)
  }

  @Test
  fun `uses the safe area origin when the requested position is above system bars`() {
    val position = clampRestOverlayPosition(
      requestedX = -10,
      requestedY = 0,
      overlayWidth = 260,
      overlayHeight = 96,
      bounds = RestOverlayBounds(left = 12, top = 40, right = 400, bottom = 800),
    )

    assertEquals(12, position.x)
    assertEquals(40, position.y)
  }
}
