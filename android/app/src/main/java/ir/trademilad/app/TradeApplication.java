package ir.trademilad.app;

import android.app.Application;
import android.content.SharedPreferences;
import android.util.Base64;
import android.util.Log;

import com.chaquo.python.Python;
import com.chaquo.python.android.AndroidPlatform;

import java.security.SecureRandom;
import java.util.concurrent.CompletableFuture;

public final class TradeApplication extends Application {
    private final CompletableFuture<String> backend = new CompletableFuture<>();
    private SharedPreferences preferences;
    private String sessionToken;

    @Override
    public void onCreate() {
        super.onCreate();
        preferences = getSharedPreferences("backend", MODE_PRIVATE);
        byte[] secret = new byte[32];
        new SecureRandom().nextBytes(secret);
        sessionToken = Base64.encodeToString(secret, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);

        new Thread(this::runBackend, "trade-backend").start();
    }

    private void runBackend() {
        try {
            Python.start(new AndroidPlatform(this));
            Python.getInstance().getModule("trade_android").callAttr(
                "run", getFilesDir().getAbsolutePath(), preferences.getInt("port", 0), sessionToken, this
            );
            throw new IllegalStateException("The Trade backend stopped.");
        } catch (RuntimeException | LinkageError error) {
            Log.e("TradeMilad", "Could not run the local backend", error);
            backend.completeExceptionally(error);
        }
    }

    // Called by Python after database initialization and socket startup.
    public void onBackendStarted(int port) {
        // WebView associates localStorage with the origin, including its port.
        preferences.edit().putInt("port", port).apply();
        backend.complete("http://127.0.0.1:" + port);
    }

    CompletableFuture<String> backend() {
        return backend;
    }

    String sessionCookie() {
        return "trade_session=" + sessionToken + "; Path=/; HttpOnly; SameSite=Strict";
    }
}
