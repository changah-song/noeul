// What both bridges share: strings as UTF-8 bytes, errors as exceptions, and
// the Kotlin SpeechSink that takes the sound.
#pragma once
#include <jni.h>
#include <string>

inline std::string text_of(JNIEnv *env, jbyteArray bytes) {
  std::string text(env->GetArrayLength(bytes), '\0');
  env->GetByteArrayRegion(bytes, 0, (jsize)text.size(), reinterpret_cast<jbyte *>(&text[0]));
  return text;
}

inline void fail(JNIEnv *env, const char *message) {
  if (env->ExceptionCheck()) return;
  env->ThrowNew(env->FindClass("java/lang/IllegalStateException"), message && *message ? message : "unknown error");
}

struct Sink {
  JNIEnv *env;
  jobject target;
  jmethodID audio, word, sources;

  Sink(JNIEnv *e, jobject t) : env(e), target(t) {
    jclass type = e->GetObjectClass(t);
    audio = e->GetMethodID(type, "audio", "([F)Z");
    word = e->GetMethodID(type, "word", "(ID)V");
    sources = e->GetMethodID(type, "sources", "([I)V");
  }

  // False stops the engine: the reader moved on, or Kotlin threw.
  bool send(const float *samples, size_t count) {
    jfloatArray chunk = env->NewFloatArray((jsize)count);
    if (!chunk) return false;
    env->SetFloatArrayRegion(chunk, 0, (jsize)count, samples);
    jboolean more = env->CallBooleanMethod(target, audio, chunk);
    env->DeleteLocalRef(chunk);
    return !env->ExceptionCheck() && more;
  }
};
