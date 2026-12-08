package com.mengyu.chat;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** WebView 与原生之间的桥。UI 全在 assets，原生只负责网络流、存储和资产读取。 */
public class Bridge {

    private static final String TAG = "mengyu";

    private final Context ctx;
    private final Store store;
    private final WebView web;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final LlmClient client = new LlmClient();

    public Bridge(Context ctx, Store store, WebView web) {
        this.ctx = ctx;
        this.store = store;
        this.web = web;
    }

    // ---------------- 存储 ----------------

    @JavascriptInterface
    public String bootstrap() {
        JSONObject out = new JSONObject();
        try {
            JSONObject cfg = store.config();
            if (cfg.length() == 0) {
                cfg = Store.defaultConfig();
                store.setConfig(cfg.toString());
            }
            out.put("config", cfg);
            out.put("roles", new JSONArray(store.get("roles", "[]")));
            out.put("chats", new JSONArray(store.get("chats", "[]")));
            out.put("app", appInfo());
        } catch (Exception e) {
            Log.w(TAG, "bootstrap", e);
        }
        return out.toString();
    }

    private JSONObject appInfo() {
        JSONObject o = new JSONObject();
        try {
            o.put("name", "梦语");
            o.put("version", ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).versionName);
            o.put("pkg", ctx.getPackageName());
        } catch (Exception ignored) {
        }
        return o;
    }

    @JavascriptInterface
    public void saveConfig(String json) {
        store.setConfig(json);
    }

    @JavascriptInterface
    public void saveRoles(String json) {
        store.put("roles", json == null ? "[]" : json);
    }

    @JavascriptInterface
    public void saveChats(String json) {
        store.put("chats", json == null ? "[]" : json);
    }

    // ---------------- 资产 ----------------

    @JavascriptInterface
    public String asset(String name) {
        try {
            InputStream in = ctx.getAssets().open(name);
            BufferedReader br = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = br.readLine()) != null) sb.append(line).append('\n');
            br.close();
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }

    // ---------------- 流式对话 ----------------

    @JavascriptInterface
    public void send(final String reqJson) {
        final JSONObject req;
        try {
            req = new JSONObject(reqJson);
        } catch (Exception e) {
            emit("error", null, null, "请求 JSON 解析失败");
            return;
        }
        final String chatId = req.optString("chatId", "");
        final String msgId = req.optString("msgId", "");
        final String protocol = req.optString("protocol", "openai");
        final String baseUrl = req.optString("baseUrl", "");
        final String apiKey = req.optString("apiKey", "");
        final String model = req.optString("model", "");
        final String system = req.optString("system", "");
        final double temperature = req.optDouble("temperature", 0.85);
        final int maxTokens = req.optInt("maxTokens", 4096);
        final JSONArray messages = req.optJSONArray("messages");
        if (messages == null) {
            emit("error", chatId, msgId, "缺少 messages");
            return;
        }
        if (apiKey.length() == 0) {
            emit("error", chatId, msgId, "还没有填 API Key（设置 → 接口与密钥）");
            return;
        }
        String guard = guardEndpoint(baseUrl);
        if (guard != null) {
            emit("error", chatId, msgId, guard);
            return;
        }

        client.stream(protocol, baseUrl, apiKey, model, system, messages, temperature, maxTokens,
                new LlmClient.Callback() {
                    @Override public void onStart() {
                        emit("start", chatId, msgId, null);
                    }

                    @Override public void onDelta(String text) {
                        emit("delta", chatId, msgId, text);
                    }

                    @Override public void onReasoning(String text) {
                        emit("reasoning", chatId, msgId, text);
                    }

                    @Override public void onDone(String usage) {
                        emit("done", chatId, msgId, usage);
                    }

                    @Override public void onError(String message) {
                        emit("error", chatId, msgId, message);
                    }
                });
    }

    @JavascriptInterface
    public void abort(String chatId) {
        client.cancel();
    }

    /**
     * 上下文压缩：把一段历史交给模型压成提要。同步返回，调用方负责先渲染「压缩中」。
     */
    @JavascriptInterface
    public String compress(String reqJson) {
        JSONObject out = new JSONObject();
        try {
            JSONObject req = new JSONObject(reqJson);
            String protocol = req.optString("protocol", "openai");
            String baseUrl = req.optString("baseUrl", "");
            String apiKey = req.optString("apiKey", "");
            String model = req.optString("model", "");
            String system = req.optString("system", "");
            double temperature = req.optDouble("temperature", 0.3);
            int maxTokens = req.optInt("maxTokens", 2048);
            JSONArray messages = req.optJSONArray("messages");
            if (messages == null) messages = new JSONArray();

            if (apiKey.length() == 0) {
                out.put("ok", false);
                out.put("message", "还没有填 API Key");
                return out.toString();
            }
            String guard = guardEndpoint(baseUrl);
            if (guard != null) {
                out.put("ok", false);
                out.put("message", guard);
                return out.toString();
            }

            String text = client.complete(protocol, baseUrl, apiKey, model, system, messages, temperature, maxTokens);
            out.put("ok", true);
            out.put("summary", text == null ? "" : text.trim());
        } catch (Exception e) {
            try {
                out.put("ok", false);
                out.put("message", String.valueOf(e.getMessage()));
            } catch (Exception ignored) {
            }
        }
        return out.toString();
    }

    private void emit(String type, String chatId, String msgId, String payload) {
        JSONObject o = new JSONObject();
        try {
            o.put("type", type);
            o.put("chatId", chatId == null ? "" : chatId);
            o.put("msgId", msgId == null ? "" : msgId);
            o.put("payload", payload == null ? "" : payload);
        } catch (Exception ignored) {
        }
        final String js = "window.__mengyu&&window.__mengyu.event(" + JSONObject.quote(o.toString()) + ");";
        main.post(new Runnable() {
            @Override public void run() {
                try {
                    web.evaluateJavascript(js, null);
                } catch (Throwable ignored) {
                }
            }
        });
    }

    // ---------------- 模型列表 / 连通性 ----------------

    /**
     * 默认不让 app 碰手机本机 / 局域网：只放行公网地址。
     * 用户在设置里打开「本地能力」之后，才允许 127.0.0.1、192.168.x、10.x 这类地址。
     */
    private String guardEndpoint(String baseUrl) {
        boolean allowLocal;
        try {
            allowLocal = store.config().optBoolean("allowLocal", false);
        } catch (Exception e) {
            allowLocal = false;
        }
        if (allowLocal) return null;

        String host = "";
        try {
            java.net.URL u = new java.net.URL(baseUrl);
            host = u.getHost() == null ? "" : u.getHost().toLowerCase();
        } catch (Exception e) {
            return "Base URL 填得不对：" + e.getMessage();
        }
        if (isLocalHost(host)) {
            return "这个地址属于本机或局域网，先到设置里打开「本地能力」开关才能用";
        }
        return null;
    }

    private static boolean isLocalHost(String h) {
        if (h == null) return false;
        if (h.startsWith("[") && h.endsWith("]")) h = h.substring(1, h.length() - 1);
        if (h.equals("localhost") || h.equals("::1") || h.equals("0.0.0.0")) return true;
        if (h.endsWith(".local") || h.endsWith(".lan")) return true;
        if (h.startsWith("127.") || h.startsWith("10.") || h.startsWith("192.168.") || h.startsWith("169.254.")) return true;
        if (h.startsWith("172.")) {
            try {
                String[] p = h.split("\\.");
                int second = Integer.parseInt(p[1]);
                return second >= 16 && second <= 31;
            } catch (Exception ignored) {
                return false;
            }
        }
        return false;
    }

    @JavascriptInterface
    public String fetchModels(String reqJson) {
        JSONObject out = new JSONObject();
        try {
            JSONObject req = new JSONObject(reqJson);
            String protocol = req.optString("protocol", "openai");
            String base = req.optString("baseUrl", "").trim();
            String key = req.optString("apiKey", "");
            String guard = guardEndpoint(base);
            if (guard != null) {
                out.put("ok", false);
                out.put("message", guard);
                return out.toString();
            }
            while (base.endsWith("/")) base = base.substring(0, base.length() - 1);
            String endpoint = "anthropic".equals(protocol) ? base + "/v1/models" : base + "/models";
            HttpURLConnection c = (HttpURLConnection) new URL(endpoint).openConnection();
            c.setConnectTimeout(15000);
            c.setReadTimeout(20000);
            c.setRequestProperty("Authorization", "Bearer " + key);
            c.setRequestProperty("x-api-key", key);
            c.setRequestProperty("anthropic-version", "2023-06-01");
            int code = c.getResponseCode();
            JSONArray ids = new JSONArray();
            if (code >= 200 && code < 300) {
                String body = read(c.getInputStream());
                JSONObject obj = new JSONObject(body);
                JSONArray data = obj.optJSONArray("data");
                if (data == null) data = obj.optJSONArray("models");
                if (data != null) {
                    for (int i = 0; i < data.length(); i++) {
                        Object it = data.get(i);
                        if (it instanceof JSONObject) {
                            String id = ((JSONObject) it).optString("id",
                                    ((JSONObject) it).optString("name", ""));
                            if (id.length() > 0) ids.put(id);
                        } else {
                            ids.put(String.valueOf(it));
                        }
                    }
                }
                out.put("ok", true);
            } else {
                out.put("ok", false);
                out.put("message", "HTTP " + code + " " + read(c.getErrorStream()));
            }
            out.put("models", ids);
        } catch (Exception e) {
            try {
                out.put("ok", false);
                out.put("message", String.valueOf(e.getMessage()));
            } catch (Exception ignored) {
            }
        }
        return out.toString();
    }

    private String read(InputStream in) {
        if (in == null) return "";
        try {
            java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
            String s = new String(bos.toByteArray(), StandardCharsets.UTF_8);
            return s.length() > 1200 ? s.substring(0, 1200) : s;
        } catch (Exception e) {
            return "";
        }
    }

    // ---------------- 杂项 ----------------

    @JavascriptInterface
    public void copy(String text) {
        try {
            ClipboardManager cm = (ClipboardManager) ctx.getSystemService(Context.CLIPBOARD_SERVICE);
            cm.setPrimaryClip(ClipData.newPlainText("梦语", text));
        } catch (Exception ignored) {
        }
    }

    /** 把备份文本写成 txt，落在系统的 Download 里（API 29+ 无需权限）。返回可读路径，失败返回空串。 */
    @JavascriptInterface
    public String backup(String text) {
        String name = "mengyu-backup-"
            + new java.text.SimpleDateFormat("yyyyMMdd-HHmmss", java.util.Locale.US).format(new java.util.Date())
            + ".txt";
        byte[] data = (text == null ? "" : text).getBytes(StandardCharsets.UTF_8);
        try {
            if (android.os.Build.VERSION.SDK_INT >= 29) {
                android.content.ContentValues cv = new android.content.ContentValues();
                cv.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, name);
                cv.put(android.provider.MediaStore.MediaColumns.MIME_TYPE, "text/plain");
                cv.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH,
                    android.os.Environment.DIRECTORY_DOWNLOADS);
                android.net.Uri uri = ctx.getContentResolver().insert(
                    android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                if (uri == null) return "";
                java.io.OutputStream os = ctx.getContentResolver().openOutputStream(uri);
                if (os == null) return "";
                os.write(data);
                os.close();
                return "Download/" + name;
            }
            java.io.File dir = ctx.getExternalFilesDir(android.os.Environment.DIRECTORY_DOCUMENTS);
            if (dir == null) dir = ctx.getFilesDir();
            java.io.File f = new java.io.File(dir, name);
            java.io.FileOutputStream fo = new java.io.FileOutputStream(f);
            fo.write(data);
            fo.close();
            return f.getAbsolutePath();
        } catch (Exception e) {
            Log.w(TAG, "backup", e);
            return "";
        }
    }

    @JavascriptInterface
    public void log(String text) {
        Log.i(TAG, text == null ? "" : text);
    }

    @JavascriptInterface
    public void keepAwake(final boolean on) {
        main.post(new Runnable() {
            @Override public void run() {
                try {
                    if (on) ((android.app.Activity) ctx).getWindow().addFlags(
                            android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    else ((android.app.Activity) ctx).getWindow().clearFlags(
                            android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } catch (Throwable ignored) {
                }
            }
        });
    }
}
