package com.equitosfx.doodlenight;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.util.Log;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.TextView;

import java.io.IOException;
import java.util.Locale;
import java.io.InputStream;

/**
 * Starts the local game server and shows the TV screen (a web page served by that server)
 * full-screen. Phones on the same Wi-Fi connect to the same server.
 */
public class MainActivity extends Activity {

    private static final String TAG = "DoodleNight";
    private static final int PORT = 8080;

    private GameServer server;
    private WebView web;
    private UpdateManager updates;
    private TextToSpeech tts;
    private boolean ttsReady;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON | WindowManager.LayoutParams.FLAG_FULLSCREEN);

        server = new GameServer(path -> {
            try {
                return getAssets().open("web/" + path);
            } catch (IOException e) {
                return null;
            }
        }, msg -> Log.d(TAG, msg));

        int port;
        try {
            port = server.start(PORT);
        } catch (IOException e) {
            showError("Doodle Night couldn't start its game server.\n\n" + e.getMessage());
            return;
        }

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#2a1b6b"));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        // Lay the page out at the TV's real size with no zooming: the page scales itself to fit.
        s.setUseWideViewPort(false);
        s.setLoadWithOverviewMode(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setTextZoom(100);
        web.setInitialScale(0);
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return false; // keep everything inside the app
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                pushUpdateState(updates.json());
                updates.checkOnOpening();
            }
        });
        // The announcer: the TV's own text-to-speech, in a British voice where available.
        tts = new TextToSpeech(this, status -> {
            if (status == TextToSpeech.SUCCESS && tts != null) {
                int r = tts.setLanguage(Locale.UK);
                if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) tts.setLanguage(Locale.getDefault());
                tts.setSpeechRate(1.05f);
                tts.setPitch(1.08f);
                ttsReady = true;
            }
        });
        updates = new UpdateManager(this);
        updates.setListener(this::pushUpdateState);
        web.addJavascriptInterface(new Bridge(), "AndroidTV");
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);
        setContentView(web);
        web.requestFocus();
        web.loadUrl("http://127.0.0.1:" + port + "/tv/");
        hideSystemUi();
    }

    private void showError(String text) {
        TextView tv = new TextView(this);
        tv.setText(text);
        tv.setTextSize(24);
        tv.setTextColor(Color.WHITE);
        tv.setBackgroundColor(Color.parseColor("#2a1b6b"));
        tv.setGravity(Gravity.CENTER);
        tv.setPadding(80, 80, 80, 80);
        setContentView(tv);
    }

    @SuppressWarnings("deprecation")
    private void hideSystemUi() {
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemUi();
    }

    /** The remote's Back button opens the page's "Leave Doodle Night?" dialog instead of quitting. */
    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event.getKeyCode() == KeyEvent.KEYCODE_BACK && web != null) {
            if (event.getAction() == KeyEvent.ACTION_UP) {
                web.evaluateJavascript("window.tvBack ? tvBack() : false", value -> {
                    if (!"true".equals(value)) finish();
                });
            }
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    private void pushUpdateState(String json) {
        if (web != null) web.evaluateJavascript("window.onUpdate && window.onUpdate(" + json + ")", null);
    }

    private void startInstall() {
        Intent permission = updates.install();
        if (permission != null) {
            try {
                startActivity(permission);
            } catch (Exception ignored) {
            }
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) {
            web.onResume();
            web.evaluateJavascript("window.FX && FX.setAppHidden(false)", null);
        }
        // Back from the "install unknown apps" screen with permission granted: carry on with the update.
        if (updates != null && updates.waitingForPermission() && updates.canInstall()) startInstall();
    }

    @Override
    protected void onPause() {
        // Stop the music and sound effects when the app goes into the background.
        if (web != null) {
            web.evaluateJavascript("window.FX && FX.setAppHidden(true)", null);
            if (tts != null) tts.stop();
            web.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.destroy();
            web = null;
        }
        if (server != null) server.stop();
        if (tts != null) {
            tts.shutdown();
            tts = null;
        }
        super.onDestroy();
    }

    private final java.util.Map<String, java.util.List<android.speech.tts.Voice>> voiceCache = new java.util.HashMap<>();

    /** Installed (offline first) voices for one accent, sorted so the numbering stays the same. */
    private java.util.List<android.speech.tts.Voice> voicesFor(String lang) {
        java.util.List<android.speech.tts.Voice> cached = voiceCache.get(lang);
        if (cached != null) return cached;
        java.util.List<android.speech.tts.Voice> out = new java.util.ArrayList<>();
        try {
            java.util.Set<android.speech.tts.Voice> all = tts == null ? null : tts.getVoices();
            if (all != null) {
                for (android.speech.tts.Voice v : all) {
                    if (v.getLocale() == null || !v.getLocale().toLanguageTag().equalsIgnoreCase(lang)) continue;
                    if (v.getFeatures() != null && v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) continue;
                    out.add(v);
                }
                out.sort((a, c) -> {
                    if (a.isNetworkConnectionRequired() != c.isNetworkConnectionRequired()) return a.isNetworkConnectionRequired() ? 1 : -1;
                    return a.getName().compareTo(c.getName());
                });
            }
        } catch (Exception e) { /* engine without voice support */ }
        if (!out.isEmpty()) voiceCache.put(lang, out);
        return out;
    }

    private android.speech.tts.Voice pickVoice(String lang, int idx) {
        java.util.List<android.speech.tts.Voice> list = voicesFor(lang);
        if (list.isEmpty()) return null;
        return list.get(Math.abs(idx) % list.size());
    }

    /** Called from the TV page. */
    private final class Bridge {
        @JavascriptInterface
        public void exit() {
            runOnUiThread(MainActivity.this::finish);
        }

        @JavascriptInterface
        public boolean speak(String text) {
            if (!ttsReady || tts == null || text == null) return false;
            tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "dn");
            return true;
        }

        /** Speaks with a chosen accent, voice number, pitch and speed (the announcer characters). */
        @JavascriptInterface
        public boolean speakAs(String text, String lang, int voiceIdx, float pitch, float rate) {
            if (!ttsReady || tts == null || text == null) return false;
            try {
                android.speech.tts.Voice v = pickVoice(lang, voiceIdx);
                if (v != null) tts.setVoice(v);
                else {
                    int r = tts.setLanguage(Locale.forLanguageTag(lang));
                    if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) tts.setLanguage(Locale.UK);
                }
                tts.setPitch(Math.max(0.3f, Math.min(2.5f, pitch)));
                tts.setSpeechRate(Math.max(0.4f, Math.min(2.5f, rate)));
            } catch (Exception e) { /* keep the current voice */ }
            tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "dn");
            return true;
        }

        /** How many installed voices there are for each English accent, e.g. {"en-GB":4,"en-US":6}. */
        @JavascriptInterface
        public String voices() {
            StringBuilder b = new StringBuilder("{");
            String[] langs = {"en-GB", "en-US", "en-AU", "en-IN"};
            for (int i = 0; i < langs.length; i++) {
                if (i > 0) b.append(',');
                b.append('"').append(langs[i]).append("\":").append(voicesFor(langs[i]).size());
            }
            return b.append('}').toString();
        }

        @JavascriptInterface
        public void stopSpeaking() {
            if (tts != null) tts.stop();
        }

        @JavascriptInterface
        public String updateState() {
            return updates.json();
        }

        @JavascriptInterface
        public void checkUpdate() {
            updates.check();
        }

        @JavascriptInterface
        public void installUpdate() {
            runOnUiThread(MainActivity.this::startInstall);
        }
    }
}
