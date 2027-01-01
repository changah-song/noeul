#include "bridge.h"
#include <vector>
#include "neutts.h"

#define NATIVE(type, name) extern "C" JNIEXPORT type JNICALL Java_expo_modules_naturalvoices_NeuttsNative_##name

NATIVE(jlong, open)(JNIEnv *env, jobject, jbyteArray backbone, jbyteArray decoder, jbyteArray data) {
  std::string b = text_of(env, backbone), d = text_of(env, decoder), dir = text_of(env, data);
  neutts_options options = neutts_options_default();
  options.data_dir = dir.c_str();
  options.telemetry = 0;
  neutts_model *model = nullptr;
  if (neutts_model_open(b.c_str(), d.c_str(), &options, &model) != NEUTTS_OK) fail(env, neutts_last_error());
  return reinterpret_cast<jlong>(model);
}

NATIVE(jlong, openVoice)(JNIEnv *env, jobject, jlong model, jbyteArray path, jbyteArray transcript, jbyteArray language) {
  neutts_voice *voice = nullptr;
  if (neutts_voice_open(reinterpret_cast<neutts_model *>(model), text_of(env, path).c_str(), text_of(env, transcript).c_str(),
                        text_of(env, language).c_str(), &voice) != NEUTTS_OK) {
    fail(env, neutts_last_error());
  }
  return reinterpret_cast<jlong>(voice);
}

static int on_audio(const float *samples, size_t count, void *user) {
  return static_cast<Sink *>(user)->send(samples, count) ? 1 : 0;
}

static void on_sources(int count, const size_t *begins, const size_t *ends, void *user) {
  auto *sink = static_cast<Sink *>(user);
  if (sink->env->ExceptionCheck()) return;
  std::vector<jint> ranges;
  for (int i = 0; i < count; i++) {
    ranges.push_back((jint)begins[i]);
    ranges.push_back((jint)ends[i]);
  }
  jintArray array = sink->env->NewIntArray((jsize)ranges.size());
  if (!array) return;
  sink->env->SetIntArrayRegion(array, 0, (jsize)ranges.size(), ranges.data());
  sink->env->CallVoidMethod(sink->target, sink->sources, array);
  sink->env->DeleteLocalRef(array);
}

static void on_word(int index, const char *, double start, double, void *user) {
  auto *sink = static_cast<Sink *>(user);
  if (!sink->env->ExceptionCheck()) sink->env->CallVoidMethod(sink->target, sink->word, index, start);
}

NATIVE(void, speak)(JNIEnv *env, jobject, jlong model, jlong voice, jbyteArray text, jbyteArray language, jobject target) {
  Sink sink(env, target);
  neutts_stream_options options = neutts_stream_options_default();
  options.sentences = 1;
  if (neutts_synthesize_stream_ex(reinterpret_cast<neutts_model *>(model), reinterpret_cast<neutts_voice *>(voice),
                                  text_of(env, text).c_str(), text_of(env, language).c_str(), 0, &options,
                                  on_audio, on_sources, on_word, &sink, nullptr) != NEUTTS_OK) {
    fail(env, neutts_last_error());
  }
}

NATIVE(void, closeVoice)(JNIEnv *, jobject, jlong voice) { neutts_voice_close(reinterpret_cast<neutts_voice *>(voice)); }
NATIVE(void, close)(JNIEnv *, jobject, jlong model) { neutts_model_close(reinterpret_cast<neutts_model *>(model)); }
