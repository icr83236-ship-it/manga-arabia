package com.mangaarabia.app;

import android.app.Activity;
import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.net.ConnectivityManager;
import android.net.NetworkInfo;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.DownloadListener;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.util.ArrayList;

/** غلاف التطبيق: يعرض الموقع نفسه، فأي تحديث على الموقع يصل للتطبيق مباشرة. */
public class MainActivity extends Activity {
    private static final String HOME = "https://icr83236-ship-it.github.io/manga-arabia/";
    private static final int PICK = 7;
    private static final int CAM = 8;

    private FrameLayout root;
    private WebView web;
    private WebChromeClient chrome;
    private ValueCallback<Uri[]> fileCallback;
    private View fullView;
    private WebChromeClient.CustomViewCallback fullCallback;
    private boolean failed;
    private PermissionRequest camRequest;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        web = new WebView(this);
        web.setBackgroundColor(Color.TRANSPARENT);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(online() ? WebSettings.LOAD_DEFAULT : WebSettings.LOAD_CACHE_ELSE_NETWORK);
        s.setUserAgentString(s.getUserAgentString() + " MangaArabiaApp/" + versionCode());

        web.setWebViewClient(new WebViewClient() {
            // API 24+ (غير موجودة في android.jar 23)
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return r.isForMainFrame() && openOutside(r.getUrl());
            }
            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) showOffline();
            }
            @Override
            public void onPageFinished(WebView v, String url) {
                if (!failed) getWindow().setBackgroundDrawable(new ColorDrawable(Color.BLACK));
            }
        });

        web.setWebChromeClient(chrome = new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                ArrayList<String> types = new ArrayList<String>();
                for (String group : p.getAcceptTypes())
                    for (String t : group.split(",")) if (t.trim().contains("/")) types.add(t.trim());
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType(types.size() == 1 ? types.get(0) : "*/*");
                if (types.size() > 1) i.putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0]));
                if (p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    startActivityForResult(Intent.createChooser(i, "اختر ملف"), PICK);
                } catch (ActivityNotFoundException e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
            // الكاميرا (فحص العمر وبصمة الوجه): لموقعنا فقط، صورة بلا صوت
            @Override
            public void onPermissionRequest(PermissionRequest r) {
                if (!wantsCameraOnly(r)) { r.deny(); return; }
                if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                    r.grant(new String[] { PermissionRequest.RESOURCE_VIDEO_CAPTURE });
                    return;
                }
                if (camRequest != null) camRequest.deny();
                camRequest = r;
                requestPermissions(new String[] { Manifest.permission.CAMERA }, CAM);
            }
            @Override
            public void onPermissionRequestCanceled(PermissionRequest r) {
                if (camRequest == r) camRequest = null;
            }
            @Override
            public void onShowCustomView(View view, CustomViewCallback cb) {
                if (fullView != null) { cb.onCustomViewHidden(); return; }
                fullView = view;
                fullCallback = cb;
                view.setBackgroundColor(Color.BLACK);
                root.addView(view, new FrameLayout.LayoutParams(-1, -1));
                getWindow().addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
            }
            @Override
            public void onHideCustomView() {
                if (fullView == null) return;
                root.removeView(fullView);
                fullView = null;
                getWindow().clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
                fullCallback.onCustomViewHidden();
            }
        });

        web.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String ua, String cd, String mime, long len) {
                view(Uri.parse(url));
            }
        });

        if (state == null || web.restoreState(state) == null) web.loadUrl(startUrl(getIntent()));
    }

    private boolean wantsCameraOnly(PermissionRequest r) {
        Uri o = r.getOrigin();
        if (o == null || !"https".equals(o.getScheme()) || !"icr83236-ship-it.github.io".equals(o.getHost())) return false;
        String[] res = r.getResources();
        return res.length == 1 && PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res[0]);
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] results) {
        if (req != CAM || camRequest == null) return;
        PermissionRequest r = camRequest;
        camRequest = null;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED)
            r.grant(new String[] { PermissionRequest.RESOURCE_VIDEO_CAPTURE });
        else r.deny();
    }

    private String startUrl(Intent i) {
        Uri u = i == null ? null : i.getData();
        return u != null && inside(u) ? u.toString() : HOME;
    }

    private boolean inside(Uri u) {
        return "https".equals(u.getScheme()) && "icr83236-ship-it.github.io".equals(u.getHost())
                && u.getPath() != null && u.getPath().startsWith("/manga-arabia") && !u.getPath().endsWith(".apk");
    }

    /** الروابط الخارجية وملف التحديث تفتح بالمتصفح. */
    private boolean openOutside(Uri u) {
        if (inside(u)) return false;
        view(u);
        return true;
    }

    private void view(Uri u) {
        String sc = u.getScheme();
        if (!("https".equals(sc) || "http".equals(sc) || "mailto".equals(sc) || "tel".equals(sc))) return;
        try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException e) { }
    }

    private void showOffline() {
        failed = true;
        web.getSettings().setCacheMode(WebSettings.LOAD_DEFAULT);
        String html = "<!doctype html><html dir=rtl lang=ar><meta name=viewport content='width=device-width,initial-scale=1'>"
                + "<body style='margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;"
                + "background:#000;color:#fff;font-family:sans-serif;text-align:center;padding:24px;box-sizing:border-box'>"
                + "<h2>ماكو اتصال بالإنترنت</h2><p style='color:#aaa'>تأكد من الشبكة وحاول مرة ثانية.</p>"
                + "<a href='" + HOME + "' style='margin-top:12px;padding:13px 34px;border-radius:30px;background:#fff;color:#000;"
                + "text-decoration:none;font-weight:bold'>إعادة المحاولة</a></body></html>";
        web.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
        getWindow().setBackgroundDrawable(new ColorDrawable(Color.BLACK));
    }

    private boolean online() {
        ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
        NetworkInfo n = cm == null ? null : cm.getActiveNetworkInfo();
        return n != null && n.isConnected();
    }

    private int versionCode() {
        try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode; }
        catch (Exception e) { return 0; }
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req != PICK || fileCallback == null) return;
        Uri[] out = null;
        if (res == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                out = new Uri[data.getClipData().getItemCount()];
                for (int i = 0; i < out.length; i++) out[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data.getData() != null) {
                out = new Uri[] { data.getData() };
            }
        }
        fileCallback.onReceiveValue(out);
        fileCallback = null;
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        if (i.getData() != null && inside(i.getData())) web.loadUrl(i.getData().toString());
    }

    @Override
    public void onBackPressed() {
        if (fullView != null) { chrome.onHideCustomView(); return; }
        if (web.canGoBack()) web.goBack(); else super.onBackPressed();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }

    @Override
    protected void onPause() { super.onPause(); web.onPause(); }

    @Override
    protected void onResume() { super.onResume(); web.onResume(); }
}
