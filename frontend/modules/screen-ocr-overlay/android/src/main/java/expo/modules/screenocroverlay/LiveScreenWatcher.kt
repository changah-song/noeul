package expo.modules.screenocroverlay

import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import kotlin.math.abs
import kotlin.math.max

// How often a burst of frames is sampled while the screen moves.
private const val FRAME_SAMPLE_INTERVAL_MS = 60L
// How long the screen has to stay still before it is read again.
private const val SETTLE_MS = 280L
// Frames that arrive this soon after the boxes are drawn show our own boxes, so
// they become the new "still" reference instead of counting as movement.
private const val REBASELINE_MS = 160L
// After the boxes are hidden, wait for a frame without them before reading.
private const val HIDDEN_FRAME_DELAY_MS = 50L
private const val HIDDEN_FRAME_WAIT_LIMIT_MS = 600L
private const val SAMPLE_DIFF_THRESHOLD = 28
private const val MIN_CHANGED_SAMPLES = 6
private const val CHANGED_SAMPLE_FRACTION = 0.003f
private const val TAG = "ScreenOcrLive"

// Watches the mirrored screen while live reading is on. When the page moves it
// asks for the boxes to be hidden; once the page has been still for SETTLE_MS it
// reads the newest frame and hands back a fresh result. All frame work happens on
// its own thread; listener calls arrive on the main thread.
class LiveScreenWatcher(
  private val session: ScreenCaptureSession,
  private val listener: Listener
) {
  interface Listener {
    fun onLiveMotion()
    fun onLiveResult(result: SerializedOcrResult)
  }

  private val mainHandler = Handler(Looper.getMainLooper())
  private val thread = HandlerThread("ScreenOcrLive").apply { start() }
  private val handler = Handler(thread.looper)

  @Volatile
  private var running = false
  @Volatile
  private var generation = 0

  // Owned by the watcher thread.
  private var held: LiveFrame? = null
  private var heldAtMs = 0L
  private var baseline: IntArray? = null
  private var stale = false
  private var staleSinceMs = 0L
  private var lastSampleMs = 0L
  // When the page last changed by more than a small animation (a blinking caret,
  // a pulsing dot); "still" is measured from here.
  private var lastChangeMs = 0L
  private var sampleScheduled = false
  private var settleScheduled = false

  // Written on the main thread, read on the watcher thread.
  @Volatile
  private var rebaselineUntilMs = 0L
  @Volatile
  private var boxesHiddenAtMs = 0L

  private val sampleRunnable = Runnable {
    sampleScheduled = false
    sample()
  }
  private val settleRunnable = Runnable {
    settleScheduled = false
    settle()
  }

  val isRunning: Boolean
    get() = running

  // `stale` is true when the boxes on screen are not known to match the page.
  fun start(stale: Boolean) {
    val startGeneration = generation + 1
    generation = startGeneration
    running = true
    rebaselineUntilMs = SystemClock.uptimeMillis() + REBASELINE_MS
    handler.post {
      if (generation != startGeneration) {
        return@post
      }
      releaseHeld()
      baseline = null
      this.stale = stale
      staleSinceMs = SystemClock.uptimeMillis()
      lastChangeMs = staleSinceMs
      lastSampleMs = 0L
      if (stale) {
        scheduleSettle()
      }
    }
    session.setFrameListener({ onFrameAvailable() }, handler)
    // Frames queued while the words were frozen fill the reader, and a full
    // reader never reports a new frame, so drain it once straight away.
    handler.post {
      if (generation == startGeneration && !sampleScheduled) {
        sampleScheduled = true
        handler.post(sampleRunnable)
      }
    }
  }

  fun stop() {
    if (!running) {
      return
    }
    running = false
    generation += 1
    session.setFrameListener(null, null)
    handler.post {
      handler.removeCallbacks(sampleRunnable)
      handler.removeCallbacks(settleRunnable)
      sampleScheduled = false
      settleScheduled = false
      releaseHeld()
      baseline = null
      stale = false
    }
  }

  fun shutdown() {
    stop()
    handler.post { thread.quitSafely() }
  }

  // Called on the main thread right after fresh boxes are drawn.
  fun markBoxesShown() {
    rebaselineUntilMs = SystemClock.uptimeMillis() + REBASELINE_MS
  }

  // Called on the main thread when hiding the boxes changed what is on screen.
  fun markBoxesHidden() {
    boxesHiddenAtMs = SystemClock.uptimeMillis()
  }

  private fun onFrameAvailable() {
    if (!running || sampleScheduled) {
      return
    }
    val wait = FRAME_SAMPLE_INTERVAL_MS - (SystemClock.uptimeMillis() - lastSampleMs)
    sampleScheduled = true
    if (wait <= 0L) {
      handler.post(sampleRunnable)
    } else {
      handler.postDelayed(sampleRunnable, wait)
    }
  }

  private fun sample() {
    if (!running) {
      return
    }
    val frame = session.acquireLiveFrame() ?: return
    val now = SystemClock.uptimeMillis()
    lastSampleMs = now
    val previous = held?.signature
    if (previous == null || hasMoved(previous, frame.signature)) {
      lastChangeMs = now
    }
    releaseHeld()
    held = frame
    heldAtMs = now

    val reference = baseline
    when {
      reference == null || now < rebaselineUntilMs -> baseline = frame.signature
      !stale && hasMoved(reference, frame.signature) -> {
        Log.d(TAG, "page moved")
        stale = true
        staleSinceMs = now
        lastChangeMs = now
        val motionGeneration = generation
        mainHandler.post {
          if (running && generation == motionGeneration) {
            listener.onLiveMotion()
          }
        }
      }
    }

    if (stale) {
      scheduleSettle()
    }
  }

  private fun scheduleSettle(delayMs: Long? = null) {
    if (settleScheduled) {
      return
    }
    settleScheduled = true
    val wait = delayMs ?: (lastChangeMs + SETTLE_MS - SystemClock.uptimeMillis())
    handler.postDelayed(settleRunnable, wait.coerceAtLeast(0L))
  }

  private fun settle() {
    if (!running || !stale) {
      return
    }
    val frame = held ?: return
    val now = SystemClock.uptimeMillis()
    if (now - lastChangeMs < SETTLE_MS) {
      scheduleSettle()
      return
    }
    // The held frame may still show the boxes that were just hidden.
    val hiddenAt = boxesHiddenAtMs
    if (
      hiddenAt > 0L &&
      heldAtMs < hiddenAt + HIDDEN_FRAME_DELAY_MS &&
      now - max(hiddenAt, staleSinceMs) < HIDDEN_FRAME_WAIT_LIMIT_MS
    ) {
      scheduleSettle(HIDDEN_FRAME_DELAY_MS)
      return
    }

    val runGeneration = generation
    val result = try {
      session.analyzeLiveFrame(frame)
    } catch (error: Exception) {
      Log.w(TAG, "live OCR failed", error)
      null
    }
    if (!running || generation != runGeneration) {
      return
    }
    if (result == null) {
      // Retry shortly, or on the next frame.
      scheduleSettle(SETTLE_MS)
      return
    }

    // If the page moved while OCR ran, this result is already out of date.
    val readSignature = frame.signature
    session.acquireLiveFrame()?.let { newer ->
      releaseHeld()
      held = newer
      heldAtMs = SystemClock.uptimeMillis()
      if (hasMoved(readSignature, newer.signature)) {
        lastChangeMs = heldAtMs
        scheduleSettle()
        return
      }
    }

    releaseHeld()
    stale = false
    baseline = readSignature
    Log.d(TAG, "page read: ${result.targets.size} targets in ${SystemClock.uptimeMillis() - now} ms")
    mainHandler.post {
      if (running && generation == runGeneration) {
        listener.onLiveResult(result)
      }
    }
  }

  private fun hasMoved(reference: IntArray, current: IntArray): Boolean {
    if (reference.size != current.size) {
      return true
    }
    val needed = max(MIN_CHANGED_SAMPLES, (reference.size * CHANGED_SAMPLE_FRACTION).toInt())
    var changed = 0
    for (index in reference.indices) {
      if (abs(reference[index] - current[index]) > SAMPLE_DIFF_THRESHOLD) {
        changed += 1
        if (changed >= needed) {
          return true
        }
      }
    }
    return false
  }

  private fun releaseHeld() {
    held?.let(session::closeLiveFrame)
    held = null
  }
}
