# WebView JavaScript bridge methods are called by name from page script.
-keepclassmembers class com.kayock.pocketcompanion.MainActivity$PocketBridge {
    @android.webkit.JavascriptInterface <methods>;
}
