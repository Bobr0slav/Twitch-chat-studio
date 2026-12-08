const { app, BrowserWindow, ipcMain, shell, safeStorage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const crypto = require('node:crypto');
const WebSocket = require('ws');

const REDIRECT_URI = 'http://localhost:17563/auth/callback';
const SCOPES = [
  'user:read:chat',
  'user:write:chat',
  'user:read:emotes',
  'moderator:manage:chat_messages',
  'moderator:manage:banned_users',
  'moderator:manage:chat_settings',
  'moderator:manage:warnings',
  'moderator:manage:unban_requests',
  'moderator:manage:shield_mode'
];

let mainWindow;
let overlayWindow;
let overlayServer;
let overlayWss;
let overlayStyle = {};
const overlayMessages = [];
let overlayClickThrough = true;
let authServer;
let authState = null;
let chatSocket = null;
let activeChannel = null;
let activeChannels = [];
let eventSessionId = null;
let subscribedChannels = new Set();
let reconnectUrl = null;
let chatConnected = false;
let tokenData = null;
let userData = null;
let clientId = '';
let keepAliveTimer = null;
let reconnectAttempts = 0;

const configPath = () => path.join(app.getPath('userData'), 'config.json');
const tokenPath = () => path.join(app.getPath('userData'), 'token.bin');

function readConfig() {
  try { return JSON.parse(fs.readFileSync(configPath(), 'utf8')); } catch { return {}; }
}
function writeConfig(data) {
  const current = readConfig();
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify({ ...current, ...data }, null, 2));
}
function saveToken(data) {
  tokenData = data;
  if (safeStorage.isEncryptionAvailable()) {
    fs.writeFileSync(tokenPath(), safeStorage.encryptString(JSON.stringify(data)));
  } else {
    // On systems without OS-backed encryption, don't persist credentials.
    try { fs.rmSync(tokenPath()); } catch {}
  }
}
function loadToken() {
  try {
    if (!safeStorage.isEncryptionAvailable()) return null;
    return JSON.parse(safeStorage.decryptString(fs.readFileSync(tokenPath())));
  } catch { return null; }
}
function clearToken() {
  tokenData = null;
  userData = null;
  try { fs.rmSync(tokenPath()); } catch {}
}
function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
  if (channel === 'twitch:chat-message') {
    overlayMessages.push(payload); if (overlayMessages.length > 50) overlayMessages.shift();
    broadcastOverlay({ type: 'message', message: payload });
  }
}
function broadcastOverlay(payload) {
  if (!overlayWss) return;
  const data = JSON.stringify(payload);
  for (const socket of overlayWss.clients) if (socket.readyState === WebSocket.OPEN) socket.send(data);
}
function randomVerifier() { return crypto.randomBytes(48).toString('base64url'); }
function getChallenge(verifier) { return crypto.createHash('sha256').update(verifier).digest('base64url'); }

async function refreshAccessToken() {
  if (!tokenData?.refresh_token || !clientId) throw new Error('Сессия Twitch истекла. Подключите аккаунт заново.');
  const response = await fetch('https://id.twitch.tv/oauth2/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, grant_type: 'refresh_token', refresh_token: tokenData.refresh_token })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    clearToken();
    throw new Error(data.message || data.error || 'Не удалось обновить Twitch-токен. Подключите аккаунт заново.');
  }
  saveToken({ ...tokenData, ...data });
}

async function twitchFetch(endpoint, options = {}) {
  if (!tokenData?.access_token) throw new Error('Сначала подключите Twitch-аккаунт.');
  const send = () => fetch(`https://api.twitch.tv/helix${endpoint}`, {
    ...options,
    headers: {
      'Client-Id': clientId,
      'Authorization': `Bearer ${tokenData.access_token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });
  let response = await send();
  if (response.status === 401 && tokenData?.refresh_token) {
    await refreshAccessToken();
    response = await send();
  }
  const bodyText = await response.text();
  let body = {};
  try { body = bodyText ? JSON.parse(bodyText) : {}; } catch { body = { message: bodyText }; }
  if (!response.ok) {
    const message = body.message || body.error || `Twitch API вернул HTTP ${response.status}`;
    throw new Error(`${message} (${response.status})`);
  }
  return body;
}

async function importAccessToken(rawToken) {
  const accessToken = String(rawToken || '').trim().replace(/^(?:oauth:|Bearer\s+|OAuth\s+)/i, '');
  if (!accessToken) throw new Error('Вставьте Twitch OAuth Access Token.');
  if (!clientId) throw new Error('Сначала укажите Twitch Client ID.');
  const response = await fetch('https://id.twitch.tv/oauth2/validate', {
    headers: { Authorization: `OAuth ${accessToken}` }
  });
  const info = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(info.message || 'Twitch отклонил токен. Проверьте его и срок действия.');
  if (info.client_id !== clientId) throw new Error('Этот токен выдан для другого Client ID. Укажите правильный Client ID.');
  // Manual access tokens may not include a refresh token. In that case the user
  // can still use the app until expiry, then import a fresh token or use PKCE.
  saveToken({ access_token: accessToken, refresh_token: null, scope: info.scopes || [], expires_in: info.expires_in, token_type: 'bearer', auth_method: 'manual-token' });
  const userResponse = await fetch('https://api.twitch.tv/helix/users', {
    headers: { 'Client-Id': clientId, Authorization: `Bearer ${accessToken}` }
  });
  const userBody = await userResponse.json().catch(() => ({}));
  if (!userResponse.ok || !userBody.data?.[0]) {
    clearToken();
    throw new Error(userBody.message || 'Токен проверен, но Twitch не вернул профиль пользователя.');
  }
  const user = userBody.data[0];
  userData = { id: user.id, login: user.login, name: user.display_name, profileImageUrl: user.profile_image_url };
  writeConfig({ clientId, userData });
  sendToRenderer('twitch:auth-status', { connected: true, user: userData, authMethod: 'manual-token', scopes: info.scopes || [] });
  return { connected: true, user: userData, scopes: info.scopes || [], refreshAvailable: false };
}

async function validateToken() {
  if (!tokenData?.access_token) return null;
  const response = await fetch('https://id.twitch.tv/oauth2/validate', {
    headers: { Authorization: `OAuth ${tokenData.access_token}` }
  });
  if (response.ok) {
    const info = await response.json();
    if (info.client_id !== clientId) throw new Error('Токен привязан к другому Client ID. Подключите аккаунт заново.');
    return info;
  }
  if (tokenData.refresh_token) {
    const refreshed = await fetch('https://id.twitch.tv/oauth2/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, grant_type: 'refresh_token', refresh_token: tokenData.refresh_token })
    });
    if (refreshed.ok) {
      const refreshedData = await refreshed.json();
      saveToken({ ...tokenData, ...refreshedData });
      return validateToken();
    }
  }
  clearToken();
  return null;
}

async function getStatus() {
  const cfg = readConfig();
  clientId = cfg.clientId || clientId || '';
  tokenData = tokenData || loadToken();
  if (tokenData && clientId) {
    try {
      const valid = await validateToken();
      if (valid) {
        userData = cfg.userData ? { ...cfg.userData, id: valid.user_id, login: valid.login } : { id: valid.user_id, login: valid.login, name: valid.login };
      }
    } catch (error) {
      sendToRenderer('twitch:auth-status', { error: error.message });
    }
  }
  return { connected: !!(tokenData && userData), user: userData, clientId, redirectUri: REDIRECT_URI, scopes: SCOPES };
}

function stopChatSocket() {
  chatConnected = false;
  activeChannel = null;
  activeChannels = [];
  eventSessionId = null;
  subscribedChannels.clear();
  if (keepAliveTimer) clearTimeout(keepAliveTimer);
  keepAliveTimer = null;
  if (chatSocket) {
    try { chatSocket.removeAllListeners(); chatSocket.close(); } catch {}
  }
  chatSocket = null;
  sendToRenderer('twitch:chat-status', { connected: false });
}

async function subscribeToChat(sessionId, channels = activeChannels) {
  const types = ['channel.chat.message', 'channel.chat.notification'];
  for (const channel of channels) {
    if (!channel || subscribedChannels.has(channel.id)) continue;
    for (const type of types) {
      const response = await fetch('https://api.twitch.tv/helix/eventsub/subscriptions', {
        method: 'POST',
        headers: {
          'Client-Id': clientId,
          'Authorization': `Bearer ${tokenData.access_token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          type,
          version: '1',
          condition: { broadcaster_user_id: channel.id, user_id: userData.id },
          transport: { method: 'websocket', session_id: sessionId }
        })
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        if (response.status === 409) continue;
        throw new Error(data.message || `Не удалось подписаться на ${type} (${response.status})`);
      }
    }
    subscribedChannels.add(channel.id);
  }
}

function connectEventSub(url = 'wss://eventsub.wss.twitch.tv/ws') {
  if (chatSocket) { try { chatSocket.close(); } catch {} }
  chatSocket = new WebSocket(url);
  chatSocket.on('open', () => sendToRenderer('twitch:chat-status', { connecting: true, channel: activeChannel?.login }));
  chatSocket.on('message', async (raw) => {
    let payload;
    try { payload = JSON.parse(raw.toString()); } catch { return; }
    const metadata = payload.metadata || {};
    const messageType = metadata.message_type;
    if (messageType === 'session_welcome') {
      const sessionId = payload.payload?.session?.id;
      eventSessionId = sessionId;
      reconnectUrl = null;
      try {
        await subscribeToChat(sessionId, activeChannels);
        chatConnected = true;
        reconnectAttempts = 0;
        sendToRenderer('twitch:chat-status', { connected: true, channel: activeChannel?.login });
      } catch (error) {
        sendToRenderer('twitch:chat-status', { connected: false, error: error.message });
      }
    } else if (messageType === 'session_keepalive') {
      if (keepAliveTimer) clearTimeout(keepAliveTimer);
    } else if (messageType === 'session_reconnect') {
      reconnectUrl = payload.payload?.session?.reconnect_url;
      if (reconnectUrl) connectEventSub(reconnectUrl);
    } else if (messageType === 'notification') {
      const subType = payload.payload?.subscription?.type;
      const event = payload.payload?.event || {};
      if (subType === 'channel.chat.message') {
        sendToRenderer('twitch:chat-message', {
          id: event.message_id,
          userId: event.chatter_user_id,
          username: event.chatter_user_name,
          displayName: event.chatter_user_name,
          color: event.color || '#b58cff',
          text: event.message?.text || '',
          fragments: event.message?.fragments || [],
          badges: event.badges || [],
          isModerator: !!event.mod,
          isBroadcaster: !!event.broadcaster,
          isSubscriber: !!event.subscriber,
          timestamp: metadata.message_timestamp || new Date().toISOString(),
          channel: activeChannels.find(c => c.id === event.broadcaster_user_id)?.login || activeChannel?.login
        });
      } else if (subType === 'channel.chat.notification') {
        sendToRenderer('twitch:chat-message', {
          id: `notice-${Date.now()}`, username: 'Twitch', displayName: 'Twitch',
          color: '#b58cff', text: event.system_message || 'Событие чата',
          isNotice: true, timestamp: metadata.message_timestamp || new Date().toISOString(),
          channel: activeChannels.find(c => c.id === event.broadcaster_user_id)?.login || activeChannel?.login
        });
      }
    } else if (messageType === 'revocation') {
      sendToRenderer('twitch:chat-status', { connected: false, error: 'Подписка EventSub отозвана Twitch. Переподключите канал.' });
      stopChatSocket();
    }
  });
  chatSocket.on('close', () => {
    if (activeChannel && !reconnectUrl) {
      chatConnected = false;
      if (reconnectAttempts < 5) {
        reconnectAttempts++;
        setTimeout(() => { if (activeChannel) connectEventSub(); }, Math.min(15000, reconnectAttempts * 2000));
      } else sendToRenderer('twitch:chat-status', { connected: false, error: 'Соединение с чатом потеряно.' });
    }
  });
  chatSocket.on('error', (error) => sendToRenderer('twitch:chat-status', { connected: false, error: error.message }));
}

async function startAuth(inputClientId) {
  clientId = String(inputClientId || '').trim();
  if (!clientId) throw new Error('Введите Twitch Client ID.');
  writeConfig({ clientId });
  const verifier = randomVerifier();
  const challenge = getChallenge(verifier);
  const state = crypto.randomBytes(24).toString('hex');
  authState = { verifier, state, createdAt: Date.now() };
  if (authServer) { try { authServer.close(); } catch {} }
  authServer = http.createServer(async (req, res) => {
    const url = new URL(req.url, REDIRECT_URI);
    if (url.pathname !== '/auth/callback') { res.writeHead(404); res.end('Not found'); return; }
    const code = url.searchParams.get('code');
    const returnedState = url.searchParams.get('state');
    const error = url.searchParams.get('error_description') || url.searchParams.get('error');
    if (!authState || returnedState !== authState.state || Date.now() - authState.createdAt > 10 * 60 * 1000) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<h2>Ошибка авторизации</h2><p>Проверка state не пройдена. Вернитесь в приложение и попробуйте снова.</p>');
      sendToRenderer('twitch:auth-status', { error: 'OAuth state mismatch.' });
      return;
    }
    if (!code || error) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<h2>Не удалось подключить Twitch</h2><p>${String(error || 'Не получен код авторизации')}</p>`);
      sendToRenderer('twitch:auth-status', { error: String(error || 'Не получен код авторизации') });
      authState = null;
      return;
    }
    try {
      const tokenResponse = await fetch('https://id.twitch.tv/oauth2/token', {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId, code, grant_type: 'authorization_code', redirect_uri: REDIRECT_URI,
          code_verifier: authState.verifier
        })
      });
      const data = await tokenResponse.json();
      if (!tokenResponse.ok) throw new Error(data.message || data.error || 'OAuth token exchange failed');
      saveToken(data);
      const userResponse = await fetch('https://api.twitch.tv/helix/users', {
        headers: { 'Client-Id': clientId, 'Authorization': `Bearer ${data.access_token}` }
      });
      const userBody = await userResponse.json();
      if (!userResponse.ok || !userBody.data?.[0]) throw new Error(userBody.message || 'Не удалось прочитать профиль Twitch');
      const user = userBody.data[0];
      userData = { id: user.id, login: user.login, name: user.display_name, profileImageUrl: user.profile_image_url };
      writeConfig({ clientId, userData });
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><meta charset="utf-8"><title>Twitch подключён</title><style>body{font:16px system-ui;background:#171326;color:#fff;display:grid;place-items:center;height:90vh}main{padding:32px;border:1px solid #7651ff;border-radius:20px;background:#231b3b}b{color:#b69aff}</style><main><h2>✓ Twitch подключён</h2><p>Можно вернуться в <b>Twitch Chat Studio</b>.</p></main>');
      sendToRenderer('twitch:auth-status', { connected: true, user: userData });
    } catch (authError) {
      res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<h2>Ошибка подключения</h2><p>${String(authError.message)}</p>`);
      clearToken();
      sendToRenderer('twitch:auth-status', { error: authError.message });
    } finally {
      authState = null;
      setTimeout(() => { try { authServer?.close(); } catch {} authServer = null; }, 1500);
    }
  });
  await new Promise((resolve, reject) => {
    authServer.once('error', reject);
    authServer.listen(17563, '127.0.0.1', resolve);
  });
  const authUrl = new URL('https://id.twitch.tv/oauth2/authorize');
  authUrl.search = new URLSearchParams({
    client_id: clientId, redirect_uri: REDIRECT_URI, response_type: 'code', scope: SCOPES.join(' '),
    state, code_challenge: challenge, code_challenge_method: 'S256'
  }).toString();
  await shell.openExternal(authUrl.toString());
  return { started: true, redirectUri: REDIRECT_URI, scopes: SCOPES };
}

async function connectChannel(channelLogin, makePrimary = true) {
  if (!tokenData || !userData) throw new Error('Сначала авторизуйтесь в Twitch.');
  const login = String(channelLogin || '').replace(/^#/, '').trim().toLowerCase();
  if (!/^[a-z0-9_]{1,25}$/.test(login)) throw new Error('Введите корректный логин Twitch-канала.');
  const result = await twitchFetch(`/users?login=${encodeURIComponent(login)}`);
  if (!result.data?.[0]) throw new Error(`Канал ${login} не найден.`);
  const channel = { id: result.data[0].id, login: result.data[0].login, name: result.data[0].display_name };
  const existing = activeChannels.find(c => c.id === channel.id);
  if (!existing) activeChannels.push(channel);
  if (makePrimary || !activeChannel) activeChannel = channel;
  reconnectAttempts = 0;
  if (chatSocket && chatConnected && eventSessionId) {
    await subscribeToChat(eventSessionId, [channel]);
  } else if (!chatSocket || chatSocket.readyState === WebSocket.CLOSED) {
    connectEventSub();
  }
  return channel;
}

async function sendChatMessage(channelLogin, message) {
  if (!userData) throw new Error('Сначала подключите Twitch.');
  const targetLogin = String(channelLogin || activeChannel?.login || '').replace(/^#/, '').toLowerCase();
  let channel = activeChannel?.login === targetLogin ? activeChannel : null;
  if (!channel) {
    const lookup = await twitchFetch(`/users?login=${encodeURIComponent(targetLogin)}`);
    if (!lookup.data?.[0]) throw new Error('Канал не найден.');
    channel = { id: lookup.data[0].id, login: lookup.data[0].login };
  }
  return twitchFetch('/chat/messages', {
    method: 'POST', body: JSON.stringify({ broadcaster_id: channel.id, sender_id: userData.id, message: String(message).slice(0, 500) })
  });
}

async function moderate(action, payload = {}) {
  if (!userData) throw new Error('Сначала подключите Twitch.');
  const channelLogin = String(payload.channel || '').replace(/^#/, '').toLowerCase();
  const channel = activeChannels.find(c => c.login === channelLogin) || activeChannel;
  if (!channel) throw new Error('Сначала подключитесь к каналу.');
  const broadcaster = channel.id;
  const moderator = userData.id;
  if (action === 'delete') {
    if (!payload.messageId) throw new Error('У этого демонстрационного сообщения нет Twitch Message ID.');
    return twitchFetch(`/moderation/chat?broadcaster_id=${broadcaster}&moderator_id=${moderator}&message_id=${encodeURIComponent(payload.messageId)}`, { method: 'DELETE' });
  }
  if (action === 'ban' || action === 'timeout') {
    if (!payload.userId) throw new Error('Не удалось определить ID пользователя.');
    const data = { user_id: payload.userId };
    if (payload.reason) data.reason = payload.reason;
    if (action === 'timeout') data.duration = Math.max(1, Math.min(1209600, Number(payload.duration || 600)));
    return twitchFetch(`/moderation/bans?broadcaster_id=${broadcaster}&moderator_id=${moderator}`, { method: 'POST', body: JSON.stringify({ data }) });
  }
  if (action === 'unban') {
    return twitchFetch(`/moderation/bans?broadcaster_id=${broadcaster}&moderator_id=${moderator}&user_id=${payload.userId}`, { method: 'DELETE' });
  }
  if (action === 'warn') {
    if (!payload.userId || !payload.reason) throw new Error('Для предупреждения нужны пользователь и причина.');
    return twitchFetch(`/moderation/warnings?broadcaster_id=${broadcaster}&moderator_id=${moderator}`, { method: 'POST', body: JSON.stringify({ data: { user_id: payload.userId, reason: String(payload.reason).slice(0, 500) } }) });
  }
  if (action === 'chat-settings') {
    const body = {};
    for (const key of ['slow_mode', 'slow_mode_wait_time', 'follower_mode', 'follower_mode_duration', 'subscriber_mode', 'emote_mode', 'unique_chat_mode', 'non_moderator_chat_delay', 'non_moderator_chat_delay_duration']) {
      if (payload[key] !== undefined) body[key] = payload[key];
    }
    return twitchFetch(`/chat/settings?broadcaster_id=${broadcaster}&moderator_id=${moderator}`, { method: 'PATCH', body: JSON.stringify(body) });
  }
  if (action === 'shield') {
    return twitchFetch(`/moderation/shield_mode?broadcaster_id=${broadcaster}&moderator_id=${moderator}`, { method: 'PUT', body: JSON.stringify({ is_active: !!payload.enabled }) });
  }
  if (action === 'clear') {
    return twitchFetch(`/moderation/chat?broadcaster_id=${broadcaster}&moderator_id=${moderator}`, { method: 'DELETE' });
  }
  throw new Error('Неизвестное действие модерации.');
}

async function getBannedUsers() {
  if (!activeChannel) throw new Error('Сначала подключитесь к каналу.');
  // Twitch's Get Banned Users endpoint requires broadcaster_id to match the token's user ID.
  // Moderator actions (ban/unban) still work in channels where the signed-in user is a moderator.
  if (String(activeChannel.id) !== String(userData?.id)) {
    throw new Error('Twitch разрешает загружать полный список банов только для собственного канала аккаунта. Для чужого канала можно выполнять Ban/Unban по выбранному пользователю, если у вас есть права модератора.');
  }
  return twitchFetch(`/moderation/banned?broadcaster_id=${activeChannel.id}&first=100`);
}
async function getUnbanRequests(status = 'pending') {
  if (!activeChannel) throw new Error('Сначала подключитесь к каналу.');
  const safeStatus = ['pending','approved','denied','acknowledged','canceled'].includes(status) ? status : 'pending';
  return twitchFetch(`/moderation/unban_requests?broadcaster_id=${activeChannel.id}&moderator_id=${userData.id}&status=${safeStatus}&first=100`);
}
async function resolveUnbanRequest(requestId, status) {
  if (!activeChannel) throw new Error('Сначала подключитесь к каналу.');
  if (!['approved','denied'].includes(status)) throw new Error('Неверный статус заявки.');
  return twitchFetch(`/moderation/unban_requests?broadcaster_id=${activeChannel.id}&moderator_id=${userData.id}&unban_request_id=${encodeURIComponent(requestId)}&status=${status}`, { method: 'PATCH' });
}
async function getChannelInfo(channelLogin) { const login=String(channelLogin||'').replace(/^#/,'').toLowerCase(); const users=await twitchFetch(`/users?login=${encodeURIComponent(login)}`); if(!users.data?.[0]) throw new Error('Канал не найден.'); return {id:users.data[0].id,login:users.data[0].login,name:users.data[0].display_name}; }
async function getGlobalEmotes() { return twitchFetch('/chat/emotes/global'); }
async function getChannelEmotes(channelLogin) {
  const login = String(channelLogin || activeChannel?.login || '').replace(/^#/, '').toLowerCase();
  const users = await twitchFetch(`/users?login=${encodeURIComponent(login)}`);
  if (!users.data?.[0]) throw new Error('Канал не найден.');
  return twitchFetch(`/chat/emotes?broadcaster_id=${users.data[0].id}`);
}

function startOverlayServer() {
  if (overlayServer) return;
  const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
  overlayServer = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1:17564').pathname;
    const filename = pathname === '/' || pathname === '/overlay' ? 'overlay.html' : pathname.replace(/^\//, '');
    if (!['overlay.html', 'overlay.css', 'overlay.js'].includes(filename)) { res.writeHead(404); res.end('Not found'); return; }
    try {
      const content = fs.readFileSync(path.join(__dirname, filename));
      res.writeHead(200, { 'Content-Type': mime[path.extname(filename)] || 'application/octet-stream', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
      res.end(content);
    } catch { res.writeHead(404); res.end('Not found'); }
  });
  overlayWss = new WebSocket.Server({ server: overlayServer, path: '/ws' });
  overlayWss.on('connection', socket => {
    socket.send(JSON.stringify({ type: 'init', style: overlayStyle, messages: overlayMessages.slice(-30) }));
  });
  overlayServer.listen(17564, '127.0.0.1');
}
function openOverlayWindow() {
  startOverlayServer();
  if (overlayWindow && !overlayWindow.isDestroyed()) { overlayWindow.show(); overlayWindow.focus(); return { opened: true, url: 'http://127.0.0.1:17564/overlay' }; }
  overlayWindow = new BrowserWindow({
    width: 430, height: 760, x: 1200, y: 120, minWidth: 280, minHeight: 300,
    frame: false, transparent: true, backgroundColor: '#00000000', alwaysOnTop: true,
    skipTaskbar: true, resizable: true, hasShadow: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  overlayWindow.loadURL('http://127.0.0.1:17564/overlay?desktop=1');
  overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  overlayWindow.setIgnoreMouseEvents(overlayClickThrough, { forward: true });
  overlayWindow.on('closed', () => { overlayWindow = null; });
  return { opened: true, url: 'http://127.0.0.1:17564/overlay' };
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1600, height: 1000, minWidth: 1050, minHeight: 700,
    backgroundColor: '#0b0816', title: 'Twitch Chat Studio',
    frame: false, transparent: false, show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  mainWindow.loadFile(path.join(__dirname, 'index.html'));
  mainWindow.once('ready-to-show', async () => {
    mainWindow.show();
    const status = await getStatus();
    sendToRenderer('twitch:auth-status', status);
  });
  mainWindow.on('closed', () => { mainWindow = null; stopChatSocket(); });
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) createWindow();
    else { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.show(); mainWindow.focus(); }
  });
  app.whenReady().then(() => {
    const cfg = readConfig(); clientId = cfg.clientId || '';
    startOverlayServer();
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}

ipcMain.handle('twitch:get-status', () => getStatus());
ipcMain.handle('twitch:save-client-id', (_e, id) => { clientId = String(id || '').trim(); writeConfig({ clientId }); return { saved: true }; });
ipcMain.handle('twitch:start-auth', (_e, id) => startAuth(id));
ipcMain.handle('twitch:import-token', (_e, token) => importAccessToken(token));
ipcMain.handle('twitch:logout', () => { stopChatSocket(); clearToken(); return { loggedOut: true }; });
ipcMain.handle('twitch:connect-channel', (_e, channel, makePrimary = true) => connectChannel(channel, makePrimary));
ipcMain.handle('twitch:disconnect-chat', () => { stopChatSocket(); return { disconnected: true }; });
ipcMain.handle('twitch:send-message', (_e, channel, message) => sendChatMessage(channel, message));
ipcMain.handle('twitch:moderate', (_e, action, payload) => moderate(action, payload));
ipcMain.handle('twitch:get-channel-emotes', (_e, channel) => getChannelEmotes(channel));
ipcMain.handle('twitch:get-channel-info', (_e, channel) => getChannelInfo(channel));
ipcMain.handle('twitch:get-banned-users', () => getBannedUsers());
ipcMain.handle('twitch:get-unban-requests', (_e, status) => getUnbanRequests(status));
ipcMain.handle('twitch:resolve-unban-request', (_e, id, status) => resolveUnbanRequest(id, status));
ipcMain.handle('twitch:get-global-emotes', () => getGlobalEmotes());
ipcMain.handle('window:always-on-top', (_e, enabled) => { mainWindow?.setAlwaysOnTop(!!enabled, 'screen-saver'); return !!enabled; });
ipcMain.handle('window:set-opacity', (_e, value) => { const opacity = Math.max(0.35, Math.min(1, Number(value))); mainWindow?.setOpacity(opacity); return opacity; });
ipcMain.handle('overlay:open-window', () => openOverlayWindow());
ipcMain.handle('overlay:close-window', () => { overlayWindow?.close(); return { closed: true }; });
ipcMain.handle('overlay:set-clickthrough', (_e, enabled) => { overlayClickThrough = !!enabled; overlayWindow?.setIgnoreMouseEvents(overlayClickThrough, { forward: true }); return overlayClickThrough; });
ipcMain.handle('overlay:set-style', (_e, style) => { overlayStyle = style || {}; broadcastOverlay({ type: 'style', style: overlayStyle }); return { saved: true }; });
ipcMain.handle('overlay:publish-message', (_e, message) => { overlayMessages.push(message); if (overlayMessages.length > 50) overlayMessages.shift(); broadcastOverlay({ type: 'message', message }); return { sent: true }; });
ipcMain.handle('overlay:get-url', () => 'http://127.0.0.1:17564/overlay');
ipcMain.handle('window:minimize', () => mainWindow?.minimize());
ipcMain.handle('window:maximize', () => { if (mainWindow?.isMaximized()) mainWindow.unmaximize(); else mainWindow?.maximize(); });
ipcMain.handle('window:close', () => mainWindow?.close());
