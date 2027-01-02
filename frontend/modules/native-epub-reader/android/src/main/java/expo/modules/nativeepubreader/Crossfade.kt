package expo.modules.nativeepubreader

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.drawable.BitmapDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.view.WindowInsetsController
import android.view.animation.PathInterpolator
import android.view.inspector.WindowInspector
import java.lang.ref.WeakReference
import java.util.WeakHashMap

// A cover that was never told to go goes by itself.
private const val COVER_TIMEOUT_MS = 2000L
// The longest the new colours wait for the page to be laid out in them.
private const val LAYOUT_WAIT_MS = 500L

// A picture of `root` as it is now, laid over it, so whatever changes under it
// can be faded to rather than jumped to.
internal class ViewCover private constructor(
  private val root: ViewGroup,
  private val drawable: BitmapDrawable
) {
  private var animator: ValueAnimator? = null

  // The view can move while it is covered (a reading mode with other room
  // above its text): the picture stays where it was on the screen.
  private val takenAt = IntArray(2).also { root.getLocationInWindow(it) }
  private val movedTo = IntArray(2)
  private val keepInPlace = ViewTreeObserver.OnPreDrawListener {
    root.getLocationInWindow(movedTo)
    val left = takenAt[0] - movedTo[0]
    val top = takenAt[1] - movedTo[1]
    if (drawable.bounds.left != left || drawable.bounds.top != top) {
      drawable.bounds = Rect(left, top, left + drawable.bounds.width(), top + drawable.bounds.height())
    }
    true
  }

  init {
    root.viewTreeObserver.addOnPreDrawListener(keepInPlace)
  }

  fun fadeOut(durationMs: Long) {
    if (animator != null) return
    animator = ValueAnimator.ofInt(255, 0).apply {
      duration = durationMs
      interpolator = PathInterpolator(0.2f, 0.8f, 0.2f, 1f)
      addUpdateListener { drawable.alpha = it.animatedValue as Int }
      addListener(object : AnimatorListenerAdapter() {
        override fun onAnimationEnd(animation: Animator) = drop()
      })
      start()
    }
  }

  fun remove() {
    val running = animator
    if (running != null) running.cancel() else drop()
  }

  private fun drop() {
    root.overlay.remove(drawable)
    root.viewTreeObserver.removeOnPreDrawListener(keepInPlace)
  }

  companion object {
    // `solidOnly` keeps just what is drawn solid. A dialog's window is mostly
    // a see-through dimming, and two of those on top of each other are darker
    // than either.
    fun over(root: ViewGroup, solidOnly: Boolean = false): ViewCover? {
      if (root.width <= 0 || root.height <= 0) return null
      return try {
        var picture = Bitmap.createBitmap(root.width, root.height, Bitmap.Config.ARGB_8888)
        root.draw(Canvas(picture))
        if (solidOnly) picture = solidParts(picture)
        val drawable = BitmapDrawable(root.resources, picture)
        drawable.setBounds(0, 0, root.width, root.height)
        root.overlay.add(drawable)
        ViewCover(root, drawable)
      } catch (_: OutOfMemoryError) {
        null
      } catch (error: RuntimeException) {
        // Something on screen that can't be drawn to a bitmap: no cross-fade.
        Log.w("ViewCover", "Could not draw the screen: ${error.message}")
        null
      }
    }

    private fun solidParts(source: Bitmap): Bitmap {
      val result = Bitmap.createBitmap(source.width, source.height, Bitmap.Config.ARGB_8888)
      val paint = Paint().apply {
        colorFilter = ColorMatrixColorFilter(ColorMatrix(floatArrayOf(
          1f, 0f, 0f, 0f, 0f,
          0f, 1f, 0f, 0f, 0f,
          0f, 0f, 1f, 0f, 0f,
          0f, 0f, 0f, 10f, -9f * 255f
        )))
      }
      Canvas(result).drawBitmap(source, 0f, 0f, paint)
      source.recycle()
      return result
    }
  }
}

// The whole screen changing at once (light, sepia, dark): see
// services/crossfade.js. Main thread only.
internal object ScreenCrossfade {
  private val handler = Handler(Looper.getMainLooper())
  private val layingOut = WeakHashMap<View, Boolean>()
  private var covers = emptyList<ViewCover>()
  private var waitingMs: Long? = null
  private var onFade: (() -> Unit)? = null
  private var mainWindow: WeakReference<View>? = null
  private val giveUp = Runnable { clear() }
  private val stopWaiting = Runnable { fade() }

  val isActive: Boolean get() = covers.isNotEmpty()

  fun begin(activity: Activity?) {
    clear()
    val main = activity?.window?.decorView
    mainWindow = main?.let { WeakReference(it) }
    val roots = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      WindowInspector.getGlobalWindowViews()
    } else {
      listOfNotNull(main)
    }
    covers = roots.filterIsInstance<ViewGroup>()
      .filter { it.isShown }
      .mapNotNull { ViewCover.over(it, solidOnly = it !== main) }
    if (isActive) handler.postDelayed(giveUp, COVER_TIMEOUT_MS)
  }

  // `started` is called when the fade begins, or at once when there is none.
  fun finish(durationMs: Long, started: () -> Unit) {
    if (!isActive) {
      started()
      return
    }
    waitingMs = durationMs
    onFade = started
    if (layingOut.isEmpty()) {
      fade()
    } else {
      handler.postDelayed(stopWaiting, LAYOUT_WAIT_MS)
    }
  }

  // The page's ink is part of its layout, so a theme change lays it out again.
  // One out of sight (a book left open behind a song) draws no frame to say it
  // is done in, and nothing of it shows: it isn't waited for.
  fun layoutStarted(reader: View) {
    if (!reader.isAttachedToWindow || !reader.isShown) return
    layingOut[reader] = true
  }

  fun layoutSettled(reader: View) {
    if (layingOut.remove(reader) == null) return
    if (layingOut.isEmpty() && waitingMs != null) handler.post(stopWaiting)
  }

  private fun fade() {
    val durationMs = waitingMs ?: return
    waitingMs = null
    handler.removeCallbacks(stopWaiting)
    handler.removeCallbacks(giveUp)
    covers.forEach { it.fadeOut(durationMs) }
    covers = emptyList()
    matchStatusBars()
    tellStarted()
  }

  // An open dialog keeps the status bar icons it was opened with; they follow
  // the screen behind it to the new colours.
  private fun matchStatusBars() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return
    val main = mainWindow?.get()?.takeIf { it.isAttachedToWindow } ?: return
    val mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or
      WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
    val appearance = main.windowInsetsController?.systemBarsAppearance ?: return
    WindowInspector.getGlobalWindowViews().forEach {
      if (it !== main) it.windowInsetsController?.setSystemBarsAppearance(appearance and mask, mask)
    }
  }

  private fun clear() {
    handler.removeCallbacks(stopWaiting)
    handler.removeCallbacks(giveUp)
    waitingMs = null
    covers.forEach { it.remove() }
    covers = emptyList()
    tellStarted()
  }

  private fun tellStarted() {
    val started = onFade ?: return
    onFade = null
    started()
  }
}
