package com.msstudio.ai.player;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.Insets;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

public class MainActivity extends Activity {

    private static final String ASSET_HOST = "appassets.msstudio.local";
    private static final String MEDIA_HOST = "media.msstudio.local";
    private static final String APP_START_URL = "https://" + ASSET_HOST + "/index.html";
    private static final int REQ_FILE_CHOOSER = 1001;
    private static final int REQ_MEDIA_PERMS = 1002;

    private WebView webView;
    private FrameLayout rootLayout;
    private View customVideoView;
    private WebChromeClient.CustomViewCallback customViewCallback;
    private ValueCallback<Uri[]> filePathCallback;

    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        setVolumeControlStream(AudioManager.STREAM_MUSIC);

        Window window = getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.setStatusBarColor(Color.parseColor("#0B0D14"));
        window.setNavigationBarColor(Color.parseColor("#0B0D14"));

        rootLayout = new FrameLayout(this);
        rootLayout.setBackgroundColor(Color.parseColor("#0B0D14"));

        rootLayout.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                Insets bars = insets.getInsets(
                    WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()
                );
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsets.CONSUMED;
            } else {
                view.setPadding(
                    insets.getSystemWindowInsetLeft(),
                    insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(),
                    insets.getSystemWindowInsetBottom()
                );
                return insets.consumeSystemWindowInsets();
            }
        });

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#0B0D14"));
        rootLayout.addView(
            webView,
            new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        );
        setContentView(rootLayout);
        rootLayout.requestApplyInsets();

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);

        webView.addJavascriptInterface(new AndroidBridge(), "AndroidBridge");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri == null) return super.shouldInterceptRequest(view, request);

                String host = uri.getHost();
                if (ASSET_HOST.equals(host)) {
                    return serveLocalAsset(uri.getPath());
                }
                if (MEDIA_HOST.equals(host)) {
                    return serveDeviceMedia(uri.getPath());
                }
                return super.shouldInterceptRequest(view, request);
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(
                WebView webView,
                ValueCallback<Uri[]> callback,
                FileChooserParams fileChooserParams
            ) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"audio/*", "video/*", "image/*", "text/plain"});
                try {
                    startActivityForResult(Intent.createChooser(intent, "Select Media"), REQ_FILE_CHOOSER);
                    return true;
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
            }

            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (customVideoView != null) {
                    callback.onCustomViewHidden();
                    return;
                }
                customVideoView = view;
                customViewCallback = callback;
                rootLayout.addView(
                    customVideoView,
                    new FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.MATCH_PARENT,
                        FrameLayout.LayoutParams.MATCH_PARENT
                    )
                );
                webView.setVisibility(View.GONE);
            }

            @Override
            public void onHideCustomView() {
                if (customVideoView == null) return;
                rootLayout.removeView(customVideoView);
                customVideoView = null;
                webView.setVisibility(View.VISIBLE);
                if (customViewCallback != null) {
                    customViewCallback.onCustomViewHidden();
                    customViewCallback = null;
                }
            }
        });

        requestMediaPermissionsIfNeeded();
        webView.loadUrl(APP_START_URL);
    }

    private void requestMediaPermissionsIfNeeded() {
        if (Build.VERSION.SDK_INT >= 33) {
            boolean needAudio = checkSelfPermission(Manifest.permission.READ_MEDIA_AUDIO) != PackageManager.PERMISSION_GRANTED;
            boolean needVideo = checkSelfPermission(Manifest.permission.READ_MEDIA_VIDEO) != PackageManager.PERMISSION_GRANTED;
            if (needAudio || needVideo) {
                requestPermissions(
                    new String[]{Manifest.permission.READ_MEDIA_AUDIO, Manifest.permission.READ_MEDIA_VIDEO},
                    REQ_MEDIA_PERMS
                );
            }
        } else if (checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.READ_EXTERNAL_STORAGE}, REQ_MEDIA_PERMS);
        }
    }

    private WebResourceResponse serveLocalAsset(String rawPath) {
        String path = (rawPath == null || rawPath.isEmpty() || "/".equals(rawPath)) ? "index.html" : rawPath;
        if (path.startsWith("/")) path = path.substring(1);

        if (path.startsWith("api/ai/status")) {
            byte[] json = "{\"hybridReady\":true,\"cloudGemini\":false,\"model\":\"on-device-android-ai\"}".getBytes();
            return makeCorsResponse("application/json", new ByteArrayInputStream(json));
        }
        if (path.startsWith("api/convert/capabilities")) {
            byte[] json = "{\"ffmpeg\":false,\"audioFormats\":[\"wav\"],\"videoFormats\":[]}".getBytes();
            return makeCorsResponse("application/json", new ByteArrayInputStream(json));
        }
        if (path.startsWith("api/ai/")) {
            byte[] json = "{\"fallback\":true,\"mode\":\"local\"}".getBytes();
            return makeCorsResponse("application/json", new ByteArrayInputStream(json));
        }
        if (path.startsWith("api/")) {
            byte[] json = "[]".getBytes();
            return makeCorsResponse("application/json", new ByteArrayInputStream(json));
        }

        try {
            InputStream is = getAssets().open("www/" + path);
            return makeCorsResponse(guessMimeType(path), is);
        } catch (Exception e) {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
        }
    }

    private WebResourceResponse serveDeviceMedia(String rawPath) {
        if (rawPath == null) return null;
        try {
            boolean isVideo = rawPath.startsWith("/video/");
            String idStr = rawPath.replace("/audio/", "").replace("/video/", "");
            long id = Long.parseLong(idStr);
            Uri base = isVideo ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI : MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
            Uri contentUri = ContentUris.withAppendedId(base, id);
            ContentResolver cr = getContentResolver();
            String mime = cr.getType(contentUri);
            if (mime == null) mime = isVideo ? "video/mp4" : "audio/mpeg";
            InputStream is = cr.openInputStream(contentUri);
            if (is == null) return null;
            return makeCorsResponse(mime, is);
        } catch (Exception e) {
            return null;
        }
    }

    private WebResourceResponse makeCorsResponse(String mime, InputStream stream) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Access-Control-Allow-Origin", "*");
        headers.put("Cache-Control", "no-cache");
        return new WebResourceResponse(mime, "utf-8", 200, "OK", headers, stream);
    }

    private String guessMimeType(String path) {
        String p = path.toLowerCase();
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "application/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".mp3")) return "audio/mpeg";
        if (p.endsWith(".wav")) return "audio/wav";
        if (p.endsWith(".mp4")) return "video/mp4";
        return "application/octet-stream";
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILE_CHOOSER && filePathCallback != null) {
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int count = data.getClipData().getItemCount();
                    results = new Uri[count];
                    for (int i = 0; i < count; i++) {
                        results[i] = data.getClipData().getItemAt(i).getUri();
                    }
                } else if (data.getData() != null) {
                    results = new Uri[]{data.getData()};
                }
            }
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
        }
    }

    @Override
    public void onBackPressed() {
        if (customVideoView != null) {
            webView.getWebChromeClient().onHideCustomView();
            return;
        }
        webView.evaluateJavascript(
            "(window.__larkPulseHandleAndroidBack && window.__larkPulseHandleAndroidBack()) ? '1' : '0'",
            value -> {
                if (!"\"1\"".equals(value)) {
                    runOnUiThread(() -> {
                        if (webView.canGoBack()) webView.goBack();
                        else MainActivity.super.onBackPressed();
                    });
                }
            }
        );
    }

    public class AndroidBridge {
        @JavascriptInterface
        public String getAppVersion() {
            return "1.2.0-play-release";
        }

        @JavascriptInterface
        public void setSystemBarColor(final String hexColor) {
            runOnUiThread(() -> {
                try {
                    int base = Color.parseColor(hexColor);
                    int darkTint = Color.rgb(
                        Math.max(10, (int) (Color.red(base) * 0.28f)),
                        Math.max(12, (int) (Color.green(base) * 0.28f)),
                        Math.max(20, (int) (Color.blue(base) * 0.28f))
                    );
                    getWindow().setStatusBarColor(darkTint);
                    getWindow().setNavigationBarColor(darkTint);
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public String scanDeviceMedia() {
            JSONArray results = new JSONArray();
            try {
                boolean hasAudioPerm = Build.VERSION.SDK_INT >= 33
                    ? checkSelfPermission(Manifest.permission.READ_MEDIA_AUDIO) == PackageManager.PERMISSION_GRANTED
                    : checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;

                if (hasAudioPerm) {
                    String[] cols = {
                        MediaStore.Audio.Media._ID,
                        MediaStore.Audio.Media.TITLE,
                        MediaStore.Audio.Media.ARTIST,
                        MediaStore.Audio.Media.ALBUM,
                        MediaStore.Audio.Media.DURATION
                    };
                    Cursor c = getContentResolver().query(
                        MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                        cols,
                        MediaStore.Audio.Media.IS_MUSIC + "!= 0",
                        null,
                        MediaStore.Audio.Media.DATE_ADDED + " DESC"
                    );
                    if (c != null) {
                        int count = 0;
                        while (c.moveToNext() && count < 150) {
                            long id = c.getLong(0);
                            JSONObject o = new JSONObject();
                            o.put("id", id);
                            o.put("title", c.getString(1));
                            o.put("artist", c.getString(2));
                            o.put("album", c.getString(3));
                            o.put("durationMs", c.getLong(4));
                            o.put("folder", "Android Music");
                            o.put("isVideo", false);
                            o.put("url", "https://" + MEDIA_HOST + "/audio/" + id);
                            results.put(o);
                            count++;
                        }
                        c.close();
                    }
                }
            } catch (Exception ignored) {
            }
            return results.toString();
        }
    }
}
