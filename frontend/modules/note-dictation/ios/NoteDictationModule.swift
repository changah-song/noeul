import AVFoundation
import ExpoModulesCore
import Speech

// Speaking a note instead of typing it, through the phone's own speech
// recognition. The events are those of NoteDictationModule.kt.
public class NoteDictationModule: Module {
  private let engine = AVAudioEngine()
  private var request: SFSpeechAudioBufferRecognitionRequest?
  private var task: SFSpeechRecognitionTask?
  private var quietTimer: Timer?
  private var heard = ""
  // The audio session as it was, put back afterwards (the listen player's).
  private var sessionBefore: (AVAudioSession.Category, AVAudioSession.Mode, AVAudioSession.CategoryOptions)?
  // A pause this long ends the stretch, as Android's recogniser does.
  private let pauseSeconds: TimeInterval = 2.2
  private let firstWordSeconds: TimeInterval = 6

  public func definition() -> ModuleDefinition {
    Name("NoteDictation")
    Events("onDictation")

    // Whether the phone can do it at all. A recogniser that is only away for now
    // (no network) still gets its button: starting it says what is wrong.
    Function("isAvailable") { !SFSpeechRecognizer.supportedLocales().isEmpty }

    AsyncFunction("requestPermission") { (promise: Promise) in
      SFSpeechRecognizer.requestAuthorization { status in
        guard status == .authorized else { return promise.resolve(false) }
        AVAudioSession.sharedInstance().requestRecordPermission { promise.resolve($0) }
      }
    }

    AsyncFunction("start") { (language: String) in self.start(language) }.runOnQueue(.main)
    AsyncFunction("stop") { self.finish() }.runOnQueue(.main)
    AsyncFunction("cancel") { self.release() }.runOnQueue(.main)

    OnAppEntersBackground { DispatchQueue.main.async { self.finish() } }
    OnDestroy { DispatchQueue.main.async { self.release() } }
  }

  private func send(_ type: String, _ rest: [String: Any] = [:]) {
    sendEvent("onDictation", rest.merging(["type": type]) { first, _ in first })
  }

  private func fail(_ reason: String) {
    release()
    send("error", ["reason": reason])
  }

  private func start(_ language: String) {
    release()
    guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: language)) else { return fail("language") }
    guard recognizer.isAvailable else { return fail("network") }
    let next = SFSpeechAudioBufferRecognitionRequest()
    next.shouldReportPartialResults = true
    if #available(iOS 16.0, *) { next.addsPunctuation = true }

    do {
      let session = AVAudioSession.sharedInstance()
      sessionBefore = (session.category, session.mode, session.categoryOptions)
      try session.setCategory(.playAndRecord, mode: .measurement, options: [.duckOthers, .defaultToSpeaker])
      try session.setActive(true, options: .notifyOthersOnDeactivation)
      let input = engine.inputNode
      let format = input.outputFormat(forBus: 0)
      // No microphone to speak of (a simulator without one).
      guard format.sampleRate > 0, format.channelCount > 0 else { return fail("failed") }
      input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self, weak next] buffer, _ in
        next?.append(buffer)
        let level = Self.level(of: buffer)
        DispatchQueue.main.async { if self?.request === next { self?.send("level", ["level": level]) } }
      }
      engine.prepare()
      try engine.start()
    } catch {
      return fail("failed")
    }

    request = next
    heard = ""
    stopAfter(firstWordSeconds)
    task = recognizer.recognitionTask(with: next) { [weak self, weak next] result, error in
      DispatchQueue.main.async {
        guard let self, let next, self.request === next else { return }
        if let text = result?.bestTranscription.formattedString, !text.isEmpty {
          self.heard = text
          if result?.isFinal == true { return self.finish() }
          self.send("partial", ["text": text])
          self.stopAfter(self.pauseSeconds)
        }
        // With something heard, an error is only the end of it.
        if error != nil { self.finish() }
      }
    }
  }

  private func stopAfter(_ seconds: TimeInterval) {
    quietTimer?.invalidate()
    quietTimer = Timer.scheduledTimer(withTimeInterval: seconds, repeats: false) { [weak self] _ in self?.finish() }
  }

  private func finish() {
    guard request != nil else { return }
    let text = heard.trimmingCharacters(in: .whitespacesAndNewlines)
    release()
    if !text.isEmpty { send("final", ["text": text]) }
    send("end")
  }

  private func release() {
    quietTimer?.invalidate()
    quietTimer = nil
    request?.endAudio()
    request = nil
    task?.cancel()
    task = nil
    heard = ""
    if engine.isRunning { engine.stop() }
    if let before = sessionBefore {
      engine.inputNode.removeTap(onBus: 0)
      sessionBefore = nil
      let session = AVAudioSession.sharedInstance()
      try? session.setActive(false, options: .notifyOthersOnDeactivation)
      try? session.setCategory(before.0, mode: before.1, options: before.2)
    }
  }

  private static func level(of buffer: AVAudioPCMBuffer) -> Double {
    guard let samples = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return 0 }
    var sum: Float = 0
    for index in 0..<Int(buffer.frameLength) { sum += samples[index] * samples[index] }
    let decibels = 20 * log10(max(sqrt(sum / Float(buffer.frameLength)), 0.000_01))
    return Double(min(max((decibels + 50) / 40, 0), 1))
  }
}
