package expo.modules.nowplaying

import android.service.notification.NotificationListenerService

/** Exists only so the user can give access to what is playing. Reads no notification. */
class NowPlayingListener : NotificationListenerService()
