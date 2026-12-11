package ir.trademilad.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.util.Log;
import android.view.Gravity;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.io.OutputStream;

public final class MainActivity extends Activity {
    private static final int OPEN_FILE = 1;
    private static final int SAVE_FILE = 2;
    private static final int BACKGROUND = Color.rgb(19, 23, 34);
    private static final int MAX_EXPORT_MESSAGE = 24 * 1024 * 1024;

    private FrameLayout content;
    private TextView status;
    private WebView webView;
    private WebMessagePort exportPort;
    private ValueCallback<Uri[]> fileSelection;
    private String pendingExport;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        content = new FrameLayout(this);
        content.setBackgroundColor(BACKGROUND);
        if (Build.VERSION.SDK_INT >= 35) {
            content.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets padding = insets.getInsets(WindowInsets.Type.systemBars()
                    | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(padding.left, padding.top, padding.right, padding.bottom);
                return insets;
            });
        }
        status = new TextView(this);
        status.setGravity(Gravity.CENTER);
        status.setTextColor(Color.WHITE);
        status.setText("در حال راه‌اندازی میلاد ترید…");
        content.addView(status, new FrameLayout.LayoutParams(-1, -1));
        setContentView(content);

        TradeApplication application = (TradeApplication) getApplication();
        application.backend().whenComplete((origin, error) -> runOnUiThread(() -> {
            if (isFinishing() || isDestroyed()) {
                return;
            }
            if (error != null) {
                status.setText("راه‌اندازی میلاد ترید ناموفق بود.");
            } else {
                openFrontend(origin, application.sessionCookie());
            }
        }));
    }

    private void openFrontend(String origin, String cookie) {
        try {
            webView = new WebView(this);
        } catch (RuntimeException error) {
            Log.e("TradeMilad", "Could not start Android WebView", error);
            status.setText("Android System WebView را به‌روزرسانی کنید.");
            return;
        }
        webView.setBackgroundColor(BACKGROUND);
        webView.getSettings().setJavaScriptEnabled(true);
        webView.getSettings().setDomStorageEnabled(true);
        webView.getSettings().setAllowFileAccess(false);
        webView.getSettings().setUserAgentString(webView.getSettings().getUserAgentString() + " TradeMiladAndroid/1");
        int localPort = Uri.parse(origin).getPort();

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                return !"http".equals(url.getScheme()) || !"127.0.0.1".equals(url.getHost())
                    || url.getPort() != localPort;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (!url.startsWith(origin + "/")) {
                    return;
                }
                if (exportPort != null) {
                    exportPort.close();
                }
                WebMessagePort[] ports = view.createWebMessageChannel();
                exportPort = ports[0];
                exportPort.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                    @Override
                    public void onMessage(WebMessagePort port, WebMessage message) {
                        requestExport(message.getData());
                    }
                });
                view.postWebMessage(new WebMessage("trade-milad:export", new WebMessagePort[]{ports[1]}), Uri.parse(origin));
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    showStatus("بارگذاری میلاد ترید ناموفق بود.");
                }
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> selection, FileChooserParams params) {
                if (fileSelection != null) {
                    fileSelection.onReceiveValue(null);
                }
                fileSelection = selection;
                try {
                    startActivityForResult(params.createIntent(), OPEN_FILE);
                } catch (ActivityNotFoundException error) {
                    fileSelection = null;
                    selection.onReceiveValue(null);
                    notifyUser("فایل‌منیجر Android در دسترس نیست.");
                }
                return true;
            }
        });
        CookieManager.getInstance().setCookie(origin, cookie, accepted -> {
            if (isDestroyed()) {
                return;
            }
            if (accepted) {
                status.setVisibility(TextView.GONE);
                content.addView(webView, new FrameLayout.LayoutParams(-1, -1));
                webView.loadUrl(origin + "/");
            } else {
                status.setText("شروع نشست برنامه ناموفق بود.");
            }
        });
    }

    private void showStatus(String message) {
        webView.setVisibility(WebView.GONE);
        status.setText(message);
        status.setVisibility(TextView.VISIBLE);
    }

    private void notifyUser(String message) {
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show();
    }

    private void requestExport(String message) {
        if (pendingExport != null || message == null || message.length() > MAX_EXPORT_MESSAGE) {
            notifyUser("ذخیرهٔ فایل امکان‌پذیر نیست.");
            return;
        }
        try {
            JSONObject export = new JSONObject(message);
            String name = export.getString("name").replace('/', '-').replace('\\', '-');
            String mime;
            if (name.endsWith(".png")) {
                mime = "image/png";
            } else if (name.endsWith(".csv")) {
                mime = "text/csv";
            } else {
                return;
            }
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType(mime)
                .putExtra(Intent.EXTRA_TITLE, name);
            pendingExport = export.getString("contents");
            startActivityForResult(intent, SAVE_FILE);
        } catch (JSONException | ActivityNotFoundException error) {
            pendingExport = null;
            notifyUser("ذخیرهٔ فایل امکان‌پذیر نیست.");
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent result) {
        super.onActivityResult(requestCode, resultCode, result);
        if (requestCode == OPEN_FILE && fileSelection != null) {
            ValueCallback<Uri[]> selection = fileSelection;
            fileSelection = null;
            selection.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, result));
        }
        if (requestCode == SAVE_FILE && pendingExport != null) {
            String contents = pendingExport;
            pendingExport = null;
            if (resultCode == RESULT_OK && result != null && result.getData() != null) {
                Uri destination = result.getData();
                new Thread(() -> writeExport(destination, contents), "trade-export").start();
            }
        }
    }

    private void writeExport(Uri destination, String contents) {
        try (OutputStream output = getContentResolver().openOutputStream(destination, "wt")) {
            if (output == null) {
                throw new IOException("The selected document is unavailable.");
            }
            output.write(Base64.decode(contents, Base64.DEFAULT));
        } catch (IOException | IllegalArgumentException | SecurityException error) {
            Log.w("TradeMilad", "Could not export file", error);
            runOnUiThread(() -> notifyUser("ذخیرهٔ فایل ناموفق بود."));
            return;
        }
        runOnUiThread(() -> notifyUser("فایل ذخیره شد."));
    }

    @Override
    protected void onDestroy() {
        if (fileSelection != null) {
            fileSelection.onReceiveValue(null);
        }
        if (exportPort != null) {
            exportPort.close();
        }
        if (webView != null) {
            content.removeView(webView);
            webView.destroy();
        }
        super.onDestroy();
    }
}
