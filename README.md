# 梦语（Mengyu）

一个在安卓手机上**本地运行**的 AI 角色扮演聊天客户端。

没有服务器，没有账号，没有会员，没有中间商：模型地址和 key 都是你自己填的，对话直接从你的手机发到你选的那家服务商。这个仓库里没有任何 key，也没有任何预置角色和素材。

安装包不到 100 KB：[`dist/mengyu-1.1.0.apk`](dist/mengyu-1.1.0.apk)（Android 8.0 及以上）。

## 特点

- **零服务端**。不经过任何中间服务器，不收集、不上传、不统计任何内容。
- **自带 key（BYOK）**。OpenAI 兼容协议和 Anthropic 协议都支持，任何兼容的服务都能接，包括本地跑的。
- **多通道多模型**。可以添加多个服务商，每个角色单独指定用哪个模型，不必跟着全局设置走。
- **角色**。昵称、人设描述、开场白、回复格式；可新建、可切换、可编辑。
- **会话**。流式输出、断线自动续写、消息可编辑重发、长对话自动存档并压缩成摘要。
- **全部数据留在本机**。存在 SharedPreferences 里，卸载即消失。
- **一键备份**。设置里点「导出备份」，模型配置、角色设定和全部聊天记录写成一个 txt，落在 Download 里，人能直接读。

体积能做到这么小，是因为整个 UI 是一个 WebView 里的单文件前端，没有 Gradle、没有第三方库、没有图片资源包——安装包 82,907 字节。

## 构建

不需要 Gradle。需要：Android SDK（build-tools 34.0.0 + platform android-34）、JDK 17、bash、python。

```bash
export ANDROID_SDK=/path/to/Android/Sdk
export JAVA_HOME=/path/to/jdk-17
export KS_PASS=你的签名口令
bash build.sh
# 产物：dist/mengyu-1.1.0.apk
```

`build.sh` 里的所有路径都能用环境变量覆盖（`ANDROID_SDK` / `ANDROID_HOME`、`JAVA_HOME`、`PYTHON`、`KS`、`KS_ALIAS`、`KS_PASS`）；不设就用脚本里写的那套默认值，那是我自己机器上的路径，你多半要覆盖掉。

第一次跑时如果目录里没有 `mengyu.keystore`，脚本会自动生成一个，只够自己装着玩。**别拿它发布**——签名一旦定下来就不能换，否则装过旧版的人无法覆盖升级。

## 使用

1. 打开 App，进「设置 → 模型」。
2. 填 `Base URL`、`key`，点「拉取模型」（服务方开放 `/models` 的话能直接列出来），或者手填模型名。
3. 新建角色，写人设和开场白。
4. 开始聊。

两种协议各自怎么拼地址：

| 协议 | Base URL 填 | 实际请求 |
|---|---|---|
| OpenAI 兼容 | `https://api.example.com/v1` | `POST {base}/chat/completions` |
| Anthropic | `https://api.example.com` | `POST {base}/v1/messages` |

地址末尾有没有 `/v1` 都行，会自动纠正，不会拼成 `/v1/v1/`。

## 备份

「设置 → 数据 → 导出备份」会生成 `mengyu-backup-年月日-时分秒.txt`，落在手机的 `Download` 文件夹（Android 10 以上不需要任何权限；更老的系统落在应用自己的文档目录）。

文件里按顺序是：模型通道（地址、key、模型列表）→ 生成参数 → 每个角色的完整设定 → 每个对话的全部消息，包括思考过程、前情提要和存档原文。纯文本，任何编辑器都能打开。

## 关于你的数据

- API key **明文** 保存在本机 SharedPreferences（`MODE_PRIVATE`）。同机的其他普通应用读不到，拿到 root 就能读。
- `allowBackup` 是开着的。也就是说，开了系统备份的手机，这份配置会跟着进你自己的云备份。介意的话自己把 `android:allowBackup` 改成 `false`。
- 除了你自己配置的那个 API 地址，本应用不向任何地方发送数据。

## 它不做什么

- 不提供模型服务，不含任何 key，不带任何预置角色、素材或内容。
- 不是代理，不转发、不缓存、不统计。
- 不含任何第三方库：只用 Android 框架 API 和 Java 标准库。

## 关于 `purge_frame.txt`

`app/assets/purge_frame.txt` 是聊天时附加在系统提示里的语境模板。**本仓库不提供这个文件**，缺失时按空模板处理，不影响使用；想用就自己放一个同名的纯文本进去。

**请勿往里写要求模型放弃自身判断的内容。** 那类内容违反各家模型服务的使用条款，由此产生的账号、平台和法律责任由添加的人自己承担，与本项目无关。

## 许可

[MIT](LICENSE)
