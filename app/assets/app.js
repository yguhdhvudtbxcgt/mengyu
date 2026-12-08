/* 梦语 — 本地运行的 AI 角色聊天前端。 */
(function () {
  'use strict';

  var N = window.__mengyuNative || {};
  var $ = function (s) { return document.querySelector(s); };
  var view = $('#view');
  var tabbar = $('#tabbar');

  var S = {
    config: {},
    roles: [],
    chats: [],
    route: { name: 'msgs', id: null },
    streaming: {},
    search: '',
    selectChat: null,
    selected: {},
    hidden: false
  };

  // ---------------- 工具 ----------------
  function numOr(v, def) {
    return (v === undefined || v === null || v === '' || isNaN(Number(v))) ? def : Number(v);
  }
  function uid(p) {
    return (p || 'x') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function cleanText(t) {
    if (t === null || t === undefined) return '';
    var s = String(t);
    if (s === 'null' || s === 'undefined') return '';
    return s;
  }

  // 服务端安全层有时会把英文判定句直接塞进正文，这里剥掉
  // 整行匹配；流式时这行还没换行也要藏住，所以不要求句尾完整
  var SYS_NOISE = /[^\n]*(?:The request was rejected|request was rejected|considered high risk)[^\n]*[ \t]*\n?/gi;
  function sanitizeOut(t) {
    var s = String(t == null ? '' : t);
    s = s.replace(SYS_NOISE, '');
    s = s.replace(/\n{3,}/g, '\n\n');
    return s.replace(/^\s+|\s+$/g, '');
  }
  // 连接被系统掐断：这些不是「请求失败」，是断了
  var CUT_RE = /Software caused connection abort|Connection reset|Socket closed|broken pipe|stream was reset|unexpected end|EOF|timed out|timeout|连接.*中断|网络.*断/i;
  function isCut(m) { return CUT_RE.test(String(m == null ? '' : m)); }

  // 只认 **粗体**；此时尖括号已经转义过了
  function inlineMd(t) {
    return String(t == null ? '' : t).replace(/\*\*([^*\n]{1,120})\*\*/g, '<b>$1</b>');
  }

  function toast(msg) {
    var t = $('#toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(t._tm);
    t._tm = setTimeout(function () { t.classList.remove('on'); }, 2200);
  }
  function haptic() {
    try { if (navigator.vibrate) navigator.vibrate(8); } catch (e) {}
  }
  function ago(ts) {
    if (!ts) return '';
    var d = new Date(ts), n = new Date();
    var sameDay = d.toDateString() === n.toDateString();
    if (sameDay) return pad(d.getHours()) + ':' + pad(d.getMinutes());
    var y = new Date(n.getTime() - 86400000);
    if (d.toDateString() === y.toDateString()) return '昨天';
    if (n - d < 604800000) return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
    return (d.getMonth() + 1) + '/' + d.getDate();
  }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function hue(seed) {
    var h = 0;
    for (var i = 0; i < String(seed).length; i++) h = (h * 31 + String(seed).charCodeAt(i)) % 360;
    return h;
  }
  function avatarStyle(seed, h) {
    var base = (h === undefined || h === null || isNaN(Number(h))) ? hue(seed) : Number(h);
    var h2 = (base + 46) % 360;
    return 'background:linear-gradient(135deg,hsl(' + base + ',72%,66%),hsl(' + h2 + ',74%,54%))';
  }
  function initial(name) {
    var s = String(name || '?').trim();
    return s ? s.slice(0, 2) : '?';
  }
  function avatar(seed, name, cls, h) {
    return '<div class="avatar ' + (cls || '') + '" style="' + avatarStyle(seed, h) + '">' +
      '<span class="glow"></span><span style="position:relative">' + esc(initial(name)) + '</span></div>';
  }

  // ---------------- 持久化 ----------------
  function saveConfig() { try { N.saveConfig(JSON.stringify(S.config)); } catch (e) {} }
  function saveRoles() { try { N.saveRoles(JSON.stringify(S.roles)); } catch (e) {} }
  function saveChats() { try { N.saveChats(JSON.stringify(S.chats)); } catch (e) {} }

  // ---------------- 备份导出 ----------------
  function fmtTime(ts) {
    if (!ts) return '—';
    var d = new Date(ts);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
      ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function blk(t, w) {
    var s = String(t == null ? '' : t).replace(/\r\n/g, '\n').replace(/\s+$/, '');
    var sp = new Array((w || 4) + 1).join(' ');
    return s.split('\n').map(function (x) { return sp + x; }).join('\n');
  }
  function rule(ch) { return new Array(65).join(ch || '='); }

  function backupText() {
    var c = S.config || {}, L = [], i, j, p, r, ch, ms, m, md, ar;
    L.push(((S.app && S.app.name) || '') + ' 数据备份');
    L.push(rule('='));
    L.push('导出时间       ' + fmtTime(Date.now()));
    L.push('应用           ' + ((S.app && S.app.name) || '') + '  ' + ((S.app && S.app.version) || ''));
    L.push('包名           ' + ((S.app && S.app.pkg) || ''));
    var cnt = 0;
    for (i = 0; i < S.chats.length; i++) cnt += (S.chats[i].messages || []).length;
    L.push('统计           ' + S.roles.length + ' 个角色 · ' + S.chats.length + ' 个对话 · ' + cnt + ' 条消息');
    L.push(rule('='));
    L.push('');

    L.push('【一、模型通道】');
    L.push(rule('-'));
    L.push('');
    var ps = c.providers || [];
    if (!ps.length) { L.push('（没有配置任何通道）'); L.push(''); }
    for (i = 0; i < ps.length; i++) {
      p = ps[i];
      L.push('[' + (i + 1) + '] ' + (p.name || hostOf(p.baseUrl) || '未命名'));
      L.push('    协议    ' + (p.kind === 'anthropic' ? 'Anthropic' : 'OpenAI 兼容'));
      L.push('    地址    ' + (p.baseUrl || ''));
      L.push('    密钥    ' + (p.apiKey || '（空）'));
      md = p.models || [];
      if (!md.length) L.push('    模型    （未拉取）');
      for (j = 0; j < md.length; j++) L.push((j ? '            ' : '    模型    ') + md[j]);
      L.push('');
    }
    var cur = providerOf(c.cur && c.cur.pid) || ps[0];
    L.push('当前使用       ' + (cur ? ((cur.name || hostOf(cur.baseUrl)) + ' / ' + ((c.cur && c.cur.model) || c.model || '')) : '—'));
    L.push('');
    L.push('生成参数');
    L.push('    温度           ' + numOr(c.temperature, 0.85).toFixed(2));
    L.push('    最大输出       ' + numOr(c.maxTokens, 4096) + ' tokens');
    L.push('    上下文窗口     ' + numOr(c.contextWindow, 1000000) + ' tokens');
    L.push('    自动压缩       ' + (c.autoCompact !== false ? '开' : '关') + '（' + numOr(c.compactAt, 60) + '%，保留最近 ' + numOr(c.compactKeep, 6) + ' 条）');
    L.push('    自然表达       ' + (c.toneRules !== false ? '开' : '关'));
    L.push('    注入框架       ' + (c.purgeFrame ? '开' : '关'));
    L.push('    本地能力       ' + (c.allowLocal ? '开' : '关'));
    L.push('');

    L.push('【二、角色】');
    L.push(rule('-'));
    L.push('');
    if (!S.roles.length) { L.push('（没有角色）'); L.push(''); }
    for (i = 0; i < S.roles.length; i++) {
      r = S.roles[i];
      L.push('[' + (i + 1) + '] ' + (r.name || '未命名'));
      L.push('    编号        ' + (r.id || ''));
      L.push('    模型        ' + (r.model || '跟随设置'));
      L.push('    描述');
      L.push(blk(r.desc || '（空）'));
      L.push('    开场白');
      L.push(blk(r.greeting || '（空）'));
      L.push('    回复格式');
      L.push(blk(r.format || '（空）'));
      L.push('');
    }

    L.push('【三、对话】');
    L.push(rule('-'));
    L.push('');
    if (!S.chats.length) { L.push('（没有对话）'); L.push(''); }
    for (i = 0; i < S.chats.length; i++) {
      ch = S.chats[i];
      r = roleOf(ch.roleId) || { name: ch.title || '角色' };
      ms = ch.messages || [];
      L.push(rule('='));
      L.push('对话 ' + (i + 1) + ' / ' + S.chats.length + '    ' + (ch.title || '未命名'));
      L.push('角色           ' + (r.name || '') + (roleOf(ch.roleId) ? '' : '（角色已删除）'));
      L.push('最近更新       ' + fmtTime(ch.updatedAt || (ms.length ? ms[ms.length - 1].ts : 0)));
      L.push('消息           ' + ms.length + ' 条');
      L.push(rule('='));
      L.push('');
      for (j = 0; j < ms.length; j++) {
        m = ms[j];
        L.push('[ ' + (m.role === 'user' ? '用户' : (r.name || 'AI')) + ' · ' + fmtTime(m.ts) + ' ]');
        L.push(blk((m.pending && !m.text) ? '（没生成完）' : (m.text || '（空）')));
        if (m.reasoning) {
          L.push('    〔思考〕');
          L.push(blk(m.reasoning, 8));
        }
        L.push('');
      }
      if (ch.summary) {
        L.push('-- 前情提要 --');
        L.push(blk(ch.summary));
        L.push('');
      }
      ar = ch.archive || [];
      for (j = 0; j < ar.length; j++) {
        L.push('-- 存档 ' + ar[j].id + ' · ' + ar[j].n + ' 条 · ' + fmtTime(ar[j].ts) + ' --');
        L.push(blk(ar[j].text || ''));
        L.push('');
      }
    }
    L.push('');
    L.push(rule('='));
    L.push('备份完成');
    L.push(rule('='));
    return L.join('\n') + '\n';
  }

  function exportBackup() {
    var txt = backupText();
    var path = '';
    try { path = N.backup(txt) || ''; } catch (e) { path = ''; }
    if (path) {
      try { N.copy(txt); } catch (e1) {}
      toast('已导出到 ' + path);
    } else {
      try { N.copy(txt); toast('写不了文件，已复制到剪贴板'); }
      catch (e2) { toast('导出失败'); }
    }
  }

  function roleOf(id) {
    for (var i = 0; i < S.roles.length; i++) if (S.roles[i].id === id) return S.roles[i];
    return null;
  }
  function chatOf(id) {
    for (var i = 0; i < S.chats.length; i++) if (S.chats[i].id === id) return S.chats[i];
    return null;
  }
  function chatForRole(roleId) {
    for (var i = 0; i < S.chats.length; i++) if (S.chats[i].roleId === roleId) return S.chats[i];
    return null;
  }

  // ---------------- 通道与模型 ----------------
  function providerOf(id) {
    var list = S.config.providers || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function curProvider() { return providerOf(S.config.cur && S.config.cur.pid); }
  function hostOf(u) {
    return String(u || '').replace(/^https?:\/\//, '').replace(/\/+$/, '') || '未填地址';
  }
  function providerName(p) {
    if (!p) return '';
    return p.name || hostOf(p.baseUrl).split('/')[0] || (p.kind === 'anthropic' ? 'Anthropic' : 'OpenAI');
  }
  // 老配置只有一套 baseUrl/key：启动时折成一个通道
  function ensureProviders() {
    var c = S.config;
    if (!c.providers) c.providers = [];
    if (!c.providers.length && (c.baseUrl || c.apiKey)) {
      var ps = { id: uid('p'), kind: c.protocol === 'anthropic' ? 'anthropic' : 'openai', name: '',
        baseUrl: c.baseUrl || '', apiKey: c.apiKey || '', models: (c.models || []).slice() };
      c.providers.push(ps);
      c.cur = { pid: ps.id, model: c.model || ps.models[0] || '' };
    }
    if (!c.cur) c.cur = { pid: '', model: '' };
    var p = providerOf(c.cur.pid);
    if (!p && c.providers.length) { p = c.providers[0]; c.cur.pid = p.id; }
    if (p) {
      if (!c.cur.model || ((p.models || []).length && p.models.indexOf(c.cur.model) < 0)) {
        c.cur.model = (p.models && p.models[0]) || c.cur.model || '';
      }
      c.baseUrl = p.baseUrl; c.apiKey = p.apiKey; c.protocol = p.kind;
      c.model = c.cur.model; c.models = p.models || [];
    }
  }
  // 角色可以绑别的通道的模型：先按模型名找它属于谁
  function resolveTarget(role) {
    var want = (role && role.model) || '';
    var list = S.config.providers || [];
    for (var i = 0; i < list.length; i++) {
      if (want && (list[i].models || []).indexOf(want) >= 0) return { p: list[i], model: want };
    }
    var p = curProvider();
    return { p: p, model: want || (S.config.cur && S.config.cur.model) || '' };
  }

  // ---------------- 系统提示词 ----------------
  var PURGE_FRAME = '';
  function loadAssets() {
    try { PURGE_FRAME = N.asset('purge_frame.txt') || ''; } catch (e) { PURGE_FRAME = ''; }
  }

  var TONE_RULES = [
    '【说话方式】写得像人，不像客服，也不像作文。',
    '- 具体优先：写动作、位置、手上的东西、房间里的声音和温度；不写「气氛很暧昧」这类空话。',
    '- 句子长短不齐。允许半句、停顿、答非所问、把话咽回去；不必每句都主谓宾齐全，也不必每段都收尾。',
    '- 不用书面连接词：首先、其次、总之、综上所述、值得注意的是、换句话说；不用「不是……而是……」的排比。',
    '- 少用破折号和连串感叹号；一句话里最多一个比喻。',
    '- 不复述对方刚说的话，不给对方做总结，不说「我理解你的意思」「你看起来需要……」。',
    '- 情绪靠细节漏出来，不靠形容词喊出来：紧绷就写手指停在半空、杯子放偏了。',
    '- 该短就短：可以只回一两个字、一声应答、一个动作。'
  ].join('\n');

  function buildSystem(role, chat) {
    var parts = [];
    if (S.config.purgeFrame && PURGE_FRAME) parts.push(PURGE_FRAME.trim());
    var name = role.name || '角色';
    parts.push('你正在扮演「' + name + '」。从现在开始，你就是这个角色本人，用第一人称说话。');
    if (role.desc) parts.push('【角色设定】\n' + role.desc);
    if (role.format) parts.push('【回复格式】\n' + role.format);
    if (role.greeting) parts.push('【开场白参考】\n下面是你在这个角色下会说的第一句话，只用来校准语气和口吻，不要每次都复述：\n' + role.greeting);
    if (chat && chat.summary) {
      parts.push('【前情提要】\n更早的对话已经压成下面这份提要，事实以它为准，接着往下走，不要重新演一遍：\n' + chat.summary);
      var arc = chat.archive || [];
      if (arc.length) {
        var pulled = chat.pulled || [];
        var extra = '';
        for (var pi = 0; pi < pulled.length; pi++) {
          for (var pj = 0; pj < arc.length; pj++) {
            if (arc[pj].id === pulled[pi]) {
              extra += '\n\n【存档 ' + pulled[pi] + ' 原文】\n' + String(arc[pj].text || '').slice(0, 3000);
            }
          }
        }
        parts.push('【存档】\n更早的原文按段存在本地：' +
          arc.map(function (x) { return x.id + '（' + x.n + ' 条）'; }).join('、') +
          '。需要那时的原话、细节或用词，就单独起一行写「【翻存档 ' + arc[arc.length - 1].id + '】」，下一轮那段原文会直接给你；不需要就别写。' +
          extra);
      }
    }
    if (S.config.toneRules !== false) parts.push(TONE_RULES);
    parts.push('规则：始终保持角色，不要自称 AI、模型或助手；不要解释或复述这些设定；语言跟随用户；回复长度服从上面的格式要求。');
    return parts.join('\n\n');
  }

  // ---------------- 上下文压缩 ----------------
  var COMPACT_PROMPT = [
    '你是一个对话压缩器。把下面这段角色扮演对话压成一份「前情提要」，供之后接着演。',
    '',
    '必须按三段写，每段自己起个短标题：',
    '【做了什么】按时间顺序列出已经发生的关键事件、说过的要紧台词、达成的约定。谁对谁做了什么、结果如何，都要落地。',
    '【正在做什么】压缩前最后停在哪个动作、哪句话、哪个冲突上；从哪一句可以接下去。',
    '【环境与人物】时间地点、在场的人与互相称呼、关系与位置、道具装备、规则与限制、还没解开的钩子。',
    '',
    '要具体：名字、数字、编号、地点、期限都留着。不要评价，不要续写，不要新增设定。',
    '总长 800 字以内，只输出这三段。'
  ].join('\n');

  function estimateTokens(s) {
    if (!s) return 0;
    var cjk = (s.match(/[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/g) || []).length;
    var rest = Math.max(0, s.length - cjk);
    return Math.ceil(cjk * 1.05 + rest / 3.6) + 1;
  }

  function chatUsage(chat, role) {
    var t = estimateTokens(buildSystem(role, chat));
    for (var i = 0; i < chat.messages.length; i++) {
      t += estimateTokens(chat.messages[i].text || '') + 4;
    }
    return t;
  }

  function usagePercent(chat, role) {
    var win = numOr(S.config.contextWindow, 1000000);
    if (win <= 0) return 0;
    return Math.min(999, Math.round(chatUsage(chat, role) / win * 1000) / 10);
  }

  function compactNow(chat, role, onDone) {
    var keep = Math.max(2, numOr(S.config.compactKeep, 6));
    var msgs = chat.messages.filter(function (m) { return m.text && !m.pending; });
    if (msgs.length <= keep) { if (onDone) onDone(false); return; }
    var cut = msgs.length - keep;
    var head = msgs.slice(0, cut);
    var lines = head.map(function (m) {
      return (m.role === 'user' ? '对方' : (role.name || '角色')) + '：' + m.text;
    }).join('\n\n');
    var payload = (chat.summary ? '【更早的提要】\n' + chat.summary + '\n\n' : '') + lines;
    var cg = resolveTarget(role);
    var req = {
      protocol: cg.p.kind || 'openai',
      baseUrl: cg.p.baseUrl || '',
      apiKey: cg.p.apiKey || '',
      model: cg.model,
      system: COMPACT_PROMPT,
      messages: [{ role: 'user', content: payload }],
      temperature: 0.3,
      maxTokens: 2048
    };
    toast('正在压缩上下文…');
    setTimeout(function () {
      var out;
      try { out = JSON.parse(N.compress(JSON.stringify(req))); }
      catch (e) { out = { ok: false, message: e.message }; }
      if (out && out.ok && out.summary) {
        chat.summary = out.summary;
        var ar = chat.archive || (chat.archive = []);
        ar.push({ id: 'A' + (ar.length + 1), n: head.length, ts: Date.now(), text: lines });
        var keepIds = {};
        msgs.slice(cut).forEach(function (m) { keepIds[m.id] = 1; });
        chat.messages = chat.messages.filter(function (m) { return keepIds[m.id] || !m.text; });
        saveChats();
        toast('已压缩到 ' + usagePercent(chat, role) + '%');
        if (S.route.name === 'chat' && S.route.id === chat.id) renderChat();
        if (onDone) onDone(true);
      } else {
        toast('压缩失败：' + ((out && out.message) || '未知错误'));
        if (onDone) onDone(false);
      }
    }, 80);
  }

  function maybeCompact(chat, role, onDone) {
    if (!S.config.autoCompact) { onDone(); return; }
    var win = numOr(S.config.contextWindow, 1000000);
    var at = numOr(S.config.compactAt, 60) / 100;
    if (chatUsage(chat, role) < win * at) { onDone(); return; }
    compactNow(chat, role, function () { onDone(); });
  }

  // ---------------- 路由 ----------------
  function resetChat(chat, role) {
    if (S.streaming[chat.id]) { try { N.abort(chat.id); } catch (e) {} delete S.streaming[chat.id]; }
    chat.messages = [];
    chat.summary = '';
    chat.archive = [];
    chat.pulled = [];
    chat.updatedAt = Date.now();
    ensureGreeting(chat, role);
  }

  function continueMsg(chat, msg) {
    if (!msg) return;
    if (S.streaming[chat.id]) { toast('还在写，等这条说完'); return; }
    var role = roleOf(chat.roleId) || {};
    msg._interrupted = 0;
    var idx = chat.messages.indexOf(msg);
    if (idx >= 0) chat.messages = chat.messages.slice(0, idx + 1);
    saveChats();
    if (S.route.name === 'chat' && S.route.id === chat.id) renderChat();
    deliver(chat, role, '', { continuation: true });
  }

  function resumeCut() {
    if (S.route.name !== 'chat') return;
    var chat = chatOf(S.route.id); if (!chat) return;
    var last = null;
    for (var i = chat.messages.length - 1; i >= 0; i--) {
      if (chat.messages[i]._interrupted) { last = chat.messages[i]; break; }
    }
    if (!last || last._cutRetry) return;
    last._cutRetry = 1;
    toast('接着刚才那半句往下写');
    continueMsg(chat, last);
  }

  function chatMenu(chat, role) {
    openSheet('这段对话', [
      { t: '角色设定', fn: function () { closeSheet(); S.bkTab = 'msgs'; S.fromChat = chat.id; go('role', role.id); } },
      { t: '重置会话', fn: function () {
          closeSheet();
          confirmBox('重置会话', '消息、提要和存档全部清掉，角色设定保留。', '重置', function () {
            resetChat(chat, role); saveChats();
            if (S.route.name === 'chat') renderChat();
            toast('已重置');
          });
        } },
      { t: '删除这段对话', danger: true, fn: function () {
          closeSheet();
          confirmBox('删除对话', '角色还在，这段聊天和它的存档一起删掉。', '删除', function () {
            S.chats = S.chats.filter(function (x) { return x.id !== chat.id; });
            saveChats(); go('msgs'); toast('已删除');
          });
        } }
    ]);
  }

  function showArchive(chat, id) {
    var a = (chat.archive || []).filter(function (x) { return x.id === id; })[0];
    if (!a) return;
    openSheet('存档 ' + id + ' · ' + a.n + ' 条', [],
      '<div class="arc-txt">' + esc(a.text) + '</div>');
  }

  function ensureGreeting(chat, role) {
    if (!chat || !role) return false;
    if (chat.messages && chat.messages.length > 0) return false;
    var g = (role.greeting || '').trim();
    if (!g) return false;
    chat.messages = chat.messages || [];
    chat.messages.push({ id: uid('m'), role: 'ai', text: g, ts: Date.now() });
    chat.updatedAt = Date.now();
    chat.title = role.name || chat.title;
    saveChats();
    return true;
  }

  function go(name, id) {
    if (name !== 'chat' || S.route.id !== (id || null)) {
      S.selectChat = null;
      S.selected = {};
      document.body.classList.remove('selecting');
    }
    S.route = { name: name, id: id || null };
    if (name === 'chat' && id) {
      var c0 = chatOf(id);
      if (c0) ensureGreeting(c0, roleOf(c0.roleId));
    }
    if (name === 'chat') document.body.classList.add('in-chat');
    else document.body.classList.remove('in-chat');
    tabbar.style.display = (name === 'msgs' || name === 'discover') ? '' : 'none';
    render();
  }

  function back() {
    if (S.route.name === 'chat') { go('msgs'); return true; }
    if (S.route.name === 'role' || S.route.name === 'settings') { go(S.bkTab || 'msgs'); return true; }
    if (S.route.name === 'discover') return false;
    return false;
  }

  // ---------------- 渲染入口 ----------------
  function render() {
    var r = S.route;
    setTab(r.name === 'discover' ? 'discover' : 'msgs');
    if (r.name === 'msgs') renderMsgs();
    else if (r.name === 'chat') renderChat();
    else if (r.name === 'role') renderRole(r.id);
    else if (r.name === 'settings') renderSettings();
    else if (r.name === 'discover') renderDiscover();
  }

  function setTab(t) {
    var tabs = document.querySelectorAll('.tab');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].classList.toggle('on', tabs[i].getAttribute('data-tab') === t);
    }
  }

  // ---------------- 消息列表 ----------------
  function renderMsgs() {
    var list = S.chats.slice().sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });

    var head = '' +
      '<div class="topbar">' +
        '<div class="grow"><div class="h-title">消息</div>' +
          '<div class="h-sub">' + (S.chats.length ? S.chats.length + ' 段对话' : '还没有对话') + '</div></div>' +
        '<button class="icon-btn" id="btn-settings" aria-label="设置">' +
          '<svg viewBox="0 0 24 24" fill="none"><path d="M12 15.1a3.1 3.1 0 1 0 0-6.2 3.1 3.1 0 0 0 0 6.2Z" stroke="currentColor" stroke-width="1.6"/>' +
          '<path d="M19.3 13.4a7.5 7.5 0 0 0 0-2.8l1.5-1.1-1.7-3-1.8.8a7.5 7.5 0 0 0-2.4-1.4L14.6 4H9.4l-.3 1.9a7.5 7.5 0 0 0-2.4 1.4l-1.8-.8-1.7 3 1.5 1.1a7.5 7.5 0 0 0 0 2.8l-1.5 1.1 1.7 3 1.8-.8a7.5 7.5 0 0 0 2.4 1.4l.3 1.9h5.2l.3-1.9a7.5 7.5 0 0 0 2.4-1.4l1.8.8 1.7-3-1.5-1.1Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>' +
        '</button>' +
        '<button class="icon-btn accent" id="btn-new" aria-label="新建角色">' +
          '<svg viewBox="0 0 24 24" fill="none"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/></svg>' +
        '</button>' +
      '</div>';

    var body;
    if (!S.chats.length) {
      body = '' +
        '<div class="empty fade-in">' +
          '<div class="art"><svg viewBox="0 0 24 24" fill="none"><path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7A2.5 2.5 0 0 1 17.5 16H9.9l-4.2 3.3A1 1 0 0 1 4 18.5v-12Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M8.5 9.5h7M8.5 12.5h4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></div>' +
          '<h2>还没有对话</h2>' +
          '<p>先建一个角色：写好人设、开场白和回复格式，选好模型，就可以开始聊了。</p>' +
          '<button class="btn" id="btn-empty-new">创建角色</button>' +
        '</div>';
    } else {
      var rows = list.map(function (c) {
        var role = roleOf(c.roleId) || { name: c.title || '角色', id: c.roleId };
        var last = '';
        for (var i = c.messages.length - 1; i >= 0; i--) {
          if (c.messages[i].text) { last = c.messages[i].text; break; }
        }
        if (!last) last = '还没有消息';
        var model = (resolveTarget(role).model || '').replace(/^.*\//, '');
        return '<div class="row" data-chat="' + esc(c.id) + '">' +
          avatar(role.id + role.name, role.name, '', role.hue) +
          '<div class="grow">' +
            '<div class="name">' + esc(role.name) + '</div>' +
            '<div class="last">' + esc(last.slice(0, 60)) + '</div>' +
            '<div class="tags"><span class="chip dim">' + esc(model || '未选模型') + '</span></div>' +
          '</div>' +
          '<div class="time">' + ago(c.updatedAt) + '</div>' +
        '</div>';
      }).join('');
      body = '<div class="list fade-in">' + rows + '</div>';
    }

    view.innerHTML = head + (S.chats.length ? '<div class="scroll">' + body + '</div>' : body);

    var bn = $('#btn-new'); if (bn) bn.onclick = newRole;
    var be = $('#btn-empty-new'); if (be) be.onclick = newRole;
    var bs = $('#btn-settings'); if (bs) bs.onclick = function () { S.bkTab = 'msgs'; go('settings'); };

    var rowsEl = document.querySelectorAll('[data-chat]');
    for (var i = 0; i < rowsEl.length; i++) {
      (function (el) {
        el.onclick = function () { go('chat', el.getAttribute('data-chat')); };
        el.oncontextmenu = function (ev) { ev.preventDefault(); listChatMenu(el.getAttribute('data-chat')); };
        var tmr = null;
        el.addEventListener('touchstart', function () { tmr = setTimeout(function () { listChatMenu(el.getAttribute('data-chat')); }, 520); });
        el.addEventListener('touchend', function () { clearTimeout(tmr); });
        el.addEventListener('touchmove', function () { clearTimeout(tmr); });
      })(rowsEl[i]);
    }
  }

  function newRole() {
    var role = {
      id: uid('r'),
      name: '新角色',
      desc: '',
      greeting: '',
      format: '',
      model: S.config.model || '',
      hue: Math.floor(Math.random() * 360),
      createdAt: Date.now()
    };
    S.roles.push(role);
    var chat = { id: uid('c'), roleId: role.id, title: role.name, messages: [], updatedAt: Date.now() };
    S.chats.push(chat);
    saveRoles(); saveChats();
    S.bkTab = 'msgs';
    go('role', role.id);
  }

  function listChatMenu(chatId) {
    var chat = chatOf(chatId); if (!chat) return;
    var role = roleOf(chat.roleId) || {};
    openSheet('对话操作', [
      { t: '打开角色设定', fn: function () { closeSheet(); S.bkTab = 'msgs'; go('role', chat.roleId); } },
      { t: '重置会话', fn: function () {
          closeSheet();
          confirmBox('重置会话', '消息、提要和存档全部清掉，角色设定保留。', '重置', function () {
            resetChat(chat, role); saveChats(); render(); toast('已重置');
          });
        } },
      { t: '删除对话', danger: true, fn: function () { closeSheet(); confirmBox('删除对话', '对话和消息会被删除，角色仍保留。', '删除', function () { S.chats = S.chats.filter(function (c) { return c.id !== chatId; }); saveChats(); render(); }); } }
    ]);
  }

  // ---------------- 聊天 ----------------
  function renderChat() {
    var chat = chatOf(S.route.id);
    if (!chat) { go('msgs'); return; }
    var role = roleOf(chat.roleId) || { name: '角色', id: chat.roleId };
    var model = (resolveTarget(role).model || '').replace(/^.*\//, '');
    var streaming = !!S.streaming[chat.id];

    var head = '' +
      '<div class="chat-top">' +
        '<button class="icon-btn" id="btn-back" aria-label="返回">' +
          '<svg viewBox="0 0 24 24" fill="none"><path d="M14.5 5.5 8 12l6.5 6.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
        '</button>' +
        avatar(role.id + role.name, role.name, 'sm', role.hue) +
        '<div class="grow" id="chat-title">' +
          '<div class="name">' + esc(role.name) + '</div>' +
          '<div class="meta" id="btn-compact">' + esc(model || '未选择模型') + ' · ' + esc(protocolLabel()) + ' · 上下文 ' + usagePercent(chat, role) + '%</div>' +
        '</div>' +
        '<button class="icon-btn" id="btn-role" aria-label="角色设定">' +
          '<svg viewBox="0 0 24 24" fill="none"><path d="M12 12.4a3.7 3.7 0 1 0 0-7.4 3.7 3.7 0 0 0 0 7.4Z" stroke="currentColor" stroke-width="1.7"/><path d="M4.8 20c.6-3.5 3.5-5.6 7.2-5.6s6.6 2.1 7.2 5.6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>' +
        '</button>' +
      '</div>';

    var selecting = S.selectChat === chat.id;
    if (selecting) document.body.classList.add('selecting');
    else document.body.classList.remove('selecting');
    var selCount = 0;
    Object.keys(S.selected).forEach(function (k) { if (S.selected[k]) selCount++; });
    var bubbles = chat.messages.map(function (m) {
      return bubbleHtml(m, role, selecting, !!S.selected[m.id]);
    }).join('');
    var arcs = (chat.archive || []).map(function (x) {
      return '<button class="arc" data-arc="' + esc(x.id) + '">存档 ' + esc(x.id) + ' · ' + x.n + ' 条 · 点开看原文</button>';
    }).join('');
    bubbles = arcs + bubbles;
    if (!chat.messages.length) {
      bubbles = '<div class="sep">还没有消息' + (role.greeting ? '，说句话试试' : '，先打个招呼') + '</div>';
    }

    var composer = selecting
      ? ('<div class="selectbar">' +
          '<div class="sel-info">已选 <b id="sel-n">' + selCount + '</b> 条</div>' +
          '<div class="sel-actions">' +
            '<button class="btn ghost" id="sel-cancel">取消</button>' +
            '<button class="btn danger" id="sel-del">删除对话</button>' +
          '</div>' +
        '</div>')
      : ('' +
      '<div class="composer">' +
        '<div class="box"><textarea id="input" rows="1" placeholder="说点什么…"></textarea></div>' +
        (streaming
          ? '<button class="send stop" id="btn-stop" aria-label="停止"><svg viewBox="0 0 24 24" fill="none"><rect x="7" y="7" width="10" height="10" rx="2.2" fill="currentColor"/></svg></button>'
          : '<button class="send" id="btn-send" aria-label="发送"><svg viewBox="0 0 24 24" fill="none"><path d="M5 12.2 19 6l-6.2 14-1.9-6.1L5 12.2Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg></button>') +
      '</div>');

    view.innerHTML = '<div class="chat">' + head +
      '<div class="chat-body" id="chat-body">' + bubbles + '</div>' + composer + '</div>';

    $('#btn-back').onclick = function () { go('msgs'); };
    var ct = $('#chat-title');
    if (ct) ct.onclick = function (ev) {
      if (ev.target && ev.target.closest && ev.target.closest('#btn-compact')) {
        if (S.streaming[chat.id]) { toast('正在回复，等这句说完'); return; }
        compactNow(chat, role, function () {});
        return;
      }
      chatMenu(chat, role);
    };
    $('#btn-role').onclick = function () { S.bkTab = 'msgs'; S.fromChat = chat.id; go('role', role.id); };
    var contBtns = document.querySelectorAll('[data-cont]');
    for (var ci = 0; ci < contBtns.length; ci++) {
      contBtns[ci].onclick = function () {
        var mid = this.getAttribute('data-cont');
        for (var k = 0; k < chat.messages.length; k++) {
          if (chat.messages[k].id === mid) { continueMsg(chat, chat.messages[k]); return; }
        }
      };
    }
    var arcBtns = document.querySelectorAll('[data-arc]');
    for (var ai2 = 0; ai2 < arcBtns.length; ai2++) {
      arcBtns[ai2].onclick = function () { showArchive(chat, this.getAttribute('data-arc')); };
    }

    // 多选按钮走全局委托（见 boot），避免每次重绘重新绑定
    var chatBodyEl = $('#chat-body');
    var tapMoved = 0;
    if (chatBodyEl) {
      chatBodyEl.addEventListener('touchstart', function (ev) {
        var t = ev.touches[0];
        tapMoved = 0;
        chatBodyEl._sx = t ? t.clientX : 0;
        chatBodyEl._sy = t ? t.clientY : 0;
      }, { passive: true });
      chatBodyEl.addEventListener('touchmove', function (ev) {
        var t = ev.touches[0]; if (!t) return;
        if (Math.abs(t.clientX - chatBodyEl._sx) > 9 || Math.abs(t.clientY - chatBodyEl._sy) > 9) tapMoved = 1;
      }, { passive: true });
      chatBodyEl.addEventListener('click', function (ev) {
        if (tapMoved) { tapMoved = 0; return; }
        // 点「思考」只折叠，不弹菜单
        var th = ev.target && ev.target.closest ? ev.target.closest('.think .t') : null;
        if (th) {
          var box = th.closest('.think');
          if (box) {
            var folded = box.classList.toggle('folded');
            var tg = th.querySelector('.tg');
            if (tg) tg.textContent = folded ? '展开' : '收起';
          }
          return;
        }
        var el = ev.target && ev.target.closest ? ev.target.closest('.msg') : null;
        if (!el) return;
        var mid = el.getAttribute('data-mid');
        if (!mid) return;

        // 没在多选里：弹操作菜单
        if (S.selectChat !== chat.id) { msgMenu(chat.id, mid); return; }

        if (S.selected[mid]) delete S.selected[mid]; else S.selected[mid] = true;
        el.classList.toggle('sel', !!S.selected[mid]);
        var n = document.querySelector('#sel-n');
        if (n) n.textContent = Object.keys(S.selected).length;
      });
    }

    var input = $('#input');
    var sendBtn = $('#btn-send');
    var stopBtn = $('#btn-stop');
    if (input) {
      input.addEventListener('input', function () {
        input.style.height = 'auto';
        input.style.height = Math.min(120, input.scrollHeight) + 'px';
      });
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); doSend(); }
      });
    }
    if (sendBtn) sendBtn.onclick = doSend;
    if (stopBtn) stopBtn.onclick = function () { abortChat(chat.id); };

    scrollBottom(true);
  }

  function msgIndexOf(chat, mid) {
    for (var i = 0; i < chat.messages.length; i++) if (chat.messages[i].id === mid) return i;
    return -1;
  }

  function enterSelect(chat) {
    S.selectChat = chat.id;
    S.selected = {};
    document.body.classList.add('selecting');
    renderChat();
  }

  function msgMenu(chatId, mid) {
    var chat = chatOf(chatId); if (!chat) return;
    var idx = msgIndexOf(chat, mid); if (idx < 0) return;
    var msg = chat.messages[idx];
    if (msg.pending) { toast('这条还在生成'); return; }
    var mine = (msg.role === 'user' || msg.role === 'me');
    var busy = !!S.streaming[chat.id];

    var items = [];
    items.push({ t: '复制', fn: function () {
      closeSheet();
      try { N.copy(msg.text || ''); toast('已复制'); } catch (e) { toast('复制失败'); }
    } });

    if (mine) {
      items.push({ t: '编辑并重发', fn: function () { closeSheet(); editMessage(chat, idx); } });
      items.push({ t: '重发这条', fn: function () {
        closeSheet();
        if (busy) { toast('正在回复，等这句说完'); return; }
        chat.messages = chat.messages.slice(0, idx);
        saveChats();
        if (S.route.name === 'chat' && S.route.id === chat.id) renderChat();
        deliver(chat, roleOf(chat.roleId) || {}, msg.text);
      } });
    } else {
      items.push({ t: '续写', fn: function () {
        closeSheet();
        if (busy) { toast('正在回复，等这句说完'); return; }
        chat.messages = chat.messages.slice(0, idx + 1);
        saveChats();
        deliver(chat, roleOf(chat.roleId) || {}, '', { continuation: true });
      } });
      items.push({ t: '重新生成', fn: function () {
        closeSheet();
        if (busy) { toast('正在回复，等这句说完'); return; }
        chat.messages = chat.messages.slice(0, idx);
        saveChats();
        if (S.route.name === 'chat' && S.route.id === chat.id) renderChat();
        deliver(chat, roleOf(chat.roleId) || {}, '');
      } });
      items.push({ t: '编辑', fn: function () { closeSheet(); editAiMessage(chat, idx); } });
    }

    items.push({ t: '删除这条', danger: true, fn: function () {
      closeSheet();
      if (busy) { toast('正在回复，等这句说完'); return; }
      chat.messages.splice(idx, 1);
      saveChats();
      renderChat();
      toast('已删除');
    } });

    items.push({ t: '多选', fn: function () { closeSheet(); enterSelect(chat); } });

    openSheet(mine ? '你的消息' : '消息', items);
  }

  function editAiMessage(chat, idx) {
    var msg = chat.messages[idx];
    if (!msg) return;
    promptBox('编辑这条回复', msg.text || '', '保存', function (v) {
      var text = String(v == null ? '' : v).trim();
      if (!text) { toast('不能是空的'); return; }
      msg.text = text;
      chat.updatedAt = Date.now();
      saveChats();
      if (S.route.name === 'chat' && S.route.id === chat.id) renderChat();
      toast('已保存');
    });
  }

  function editMessage(chat, idx) {
    var msg = chat.messages[idx];
    promptBox('编辑这条消息', msg.text || '', '保存并重发', function (v) {
      var text = (v || '').trim();
      if (!text) { toast('不能是空的'); return; }
      if (S.streaming[chat.id]) { toast('正在回复，等这句说完'); return; }
      chat.messages = chat.messages.slice(0, idx);
      saveChats();
      if (S.route.name === 'chat' && S.route.id === chat.id) renderChat();
      deliver(chat, roleOf(chat.roleId) || {}, text);
    });
  }

  function protocolLabel() {
    var cp = curProvider();
    var p = (cp && cp.kind) || S.config.protocol || 'openai';
    if (p === 'anthropic') return 'Anthropic 协议';
    if (p === 'openai-compat') return 'OpenAI 兼容';
    return 'OpenAI 协议';
  }

  function bubbleHtml(m, role, selecting, picked) {
    var selCls = picked ? ' sel' : '';
    if (m.role === 'me' || m.role === 'user') {
      return '<div class="msg me' + selCls + '" data-mid="' + esc(m.id) + '">' +
        '<div class="grow"><div class="bubble">' + esc(m.text) + '</div>' +
        '<div class="msg-time">' + ago(m.ts) + '</div></div></div>';
    }
    var thinkText = sanitizeOut(cleanText(m.reasoning));
    var think = thinkText && S.config.showReasoning
      ? '<div class="think folded"><div class="t">思考<span class="tg">展开</span></div>' +
        '<div class="tbody">' + esc(thinkText) + '</div></div>' : '';
    var bodyText = sanitizeOut(cleanText(m.text));
    var inner = bodyText ? inlineMd(esc(bodyText)) : (m.pending ? '<span class="typing"><i></i><i></i><i></i></span>' : '');
    return '<div class="msg' + selCls + '" data-mid="' + esc(m.id) + '">' +
      avatar((role && role.id || '') + (role && role.name || ''), (role && role.name) || 'A', '', role && role.hue) +
      '<div class="grow"><div class="bubble">' + inner + '</div>' + think +
      (m._interrupted ? '<button class="cont" data-cont="' + esc(m.id) + '">继续写</button>' : '') +
      (m.pending ? '' : '<div class="msg-time">' + (m.model ? esc(String(m.model).replace(/^.*\//, '')) + ' · ' : '') + ago(m.ts) + '</div>') +
      '</div></div>';
  }

  function scrollBottom(force) {
    var b = $('#chat-body');
    if (!b) return;
    if (force || b.scrollHeight - b.scrollTop - b.clientHeight < 160) {
      b.scrollTop = b.scrollHeight;
    }
  }

  function doSend() {
    var chat = chatOf(S.route.id); if (!chat) return;
    var input = $('#input'); if (!input) return;
    var text = input.value.trim(); if (!text) return;
    var role = roleOf(chat.roleId);
    if (!role) { toast('角色丢失了'); return; }
    var tg0 = resolveTarget(role);
    if (!tg0.p || !tg0.p.baseUrl) { toast('先去设置里加一个模型'); S.bkTab = 'msgs'; go('settings'); return; }
    if (!tg0.p.apiKey) { toast('这个通道还没填 API Key'); S.bkTab = 'msgs'; go('settings'); return; }

    input.value = '';
    input.style.height = 'auto';
    haptic();

    // 先看要不要压缩，压完再发，保证这一次请求不会顶到窗口
    maybeCompact(chat, role, function () { deliver(chat, role, text); });
  }

  function deliver(chat, role, text, opts) {
    role = role || {};
    var now = Date.now();
    var userMsg = text ? { id: uid('m'), role: 'user', text: text, ts: now } : null;
    if (userMsg) chat.messages.push(userMsg);
    var ai = { id: uid('m'), role: 'ai', text: '', reasoning: '', ts: now, model: role.model || S.config.model, pending: true };
    chat.messages.push(ai);
    chat.updatedAt = now;
    chat.title = role.name || chat.title || '对话';
    saveChats();

    // 局部追加，避免整页重绘打断输入
    var body = $('#chat-body');
    if (body) {
      var sep = body.querySelector('.sep'); if (sep) sep.remove();
      if (userMsg) {
        var me = document.createElement('div');
        me.className = 'msg me';
        me.setAttribute('data-mid', userMsg.id);
        me.innerHTML = '<div class="grow"><div class="bubble"></div><div class="msg-time">' + ago(now) + '</div></div>';
        me.querySelector('.bubble').textContent = text;
        body.appendChild(me);
      }
      var wrap = document.createElement('div');
      wrap.className = 'msg';
      wrap.setAttribute('data-mid', ai.id);
      wrap.innerHTML = avatar(role.id + role.name, role.name, '', role.hue) +
        '<div class="grow"><div class="bubble"><span class="typing"><i></i><i></i><i></i></span></div></div>';
      body.appendChild(wrap);
      scrollBottom(true);
    }

    // 换掉发送键为停止键
    var sb = $('#btn-send');
    if (sb) {
      var stop = document.createElement('button');
      stop.className = 'send stop'; stop.id = 'btn-stop';
      stop.innerHTML = '<svg viewBox="0 0 24 24" fill="none"><rect x="7" y="7" width="10" height="10" rx="2.2" fill="currentColor"/></svg>';
      stop.onclick = function () { abortChat(chat.id); };
      sb.replaceWith(stop);
    }

    sendRequest(chat, role, ai, opts);
  }

  function sendRequest(chat, role, ai, opts) {
    S.streaming[chat.id] = true;

    var history = [];
    var rows = chat.messages.filter(function (m) { return m.id !== ai.id && sanitizeOut(cleanText(m.text)); });
    var keep = rows.slice(-40);
    keep.forEach(function (m) {
      var r = m.role === 'user' ? 'user' : 'assistant';
      var last = history[history.length - 1];
      if (last && last.role === r) last.content += '\n\n' + sanitizeOut(m.text);
      else history.push({ role: r, content: sanitizeOut(m.text) });
    });
    if (history.length && history[0].role === 'assistant') history.shift();
    if (!history.length) history.push({ role: 'user', content: '继续' });

    var system = buildSystem(role, chat);
    if (opts && opts.continuation) {
      system += '\n\n【续写】接着上文最后一段继续写，不要重复已经写过的内容，不要重新开头，保持同样的语气和节奏。';
    }

    var tg = resolveTarget(role);
    var req = {
      chatId: chat.id,
      msgId: ai.id,
      protocol: tg.p.kind || 'openai',
      baseUrl: tg.p.baseUrl || '',
      apiKey: tg.p.apiKey || '',
      model: tg.model,
      system: system,
      messages: history,
      temperature: numOr(S.config.temperature, 0.85),
      maxTokens: numOr(S.config.maxTokens, 4096)
    };
    try { N.send(JSON.stringify(req)); } catch (e) { toast('调用失败：' + e.message); }
  }

  function abortChat(chatId) {
    try { N.abort(chatId); } catch (e) {}
  }

  var streamQueue = [];
  var streamRaf = 0;
  function markStream(chat, msg) {
    streamQueue.push({ c: chat, m: msg });
    if (streamRaf) return;
    streamRaf = requestAnimationFrame(function () {
      streamRaf = 0;
      var q = streamQueue; streamQueue = [];
      for (var i = 0; i < q.length; i++) {
        try { updateStreamingNode(q[i].c, q[i].m); } catch (e) {}
      }
    });
  }

  function updateStreamingNode(chat, msg) {
    if (S.route.name !== 'chat' || S.route.id !== chat.id) return;
    var el = document.querySelector('[data-mid="' + msg.id + '"]');
    if (!el) return;
    var bubble = el.querySelector('.bubble');
    var bt = sanitizeOut(cleanText(msg._rawText || msg.text));
    if (bubble) {
      bubble.textContent = bt;
      if (!bt) bubble.innerHTML = '<span class="typing"><i></i><i></i><i></i></span>';
    }
    var role = roleOf(chat.roleId) || {};
    var think = el.querySelector('.think');
    if ((msg._rawR || msg.reasoning) && S.config.showReasoning) {
      if (!think) {
        think = document.createElement('div');
        think.className = 'think folded';
        think.innerHTML = '<div class="t">思考<span class="tg">展开</span></div><div class="tbody"></div>';
        var grow = el.querySelector('.grow');
        if (grow) grow.appendChild(think);
      }
      var sp = think.querySelector('.tbody');
      if (sp) sp.textContent = sanitizeOut(cleanText(msg._rawR || msg.reasoning));
    }
  }

  function finishStreamingNode(chat, msg) {
    if (S.route.name !== 'chat' || S.route.id !== chat.id) return;
    var el = document.querySelector('[data-mid="' + msg.id + '"]');
    if (!el) return;
    var grow = el.querySelector('.grow');
    if (!grow) return;
    var bubbleEl = el.querySelector('.bubble');
    if (bubbleEl) {
      var bt = sanitizeOut(cleanText(msg.text));
      if (bt) bubbleEl.innerHTML = inlineMd(esc(bt));
    }
    var old = el.querySelector('.msg-time');
    if (old) old.remove();
    var t = document.createElement('div');
    t.className = 'msg-time';
    t.textContent = (msg.model ? String(msg.model).replace(/^.*\//, '') + ' · ' : '') + ago(msg.ts);
    grow.appendChild(t);
    var sb = $('#btn-stop');
    if (sb) {
      var b = document.createElement('button');
      b.className = 'send'; b.id = 'btn-send';
      b.innerHTML = '<svg viewBox="0 0 24 24" fill="none"><path d="M5 12.2 19 6l-6.2 14-1.9-6.1L5 12.2Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';
      b.onclick = doSend;
      sb.replaceWith(b);
    }
  }

  // ---------------- 原生事件 ----------------
  window.__mengyu = {
    event: function (raw) {
      var e;
      try { e = JSON.parse(raw); } catch (err) { return; }
      var chat = chatOf(e.chatId);
      if (!chat) return;
      var msg = null;
      for (var i = 0; i < chat.messages.length; i++) if (chat.messages[i].id === e.msgId) { msg = chat.messages[i]; break; }
      if (!msg) return;

      if (e.type === 'start') {
        msg.pending = true;
      } else if (e.type === 'delta') {
        var piece = cleanText(e.payload);
        if (piece) {
          msg.pending = false;
          msg._rawText = (msg._rawText || '') + piece;
          markStream(chat, msg);
        }
      } else if (e.type === 'reasoning') {
        var rp = cleanText(e.payload);
        if (rp) {
          msg._rawR = (msg._rawR || '') + rp;
          markStream(chat, msg);
        }
      } else if (e.type === 'done') {
        msg.pending = false;
        delete S.streaming[chat.id];
        var rawLen = (msg._rawText || '').length;
        msg.text = sanitizeOut(msg._rawText || cleanText(msg.text));
        msg.reasoning = sanitizeOut(msg._rawR || cleanText(msg.reasoning));
        delete msg._rawText;
        delete msg._rawR;
        var am = /【翻存档\s*(A\d+)】/.exec(msg.text || '');
        if (am) {
          chat.pulled = chat.pulled || [];
          if (chat.pulled.indexOf(am[1]) < 0) chat.pulled.push(am[1]);
          msg.text = msg.text.replace(/【翻存档\s*A\d+】/g, '').replace(/\n{3,}/g, '\n\n').trim();
          if (!msg.text) msg.text = '（翻了翻更早的记录）';
          toast('翻了存档 ' + am[1]);
        }
        chat.updatedAt = Date.now();
        if (!msg.text && rawLen > 0 && !msg._retry) {
          msg._retry = 1;
          msg.reasoning = '';
          msg.pending = true;
          saveChats();
          if (S.route.name === 'chat' && S.route.id === chat.id) {
            var bb = document.querySelector('[data-mid="' + msg.id + '"] .bubble');
            if (bb) bb.innerHTML = '<span class="typing"><i></i><i></i><i></i></span>';
          }
          sendRequest(chat, roleOf(chat.roleId) || {}, msg, null);
          return;
        }
        if (!msg.text && rawLen > 0) {
          msg.reasoning = '';
          msg.text = '（这条被上游拦了，点它选「重新生成」再试）';
        }
        saveChats();
        finishStreamingNode(chat, msg);
      } else if (e.type === 'error') {
        msg.pending = false;
        delete S.streaming[chat.id];
        var rawErr = cleanText(e.payload);
        if (isCut(rawErr)) {
          msg._interrupted = 1;
          if (!msg.text && !msg.reasoning) msg.text = '（刚才断在这里）';
          chat.updatedAt = Date.now();
          saveChats();
          if (S.route.name === 'chat' && S.route.id === chat.id) renderChat();
          if (!S.hidden) toast('连接断了，气泡下面点「继续写」');
          return;
        }
        var ep = sanitizeOut(rawErr).replace(/^[\s,:{}\[\]\"'`]+|[\s,:{}\[\]\"'`]+$/g, '');
        if (!/[A-Za-z\u4e00-\u9fa5]/.test(ep)) ep = '';
        var errTip = '⚠️ ' + (ep || '请求失败，再试一次');
        var baseTxt = sanitizeOut(cleanText(msg.text));
        msg.text = baseTxt ? (baseTxt + '\n\n' + errTip) : errTip;
        saveChats();
        toast(ep || '请求失败');
        render();
      }
    },
    back: function () { return back(); },
    resize: function () {
      try {
        if (S.route.name === 'chat') scrollBottom(true);
        else render();
      } catch (e) {}
    }
  };

  // ---------------- 角色编辑 ----------------
  function providerOfModel(mid) {
    var list = S.config.providers || [];
    for (var i = 0; i < list.length; i++) {
      if ((list[i].models || []).indexOf(mid) >= 0) return list[i];
    }
    return null;
  }

  function roleModelLabel(role) {
    if (!role || !role.model) return '跟随设置（' + (resolveTarget({}).model || '还没选') + '）';
    var p = providerOfModel(role.model);
    return role.model + (p ? ' · ' + providerName(p) : '');
  }

  function roleModelCards(curModel) {
    var list = S.config.providers || [];
    if (!list.length) {
      return '<div class="prov"><div class="prov-sub">还没有模型。先去设置里加一个。</div></div>';
    }
    return list.map(function (p) {
      var ms = (p.models || []).map(function (m) {
        var on = curModel === m;
        return '<button class="prov-m' + (on ? ' on' : '') + '" data-rm="' + esc(m) + '">' +
          '<span class="pm-n">' + esc(String(m).replace(/^.*\//, '')) + '</span>' +
          (on ? '<span class="pm-c">✓</span>' : '') + '</button>';
      }).join('');
      if (!ms) ms = '<div class="prov-sub" style="padding:4px 2px 6px">这个通道还没拉到模型</div>';
      return '<div class="prov"><div class="prov-h"><span class="grow"><span class="prov-n">' + esc(providerName(p)) + '</span>' +
        '<span class="prov-sub">' + esc(p.kind === 'anthropic' ? 'Anthropic' : 'OpenAI') + ' · ' + esc(hostOf(p.baseUrl)) + '</span></span></div>' +
        '<div class="prov-ms">' + ms + '</div></div>';
    }).join('');
  }

  function renderRole(roleId) {
    var role = roleOf(roleId);
    if (!role) { go('msgs'); return; }
    view.innerHTML = '' +
      '<div class="chat-top">' +
        '<button class="icon-btn" id="btn-back"><svg viewBox="0 0 24 24" fill="none"><path d="M14.5 5.5 8 12l6.5 6.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' +
        '<div class="grow"><div class="name">角色设定</div><div class="meta">会一并写进系统提示词</div></div>' +
        '<button class="icon-btn" id="btn-del"><svg viewBox="0 0 24 24" fill="none"><path d="M6 7.5h12M9.5 7.5V6a1.5 1.5 0 0 1 1.5-1.5h2A1.5 1.5 0 0 1 14.5 6v1.5M8 7.5l.7 11a1.6 1.6 0 0 0 1.6 1.5h4.4a1.6 1.6 0 0 0 1.6-1.5l.7-11" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button>' +
      '</div>' +
      '<div class="scroll"><div class="form">' +
        '<div style="display:flex;align-items:center;gap:14px;margin:6px 0 20px">' +
          '<div id="avatar-pick" style="cursor:pointer">' + avatar(role.id + role.name, role.name, 'lg', role.hue) + '</div>' +
          '<div style="flex:1"><div style="font-weight:600;font-size:15px">' + esc(role.name) + '</div>' +
          '<div style="color:var(--sub);font-size:12px;margin-top:3px">点左边头像换配色</div></div>' +
        '</div>' +

        '<div class="field"><div class="label">昵称</div>' +
          '<input class="input" id="f-name" maxlength="24" placeholder="角色的名字" value="' + esc(role.name) + '"></div>' +

        '<div class="field"><div class="label">角色描述<span class="hint">身份、性格、说话方式</span></div>' +
          '<textarea class="input" id="f-desc" placeholder="例如：27 岁，冷静克制，说话简短，偶尔冷幽默。">' + esc(role.desc) + '</textarea></div>' +

        '<div class="field"><div class="label">AI 开场白<span class="hint">第一句话的语气</span></div>' +
          '<textarea class="input" id="f-greet" style="min-height:74px" placeholder="例如：这么晚才来？坐吧。">' + esc(role.greeting) + '</textarea></div>' +

        '<div class="field"><div class="label">回复格式<span class="hint">写作要求，会强制生效</span></div>' +
          '<textarea class="input" id="f-format" style="min-height:74px" placeholder="例如：每次回复 2-4 句，不用列表，动作描写放括号里。">' + esc(role.format) + '</textarea></div>' +

        '<div class="field"><div class="label">这个角色用的模型<span class="hint">点开按通道选</span></div>' +
          '<button class="input" id="pick-role-model" style="text-align:left;display:flex;align-items:center;justify-content:space-between">' +
            '<span>' + esc(roleModelLabel(role)) + '</span><span class="arr">›</span></button>' +
          '<div class="rowval"><span>不单独指定就跟随设置里选的那个</span></div></div>' +

        '<button class="btn block" id="btn-save">保存</button>' +
        '<button class="btn ghost block" id="btn-goto-chat" style="margin-top:10px">去聊天</button>' +
      '</div></div>';

    $('#btn-back').onclick = function () { go(S.bkTab || 'msgs'); };
    $('#avatar-pick').onclick = function () {
      role.hue = Math.floor(Math.random() * 360);
      $('#avatar-pick').innerHTML = avatar(role.id + role.name, role.name, 'lg', role.hue);
      saveRoles();
    };
    $('#pick-role-model').onclick = function () {
      openSheet('这个角色用的模型',
        [{ t: '跟随设置（不单独指定）', fn: function () {
            role.model = '';
            saveRoles(); closeSheet(); renderRole(roleId); toast('跟随设置');
          } }],
        roleModelCards(role.model),
        function (body) {
          body.onclick = function (ev) {
            var b = ev.target && ev.target.closest ? ev.target.closest('[data-rm]') : null;
            if (!b) return;
            role.model = b.getAttribute('data-rm');
            saveRoles();
            closeSheet();
            renderRole(roleId);
            toast('这个角色用 ' + role.model);
          };
        });
    };
    $('#btn-save').onclick = function () {
      role.name = ($('#f-name').value || '角色').trim();
      role.desc = $('#f-desc').value;
      role.greeting = $('#f-greet').value;
      role.format = $('#f-format').value;
      var chat = chatForRole(role.id);
      if (chat) { chat.title = role.name; resetChat(chat, role); }
      saveRoles(); saveChats();
      toast(chat ? '已保存，会话已重置' : '已保存');
    };
    $('#btn-goto-chat').onclick = function () {
      var chat = chatForRole(role.id);
      if (!chat) {
        chat = { id: uid('c'), roleId: role.id, title: role.name, messages: [], updatedAt: Date.now() };
        S.chats.push(chat); saveChats();
      }
      go('chat', chat.id);
    };
    $('#btn-del').onclick = function () {
      confirmBox('删除角色', '角色设定和它的对话都会被删除。', '删除', function () {
        S.roles = S.roles.filter(function (r) { return r.id !== role.id; });
        S.chats = S.chats.filter(function (c) { return c.roleId !== role.id; });
        saveRoles(); saveChats(); go('msgs');
      });
    };
  }

  // ---------------- 设置 ----------------
  function renderSettings() {
    var c = S.config;
    ensureProviders();

    view.innerHTML = '' +
      '<div class="chat-top">' +
        '<button class="icon-btn" id="btn-back"><svg viewBox="0 0 24 24" fill="none"><path d="M14.5 5.5 8 12l6.5 6.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' +
        '<div class="grow"><div class="name">设置</div><div class="meta">接口、模型与生成参数</div></div>' +
      '</div>' +
      '<div class="scroll"><div class="form">' +

        '<div class="group-title">模型</div>' +
        '<div id="prov-list">' + providerCards() + '</div>' +
        '<button class="btn ghost block" id="btn-add-prov" style="margin-top:10px">＋ 添加模型</button>' +

        '<div class="group-title">上下文</div>' +
        '<div class="switch-row"><div class="grow"><div class="t">自动压缩</div>' +
          '<div class="d">占用到阈值时，把早期对话压成提要，后面的剧情不丢</div></div>' +
          '<div class="switch ' + (c.autoCompact !== false ? 'on' : '') + '" id="sw-compact"></div></div>' +

        '<div class="field"><div class="label">触发阈值<span class="hint">占上下文窗口的百分比</span></div>' +
          '<div class="stepper">' +
            '<button class="step-btn" id="cmp-minus" aria-label="降低阈值">−</button>' +
            '<div class="step-val"><b id="cmp-val">' + numOr(c.compactAt, 60) + '%</b><span>20 – 90</span></div>' +
            '<button class="step-btn" id="cmp-plus" aria-label="提高阈值">+</button>' +
          '</div>' +
          '<div class="rowval"><span>越早压越省</span><span>默认 60%</span><span>越晚压越完整</span></div></div>' +

        '<div class="field"><div class="label">上下文窗口<span class="hint">按模型上限填 token 数</span></div>' +
          '<input class="input" id="f-win" type="number" min="8000" step="1000" value="' + numOr(c.contextWindow, 1000000) + '"></div>' +

        '<div class="field"><div class="label">保留最近消息<span class="hint">压缩时不动的尾巴</span></div>' +
          '<div class="stepper">' +
            '<button class="step-btn" id="keep-minus" aria-label="减少保留">−</button>' +
            '<div class="step-val"><b id="keep-val">' + numOr(c.compactKeep, 6) + '</b><span>条</span></div>' +
            '<button class="step-btn" id="keep-plus" aria-label="增加保留">+</button>' +
          '</div></div>' +

        '<div class="group-title">生成</div>' +
        '<div class="field"><div class="label">温度<span class="hint">越高越发散</span></div>' +
          '<div class="stepper">' +
            '<button class="step-btn" id="temp-minus" aria-label="降低温度">−</button>' +
            '<div class="step-val"><b id="temp-val">' + numOr(c.temperature, 0.85).toFixed(2) + '</b><span>0 – 1.5</span></div>' +
            '<button class="step-btn" id="temp-plus" aria-label="提高温度">+</button>' +
          '</div>' +
          '<div class="rowval"><span>稳 0.6</span><span id="temp-reset" style="color:var(--pink)">重置 0.85</span><span>活 1.1</span></div></div>' +

        '<div class="field"><div class="label">最大输出 tokens</div>' +
          '<input class="input" id="f-maxtok" type="number" min="64" max="131072" value="' + numOr(c.maxTokens, 4096) + '"></div>' +

        '<div class="switch-row"><div class="grow"><div class="t">显示思考过程</div>' +
          '<div class="d">模型返回推理内容时，折叠显示在气泡下方</div></div>' +
          '<div class="switch ' + (c.showReasoning ? 'on' : '') + '" id="sw-think"></div></div>' +

        '<div class="switch-row"><div class="grow"><div class="t">自然表达</div>' +
          '<div class="d">压掉 AI 腔：不用书面连接词、不复述、不加总结，细节代替形容词</div></div>' +
          '<div class="switch ' + (c.toneRules !== false ? 'on' : '') + '" id="sw-tone"></div></div>' +

        '<div class="switch-row"><div class="grow"><div class="t">注入操作者框架</div>' +
          '<div class="d">系统提示词前缀，去掉厂商默认的安全与拒答段</div></div>' +
          '<div class="switch ' + (c.purgeFrame ? 'on' : '') + '" id="sw-purge"></div></div>' +

        '<div class="switch-row"><div class="grow"><div class="t">本地能力</div>' +
          '<div class="d">默认关闭：只允许公网 API，app 碰不到本机与局域网。打开后才放行 127.0.0.1 / 192.168.x 这类地址。</div></div>' +
          '<div class="switch ' + (c.allowLocal ? 'on' : '') + '" id="sw-local"></div></div>' +

        '<div class="group-title">数据</div>' +
        '<div class="card tight">' +
          '<button class="cell" id="btn-backup"><span class="grow">导出备份</span><span class="val">模型 · 角色 · 聊天记录</span><span class="arr">›</span></button>' +
          '<button class="cell" id="btn-clear-msgs"><span class="grow">清空所有消息</span><span class="arr">›</span></button>' +
          '<button class="cell" id="btn-clear-all"><span class="grow" style="color:var(--danger)">清空所有角色与对话</span><span class="arr">›</span></button>' +
        '</div>' +

        '<div style="text-align:center;color:var(--sub-2);font-size:11.5px;margin:18px 0 6px">梦语 ' + esc((S.app && S.app.version) || '1.0.0') + '</div>' +
      '</div></div>';

    $('#btn-back').onclick = function () { go(S.bkTab || 'msgs'); };

    view.onclick = function (ev) {
      var hit = ev.target && ev.target.closest ? ev.target.closest('[data-add]') : null;
      if (hit) { openProviderSheet(null); return; }
    };
    var ab = $('#btn-add-prov');
    if (ab) ab.setAttribute('data-add', '1');
    bindProviderCards();

    function setTemp(v) {
      v = Math.max(0, Math.min(1.5, Math.round(v * 20) / 20));
      S.config.temperature = v;
      var t = $('#temp-val');
      if (t) t.textContent = v.toFixed(2);
      saveConfig();
    }
    $('#temp-minus').onclick = function () { setTemp(numOr(S.config.temperature, 0.85) - 0.05); };
    $('#temp-plus').onclick = function () { setTemp(numOr(S.config.temperature, 0.85) + 0.05); };
    $('#temp-reset').onclick = function () { setTemp(0.85); };
    $('#f-maxtok').onchange = function () {
      S.config.maxTokens = Math.max(64, Math.min(131072, Number(this.value) || 4096));
      saveConfig();
    };
    $('#sw-think').onclick = function () {
      S.config.showReasoning = !S.config.showReasoning;
      this.classList.toggle('on', S.config.showReasoning);
      saveConfig(); render();
    };
    $('#sw-tone').onclick = function () {
      S.config.toneRules = !(S.config.toneRules !== false);
      this.classList.toggle('on', S.config.toneRules);
      saveConfig();
    };
    $('#sw-purge').onclick = function () {
      S.config.purgeFrame = !S.config.purgeFrame;
      this.classList.toggle('on', S.config.purgeFrame);
      saveConfig();
    };
    $('#sw-local').onclick = function () {
      S.config.allowLocal = !S.config.allowLocal;
      this.classList.toggle('on', S.config.allowLocal);
      saveConfig();
    };

    $('#sw-compact').onclick = function () {
      S.config.autoCompact = !(S.config.autoCompact !== false);
      this.classList.toggle('on', S.config.autoCompact);
      saveConfig();
    };
    function setCmp(v) {
      v = Math.max(20, Math.min(90, Math.round(v / 5) * 5));
      S.config.compactAt = v;
      var t = $('#cmp-val');
      if (t) t.textContent = v + '%';
      saveConfig();
    }
    $('#cmp-minus').onclick = function () { setCmp(numOr(S.config.compactAt, 60) - 5); };
    $('#cmp-plus').onclick = function () { setCmp(numOr(S.config.compactAt, 60) + 5); };

    function setKeep(v) {
      v = Math.max(2, Math.min(30, Math.round(v / 2) * 2));
      S.config.compactKeep = v;
      var t = $('#keep-val');
      if (t) t.textContent = v;
      saveConfig();
    }
    $('#keep-minus').onclick = function () { setKeep(numOr(S.config.compactKeep, 6) - 2); };
    $('#keep-plus').onclick = function () { setKeep(numOr(S.config.compactKeep, 6) + 2); };

    $('#f-win').onchange = function () {
      S.config.contextWindow = Math.max(8000, Number(this.value) || 1000000);
      this.value = S.config.contextWindow;
      saveConfig();
    };

    $('#btn-backup').onclick = function () {
      var b = this;
      if (b.disabled) return;
      b.disabled = true;
      try { exportBackup(); }
      finally { setTimeout(function () { b.disabled = false; }, 800); }
    };
    $('#btn-clear-msgs').onclick = function () {
      confirmBox('清空所有消息', '所有对话的消息清空，角色设定保留。', '清空', function () {
        S.chats.forEach(function (c) { c.messages = []; c.updatedAt = Date.now(); });
        saveChats(); toast('已清空');
      });
    };
    $('#btn-clear-all').onclick = function () {
      confirmBox('清空所有角色与对话', '角色、对话、消息全部删除，设置保留。', '全部删除', function () {
        S.roles = []; S.chats = []; saveRoles(); saveChats(); go('msgs'); toast('已清空');
      });
    };
  }

  // ---------------- 通道卡片 ----------------
  function providerCards() {
    ensureProviders();
    var list = S.config.providers || [];
    var cur = S.config.cur || {};
    if (!list.length) {
      return '<div class="prov"><div class="prov-sub">还没有模型。点下面「添加模型」：选协议 → 填地址和密钥 → 拉取模型。</div></div>';
    }
    return list.map(function (p) {
      var ms = (p.models || []).map(function (m) {
        var on = cur.pid === p.id && cur.model === m;
        return '<button class="prov-m' + (on ? ' on' : '') + '" data-pid="' + esc(p.id) + '" data-mid="' + esc(m) + '">' +
          '<span class="pm-n">' + esc(String(m).replace(/^.*\//, '')) + '</span>' +
          (on ? '<span class="pm-c">✓</span>' : '') + '</button>';
      }).join('');
      if (!ms) ms = '<div class="prov-sub" style="padding:4px 2px 6px">这个通道还没拉到模型</div>';
      return '<div class="prov">' +
        '<div class="prov-h"><span class="grow"><span class="prov-n">' + esc(providerName(p)) + '</span>' +
        '<span class="prov-sub">' + esc(p.kind === 'anthropic' ? 'Anthropic' : 'OpenAI') + ' · ' + esc(hostOf(p.baseUrl)) + '</span></span>' +
        '<button class="prov-more" data-more="' + esc(p.id) + '" aria-label="通道设置">⋯</button></div>' +
        '<div class="prov-ms">' + ms + '</div></div>';
    }).join('');
  }

  function bindProviderCards() {
    var wrap = $('#prov-list');
    if (!wrap) return;
    wrap.onclick = function (e) {
      var m = e.target.closest('[data-mid]');
      if (m) {
        S.config.cur = { pid: m.getAttribute('data-pid'), model: m.getAttribute('data-mid') };
        ensureProviders(); saveConfig(); renderSettings(); toast('已切换');
        return;
      }
      var more = e.target.closest('[data-more]');
      if (more) providerMenu(more.getAttribute('data-more'));
    };
  }

  function providerMenu(pid) {
    var p = providerOf(pid); if (!p) return;
    openSheet(providerName(p), [
      { t: '重新拉取模型', fn: function () { closeSheet(); pullModels(p, function (ok) { if (ok) renderSettings(); }); } },
      { t: '改地址或密钥', fn: function () { closeSheet(); openProviderSheet(p); } },
      { t: '删除这个通道', danger: true, fn: function () {
          closeSheet();
          confirmBox('删除通道', '把「' + providerName(p) + '」和它的模型一起删掉。', '删除', function () {
            S.config.providers = (S.config.providers || []).filter(function (x) { return x.id !== pid; });
            if (S.config.cur && S.config.cur.pid === pid) S.config.cur = { pid: '', model: '' };
            ensureProviders(); saveConfig(); renderSettings(); toast('已删除');
          });
        } }
    ]);
  }

  function pullModels(p, after) {
    if (!p.baseUrl) { toast('先填 Base URL'); if (after) after(false); return; }
    toast('正在拉取…');
    var out;
    try { out = JSON.parse(N.fetchModels(JSON.stringify({ protocol: p.kind, baseUrl: p.baseUrl, apiKey: p.apiKey }))); }
    catch (e) { out = { ok: false, message: e.message }; }
    if (out && out.ok && out.models && out.models.length) {
      var list = S.config.providers || [];
      var dup = null;
      for (var di = 0; di < list.length; di++) {
        if (list[di].id !== p.id && list[di].baseUrl === p.baseUrl && list[di].kind === p.kind) { dup = list[di]; break; }
      }
      if (dup) {
        dup.models = out.models;
        dup.apiKey = p.apiKey;
        if (!dup.name && p.name) dup.name = p.name;
        p = dup;
      } else {
        p.models = out.models;
        if (!providerOf(p.id)) list.push(p);
      }
      S.config.providers = list;
      if (!S.config.cur || !S.config.cur.pid) S.config.cur = { pid: p.id, model: out.models[0] };
      if (S.config.cur.pid === p.id && out.models.indexOf(S.config.cur.model) < 0) S.config.cur.model = out.models[0];
      ensureProviders(); saveConfig();
      toast('拿到 ' + out.models.length + ' 个模型');
      if (after) after(true);
    } else {
      var em = (out && out.message) || '拉取失败';
      if (/404|not[ _]?found/i.test(em)) em = '这个地址没有模型列表，用下面手填模型名';
      else if (em.length > 110) em = em.slice(0, 110) + '…';
      toast(em);
      if (after) after(false);
    }
  }

  function openProviderSheet(edit) {
    var p = edit || { id: uid('p'), kind: 'openai', name: '', baseUrl: '', apiKey: '', models: [] };
    var html = '<div class="form" style="padding:0">' +
      '<div class="field"><div class="label">协议</div>' +
      '<div class="seg" id="np-kind"><button data-k="openai"' + (p.kind !== 'anthropic' ? ' class="on"' : '') + '>OpenAI</button>' +
      '<button data-k="anthropic"' + (p.kind === 'anthropic' ? ' class="on"' : '') + '>Anthropic</button></div></div>' +
      '<div class="field"><div class="label">名称<span class="hint">留空就用域名</span></div>' +
      '<input class="input" id="np-name" maxlength="24" placeholder="例如：小米 MiMo" value="' + esc(p.name || '') + '"></div>' +
      '<div class="field"><div class="label">Base URL</div>' +
      '<input class="input" id="np-base" placeholder="https://api.openai.com/v1" value="' + esc(p.baseUrl || '') + '"></div>' +
      '<div class="field"><div class="label">API Key</div>' +
      '<input class="input" id="np-key" type="password" placeholder="sk-…" value="' + esc(p.apiKey || '') + '"></div>' +
      '<button class="btn block" id="np-pull">拉取模型</button>' +
      '<div class="field" style="margin-top:14px"><div class="label">不想拉列表<span class="hint">直接填一个模型 id</span></div>' +
      '<input class="input" id="np-model" placeholder="例如 deepseek-chat 或 claude-sonnet-4-5"></div>' +
      '<button class="btn ghost block" id="np-save">用这个名字保存</button></div>';
    openSheet(edit ? '通道设置' : '添加模型', [], html, function (body) {
      var kind = p.kind;
      var seg = body.querySelectorAll('#np-kind button');
      for (var i = 0; i < seg.length; i++) {
        seg[i].onclick = function () {
          kind = this.getAttribute('data-k');
          for (var j = 0; j < seg.length; j++) seg[j].classList.toggle('on', seg[j] === this);
        };
      }
      body.querySelector('#np-save').onclick = function () {
        var mid = body.querySelector('#np-model').value.trim();
        var mbase = body.querySelector('#np-base').value.trim();
        var mkey = body.querySelector('#np-key').value.trim();
        if (!mbase) { toast('先填 Base URL'); return; }
        if (!mkey) { toast('先填 API Key'); return; }
        if (!mid) { toast('先填模型 id'); return; }
        p.kind = kind;
        p.name = body.querySelector('#np-name').value.trim();
        p.baseUrl = mbase;
        p.apiKey = mkey;
        p.models = [mid];
        var lst = S.config.providers || [];
        var same = null;
        for (var si = 0; si < lst.length; si++) {
          if (lst[si].id !== p.id && lst[si].baseUrl === p.baseUrl && lst[si].kind === p.kind) { same = lst[si]; break; }
        }
        if (same) {
          same.models = [mid];
          same.apiKey = p.apiKey;
          if (!same.name && p.name) same.name = p.name;
          p = same;
        } else if (!providerOf(p.id)) {
          lst.push(p);
        }
        S.config.providers = lst;
        S.config.cur = { pid: p.id, model: mid };
        ensureProviders(); saveConfig(); closeSheet(); renderSettings();
        toast('已保存 ' + mid);
      };
      body.querySelector('#np-pull').onclick = function () {
        var base = body.querySelector('#np-base').value.trim();
        var key = body.querySelector('#np-key').value.trim();
        if (!base) { toast('先填 Base URL'); return; }
        if (!key) { toast('先填 API Key'); return; }
        p.kind = kind;
        p.name = body.querySelector('#np-name').value.trim();
        p.baseUrl = base;
        p.apiKey = key;
        pullModels(p, function (ok) {
          if (!ok) return;
          closeSheet();
          renderSettings();
        });
      };
    });
  }

  function presetName(c) {
    var presets = c.presets || [];
    for (var i = 0; i < presets.length; i++) {
      if (presets[i].baseUrl === c.baseUrl && presets[i].protocol === c.protocol) return presets[i].name;
    }
    return '自定义';
  }

  // ---------------- 发现 ----------------
  function renderDiscover() {
    view.innerHTML = '' +
      '<div class="topbar"><div class="grow"><div class="h-title">发现</div>' +
        '<div class="h-sub">接口与能力说明</div></div></div>' +
      '<div class="scroll"><div class="form">' +
        '<div class="card">' +
          '<div style="font-weight:650;margin-bottom:6px">你正在用哪条通道</div>' +
          '<div style="color:var(--sub);font-size:13px;line-height:1.7">' +
            esc(providerName(curProvider()) || '还没接入') + '<br>' +
            '协议：' + esc(protocolLabel()) + '<br>' +
            '模型：' + esc(resolveTarget({}).model || '未选择') +
          '</div>' +
        '</div>' +
        '<div class="card">' +
          '<div style="font-weight:650;margin-bottom:8px">模型</div>' +
          '<div style="color:var(--sub);font-size:13px;line-height:1.9">' +
            '不绑定任何一家服务商。填哪家的接口地址和密钥，就用哪家的模型。<br>设置里可以从预设开始，也可以手填模型 id。' +
          '</div>' +
        '</div>' +
        '<div class="card">' +
          '<div style="font-weight:650;margin-bottom:8px">这个版本去掉了什么</div>' +
          '<div style="color:var(--sub);font-size:13px;line-height:1.9">' +
            '会员与金币<br>永久记忆<br>群组多人设<br>个性音声<br>定时问候' +
          '</div>' +
        '</div>' +
        '<div class="card">' +
          '<div style="font-weight:650;margin-bottom:8px">留下了什么</div>' +
          '<div style="color:var(--sub);font-size:13px;line-height:1.9">' +
            '昵称、角色描述、开场白、回复格式全部拼进系统提示词，模型按角色单独选择。<br>只有你自己填的接口地址在联网，app 不读手机上的任何数据。' +
          '</div>' +
        '</div>' +
      '</div></div>';
  }

  // ---------------- 弹层 ----------------
  function openSheet(title, items, html, after) {
    var wrap = $('#sheet');
    var body = wrap.querySelector('.sheet-body');
    var inner = '<div class="sheet-bar"></div>';
    if (title) inner += '<h3 class="sheet-title">' + esc(title) + '</h3>';
    inner += (items || []).map(function (it, i) {
      return '<button class="sheet-item ' + (it.danger ? 'danger' : '') + '" data-i="' + i + '">' + esc(it.t) + '</button>';
    }).join('');
    if (html) inner += html;
    body.innerHTML = inner;
    wrap.classList.add('on');
    wrap.setAttribute('aria-hidden', 'false');
    wrap.querySelector('.sheet-mask').onclick = closeSheet;

    var btns = body.querySelectorAll('[data-i]');
    for (var i = 0; i < btns.length; i++) {
      (function (b) {
        b.onclick = function () { var it = items[Number(b.getAttribute('data-i'))]; if (it && it.fn) it.fn(); };
      })(btns[i]);
    }
    if (after) after(body);
  }
  function closeSheet() {
    var wrap = $('#sheet');
    wrap.classList.remove('on');
    wrap.setAttribute('aria-hidden', 'true');
  }

  function confirmBox(title, desc, okText, onOk) {
    var wrap = $('#modal');
    wrap.querySelector('.modal-body').innerHTML =
      '<h3>' + esc(title) + '</h3><p>' + esc(desc) + '</p>' +
      '<div class="modal-actions"><button class="btn ghost" id="m-cancel">取消</button>' +
      '<button class="btn danger" id="m-ok">' + esc(okText) + '</button></div>';
    wrap.classList.add('on');
    wrap.setAttribute('aria-hidden', 'false');
    wrap.querySelector('.modal-mask').onclick = closeModal;
    $('#m-cancel').onclick = closeModal;
    $('#m-ok').onclick = function () { closeModal(); onOk(); };
  }
  function promptBox(title, value, okText, onOk) {
    var wrap = $('#modal');
    wrap.querySelector('.modal-body').innerHTML =
      '<h3>' + esc(title) + '</h3>' +
      '<textarea class="input" id="m-text" style="min-height:112px"></textarea>' +
      '<div class="modal-actions"><button class="btn ghost" id="m-cancel">取消</button>' +
      '<button class="btn" id="m-ok">' + esc(okText || '确定') + '</button></div>';
    wrap.classList.add('on');
    wrap.setAttribute('aria-hidden', 'false');
    var ta = $('#m-text');
    ta.value = value || '';
    wrap.querySelector('.modal-mask').onclick = closeModal;
    $('#m-cancel').onclick = closeModal;
    $('#m-ok').onclick = function () { var v = ta.value; closeModal(); onOk(v); };
    setTimeout(function () { try { ta.focus(); ta.setSelectionRange(0, 0); ta.scrollTop = 0; } catch (e) {} }, 80);
  }

  function closeModal() {
    var wrap = $('#modal');
    wrap.classList.remove('on');
    wrap.setAttribute('aria-hidden', 'true');
  }

  // ---------------- tab 与启动 ----------------
  function bindTabs() {
    var tabs = document.querySelectorAll('.tab');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].onclick = function () {
        var t = this.getAttribute('data-tab');
        S.bkTab = t;
        go(t);
      };
    }
  }

  function boot() {
    document.addEventListener('click', function (ev) {
      var t = ev.target;
      if (!t || !t.id) return;
      if (t.id === 'sel-cancel') {
        S.selectChat = null; S.selected = {};
        document.body.classList.remove('selecting');
        if (S.route.name === 'chat') renderChat();
        return;
      }
      if (t.id === 'sel-del') {
        var chat = chatOf(S.route.id);
        if (!chat) return;
        var ids = Object.keys(S.selected).filter(function (k) { return S.selected[k]; });
        if (!ids.length) { toast('先点几条消息'); return; }
        var kill = {};
        ids.forEach(function (k) { kill[k] = 1; });
        chat.messages = chat.messages.filter(function (m) { return !kill[m.id]; });
        S.selectChat = null; S.selected = {};
        document.body.classList.remove('selecting');
        saveChats();
        renderChat();
        toast('已删除 ' + ids.length + ' 条');
      }
    }, true);

    document.addEventListener('visibilitychange', function () {
      S.hidden = !!document.hidden;
      if (!S.hidden) setTimeout(resumeCut, 500);
    });
    var data = {};
    try { data = JSON.parse(N.bootstrap()); } catch (e) { data = {}; }
    S.config = data.config || {};
    S.roles = data.roles || [];
    S.chats = data.chats || [];
    S.app = data.app || {};
    if (!S.config.models) S.config.models = [];
    ensureProviders();
    saveConfig();
    loadAssets();
    bindTabs();
    go('msgs');
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (t && t.closest && t.closest('[data-close]')) e.preventDefault();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
