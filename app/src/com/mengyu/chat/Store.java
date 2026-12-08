package com.mengyu.chat;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

/** 本地存储：配置、角色、会话，全部以 JSON 字符串落在 SharedPreferences。 */
public class Store {

    private static final String SP = "mengyu_store";
    private final SharedPreferences sp;

    public Store(Context ctx) {
        sp = ctx.getSharedPreferences(SP, Context.MODE_PRIVATE);
    }

    public String get(String key, String def) {
        return sp.getString(key, def);
    }

    public void put(String key, String value) {
        sp.edit().putString(key, value).apply();
    }

    public JSONObject config() {
        try {
            return new JSONObject(get("config", "{}"));
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    public void setConfig(String json) {
        put("config", json == null ? "{}" : json);
    }

    public JSONArray roles() {
        try {
            JSONArray a = new JSONArray(get("roles", "[]"));
            return a;
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    public void setRoles(String json) {
        put("roles", json == null ? "[]" : json);
    }

    public JSONArray chats() {
        try {
            return new JSONArray(get("chats", "[]"));
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    public void setChats(String json) {
        put("chats", json == null ? "[]" : json);
    }

    /** 首次启动的默认配置：通用接口，不预设任何厂商。 */
    public static JSONObject defaultConfig() {
        JSONObject c = new JSONObject();
        try {
            c.put("protocol", "openai");
            c.put("baseUrl", "");
            c.put("apiKey", "");
            c.put("model", "");
            c.put("temperature", 0.85);
            c.put("maxTokens", 4096);
            c.put("showReasoning", true);
            c.put("purgeFrame", true);
            c.put("allowLocal", false);
            c.put("nicknameOverride", "");
            // 上下文压缩：占用到阈值就把早期对话压成提要
            c.put("autoCompact", true);
            c.put("compactAt", 60);
            c.put("contextWindow", 128000);
            c.put("compactKeep", 6);

            JSONArray presets = new JSONArray();
            presets.put(preset("OpenAI 官方", "openai",
                    "https://api.openai.com/v1", "sk-"));
            presets.put(preset("Anthropic 官方", "anthropic",
                    "https://api.anthropic.com", "sk-ant-"));
            presets.put(preset("OpenAI 兼容接口", "openai", "", ""));
            presets.put(preset("Anthropic 兼容接口", "anthropic", "", ""));
            presets.put(preset("本地服务（Ollama / LM Studio）", "openai",
                    "http://127.0.0.1:11434/v1", ""));
            c.put("presets", presets);

            c.put("models", new JSONArray());
        } catch (Exception ignored) {
        }
        return c;
    }

    private static JSONObject preset(String name, String protocol, String base, String keyHint) {
        JSONObject p = new JSONObject();
        try {
            p.put("name", name);
            p.put("protocol", protocol);
            p.put("baseUrl", base);
            p.put("keyHint", keyHint);
        } catch (Exception ignored) {
        }
        return p;
    }
}
