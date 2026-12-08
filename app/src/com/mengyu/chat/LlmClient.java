package com.mengyu.chat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * 极简 LLM 客户端：支持 OpenAI Chat Completions / Anthropic Messages 两种流式协议。
 * 不依赖第三方库，直接用 HttpURLConnection + 手写 SSE 解析。
 */
public class LlmClient {

    public interface Callback {
        void onStart();
        void onDelta(String text);
        void onReasoning(String text);
        void onDone(String usageJson);
        void onError(String message);
    }

    private volatile HttpURLConnection conn;
    private volatile boolean cancelled;

    public void cancel() {
        cancelled = true;
        HttpURLConnection c = conn;
        if (c != null) {
            try { c.disconnect(); } catch (Throwable ignored) {}
        }
    }

    /**
     * @param protocol  "openai" | "anthropic"
     * @param baseUrl   形如 https://api.openai.com/v1 或 https://api.anthropic.com
     * @param apiKey    tp-xxx / sk-xxx
     * @param model     模型 id
     * @param system    系统提示词
     * @param messages  历史消息 JSONArray [{role, content}]
     */
    public void stream(final String protocol,
                       final String baseUrl,
                       final String apiKey,
                       final String model,
                       final String system,
                       final JSONArray messages,
                       final double temperature,
                       final int maxTokens,
                       final Callback cb) {
        cancelled = false;
        Thread t = new Thread(new Runnable() {
            @Override public void run() {
                try {
                    if ("anthropic".equals(protocol)) {
                        runAnthropic(baseUrl, apiKey, model, system, messages, temperature, maxTokens, cb);
                    } else {
                        runOpenAI(baseUrl, apiKey, model, system, messages, temperature, maxTokens, cb);
                    }
                } catch (Throwable e) {
                    if (cancelled) {
                        cb.onDone("{}");
                    } else {
                        cb.onError(friendly(e));
                    }
                }
            }
        }, "llm");
        t.setDaemon(true);
        t.start();
    }


    /** org.json 的 optString 会把 JSON null 变成字符串 "null"，这里统一挡掉。 */
    private static String str(JSONObject o, String k) {
        if (o == null) return "";
        Object v = o.opt(k);
        if (v == null || v == JSONObject.NULL) return "";
        if (!(v instanceof String)) return "";
        String s = (String) v;
        if ("null".equals(s) || "undefined".equals(s)) return "";
        return s;
    }

    private String friendly(Throwable e) {
        String m = e.getMessage();
        if (m == null) m = e.getClass().getSimpleName();
        return m.length() > 400 ? m.substring(0, 400) : m;
    }

    /** 一次性请求（非流式），用来让模型做上下文压缩。返回纯文本结果。 */
    public String complete(String protocol, String baseUrl, String apiKey, String model,
                           String system, JSONArray messages, double temperature, int maxTokens) throws Exception {
        String endpoint;
        JSONObject body = new JSONObject();
        JSONArray msgs = new JSONArray();

        if ("anthropic".equals(protocol)) {
            endpoint = joinEndpoint(baseUrl, "/v1/messages");
            for (int i = 0; i < messages.length(); i++) {
                JSONObject src = messages.getJSONObject(i);
                String role = src.optString("role", "user");
                if ("system".equals(role)) continue;
                JSONObject m = new JSONObject();
                m.put("role", "assistant".equals(role) ? "assistant" : "user");
                JSONArray blocks = new JSONArray();
                JSONObject block = new JSONObject();
                block.put("type", "text");
                block.put("text", src.optString("content", ""));
                blocks.put(block);
                m.put("content", blocks);
                msgs.put(m);
            }
            body.put("model", model);
            body.put("messages", msgs);
            body.put("stream", false);
            body.put("temperature", temperature);
            body.put("max_tokens", maxTokens > 0 ? maxTokens : 4096);
            if (system != null && system.length() > 0) body.put("system", system);
        } else {
            endpoint = joinEndpoint(baseUrl, "/chat/completions");
            if (system != null && system.length() > 0) {
                JSONObject sys = new JSONObject();
                sys.put("role", "system");
                sys.put("content", system);
                msgs.put(sys);
            }
            for (int i = 0; i < messages.length(); i++) msgs.put(messages.get(i));
            body.put("model", model);
            body.put("messages", msgs);
            body.put("stream", false);
            body.put("temperature", temperature);
            if (maxTokens > 0) body.put("max_tokens", maxTokens);
        }

        HttpURLConnection c = open(endpoint, apiKey, "anthropic".equals(protocol));
        conn = c;
        byte[] payload = body.toString().getBytes(StandardCharsets.UTF_8);
        c.setRequestProperty("Content-Length", String.valueOf(payload.length));
        OutputStream os = c.getOutputStream();
        os.write(payload);
        os.flush();
        os.close();

        int code = c.getResponseCode();
        if (code < 200 || code >= 300) {
            throw new IOException("HTTP " + code + " " + readAll(c.getErrorStream()));
        }
        String raw = readAllBody(c.getInputStream());
        JSONObject obj = new JSONObject(raw);

        if ("anthropic".equals(protocol)) {
            StringBuilder sb = new StringBuilder();
            JSONArray content = obj.optJSONArray("content");
            if (content != null) {
                for (int i = 0; i < content.length(); i++) {
                    JSONObject b = content.optJSONObject(i);
                    if (b != null && "text".equals(str(b, "type"))) sb.append(str(b, "text"));
                }
            }
            return sb.toString();
        }

        JSONArray choices = obj.optJSONArray("choices");
        if (choices != null && choices.length() > 0) {
            JSONObject ch = choices.getJSONObject(0);
            JSONObject msg = ch.optJSONObject("message");
            if (msg != null) {
                String cc = str(msg, "content");
                if (cc.length() > 0) return cc;
                return str(msg, "reasoning_content");
            }
            return str(ch, "text");
        }
        return "";
    }

    private String readAllBody(java.io.InputStream in) throws IOException {
        java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
        return new String(bos.toByteArray(), StandardCharsets.UTF_8);
    }

    private String joinEndpoint(String base, String path) {
        String b = base == null ? "" : base.trim();
        while (b.endsWith("/")) b = b.substring(0, b.length() - 1);
        if (b.endsWith("/chat/completions") || b.endsWith("/messages")) return b;
        return b + path;
    }

    // ---------------- OpenAI 兼容 ----------------

    private void runOpenAI(String baseUrl, String apiKey, String model, String system,
                           JSONArray messages, double temperature, int maxTokens, Callback cb) throws Exception {
        String endpoint = joinEndpoint(baseUrl, "/chat/completions");

        JSONArray msgs = new JSONArray();
        if (system != null && system.length() > 0) {
            JSONObject sys = new JSONObject();
            sys.put("role", "system");
            sys.put("content", system);
            msgs.put(sys);
        }
        for (int i = 0; i < messages.length(); i++) {
            msgs.put(messages.get(i));
        }

        JSONObject body = new JSONObject();
        body.put("model", model);
        body.put("messages", msgs);
        body.put("stream", true);
        body.put("temperature", temperature);
        if (maxTokens > 0) body.put("max_tokens", maxTokens);

        HttpURLConnection c = open(endpoint, apiKey, false);
        conn = c;
        byte[] payload = body.toString().getBytes(StandardCharsets.UTF_8);
        c.setRequestProperty("Content-Length", String.valueOf(payload.length));
        OutputStream os = c.getOutputStream();
        os.write(payload);
        os.flush();
        os.close();

        int code = c.getResponseCode();
        if (code < 200 || code >= 300) {
            cb.onError("HTTP " + code + " " + readAll(c.getErrorStream()));
            return;
        }
        cb.onStart();

        BufferedReader br = new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8));
        String line;
        String usage = "{}";
        StringBuilder full = new StringBuilder();
        while ((line = br.readLine()) != null) {
            if (cancelled) break;
            line = line.trim();
            if (line.length() == 0 || line.startsWith(":")) continue;
            if (!line.startsWith("data:")) continue;
            String data = line.substring(5).trim();
            if ("[DONE]".equals(data)) break;
            try {
                JSONObject obj = new JSONObject(data);
                if (obj.has("usage") && !obj.isNull("usage")) usage = obj.getJSONObject("usage").toString();
                JSONArray choices = obj.optJSONArray("choices");
                if (choices == null || choices.length() == 0) continue;
                JSONObject ch = choices.getJSONObject(0);
                JSONObject delta = ch.optJSONObject("delta");
                if (delta == null) delta = ch.optJSONObject("message");
                if (delta == null) continue;
                String reason = str(delta, "reasoning_content");
                if (reason.length() == 0) reason = str(delta, "reasoning");
                if (reason.length() > 0) cb.onReasoning(reason);
                String piece = str(delta, "content");
                if (piece.length() > 0) {
                    full.append(piece);
                    cb.onDelta(piece);
                }
            } catch (Exception parse) {
                // 忽略无法解析的心跳
            }
        }
        br.close();
        cb.onDone(usage);
    }

    // ---------------- Anthropic 兼容 ----------------

    private void runAnthropic(String baseUrl, String apiKey, String model, String system,
                              JSONArray messages, double temperature, int maxTokens, Callback cb) throws Exception {
        String endpoint = joinEndpoint(baseUrl, "/v1/messages");
        JSONArray msgs = new JSONArray();
        for (int i = 0; i < messages.length(); i++) {
            JSONObject src = messages.getJSONObject(i);
            String role = src.optString("role", "user");
            if ("system".equals(role)) continue;
            JSONObject m = new JSONObject();
            m.put("role", "assistant".equals(role) ? "assistant" : "user");
            JSONArray blocks = new JSONArray();
            JSONObject block = new JSONObject();
            block.put("type", "text");
            block.put("text", src.optString("content", ""));
            blocks.put(block);
            m.put("content", blocks);
            msgs.put(m);
        }

        JSONObject body = new JSONObject();
        body.put("model", model);
        body.put("messages", msgs);
        body.put("stream", true);
        body.put("temperature", temperature);
        body.put("max_tokens", maxTokens > 0 ? maxTokens : 4096);
        if (system != null && system.length() > 0) body.put("system", system);

        HttpURLConnection c = open(endpoint, apiKey, true);
        conn = c;
        byte[] payload = body.toString().getBytes(StandardCharsets.UTF_8);
        c.setRequestProperty("Content-Length", String.valueOf(payload.length));
        OutputStream os = c.getOutputStream();
        os.write(payload);
        os.flush();
        os.close();

        int code = c.getResponseCode();
        if (code < 200 || code >= 300) {
            cb.onError("HTTP " + code + " " + readAll(c.getErrorStream()));
            return;
        }
        cb.onStart();

        BufferedReader br = new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8));
        String line;
        String usage = "{}";
        boolean failed = false;
        while ((line = br.readLine()) != null) {
            if (cancelled) break;
            line = line.trim();
            if (!line.startsWith("data:")) continue;
            String data = line.substring(5).trim();
            if (data.length() == 0) continue;
            try {
                JSONObject obj = new JSONObject(data);
                String type = obj.optString("type", "");
                if ("content_block_delta".equals(type)) {
                    JSONObject d = obj.optJSONObject("delta");
                    if (d != null) {
                        String t = str(d, "text");
                        if (t.length() > 0) cb.onDelta(t);
                        String th = str(d, "thinking");
                        if (th.length() > 0) cb.onReasoning(th);
                    }
                } else if ("message_delta".equals(type)) {
                    JSONObject u = obj.optJSONObject("usage");
                    if (u != null) usage = u.toString();
                } else if ("error".equals(type)) {
                    cb.onError(obj.optString("error", "stream error"));
                    failed = true;
                    break;
                }
            } catch (Exception parse) {
            }
        }
        br.close();
        if (!failed) cb.onDone(usage);
    }

    private HttpURLConnection open(String endpoint, String apiKey, boolean anthropic) throws IOException {
        URL url = new URL(endpoint);
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        c.setConnectTimeout(30000);
        c.setReadTimeout(180000);
        c.setRequestMethod("POST");
        c.setDoOutput(true);
        c.setRequestProperty("Content-Type", "application/json");
        c.setRequestProperty("Accept", anthropic ? "text/event-stream" : "text/event-stream");
        c.setRequestProperty("User-Agent", "Mengyu/1.0 (Android)");
        if (anthropic) {
            c.setRequestProperty("x-api-key", apiKey);
            c.setRequestProperty("anthropic-version", "2023-06-01");
            c.setRequestProperty("Authorization", "Bearer " + apiKey);
        } else {
            c.setRequestProperty("Authorization", "Bearer " + apiKey);
        }
        return c;
    }

    private String readAll(java.io.InputStream in) {
        if (in == null) return "";
        try {
            java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
            String s = new String(bos.toByteArray(), StandardCharsets.UTF_8);
            return s.length() > 600 ? s.substring(0, 600) : s;
        } catch (Exception e) {
            return "";
        }
    }
}
