#include "bridge.h"
// The header is plain C and doesn't say so itself.
extern "C" {
#include "ptts.h"
}

#define NATIVE(type, name) extern "C" JNIEXPORT type JNICALL Java_expo_modules_naturalvoices_PhononNative_##name

static PttsHandle *handle_of(jlong handle) { return reinterpret_cast<PttsHandle *>(handle); }

NATIVE(jlong, open)(JNIEnv *env, jobject, jbyteArray dir) {
  PttsHandle *handle = ptts_new(text_of(env, dir).c_str(), PTTS_UNIT_CPU, "en");
  if (!handle) fail(env, ptts_last_error(nullptr));
  return reinterpret_cast<jlong>(handle);
}

NATIVE(void, setVoice)(JNIEnv *env, jobject, jlong handle, jbyteArray name) {
  if (!ptts_set_voice(handle_of(handle), text_of(env, name).c_str())) fail(env, ptts_last_error(handle_of(handle)));
}

static bool on_audio(const float *samples, size_t count, void *user) {
  return static_cast<Sink *>(user)->send(samples, count);
}

NATIVE(void, speak)(JNIEnv *env, jobject, jlong handle, jbyteArray text, jobject target) {
  Sink sink(env, target);
  PttsResult result{};
  ptts_set_seed(handle_of(handle), 0);
  if (!ptts_speak(handle_of(handle), text_of(env, text).c_str(), on_audio, &sink, &result)) {
    fail(env, ptts_last_error(handle_of(handle)));
  }
}

NATIVE(void, close)(JNIEnv *, jobject, jlong handle) { ptts_free(handle_of(handle)); }
