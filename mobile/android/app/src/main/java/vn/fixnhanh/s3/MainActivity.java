package vn.fixnhanh.s3;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Message;
import android.text.InputType;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.Toast;

/** Vỏ Android của trang: mở trang toàn màn hình, chọn file, tải file về, nút quay lại. */
public class MainActivity extends Activity {
    private static final int PICK = 1;
    private WebView web;
    private SharedPreferences prefs;
    private ValueCallback<Uri[]> picking;
    private boolean asking;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        prefs = getSharedPreferences("app", MODE_PRIVATE);
        web = new WebView(this);
        FrameLayout root = new FrameLayout(this);
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        setUp();
        if (saved != null && web.restoreState(saved) != null) return;
        String url = server();
        if (url.isEmpty()) askServer(null); else web.loadUrl(url);
    }

    private String server() {
        return prefs.getString("server", BuildConfig.SERVER_URL);
    }

    private void setUp() {
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportMultipleWindows(true);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setUserAgentString(s.getUserAgentString() + " FixNhanhApp/" + BuildConfig.VERSION_NAME);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (!r.isForMainFrame() || sameSite(r.getUrl())) return false;
                openOutside(r.getUrl());
                return true;
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) askServer("Không kết nối được tới " + r.getUrl().getHost() + ".");
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> done, FileChooserParams p) {
                if (picking != null) picking.onReceiveValue(null);
                picking = done;
                Intent i = p.createIntent();
                if (p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    startActivityForResult(i, PICK);
                    return true;
                } catch (ActivityNotFoundException e) {
                    picking = null;
                    return false;
                }
            }

            /** Liên kết mở tab mới: file của trang thì tải về, còn lại mở bằng trình duyệt. */
            @Override
            public boolean onCreateWindow(WebView v, boolean dialog, boolean gesture, Message msg) {
                WebView tmp = new WebView(MainActivity.this);
                tmp.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView x, WebResourceRequest r) {
                        Uri u = r.getUrl();
                        if (sameSite(u) && u.getPath() != null && u.getPath().startsWith("/api/")) download(u.toString(), null, null);
                        else if (sameSite(u)) web.loadUrl(u.toString());
                        else openOutside(u);
                        x.post(x::destroy);
                        return true;
                    }
                });
                ((WebView.WebViewTransport) msg.obj).setWebView(tmp);
                msg.sendToTarget();
                return true;
            }
        });
        web.setDownloadListener((url, agent, disposition, type, length) -> download(url, disposition, type));
    }

    private boolean sameSite(Uri u) {
        Uri s = Uri.parse(server());
        return s.getScheme() != null && s.getScheme().equals(u.getScheme()) && String.valueOf(s.getAuthority()).equals(u.getAuthority());
    }

    private void openOutside(Uri u) {
        // Chỉ cho mở liên kết web, thư và số điện thoại; bỏ qua intent: và các loại khác.
        String k = String.valueOf(u.getScheme());
        if (!k.equals("https") && !k.equals("http") && !k.equals("mailto") && !k.equals("tel")) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, u));
        } catch (ActivityNotFoundException e) {
            toast("Không có ứng dụng nào mở được liên kết này.");
        }
    }

    private void download(String url, String disposition, String type) {
        if (!URLUtil.isNetworkUrl(url)) {
            toast("Không tải được loại liên kết này.");
            return;
        }
        if (Build.VERSION.SDK_INT <= 28 && checkSelfPermission("android.permission.WRITE_EXTERNAL_STORAGE") != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] {"android.permission.WRITE_EXTERNAL_STORAGE"}, 2);
            toast("Hãy cho phép lưu file rồi bấm tải lại.");
            return;
        }
        String name = URLUtil.guessFileName(url, disposition, type);
        DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
        // Cookie đăng nhập chỉ gửi về đúng trang, không gửi sang máy chủ khác.
        if (sameSite(Uri.parse(url))) {
            String cookie = CookieManager.getInstance().getCookie(url);
            if (cookie != null) r.addRequestHeader("Cookie", cookie);
        }
        r.setTitle(name);
        r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
        r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
        getSystemService(DownloadManager.class).enqueue(r);
        toast("Đang tải " + name);
    }

    /** Hỏi địa chỉ trang. HTTP chỉ dùng được trong mạng nội bộ, ngoài Internet phải là HTTPS. */
    private void askServer(String problem) {
        if (asking || isFinishing()) return;
        asking = true;
        EditText input = new EditText(this);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setHint("https://ten-mien-cua-ban");
        input.setText(server());
        int pad = Math.round(20 * getResources().getDisplayMetrics().density);
        FrameLayout box = new FrameLayout(this);
        box.setPadding(pad, 0, pad, 0);
        box.addView(input);
        new AlertDialog.Builder(this)
            .setTitle("Địa chỉ trang")
            .setMessage(problem == null ? "Nhập địa chỉ bạn vẫn dùng để mở trang." : problem + " Kiểm tra mạng hoặc sửa địa chỉ.")
            .setView(box)
            .setCancelable(false)
            .setPositiveButton("Mở", (d, w) -> {
                asking = false;
                String url = clean(input.getText().toString());
                if (url == null) {
                    askServer("Địa chỉ chưa đúng. Ngoài Internet phải bắt đầu bằng https://.");
                    return;
                }
                prefs.edit().putString("server", url).apply();
                web.clearHistory();
                web.loadUrl(url);
            })
            .setNegativeButton("Thoát", (d, w) -> finish())
            .show();
    }

    static String clean(String text) {
        String t = text.trim();
        if (t.isEmpty()) return null;
        if (!t.contains("://")) t = (isLocal(Uri.parse("http://" + t).getHost()) ? "http://" : "https://") + t;
        Uri u = Uri.parse(t);
        String k = u.getScheme(), host = u.getHost();
        if (host == null || host.isEmpty() || u.getUserInfo() != null) return null;
        if (!"https".equals(k) && !("http".equals(k) && isLocal(host))) return null;
        return k + "://" + host + (u.getPort() > 0 ? ":" + u.getPort() : "");
    }

    static boolean isLocal(String h) {
        return h != null && h.matches("localhost|127(\\.\\d{1,3}){3}|10(\\.\\d{1,3}){3}|192\\.168(\\.\\d{1,3}){2}|172\\.(1[6-9]|2\\d|3[01])(\\.\\d{1,3}){2}|[\\w-]+\\.local");
    }

    private void toast(String t) {
        Toast.makeText(this, t, Toast.LENGTH_LONG).show();
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != PICK || picking == null) return;
        Uri[] out = null;
        if (result == RESULT_OK && data != null && data.getClipData() != null) {
            out = new Uri[data.getClipData().getItemCount()];
            for (int i = 0; i < out.length; i++) out[i] = data.getClipData().getItemAt(i).getUri();
        } else {
            out = WebChromeClient.FileChooserParams.parseResult(result, data);
        }
        picking.onReceiveValue(out);
        picking = null;
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack(); else super.onBackPressed();
    }
}
