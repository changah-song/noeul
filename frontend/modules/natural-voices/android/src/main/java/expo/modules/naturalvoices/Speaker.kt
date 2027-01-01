package expo.modules.naturalvoices

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTimestamp
import android.media.AudioTrack
import android.media.PlaybackParams
import android.os.Build
import android.util.Log
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.max

private const val TAG = "NaturalVoices"
private const val RATE = 24_000
// The loaded packs take a few hundred MB, so they go once the voice has been quiet this long.
private const val IDLE_RELEASE_S = 60L
// Sound quieter than this is the silence around a sentence.
private const val QUIET = 0.01f
// Seconds one unit of word weight takes, until the sentence is made and its real length is known.
private const val ESTIMATED_UNIT_S = 0.05

/** One engine call: [text], which starts at [start] in the utterance. */
internal class Piece(val start: Int, val text: String, val words: List<DoubleArray>)

internal class Utterance(
  val pack: String,
  val dir: File,
  val voice: String,
  val language: String,
  val pieces: List<Piece>,
  val rate: Float,
  val pitch: Float,
  val pauseMs: Int,
  val onWord: (Int, Int) -> Unit,
  /** 'finish', 'cancel' or 'error', and for an error how far into the text it got. */
  val onEnd: (String, Int) -> Unit
) {
  @Volatile var cancelled = false
  @Volatile var made = false
  @Volatile var failedAt = -1
  val sound = LinkedBlockingQueue<FloatArray>()
  val words = WordTimes()
}

/** Which word is being said at a moment of the sound. Filled while speech is made, read while it plays. */
internal class WordTimes {
  private class Timed(val at: Double, val piece: Piece, val index: Int)
  private class Spread(val piece: Piece, val total: Double) { var from = -1.0; var to = -1.0; var done = false }

  private val timed = ArrayList<Timed>()
  private val ranges = HashMap<Piece, IntArray>()
  private val spreads = ArrayList<Spread>()

  /**
   * The engine says when word [index] starts, after saying where its words are.
   * It can count a comma as one; the word before it stays lit then.
   */
  @Synchronized fun word(piece: Piece, index: Int, at: Double) {
    val chars = ranges[piece] ?: return
    if (index * 2 + 1 >= chars.size) return
    val said = piece.text.substring(chars[index * 2], chars[index * 2 + 1])
    if (said.codePoints().anyMatch(Character::isLetterOrDigit)) timed.add(Timed(at, piece, index))
  }
  @Synchronized fun sources(piece: Piece, chars: IntArray) { ranges[piece] = chars }

  /** The engine says nothing: the piece's words share its sound by weight. */
  @Synchronized fun begin(piece: Piece) {
    if (piece.words.isNotEmpty()) spreads.add(Spread(piece, piece.words.last()[3]))
  }
  @Synchronized fun heard(piece: Piece, from: Double, to: Double) {
    val spread = spreads.lastOrNull()?.takeIf { it.piece === piece } ?: return
    if (spread.from < 0) spread.from = from
    spread.to = to
  }
  @Synchronized fun end(piece: Piece) { spreads.lastOrNull()?.takeIf { it.piece === piece }?.done = true }

  /** The word at [now] seconds, as a start and an end in the utterance's text. */
  @Synchronized fun at(now: Double): IntArray? {
    timed.lastOrNull { it.at <= now }?.let { hit ->
      val chars = ranges.getValue(hit.piece)
      return intArrayOf(hit.piece.start + chars[hit.index * 2], hit.piece.start + chars[hit.index * 2 + 1])
    }
    val spread = spreads.lastOrNull { it.from >= 0 && it.from <= now } ?: return null
    val length = if (spread.done) spread.to - spread.from else max(spread.total * ESTIMATED_UNIT_S, spread.to - spread.from)
    val reached = (now - spread.from) / max(length, 0.01) * spread.total
    val word = spread.piece.words.lastOrNull { it[2] <= reached } ?: return null
    return intArrayOf(word[0].toInt(), word[1].toInt())
  }
}

/** Makes and plays one utterance at a time; a new one cuts off the last. */
internal class Speaker {
  private val synthesis = Executors.newSingleThreadScheduledExecutor { Thread(it, "natural-voice-make") }
  private val engines = HashMap<String, Engine>()
  private var release: ScheduledFuture<*>? = null
  @Volatile private var current: Utterance? = null

  @Synchronized fun speak(utterance: Utterance) {
    stop()
    current = utterance
    release?.cancel(false)
    synthesis.execute { make(utterance) }
    Thread({ play(utterance) }, "natural-voice-play").start()
    release = synthesis.schedule({ closeAll() }, IDLE_RELEASE_S, TimeUnit.SECONDS)
  }

  fun stop() { current?.cancelled = true }

  /** Closes the pack before its files are replaced or removed, and waits for that. */
  fun closePack(pack: String) {
    stop()
    synthesis.submit { engines.remove(pack)?.close() }.get()
  }

  fun shutdown() {
    stop()
    synthesis.execute { closeAll() }
    synthesis.shutdown()
  }

  private fun closeAll() {
    engines.values.forEach { it.close() }
    engines.clear()
  }

  // On the synthesis thread.
  private fun make(u: Utterance) {
    var samples = 0L
    for (piece in u.pieces) {
      if (u.cancelled) break
      val startsAt = samples / RATE.toDouble()
      try {
        val engine = engines.getOrPut(u.pack) { Engines.open(u.pack, u.dir) }
        u.words.begin(piece)
        engine.speak(u.voice, u.language, piece.text, object : SpeechSink {
          override fun audio(samples_: FloatArray): Boolean {
            val first = samples_.indexOfFirst { abs(it) > QUIET }
            if (first >= 0) {
              val last = samples_.indexOfLast { abs(it) > QUIET }
              u.words.heard(piece, (samples + first) / RATE.toDouble(), (samples + last) / RATE.toDouble())
            }
            samples += samples_.size
            u.sound.add(samples_)
            return !u.cancelled
          }
          override fun word(index: Int, start: Double) = u.words.word(piece, index, startsAt + start)
          override fun sources(ranges: IntArray) = u.words.sources(piece, charOffsets(piece.text, ranges))
        })
        u.words.end(piece)
      } catch (e: Throwable) {
        // Throwable: a library that won't load is an Error, and the phone's voice can still read this.
        if (!u.cancelled) {
          Log.w(TAG, "${u.pack} could not say a sentence: ${e.message}")
          u.failedAt = piece.start
        }
        break
      }
    }
    u.made = true
  }

  private fun play(u: Utterance) {
    val outcome = try {
      playSound(u)
    } catch (e: Exception) {
      Log.w(TAG, "Playback stopped: ${e.message}")
      if (u.failedAt < 0) u.failedAt = 0
      u.cancelled = true
      "error"
    }
    u.onEnd(outcome, max(0, u.failedAt))
  }

  private fun playSound(u: Utterance): String {
    // Loading a pack takes a moment; the track opens once there is sound for it.
    var chunk: FloatArray? = null
    while (chunk == null) {
      if (u.cancelled) return "cancel"
      // `made` first: it is set after the last sound is queued.
      val made = u.made
      chunk = u.sound.poll(if (made) 0 else 20, TimeUnit.MILLISECONDS)
      if (chunk == null && made) return if (u.failedAt >= 0) "error" else "finish"
    }
    val track = openTrack(u)
    try {
      val position = PlayPosition(track, u.rate)
      val silence = FloatArray(RATE / 20)
      var offset = 0
      var written = 0L
      // Where the sound ends, pause included, once all of it is written.
      // Silence follows until it has played: AudioTrack.stop() would play the
      // rest out too, but says nothing about when it is done.
      var end = Long.MAX_VALUE
      var lit: IntArray? = null
      while (!u.cancelled) {
        if (chunk == null && end == Long.MAX_VALUE) {
          val made = u.made
          chunk = u.sound.poll()
          offset = 0
          if (chunk == null && made) end = written + RATE * u.pauseMs / 1000
        }
        val source = chunk ?: if (end != Long.MAX_VALUE) silence else null
        var wrote = 0
        if (source != null) {
          val from = if (source === silence) 0 else offset
          wrote = track.write(source, from, source.size - from, AudioTrack.WRITE_NON_BLOCKING)
          if (wrote < 0) throw IllegalStateException("AudioTrack write failed ($wrote)")
          written += wrote
          if (source !== silence) {
            offset += wrote
            if (offset >= source.size) chunk = null
          }
        }
        if (track.playbackHeadPosition.toLong() >= end) break
        u.words.at(position.seconds())?.let { word ->
          if (!word.contentEquals(lit)) {
            lit = word
            u.onWord(word[0], word[1])
          }
        }
        if (wrote == 0) Thread.sleep(15)
      }
      if (u.cancelled) return "cancel"
      return if (u.failedAt >= 0) "error" else "finish"
    } finally {
      runCatching { track.pause(); track.flush() }
      track.release()
    }
  }

  private fun openTrack(u: Utterance): AudioTrack {
    val channel = AudioFormat.CHANNEL_OUT_MONO
    val encoding = AudioFormat.ENCODING_PCM_FLOAT
    // Half a second: enough to ride out a busy moment with the screen off.
    val bytes = max(AudioTrack.getMinBufferSize(RATE, channel, encoding), RATE / 2 * 4)
    val track = AudioTrack.Builder()
      .setAudioAttributes(
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_MEDIA)
          .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
          .build()
      )
      .setAudioFormat(AudioFormat.Builder().setEncoding(encoding).setSampleRate(RATE).setChannelMask(channel).build())
      .setBufferSizeInBytes(bytes)
      .setTransferMode(AudioTrack.MODE_STREAM)
      .build()
    // Start as soon as there is a little sound, not when the buffer is full.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) track.setStartThresholdInFrames(RATE / 10)
    if (u.rate != 1f || u.pitch != 1f) {
      runCatching { track.playbackParams = PlaybackParams().setSpeed(u.rate).setPitch(u.pitch) }
        .onFailure { Log.w(TAG, "This phone can't change the voice's speed: ${it.message}") }
    }
    track.play()
    return track
  }

  /** Byte offsets in the text's UTF-8 as offsets in the string. */
  private fun charOffsets(text: String, bytes: IntArray): IntArray {
    val raw = text.toByteArray()
    return IntArray(bytes.size) { i -> String(raw, 0, bytes[i].coerceIn(0, raw.size)).length }
  }
}

/** What is coming out of the speaker now: what the track has taken, less the time it takes to be heard. */
private class PlayPosition(private val track: AudioTrack, private val rate: Float) {
  private val stamp = AudioTimestamp()

  fun seconds(): Double {
    val head = track.playbackHeadPosition.toLong()
    if (!track.getTimestamp(stamp) || stamp.framePosition <= 0) return head / RATE.toDouble()
    val since = (System.nanoTime() - stamp.nanoTime) / 1e9 * rate
    return (stamp.framePosition / RATE.toDouble() + since).coerceIn(0.0, head / RATE.toDouble())
  }
}
