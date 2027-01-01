# Called by name from C++.
-keep class expo.modules.naturalvoices.NeuttsNative { *; }
-keep class expo.modules.naturalvoices.PhononNative { *; }
-keep interface expo.modules.naturalvoices.SpeechSink { *; }
-keepclassmembers class * implements expo.modules.naturalvoices.SpeechSink { *; }
