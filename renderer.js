/* Twitch Chat Studio renderer. The UI remains usable in local demo mode without Twitch credentials. */
const $ = (id) => document.getElementById(id);
const STORAGE_KEY = 'twitch-chat-studio-v1';
const defaultSettings = {
  mode: 'viewer', streamerSend: false, alwaysOnTop: false, opacity: 100, density: 'standard',
  timestamps: false, animations: true, saveLayout: true, selectedProfile: 'viewer',
  streamerStylePreview: false, activeTheme: 'Violet Gradient', provider: 'twitch', favoritesOnly: false,
  enabledProviders: { '7tv': true, bttv: true, ffz: true },
  styles: {
    message: { textColor: '#f5f0ff', fillColor: '#45218f', opacity: 86, size: 14, radius: 18, padding: 12, borderEnabled: true, borderWidth: 1, glowEnabled: true, glowStrength: 18, gradientEnabled: true, gradientColor: '#a35cff' },
    username: { textColor: '#ce9fff', fillColor: '#271a4d', opacity: 100, size: 13, radius: 7, padding: 5, borderEnabled: false, borderWidth: 0, glowEnabled: false, glowStrength: 0, gradientEnabled: false, gradientColor: '#a35cff' },
    usernamePlate: { textColor: '#f5eeff', fillColor: '#171129', opacity: 94, size: 11, radius: 7, padding: 6, borderEnabled: true, borderWidth: 1, glowEnabled: false, glowStrength: 0, gradientEnabled: false, gradientColor: '#a35cff' },
    messageText: { textColor: '#f5f0ff', fillColor: '#27185b', opacity: 100, size: 14, radius: 0, padding: 0, borderEnabled: false, borderWidth: 0, glowEnabled: false, glowStrength: 0, gradientEnabled: false, gradientColor: '#a35cff' },
    badge: { textColor: '#e5cfff', fillColor: '#5531a0', opacity: 100, size: 12, radius: 4, padding: 2, borderEnabled: false, borderWidth: 0, glowEnabled: true, glowStrength: 8, gradientEnabled: false, gradientColor: '#a35cff' },
    emote: { textColor: '#ffffff', fillColor: '#27185b', opacity: 100, size: 28, radius: 0, padding: 0, borderEnabled: false, borderWidth: 0, glowEnabled: false, glowStrength: 0, gradientEnabled: false, gradientColor: '#a35cff' },
    timestamp: { textColor: '#8b7fa2', fillColor: '#27185b', opacity: 80, size: 9, radius: 0, padding: 0, borderEnabled: false, borderWidth: 0, glowEnabled: false, glowStrength: 0, gradientEnabled: false, gradientColor: '#a35cff' },
    composer: { textColor: '#f5f0ff', fillColor: '#171129', opacity: 100, size: 13, radius: 10, padding: 10, borderEnabled: true, borderWidth: 1, glowEnabled: true, glowStrength: 8, gradientEnabled: false, gradientColor: '#a35cff' },
    chatBackground: { textColor: '#f5f0ff', fillColor: '#100c20', opacity: 80, size: 14, radius: 0, padding: 12, borderEnabled: false, borderWidth: 0, glowEnabled: false, glowStrength: 0, gradientEnabled: false, gradientColor: '#a35cff' },
    appBackground: { textColor: '#f5f0ff', fillColor: '#0c0819', opacity: 100, size: 14, radius: 0, padding: 0, borderEnabled: false, borderWidth: 0, glowEnabled: false, glowStrength: 0, gradientEnabled: false, gradientColor: '#a35cff' }
  },
  fontFamily: 'Inter', usernameFont: 'Inter', messageFont: 'Inter', badgeFont: 'Inter', lineHeight: 1.45,
  messageGap: 9, chatWidth: 100, backgroundImage: '', messageBubbleImage: '', usernamePlateImage: '', appBackgroundImage: '', backgroundPosition: 'center', backgroundSize: 'cover', backgroundBlur: 0, customFonts: [],
  streamerPreset: 'violet', customCss: '', panelLayout: {}, themes: [], customWidgetUrl: '',
  profileStyles: { viewer: null, streamer: null }, userColorOverrides: {},
  localFilters: { blockedTerms: [], blockedUsers: [], hideLinks: false, blockRepeated: true }
};

let settings = loadSettings();
let twitchStatus = { connected: false, user: null, clientId: '', redirectUri: 'http://localhost:17563/auth/callback' };
let activeChannel = '';
let activeMessage = null;
let currentModTab = 'actions';
let currentAppearanceTab = 'elements';
let currentProvider = 'twitch';
let emotes = [];
let emoteCatalog = {};
let favorites = new Set(JSON.parse(localStorage.getItem('tcs-favorites') || '[]'));
let layoutSaveTimer;
let cssStyleNode;
let selectedPreset = 'viewer';
let lastStyleSnapshot = null;

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    return mergeDeep(structuredClone(defaultSettings), saved);
  } catch { return structuredClone(defaultSettings); }
}
function mergeDeep(target, source) {
  for (const [key, value] of Object.entries(source || {})) {
    if (value && typeof value === 'object' && !Array.isArray(value) && target[key] && typeof target[key] === 'object') mergeDeep(target[key], value);
    else target[key] = value;
  }
  return target;
}
const visualProfileKeys = ['styles','backgroundImage','messageBubbleImage','usernamePlateImage','appBackgroundImage','backgroundPosition','backgroundSize','backgroundBlur','fontFamily','usernameFont','messageFont','badgeFont','lineHeight','messageGap','chatWidth','customFonts','customCss','animations','density','timestamps'];
function captureVisualProfile() {
  const snapshot = {};
  for (const key of visualProfileKeys) snapshot[key] = structuredClone(settings[key]);
  return snapshot;
}
function restoreVisualProfile(snapshot) {
  if (!snapshot) return;
  for (const key of visualProfileKeys) if (snapshot[key] !== undefined) settings[key] = structuredClone(snapshot[key]);
  applyAppearance(); syncEditorFromState(); applyDensity();
}
function saveSettings() {
  try {
    settings.profileStyles ||= { viewer: null, streamer: null };
    if (settings.selectedProfile && visualProfileKeys.every(key => key in settings)) settings.profileStyles[settings.selectedProfile] = captureVisualProfile();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch (error) { toast('Не удалось сохранить настройки. Возможно, фон или шрифт превышает лимит локального хранилища.', true); }
}
function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
}
function toast(message, error = false) {
  const node = document.createElement('div'); node.className = `toast${error ? ' error' : ''}`; node.textContent = message;
  $('toastRegion').appendChild(node); setTimeout(() => node.remove(), 4200);
}
function modal(title, bodyHtml, actions = []) {
  $('modalTitle').textContent = title; $('modalBody').innerHTML = bodyHtml; $('modalActions').innerHTML = '';
  for (const action of actions) { const btn = document.createElement('button'); btn.className = `btn ${action.class || 'btn-secondary'}`; btn.textContent = action.label; btn.addEventListener('click', () => action.onClick?.()); $('modalActions').appendChild(btn); }
  $('modalBackdrop').classList.remove('hidden');
}
function closeModal() { $('modalBackdrop').classList.add('hidden'); }
$('modalClose').addEventListener('click', closeModal);
$('modalBackdrop').addEventListener('click', (e) => { if (e.target === $('modalBackdrop')) closeModal(); });

const sampleMessages = [
  { id: 'demo-1', username: 'ShadowRaven', text: 'Привет! Как настроение? 👋', color: '#ff735f', badges: ['♛','◆'], isModerator: true, timestamp: new Date().toISOString() },
  { id: 'demo-2', username: 'PixelDreamer', text: 'Классный стрим! 💜', color: '#a56fff', badges: ['♛'], isSubscriber: true, timestamp: new Date().toISOString() },
  { id: 'demo-3', username: 'Nightbot', text: 'Спасибо за фоллоу! 💜', color: '#61a9ff', badges: ['✦'], isBot: true, timestamp: new Date().toISOString() },
  { id: 'demo-4', username: 'DemonCat', text: 'Это лучший чат-клиент 😎 Kappa', color: '#ff647f', badges: ['◆'], timestamp: new Date().toISOString() },
  { id: 'demo-5', username: 'AuroraVT', text: 'Можно больше кастомизации? ✨', color: '#e177cf', badges: ['♛'], isSubscriber: true, timestamp: new Date().toISOString() },
  { id: 'demo-6', username: 'StreamFan', text: 'Теперь можно сделать чат как у любимого стримера! 💜', color: '#55aeff', badges: ['✓'], timestamp: new Date().toISOString() },
  { id: 'demo-7', username: 'NeoZed', text: 'Плейлист эмоутов просто космос 🚀', color: '#b67aff', badges: ['◆'], timestamp: new Date().toISOString() },
  { id: 'demo-8', username: 'LirikFan', text: 'PogU Kappa 💜', color: '#ffbd5b', badges: ['♛'], timestamp: new Date().toISOString() }
];
let messages = [...sampleMessages];

function initials(name) { return String(name || 'T').slice(0, 1).toUpperCase(); }
function getBadgeHtml(message) {
  if (settings.showBadges === false) return '';
  const badges = (message.badges || []).map(b => typeof b === 'string' ? b : (b.set_id === 'moderator' ? '◆' : b.set_id === 'broadcaster' ? '👑' : b.set_id === 'subscriber' ? '✦' : b.set_id === 'vip' ? '♛' : '▪'));
  if (message.isModerator && !badges.includes('◆')) badges.unshift('◆');
  if (message.isBroadcaster) badges.unshift('👑');
  if (message.isSubscriber) badges.push('✦');
  if (message.isNotice) return '';
  return badges.slice(0, 4).map((badge) => `<span class="badge-icon">${escapeHtml(badge)}</span>`).join('');
}
function renderMessageContent(message) {
  if (Array.isArray(message.fragments) && message.fragments.length) {
    return message.fragments.map(fragment => {
      if (fragment.type === 'emote' && fragment.emote?.id) {
        const id = encodeURIComponent(fragment.emote.id);
        return `<img class="inline-emote" src="https://static-cdn.jtvnw.net/emoticons/v2/${id}/default/dark/2.0" alt="${escapeHtml(fragment.text)}" title="${escapeHtml(fragment.text)}"/>`;
      }
      return escapeHtml(fragment.text || '');
    }).join('');
  }
  let content = escapeHtml(message.text || '');
  const replacements = [...new Map([...Object.values(emoteCatalog).flat(), ...emotes].filter(e => e?.name && e?.url).map(e => [e.name, e])).values()].sort((a,b) => b.name.length - a.name.length);
  for (const emote of replacements) {
    const safeName = emote.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    try { content = content.replace(new RegExp(`(^|\\s)(${safeName})(?=$|\\s|[.,!?])`, 'g'), (_m, before, name) => `${before}<img class="inline-emote" src="${escapeHtml(emote.url)}" alt="${escapeHtml(name)}" title="${escapeHtml(name)}"/>`); } catch {}
  }
  return content;
}
function renderMessages() {
  const container = $('messagesList');
  const shouldScroll = container.scrollHeight - container.scrollTop - container.clientHeight < 90;
  container.innerHTML = messages.map((message, index) => {
    const time = message.timestamp ? new Date(message.timestamp).toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' }) : '';
    const userKey = String(message.userId || message.username || '').toLowerCase();
    const userColor = settings.userColorOverrides?.[userKey] || message.color || '#b58cff';
    const preserveTwitchColor = settings.styles.username?.textColor === '#ce9fff';
    const nameStyle = `color:${escapeHtml(preserveTwitchColor ? userColor : settings.styles.username.textColor || userColor)}`;
    const content = renderMessageContent(message);
    const noticeClass = message.isNotice ? ' notice' : '';
    return `<article class="chat-message${noticeClass}" data-message-index="${index}" data-message-id="${escapeHtml(message.id || '')}" data-user-id="${escapeHtml(message.userId || '')}" data-username="${escapeHtml(message.username || '')}" title="Правый клик — действия и настройки пользователя">
      <div class="message-row"><span class="badges">${getBadgeHtml(message)}</span><span class="username" style="${nameStyle}">${escapeHtml(message.displayName || message.username || 'Unknown')}:</span><span class="message-body">${content}${settings.timestamps ? `<span class="message-time">${time}</span>` : ''}</span></div>
      <div class="message-actions"><button data-msg-action="timeout" title="Timeout">◷</button><button data-msg-action="delete" title="Удалить">⌫</button></div>
    </article>`;
  }).join('');
  if (shouldScroll) container.scrollTop = container.scrollHeight;
  container.querySelectorAll('.chat-message').forEach(node => {
    node.addEventListener('contextmenu', (e) => { e.preventDefault(); const index = Number(node.dataset.messageIndex); showMessageContext(index, e.clientX, e.clientY); });
    node.querySelectorAll('[data-msg-action]').forEach(button => button.addEventListener('click', () => { const m = messages[Number(node.dataset.messageIndex)]; activeMessage = m; doModeration(button.dataset.msgAction); }));
  });
  applyDensity();
}

function shouldHideMessage(message) {
  const filters = settings.localFilters || {};
  const userKey = String(message.userId || message.username || '').toLowerCase();
  if ((filters.blockedUsers || []).map(x => String(x).toLowerCase()).includes(userKey)) return true;
  const text = String(message.text || '').toLowerCase();
  if ((filters.blockedTerms || []).some(term => term && text.includes(String(term).toLowerCase()))) return true;
  if (filters.hideLinks && /(https?:\/\/|www\.)/i.test(text)) return true;
  if (filters.blockRepeated && messages.length) {
    const previous = messages[messages.length - 1];
    if (previous && String(previous.username || '').toLowerCase() === String(message.username || '').toLowerCase() && String(previous.text || '') === String(message.text || '')) return true;
  }
  return false;
}
function addMessage(message, local = false) {
  if (shouldHideMessage(message)) return;
  messages.push(message);
  if (local) window.twitchBridge?.publishOverlayMessage(message);
  if (messages.length > 300) messages = messages.slice(-300);
  renderMessages();
  if (local) $('composerModeHint').textContent = 'Демо-сообщение добавлено локально';
}

function showMessageContext(index, x, y) {
  const m = messages[index]; if (!m) return;
  activeMessage = m;
  const userKey = String(m.userId || m.username || '').toLowerCase();
  const isBlocked = (settings.localFilters?.blockedUsers || []).map(x => String(x).toLowerCase()).includes(userKey);
  modal(`Сообщение · ${m.displayName || m.username}`, `<p>Пользователь: <b>${escapeHtml(m.displayName || m.username)}</b></p><p class="muted-note">Локальные настройки влияют только на отображение в этом клиенте. Модераторские действия выполняются через Twitch, если у аккаунта есть права.</p>`, [
    { label: isBlocked ? 'Вернуть сообщения пользователя' : 'Скрыть пользователя локально', class: 'btn-secondary', onClick: () => { settings.localFilters ||= {blockedTerms:[],blockedUsers:[],hideLinks:false,blockRepeated:true}; const list=settings.localFilters.blockedUsers; if(isBlocked) settings.localFilters.blockedUsers=list.filter(v=>String(v).toLowerCase()!==userKey); else list.push(userKey); saveSettings(); closeModal(); renderMessages(); toast(isBlocked?'Пользователь снова виден.':'Сообщения пользователя скрыты локально.'); } },
    { label: 'Настроить цвет ника', class: 'btn-secondary', onClick: () => { closeModal(); modal('Цвет никнейма', `<p>Собственный цвет для ${escapeHtml(m.displayName || m.username)}.</p><input class="text-field" id="userColorPicker" type="color" value="${escapeHtml(settings.userColorOverrides?.[userKey] || m.color || '#b58cff')}" style="height:44px;padding:4px"/>`, [{label:'Отмена',onClick:closeModal},{label:'Сохранить цвет',class:'btn-primary',onClick:()=>{settings.userColorOverrides ||= {};settings.userColorOverrides[userKey]=$('userColorPicker').value;saveSettings();closeModal();renderMessages();}}]); } },
    { label: 'Timeout 10 мин', class: 'btn-secondary', onClick: () => { closeModal(); doModeration('timeout'); } },
    { label: 'Ban', class: 'btn-secondary', onClick: () => { closeModal(); doModeration('ban'); } },
    { label: 'Предупредить', class: 'btn-secondary', onClick: () => { closeModal(); doModeration('warn'); } },
    { label: 'Удалить сообщение', class: 'btn-primary', onClick: () => { closeModal(); doModeration('delete'); } }
  ]);
}

function applyDensity() {
  const gap = settings.density === 'compact' ? 4 : settings.density === 'spacious' ? 14 : (settings.messageGap ?? 9);
  document.documentElement.style.setProperty('--message-gap', `${gap}px`);
  $('messagesList').querySelectorAll('.chat-message').forEach(node => {
    node.classList.toggle('compact', settings.density === 'compact');
    node.classList.toggle('spacious', settings.density === 'spacious');
  });
}

function setAccountStatus() {
  if (twitchStatus.connected && twitchStatus.user) {
    $('accountName').textContent = twitchStatus.user.name || twitchStatus.user.login || 'Twitch user';
    $('accountStatus').textContent = 'Подключён к Twitch'; $('accountDot').style.background = '#42e49a';
    $('accountAvatar').textContent = initials(twitchStatus.user.name || twitchStatus.user.login);
    $('statusOrb').classList.add('connected'); $('statusText').textContent = `Подключён: ${twitchStatus.user.name || twitchStatus.user.login}`;
    $('statusOrb').title = 'Аккаунт Twitch подключён';
    $('moderatorPermission').textContent = 'OAuth подключён · проверка прав Twitch';
    $('clientIdInput').value = twitchStatus.clientId || $('clientIdInput').value;
  } else {
    $('accountName').textContent = 'Демо-пользователь'; $('accountStatus').textContent = 'Локальный демо-режим'; $('accountDot').style.background = '#dca351';
    $('accountAvatar').textContent = '◉'; $('statusOrb').classList.remove('connected'); $('statusText').textContent = 'Демо-режим · Twitch не подключён';
    $('moderatorPermission').textContent = 'Демо · без прав';
  }
}

function setChatStatus(data) {
  if (data.connected) {
    $('chatLiveDot').classList.remove('off'); $('chatLiveText').textContent = `Подключён · #${data.channel || activeChannel}`;
    $('chatTitle').textContent = `#${data.channel || activeChannel}`; $('composerModeHint').textContent = 'Сообщения отправляются в настоящий Twitch-чат';
    toast(`Подключён чат #${data.channel || activeChannel}`);
  } else if (data.error) {
    $('chatLiveDot').classList.add('off'); $('chatLiveText').textContent = 'Ошибка подключения'; toast(data.error, true);
  } else if (data.connecting) {
    $('chatLiveText').textContent = `Подключение к #${data.channel || ''}…`;
  } else {
    $('chatLiveDot').classList.add('off'); $('chatLiveText').textContent = 'Демо-чат · локальные сообщения';
  }
}

function setMode(mode) {
  settings.mode = mode; $('modeSelect').value = mode;
  const canSend = mode === 'viewer' || settings.streamerSend;
  $('composerWrap').classList.toggle('hidden', !canSend);
  $('modeDot').classList.toggle('disconnected', mode === 'streamer');
  if (!canSend) $('composerModeHint').textContent = 'Отправка скрыта в Streamer Mode · можно включить в настройках';
  else $('composerModeHint').textContent = twitchStatus.connected ? 'Сообщения отправляются в настоящий Twitch-чат' : 'Демо-режим: сообщения сохраняются локально';
  saveSettings();
}

function makePreset(name) {
  const presets = {
    violet: { activeTheme:'Violet Gradient', message:{fillColor:'#5426b6',gradientColor:'#a56aff',textColor:'#ffffff',opacity:90,radius:20,padding:12,glowEnabled:true,glowStrength:20,gradientEnabled:true,borderEnabled:true,borderWidth:1}, username:{textColor:'#c99cff'}, usernamePlate:{fillColor:'#181027',textColor:'#f6efff',opacity:94,radius:8,padding:5,borderEnabled:true}, backgroundImage:'' },
    pink: { activeTheme:'Pink Glow', message:{fillColor:'#d94db6',gradientColor:'#ffb2e8',textColor:'#38143d',opacity:93,radius:22,padding:13,glowEnabled:true,glowStrength:24,gradientEnabled:true,borderEnabled:true,borderWidth:2}, username:{textColor:'#ff9de1'}, usernamePlate:{fillColor:'#23112c',textColor:'#ffeaff',opacity:97,radius:8,padding:5,borderEnabled:true}, backgroundImage:'' },
    blue: { activeTheme:'Blue Aurora', message:{fillColor:'#3762c8',gradientColor:'#77c8ff',textColor:'#f7fbff',opacity:92,radius:22,padding:13,glowEnabled:true,glowStrength:20,gradientEnabled:true,borderEnabled:true,borderWidth:2}, username:{textColor:'#79baff'}, usernamePlate:{fillColor:'#10192d',textColor:'#eaf5ff',opacity:96,radius:8,padding:5,borderEnabled:true}, backgroundImage:'' },
    mono: { activeTheme:'AMOLED Minimal', message:{fillColor:'#15131c',gradientColor:'#34313e',textColor:'#f8f6ff',opacity:98,radius:12,padding:10,glowEnabled:false,glowStrength:0,gradientEnabled:false,borderEnabled:true,borderWidth:1}, username:{textColor:'#ded6f5'}, usernamePlate:{fillColor:'#09080f',textColor:'#f8f6ff',opacity:100,radius:5,padding:4,borderEnabled:false}, backgroundImage:'' }
  };
  const preset = presets[name] || presets.violet;
  settings.styles.message = { ...settings.styles.message, ...preset.message };
  settings.styles.username = { ...settings.styles.username, ...preset.username };
  settings.styles.usernamePlate = { ...settings.styles.usernamePlate, ...preset.usernamePlate };
  settings.activeTheme = preset.activeTheme;
  if (!settings.backgroundImage || settings.selectedProfile === 'streamer') settings.backgroundImage = preset.backgroundImage;
  settings.streamerPreset = name;
  syncEditorFromState(); applyAppearance(); updateThemeStatus(); saveSettings();
}

function applyAppearance() {
  const msg = settings.styles.message || defaultSettings.styles.message;
  const user = settings.styles.username || defaultSettings.styles.username;
  const plate = settings.styles.usernamePlate || defaultSettings.styles.usernamePlate;
  const text = settings.styles.messageText || defaultSettings.styles.messageText;
  const chatBg = settings.styles.chatBackground || defaultSettings.styles.chatBackground;
  const appBg = settings.styles.appBackground || defaultSettings.styles.appBackground;
  const badge = settings.styles.badge || defaultSettings.styles.badge;
  const timestamp = settings.styles.timestamp || defaultSettings.styles.timestamp;
  const composer = settings.styles.composer || defaultSettings.styles.composer;
  const fill = msg.gradientEnabled ? `linear-gradient(105deg, ${hexAlpha(msg.fillColor, msg.opacity / 100)}, ${hexAlpha(msg.gradientColor, msg.opacity / 100)})` : hexAlpha(msg.fillColor, msg.opacity / 100);
  document.documentElement.style.setProperty('--msg-bg1', msg.fillColor);
  document.documentElement.style.setProperty('--msg-bg2', msg.gradientColor);
  document.documentElement.style.setProperty('--msg-opacity', String(msg.opacity / 100));
  document.documentElement.style.setProperty('--msg-radius', `${msg.radius}px`);
  document.documentElement.style.setProperty('--msg-padding', `${msg.padding}px`);
  document.documentElement.style.setProperty('--msg-glow', msg.glowEnabled ? `0 0 ${msg.glowStrength}px ${hexAlpha(msg.gradientColor, .32)}` : 'none');
  document.documentElement.style.setProperty('--chat-user-color', user.textColor);
  document.documentElement.style.setProperty('--chat-user-size', `${user.size}px`);
  document.documentElement.style.setProperty('--chat-user-bg', hexAlpha(plate.fillColor, plate.opacity / 100));
  document.documentElement.style.setProperty('--chat-user-radius', `${plate.radius}px`);
  document.documentElement.style.setProperty('--chat-user-padding', `${plate.padding}px`);
  document.documentElement.style.setProperty('--chat-text-color', text.textColor);
  document.documentElement.style.setProperty('--chat-text-size', `${text.size}px`);
  document.documentElement.style.setProperty('--chat-bg', hexAlpha(chatBg.fillColor, chatBg.opacity / 100));
  const bubbleBackground = settings.messageBubbleImage
    ? `linear-gradient(${hexAlpha(msg.fillColor, .24)},${hexAlpha(msg.fillColor, .24)}),url("${settings.messageBubbleImage}") center/cover`
    : fill;
  const userPlateBackground = settings.usernamePlateImage
    ? `linear-gradient(${hexAlpha(plate.fillColor, .18)},${hexAlpha(plate.fillColor, .18)}),url("${settings.usernamePlateImage}") center/cover`
    : hexAlpha(plate.fillColor, plate.opacity / 100);
  const messageStyle = `
    .chat-message .message-body{display:inline-block;max-width:${settings.chatWidth || 100}%;color:${text.textColor};font-size:${text.size}px;font-family:${cssFont(settings.messageFont)};line-height:${settings.lineHeight};background:${bubbleBackground};padding:${msg.padding}px;border-radius:${msg.radius}px;${msg.borderEnabled ? `border:${msg.borderWidth}px solid ${hexAlpha(msg.gradientColor,.48)};` : 'border:0;'}box-shadow:${msg.glowEnabled ? `0 0 ${msg.glowStrength}px ${hexAlpha(msg.gradientColor,.3)}` : 'none'}}
    .chat-message .username{font-size:${user.size}px;font-family:${cssFont(settings.usernameFont)};font-weight:${user.bold===false?400:750};font-style:${user.italic?'italic':'normal'};background:${userPlateBackground};padding:${plate.padding}px;border-radius:${plate.radius}px;${plate.borderEnabled ? `border:${plate.borderWidth}px solid ${hexAlpha(plate.gradientColor,.45)};` : 'border:0;'}${plate.glowEnabled ? `box-shadow:0 0 ${plate.glowStrength}px ${hexAlpha(plate.gradientColor,.32)};` : ''}background-size:${settings.backgroundSize||'cover'};background-position:${settings.backgroundPosition||'center'}}
    .chat-message .badges{font-size:${badge.size}px;color:${badge.textColor};opacity:${badge.opacity/100};padding:${badge.padding}px;border-radius:${badge.radius}px;background:${hexAlpha(badge.fillColor,badge.opacity/100)};${badge.borderEnabled?`border:${badge.borderWidth}px solid ${hexAlpha(badge.gradientColor,.5)};`:'border:0;'}text-shadow:${badge.glowEnabled ? `0 0 ${badge.glowStrength}px ${badge.gradientColor}` : 'none'}}
    .chat-message .message-time{color:${timestamp.textColor};font-size:${timestamp.size}px;opacity:${timestamp.opacity/100};background:${hexAlpha(timestamp.fillColor,timestamp.opacity/100)};padding:${timestamp.padding}px;border-radius:${timestamp.radius}px}
    .inline-emote{width:${settings.styles.emote.size}px;height:${settings.styles.emote.size}px;max-width:${settings.styles.emote.size}px;max-height:${settings.styles.emote.size}px;vertical-align:middle}
    .composer-tools{background:${hexAlpha(composer.fillColor,composer.opacity/100)};border:${composer.borderEnabled?`${composer.borderWidth}px solid ${hexAlpha(composer.gradientColor,.5)}`:'0'};border-radius:${composer.radius}px;padding:${composer.padding}px;box-shadow:${composer.glowEnabled?`0 0 ${composer.glowStrength}px ${hexAlpha(composer.gradientColor,.3)}`:'none'}}
    .composer-tools input{color:${composer.textColor};font-size:${composer.size}px;font-family:${cssFont(settings.fontFamily)}}
  `;
  const previewStyle = `.preview-bubble{color:${text.textColor};font-size:${text.size}px;background:${bubbleBackground};padding:${msg.padding}px;border-radius:${msg.radius}px;${msg.borderEnabled ? `border:${msg.borderWidth}px solid ${hexAlpha(msg.gradientColor,.55)};` : 'border:0;'}box-shadow:${msg.glowEnabled ? `0 0 ${msg.glowStrength}px ${hexAlpha(msg.gradientColor,.35)}` : 'none'}} .preview-nameplate{background:${userPlateBackground};border-radius:${plate.radius}px;padding:${plate.padding}px;color:${user.textColor};font-size:${user.size}px;font-family:${cssFont(settings.usernameFont)};}`;
  if (!cssStyleNode) { cssStyleNode = document.createElement('style'); cssStyleNode.id = 'dynamicAppearance'; document.head.appendChild(cssStyleNode); }
  cssStyleNode.textContent = messageStyle + previewStyle + (settings.customCss || '');
  const backdrop = settings.backgroundImage
    ? `linear-gradient(${hexAlpha(chatBg.fillColor, Math.max(0, 1-chatBg.opacity/100))},${hexAlpha(chatBg.fillColor, Math.max(0, 1-chatBg.opacity/100))}),url("${settings.backgroundImage}")`
    : `linear-gradient(${hexAlpha(chatBg.fillColor,chatBg.opacity/100)},${hexAlpha(chatBg.fillColor,chatBg.opacity/100)})`;
  $('messagesList').style.setProperty('--messages-backdrop-image', backdrop);
  $('messagesList').style.setProperty('--messages-backdrop-size', settings.backgroundSize==='tile'?'auto':(settings.backgroundSize||'cover'));
  $('messagesList').style.setProperty('--messages-backdrop-position', settings.backgroundPosition||'center');
  $('messagesList').style.setProperty('--messages-backdrop-repeat', settings.backgroundSize==='tile'?'repeat':'no-repeat');
  $('messagesList').style.setProperty('--messages-backdrop-blur', `${settings.backgroundBlur||0}px`);
  $('chatPreviewSurface').style.backgroundImage = settings.backgroundImage ? `linear-gradient(rgba(12,9,24,.25),rgba(12,9,24,.25)),url("${settings.backgroundImage}")` : '';
  $('chatPreviewSurface').style.backgroundSize = settings.backgroundSize || 'cover';
  if (settings.appBackgroundImage) {
    $('workspace').style.backgroundImage = `linear-gradient(${hexAlpha(appBg.fillColor,Math.max(.15,1-appBg.opacity/100))},${hexAlpha(appBg.fillColor,Math.max(.25,1-appBg.opacity/100))}),url("${settings.appBackgroundImage}")`;
    $('workspace').style.backgroundSize = 'cover'; $('workspace').style.backgroundPosition = 'center';
  } else { $('workspace').style.backgroundImage = ''; $('workspace').style.backgroundColor = hexAlpha(appBg.fillColor, appBg.opacity/100); }
  if (settings.customFonts?.length) {
    const fontRules = settings.customFonts.map(f => `@font-face{font-family:'${String(f.name).replace(/['";]/g,'')}';src:url('${f.dataUrl}');font-display:swap}`).join('');
    cssStyleNode.textContent += fontRules;
  }
  document.documentElement.style.setProperty('--font', cssFont(settings.fontFamily));
  document.documentElement.classList.toggle('no-animations', settings.animations === false);
  for (const id of ['fontFamilySelect','usernameFontSelect','messageFontSelect','messageFontSelect2']) { const select=$(id); if(select && settings.customFonts?.length) for(const font of settings.customFonts) if(![...select.options].some(o=>o.value===font.name)){const option=document.createElement('option');option.value=font.name;option.textContent=font.name;select.appendChild(option);} if(select && select.options.length) { const desired=id==='usernameFontSelect'?settings.usernameFont:id.startsWith('messageFont')?settings.messageFont:settings.fontFamily; if(desired)select.value=desired; } }
  window.twitchBridge?.setOverlayStyle({ styles: settings.styles, messageBubbleImage: settings.messageBubbleImage, usernamePlateImage: settings.usernamePlateImage, backgroundImage: settings.backgroundImage, backgroundSize:settings.backgroundSize, backgroundPosition:settings.backgroundPosition, backgroundBlur:settings.backgroundBlur, fontFamily: settings.fontFamily, usernameFont: settings.usernameFont, messageFont: settings.messageFont, lineHeight: settings.lineHeight, customCss: settings.customCss, maxMessages: settings.overlayMaxMessages || 12, animations: settings.animations, customFonts:settings.customFonts||[], emotes:Object.values(emoteCatalog).flat().filter(e=>e?.name&&e?.url).slice(0,2000), timestamps:settings.timestamps }).catch?.(()=>{});
  $('activeThemeText').textContent = `Тема: ${settings.activeTheme}`;
}

function cssFont(font) { return `'${String(font || 'Inter').replace(/['";]/g,'')}', 'Segoe UI', sans-serif`; }
function hexAlpha(hex, alpha) {
  const clean = String(hex || '#000000').replace('#',''); if (!/^[0-9a-f]{6}$/i.test(clean)) return hex;
  const r=parseInt(clean.slice(0,2),16),g=parseInt(clean.slice(2,4),16),b=parseInt(clean.slice(4,6),16); return `rgba(${r},${g},${b},${Math.max(0,Math.min(1,alpha))})`;
}
function updateThemeStatus() { $('activeThemeText').textContent = `Тема: ${settings.activeTheme}`; }
function applyQuickStyle(name) { makePreset(name); toast(`Применён стиль: ${settings.activeTheme}`); }

const editorControlIds = ['textColor','fillColor','elementOpacity','elementSize','elementRadius','elementPadding','borderEnabled','borderWidth','glowEnabled','glowStrength','gradientEnabled','gradientColor'];
function activeStyle() { const target = $('targetElement').value; return settings.styles[target] || settings.styles.message; }
function syncEditorFromState() {
  const style = activeStyle();
  $('textColor').value = style.textColor || '#f5f0ff'; $('textColorHex').value = style.textColor || '#f5f0ff';
  $('fillColor').value = style.fillColor || '#27185b'; $('fillColorHex').value = style.fillColor || '#27185b';
  $('elementOpacity').value = style.opacity ?? 100; $('elementOpacityOut').textContent = `${style.opacity ?? 100}%`;
  $('elementSize').value = style.size ?? 14; $('elementSizeOut').textContent = `${style.size ?? 14} px`;
  $('elementRadius').value = style.radius ?? 0; $('elementRadiusOut').textContent = `${style.radius ?? 0} px`;
  $('elementPadding').value = style.padding ?? 0; $('elementPaddingOut').textContent = `${style.padding ?? 0} px`;
  $('borderEnabled').checked = !!style.borderEnabled; $('borderWidth').value = style.borderWidth ?? 0; $('borderWidthOut').textContent = `${style.borderWidth ?? 0} px`;
  $('glowEnabled').checked = !!style.glowEnabled; $('glowStrength').value = style.glowStrength ?? 0; $('glowStrengthOut').textContent = `${style.glowStrength ?? 0} px`;
  $('gradientEnabled').checked = !!style.gradientEnabled; $('gradientColor').value = style.gradientColor || '#a35cff'; $('gradientColorHex').value = style.gradientColor || '#a35cff';
  $('fontFamilySelect') && ($('fontFamilySelect').value = settings.fontFamily);
  updateMiniPreview();
}
function updateMiniPreview() {
  const style = activeStyle(); $('miniPreview').style.background = style.gradientEnabled ? `linear-gradient(110deg,${hexAlpha(style.fillColor,style.opacity/100)},${hexAlpha(style.gradientColor,style.opacity/100)})` : hexAlpha(style.fillColor,style.opacity/100);
  $('miniPreview').style.borderRadius = `${style.radius}px`; $('miniPreview').style.padding = `${Math.max(5,style.padding/2)}px`;
  $('miniPreview').style.boxShadow = style.glowEnabled ? `0 0 ${style.glowStrength}px ${hexAlpha(style.gradientColor,.4)}` : 'none';
  const miniUser = $('miniPreview').querySelector('.mini-user'); if (miniUser) miniUser.style.color = style.textColor;
  $('previewBubble').style.background = style.gradientEnabled ? `linear-gradient(110deg,${hexAlpha(style.fillColor,style.opacity/100)},${hexAlpha(style.gradientColor,style.opacity/100)})` : hexAlpha(style.fillColor,style.opacity/100);
}
function updateStyleFromControls() {
  const style = activeStyle();
  style.textColor = $('textColor').value; style.fillColor = $('fillColor').value;
  style.opacity = Number($('elementOpacity').value); style.size = Number($('elementSize').value);
  style.radius = Number($('elementRadius').value); style.padding = Number($('elementPadding').value);
  style.borderEnabled = $('borderEnabled').checked; style.borderWidth = Number($('borderWidth').value);
  style.glowEnabled = $('glowEnabled').checked; style.glowStrength = Number($('glowStrength').value);
  style.gradientEnabled = $('gradientEnabled').checked; style.gradientColor = $('gradientColor').value;
  $('textColorHex').value = style.textColor; $('fillColorHex').value = style.fillColor; $('gradientColorHex').value = style.gradientColor;
  $('elementOpacityOut').textContent = `${style.opacity}%`; $('elementSizeOut').textContent = `${style.size} px`; $('elementRadiusOut').textContent = `${style.radius} px`; $('elementPaddingOut').textContent = `${style.padding} px`; $('borderWidthOut').textContent = `${style.borderWidth} px`; $('glowStrengthOut').textContent = `${style.glowStrength} px`;
  applyAppearance(); updateMiniPreview(); saveSettings();
}
editorControlIds.forEach(id => $(id).addEventListener('input', updateStyleFromControls));
$('textColorHex').addEventListener('change', () => { if (/^#[0-9a-f]{6}$/i.test($('textColorHex').value)) $('textColor').value = $('textColorHex').value; updateStyleFromControls(); });
$('fillColorHex').addEventListener('change', () => { if (/^#[0-9a-f]{6}$/i.test($('fillColorHex').value)) $('fillColor').value = $('fillColorHex').value; updateStyleFromControls(); });
$('gradientColorHex').addEventListener('change', () => { if (/^#[0-9a-f]{6}$/i.test($('gradientColorHex').value)) $('gradientColor').value = $('gradientColorHex').value; updateStyleFromControls(); });
$('targetElement').addEventListener('change', syncEditorFromState);
$('undoStyleBtn').addEventListener('click', () => { if (lastStyleSnapshot) { settings.styles = lastStyleSnapshot; lastStyleSnapshot = null; applyAppearance(); syncEditorFromState(); toast('Последние изменения стиля отменены.'); } else toast('Нет сохранённого шага для отмены.'); });
$('resetElementBtn').addEventListener('click', () => { const target = $('targetElement').value; settings.styles[target] = structuredClone(defaultSettings.styles[target] || defaultSettings.styles.message); syncEditorFromState(); applyAppearance(); saveSettings(); toast('Элемент сброшен.'); });
$('applyMyStyleBtn').addEventListener('click', () => {
  saveSettings();
  settings.selectedProfile = 'viewer';
  if (settings.profileStyles?.viewer) restoreVisualProfile(settings.profileStyles.viewer);
  applyAppearance(); syncEditorFromState(); saveSettings();
  toast('Активирован ваш независимый стиль.');
});
$('applyStreamerStyleBtn').addEventListener('click', () => {
  saveSettings();
  settings.selectedProfile = 'streamer';
  if (settings.profileStyles?.streamer) restoreVisualProfile(settings.profileStyles.streamer);
  else makePreset(settings.streamerPreset || 'violet');
  $('streamerStylePreview').checked = true; settings.streamerStylePreview = true;
  saveSettings();
  toast('Стиль стримера применён. Режим Viewer/Streamer и права аккаунта не изменены.');
});
$('streamerStylePreview').addEventListener('change', () => {
  const enabled = $('streamerStylePreview').checked;
  if (enabled) { $('applyStreamerStyleBtn').click(); return; }
  settings.streamerStylePreview = false;
  if (settings.mode === 'viewer') {
    saveSettings(); // preserve the edited streamer profile before switching back
    settings.selectedProfile = 'viewer';
    if (settings.profileStyles?.viewer) restoreVisualProfile(settings.profileStyles.viewer);
  }
  saveSettings();
  toast('Предпросмотр стиля стримера выключен.');
});
$('saveThemeBtn').addEventListener('click', () => {
  const name = prompt('Название темы:', `Моя тема ${settings.themes.length + 1}`); if (!name) return;
  settings.themes.push({ name, styles: structuredClone(settings.styles), activeTheme: name, backgroundImage: settings.backgroundImage, appBackgroundImage: settings.appBackgroundImage, fontFamily: settings.fontFamily, customCss: settings.customCss });
  settings.activeTheme = name; saveSettings(); updateThemeStatus(); renderCustomThemes(); toast(`Тема «${name}» сохранена.`);
});
document.querySelectorAll('[data-quickstyle]').forEach(btn => btn.addEventListener('click', () => applyQuickStyle(btn.dataset.quickstyle)));

function buildAppearanceExtras() {
  let extras = $('appearanceExtras');
  if (!extras) { extras = document.createElement('div'); extras.id = 'appearanceExtras'; extras.className = 'appearance-extras'; $('appearancePanel').querySelector('.editor-controls').appendChild(extras); }
  const content = {
    elements: `<p class="extra-copy">Выберите элемент в верхнем списке. Все свойства ниже применяются к выбранному объекту и сразу отображаются в превью.</p><div class="extra-chip-row"><button class="extra-chip" data-target="username">Никнейм</button><button class="extra-chip" data-target="usernamePlate">Плашка</button><button class="extra-chip" data-target="messageText">Текст</button><button class="extra-chip" data-target="badge">Бейдж</button><button class="extra-chip" data-target="emote">Эмоут</button></div>`,
    messages: `<div class="extra-heading">Детали сообщения</div><label class="extra-label">Шрифт сообщения<select class="field-select" id="messageFontSelect"><option>Inter</option><option>Manrope</option><option>Arial</option><option>Verdana</option><option>Georgia</option><option>Trebuchet MS</option><option>system-ui</option></select></label><label class="extra-label">Межстрочный интервал<input type="range" id="lineHeightInput" min="1" max="2" step="0.05" value="1.45"/></label><label class="extra-label">Плотность сообщений<select class="field-select" id="densityExtra"><option value="compact">Компактная</option><option value="standard">Стандартная</option><option value="spacious">Просторная</option></select></label><label class="extra-label">Максимальная ширина текста<input type="range" id="chatWidthInput" min="40" max="100" value="100"/></label>`,
    background: `<div class="extra-heading">Фоновые изображения</div><p class="extra-copy">Три независимых слоя: рабочее пространство, область чата и сами плашки сообщений/ников.</p><label class="upload-box">▧ Фон области сообщений<input type="file" id="messageBgUpload" accept="image/png,image/jpeg,image/webp,image/gif" hidden/></label><label class="upload-box">▧ Фон плашек сообщений<input type="file" id="bubbleBgUpload" accept="image/png,image/jpeg,image/webp,image/gif" hidden/></label><label class="upload-box">▧ Фон плашек никнеймов<input type="file" id="usernamePlateBgUpload" accept="image/png,image/jpeg,image/webp,image/gif" hidden/></label><label class="upload-box">▧ Фон всего приложения<input type="file" id="appBgUpload" accept="image/png,image/jpeg,image/webp,image/gif" hidden/></label><label class="extra-label">Масштаб<select class="field-select" id="backgroundSizeSelect"><option value="cover">Заполнить (Cover)</option><option value="contain">Вписать (Contain)</option><option value="tile">Повторять (Tile)</option></select></label><label class="extra-label">Положение<select class="field-select" id="backgroundPositionSelect"><option value="center">По центру</option><option value="top">Сверху</option><option value="bottom">Снизу</option><option value="left">Слева</option><option value="right">Справа</option></select></label><label class="extra-label">Размытие фона<input type="range" id="backgroundBlurInput" min="0" max="20" value="0"/></label><button class="btn btn-secondary btn-small full" id="removeBackgroundBtn">Убрать пользовательские фоны</button>`,
    fonts: `<div class="extra-heading">Типографика</div><label class="upload-box">＋ Установить свой шрифт (TTF / OTF / WOFF2)<input type="file" id="customFontUpload" accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2" hidden/></label><label class="extra-label">Основной шрифт<select class="field-select" id="fontFamilySelect"><option>Inter</option><option>Manrope</option><option>Arial</option><option>Verdana</option><option>Georgia</option><option>Trebuchet MS</option><option>system-ui</option></select></label><label class="extra-label">Шрифт ника<select class="field-select" id="usernameFontSelect"><option>Inter</option><option>Manrope</option><option>Arial</option><option>Verdana</option><option>Georgia</option><option>Trebuchet MS</option><option>system-ui</option></select></label><label class="extra-label">Шрифт сообщения<select class="field-select" id="messageFontSelect2"><option>Inter</option><option>Manrope</option><option>Arial</option><option>Verdana</option><option>Georgia</option><option>Trebuchet MS</option><option>system-ui</option></select></label><div class="extra-copy">В Electron-сборку можно добавить собственные TTF/OTF/WOFF2 и выбрать их в списках шрифтов.</div><label class="extra-label">Размер никнейма<input type="range" id="usernameSizeInput" min="8" max="28" value="13"/></label>`,
    effects: `<div class="extra-heading">Анимации и эффекты</div><label class="setting-line">Анимация появления сообщений <input type="checkbox" id="effectsAnimations" checked/></label><label class="setting-line">Пульсация свечения <input type="checkbox" id="effectsPulse"/></label><label class="setting-line">Лёгкое движение фона <input type="checkbox" id="effectsBackground"/></label><label class="extra-label">Скорость анимации<select class="field-select" id="animationSpeed"><option value="slow">Медленно</option><option value="normal" selected>Обычная</option><option value="fast">Быстро</option></select></label><div class="extra-copy">Сложные эффекты можно дополнить собственным CSS в соседней вкладке.</div>`,
    layout: `<div class="extra-heading">Компоновка чата</div><label class="extra-label">Расстояние между сообщениями<input type="range" min="0" max="24" value="9" id="messageGapInput"/></label><label class="extra-label">Ширина области текста<input type="range" min="40" max="100" value="100" id="layoutWidthInput"/></label><label class="setting-line">Показывать аватары <input type="checkbox" id="showAvatarsToggle"/></label><label class="setting-line">Показывать бейджи <input type="checkbox" id="showBadgesToggle" checked/></label><label class="setting-line">Перенос длинных сообщений <input type="checkbox" id="wrapMessagesToggle" checked/></label><div class="extra-copy">Расположение панелей свободное: хватайте панель за заголовок, перемещайте и меняйте размеры.</div>`,
    css: `<div class="extra-heading">Пользовательский CSS</div><p class="extra-copy">Стили применяются только к интерфейсу приложения. Не вставляйте код из неизвестных источников.</p><textarea id="customCssInput" class="css-editor" spellcheck="false" placeholder=".chat-message { ... }\n.username { ... }\n.preview-bubble { ... }"></textarea><button class="btn btn-primary btn-small full" id="applyCssBtn">Применить CSS</button><button class="btn btn-secondary btn-small full" id="clearCssBtn">Очистить CSS</button>`
  };
  extras.innerHTML = content[currentAppearanceTab] || content.elements;
  extras.querySelectorAll('[data-target]').forEach(btn => btn.addEventListener('click', () => { $('targetElement').value = btn.dataset.target; syncEditorFromState(); }));
  bindAppearanceExtraControls();
}
function compressImage(file) {
  return new Promise((resolve, reject) => {
    if (file.type === 'image/gif' || (file.type === 'image/webp' && file.size < 1800000)) { const r = new FileReader(); r.onload=()=>resolve(r.result); r.onerror=reject; r.readAsDataURL(file); return; }
    const reader = new FileReader(); reader.onerror = reject;
    reader.onload = () => {
      const img = new Image(); img.onload = () => {
        const max = 1920, scale = Math.min(1, max / Math.max(img.width,img.height));
        const canvas = document.createElement('canvas'); canvas.width = Math.round(img.width*scale); canvas.height = Math.round(img.height*scale);
        const ctx = canvas.getContext('2d'); ctx.drawImage(img,0,0,canvas.width,canvas.height);
        const type = 'image/webp';
        resolve(canvas.toDataURL(type, .84));
      }; img.onerror = reject; img.src = reader.result;
    }; reader.readAsDataURL(file);
  });
}
function bindAppearanceExtraControls() {
  const byId = (id) => $(id);
  if (byId('messageFontSelect')) { byId('messageFontSelect').value = settings.messageFont; byId('messageFontSelect').addEventListener('change', e => { settings.messageFont=e.target.value; applyAppearance(); saveSettings(); }); }
  if (byId('lineHeightInput')) { byId('lineHeightInput').value=settings.lineHeight; byId('lineHeightInput').addEventListener('input', e => { settings.lineHeight=Number(e.target.value); applyAppearance(); saveSettings(); }); }
  if (byId('densityExtra')) { byId('densityExtra').value=settings.density; byId('densityExtra').addEventListener('change', e => {settings.density=e.target.value;applyDensity();saveSettings();}); }
  if (byId('messageBgUpload')) byId('messageBgUpload').addEventListener('change', async e => { const file=e.target.files[0]; if(!file)return; try{settings.backgroundImage=await compressImage(file);applyAppearance();saveSettings();toast('Фон сообщений установлен.');}catch{toast('Не удалось загрузить изображение.',true);} });
  if (byId('bubbleBgUpload')) byId('bubbleBgUpload').addEventListener('change', async e => { const file=e.target.files[0];if(!file)return;try{settings.messageBubbleImage=await compressImage(file);applyAppearance();saveSettings();toast('Фон плашек сообщений установлен.');}catch{toast('Не удалось загрузить изображение.',true);} });
  if (byId('usernamePlateBgUpload')) byId('usernamePlateBgUpload').addEventListener('change', async e => { const file=e.target.files[0];if(!file)return;try{settings.usernamePlateImage=await compressImage(file);applyAppearance();saveSettings();toast('Фон плашек никнеймов установлен.');}catch{toast('Не удалось загрузить изображение.',true);} });
  if (byId('appBgUpload')) byId('appBgUpload').addEventListener('change', async e => { const file=e.target.files[0];if(!file)return;try{settings.appBackgroundImage=await compressImage(file);applyAppearance();saveSettings();toast('Фон приложения установлен.');}catch{toast('Не удалось загрузить изображение.',true);} });
  if (byId('backgroundSizeSelect')) { byId('backgroundSizeSelect').value=settings.backgroundSize;byId('backgroundSizeSelect').addEventListener('change',e=>{settings.backgroundSize=e.target.value;applyAppearance();saveSettings();}); }
  if (byId('backgroundPositionSelect')) { byId('backgroundPositionSelect').value=settings.backgroundPosition;byId('backgroundPositionSelect').addEventListener('change',e=>{settings.backgroundPosition=e.target.value;applyAppearance();saveSettings();}); }
  if (byId('backgroundBlurInput')) { byId('backgroundBlurInput').value=settings.backgroundBlur;byId('backgroundBlurInput').addEventListener('input',e=>{settings.backgroundBlur=Number(e.target.value);applyAppearance();saveSettings();}); }
  if (byId('removeBackgroundBtn')) byId('removeBackgroundBtn').addEventListener('click',()=>{settings.backgroundImage='';settings.messageBubbleImage='';settings.usernamePlateImage='';settings.appBackgroundImage='';applyAppearance();saveSettings();toast('Пользовательские фоны удалены.');});
  if (byId('fontFamilySelect')) { byId('fontFamilySelect').value=settings.fontFamily;byId('fontFamilySelect').addEventListener('change',e=>{settings.fontFamily=e.target.value;applyAppearance();saveSettings();}); }
  if (byId('usernameFontSelect')) { byId('usernameFontSelect').value=settings.usernameFont;byId('usernameFontSelect').addEventListener('change',e=>{settings.usernameFont=e.target.value;applyAppearance();saveSettings();}); }
  if (byId('messageFontSelect2')) { byId('messageFontSelect2').value=settings.messageFont;byId('messageFontSelect2').addEventListener('change',e=>{settings.messageFont=e.target.value;applyAppearance();saveSettings();}); }
  if (byId('customFontUpload')) byId('customFontUpload').addEventListener('change', async e => { const file=e.target.files[0]; if(!file)return; try { const dataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);}); const name=file.name.replace(/\.(ttf|otf|woff2?)$/i,'').replace(/[^a-z0-9 _-]/gi,'').slice(0,40)||'Custom Font'; settings.customFonts=settings.customFonts||[]; settings.customFonts=settings.customFonts.filter(f=>f.name!==name); settings.customFonts.push({name,dataUrl}); settings.fontFamily=name; applyAppearance(); saveSettings(); toast(`Шрифт «${name}» установлен.`); } catch { toast('Не удалось установить шрифт.',true); } e.target.value=''; });
  if (byId('usernameSizeInput')) { byId('usernameSizeInput').value=settings.styles.username.size;byId('usernameSizeInput').addEventListener('input',e=>{settings.styles.username.size=Number(e.target.value);applyAppearance();saveSettings();}); }
  if (byId('messageGapInput')) { byId('messageGapInput').value=settings.messageGap;byId('messageGapInput').addEventListener('input',e=>{settings.messageGap=Number(e.target.value);applyDensity();saveSettings();}); }
  if (byId('layoutWidthInput')) byId('layoutWidthInput').addEventListener('input',e=>{settings.chatWidth=Number(e.target.value);$('messagesList').style.maxWidth=`${settings.chatWidth}%`;saveSettings();});
  if (byId('customCssInput')) { byId('customCssInput').value=settings.customCss;byId('applyCssBtn').addEventListener('click',()=>{settings.customCss=byId('customCssInput').value;applyAppearance();saveSettings();toast('Пользовательский CSS применён.');});byId('clearCssBtn').addEventListener('click',()=>{settings.customCss='';byId('customCssInput').value='';applyAppearance();saveSettings();}); }
  if (byId('effectsAnimations')) { byId('effectsAnimations').checked=settings.animations;byId('effectsAnimations').addEventListener('change',e=>{settings.animations=e.target.checked;document.documentElement.classList.toggle('no-animations',!settings.animations);saveSettings();applyAppearance();}); }
  if (byId('showBadgesToggle')) { byId('showBadgesToggle').checked=settings.showBadges!==false;byId('showBadgesToggle').addEventListener('change',e=>{settings.showBadges=e.target.checked;saveSettings();renderMessages();}); }
  if (byId('wrapMessagesToggle')) { byId('wrapMessagesToggle').checked=settings.wrapMessages!==false;byId('wrapMessagesToggle').addEventListener('change',e=>{settings.wrapMessages=e.target.checked;document.documentElement.classList.toggle('no-wrap-messages',!e.target.checked);saveSettings();}); }
  if (byId('effectsPulse')) byId('effectsPulse').addEventListener('change',e=>{settings.pulseGlow=e.target.checked;document.documentElement.classList.toggle('pulse-glow',e.target.checked);saveSettings();});
  if (byId('effectsBackground')) byId('effectsBackground').addEventListener('change',e=>{settings.animatedBackground=e.target.checked;document.documentElement.classList.toggle('animated-background',e.target.checked);saveSettings();});
  if (byId('animationSpeed')) byId('animationSpeed').addEventListener('change',e=>{settings.animationSpeed=e.target.value;document.documentElement.style.setProperty('--animation-speed',e.target.value==='slow'?'0.42s':e.target.value==='fast'?'0.12s':'0.22s');saveSettings();});
}
function showAppearanceTab(tab) {
  currentAppearanceTab=tab;
  document.querySelectorAll('.appearance-tab').forEach(btn=>btn.classList.toggle('active',btn.dataset.tab===tab));
  buildAppearanceExtras();
}
document.querySelectorAll('.appearance-tab').forEach(btn=>btn.addEventListener('click',()=>showAppearanceTab(btn.dataset.tab)));

function attachPanelBehavior() {
  const workspace = $('workspace');
  document.querySelectorAll('.panel').forEach(panel => {
    const handle = panel.querySelector('.drag-handle'); if (!handle) return;
    handle.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.target.closest('button,input,select') || panel.dataset.pinned === 'true') return;
      const rect=panel.getBoundingClientRect(), ws=workspace.getBoundingClientRect();
      const startX=e.clientX,startY=e.clientY,left=parseFloat(panel.style.left)||rect.left-ws.left,top=parseFloat(panel.style.top)||rect.top-ws.top;
      panel.style.zIndex=String(10+Date.now()%1000); handle.setPointerCapture?.(e.pointerId);
      const move=ev=>{panel.style.left=`${Math.max(0,Math.min(ws.width-panel.offsetWidth, left+ev.clientX-startX))}px`;panel.style.top=`${Math.max(0,Math.min(ws.height-panel.offsetHeight, top+ev.clientY-startY))}px`;};
      const up=()=>{handle.removeEventListener('pointermove',move);handle.removeEventListener('pointerup',up);handle.removeEventListener('pointercancel',up);savePanelLayout();};
      handle.addEventListener('pointermove',move);handle.addEventListener('pointerup',up);handle.addEventListener('pointercancel',up);
    });
    panel.addEventListener('pointerup',()=>savePanelLayout());
  });
}
function savePanelLayout() {
  if (!settings.saveLayout) return;
  clearTimeout(layoutSaveTimer); layoutSaveTimer=setTimeout(()=>{
    const layout={};document.querySelectorAll('.panel').forEach(panel=>{layout[panel.id]={left:panel.style.left,top:panel.style.top,width:panel.style.width,height:panel.style.height,hidden:panel.classList.contains('hidden')};});
    settings.panelLayout=layout;saveSettings();
  },300);
}
function restorePanelLayout() {
  if (!settings.panelLayout) return;
  for (const [id,layout] of Object.entries(settings.panelLayout)) {
    const panel=$(id);if(!panel)continue;
    for (const key of ['left','top','width','height']) if(layout[key]) panel.style[key]=layout[key];
    if(layout.hidden)panel.classList.add('hidden');
  }
}
function showPanel(id) {
  const panel=$(id); if(!panel)return;
  panel.classList.remove('hidden');panel.style.zIndex=String(50+Date.now()%1000);
  document.querySelectorAll('.nav-item').forEach(btn=>btn.classList.toggle('active',btn.dataset.panel===id));
  savePanelLayout();
}
function hidePanel(panel) { panel.classList.add('hidden');savePanelLayout(); }
document.querySelectorAll('.nav-item').forEach(btn=>btn.addEventListener('click',()=>showPanel(btn.dataset.panel)));
document.querySelectorAll('[data-action="close"],[data-action="hide"]').forEach(btn=>btn.addEventListener('click',()=>hidePanel(btn.closest('.panel'))));
document.querySelectorAll('[data-action="pin"]').forEach(btn=>btn.addEventListener('click',()=>{const p=btn.closest('.panel');p.dataset.pinned=p.dataset.pinned==='true'?'false':'true';btn.style.color=p.dataset.pinned==='true'?'#d0a6ff':'';toast(p.dataset.pinned==='true'?'Панель закреплена в рабочей области.':'Закрепление панели снято.');}));
$('toggleAllPanelsBtn').addEventListener('click',()=>{document.querySelectorAll('.panel').forEach(p=>p.classList.remove('hidden'));toast('Все панели показаны.');savePanelLayout();});

function updateOpacity(value) {
  settings.opacity=Number(value);$('windowOpacity').value=value;$('footerOpacity').value=value;$('windowOpacityOut').textContent=`${value}%`;$('footerOpacityOut').textContent=`${value}%`;
  if(window.twitchBridge?.setOpacity) window.twitchBridge.setOpacity(Number(value)/100).catch(()=>{});
  saveSettings();
}
$('windowOpacity').addEventListener('input',e=>updateOpacity(e.target.value));$('footerOpacity').addEventListener('input',e=>updateOpacity(e.target.value));
$('alwaysOnTopToggle').addEventListener('change',e=>{settings.alwaysOnTop=e.target.checked;window.twitchBridge?.setAlwaysOnTop(e.target.checked);saveSettings();toast(e.target.checked?'Окно закреплено поверх остальных.':'Режим Always on Top выключен.');});
$('streamerSendToggle').addEventListener('change',e=>{settings.streamerSend=e.target.checked;if(settings.mode==='streamer')setMode('streamer');saveSettings();});
$('saveLayoutToggle').addEventListener('change',e=>{settings.saveLayout=e.target.checked;saveSettings();});
$('densitySelect').addEventListener('change',e=>{settings.density=e.target.value;applyDensity();saveSettings();});
$('timestampsToggle').addEventListener('change',e=>{settings.timestamps=e.target.checked;renderMessages();saveSettings();});
$('animationsToggle').addEventListener('change',e=>{settings.animations=e.target.checked;document.documentElement.classList.toggle('no-animations',!settings.animations);saveSettings();applyAppearance();});
$('modeSelect').addEventListener('change',e=>setMode(e.target.value));

async function startTwitchAuth() {
  const id=$('clientIdInput').value.trim();
  if(!id){showPanel('settingsPanel');toast('Сначала введите Twitch Client ID.',true);return;}
  if(!window.twitchBridge?.startAuth){toast('OAuth доступен только в desktop-сборке приложения.',true);return;}
  try { await window.twitchBridge.saveClientId(id); const result=await window.twitchBridge.startAuth(id);toast(`Открылось окно Twitch. Добавьте Redirect URI: ${result.redirectUri}`); }
  catch(error){toast(error.message||'Не удалось начать авторизацию.',true);}
}
$('loginTwitchBtn').addEventListener('click',startTwitchAuth);
$('importTokenBtn').addEventListener('click',async()=>{const id=$('clientIdInput').value.trim();const token=$('manualTokenInput').value.trim();if(!id){toast('Сначала укажите Twitch Client ID.',true);return;}if(!token){toast('Вставьте OAuth Access Token.',true);return;}try{await window.twitchBridge.saveClientId(id);const result=await window.twitchBridge.importToken(token);$('manualTokenInput').value='';twitchStatus={...twitchStatus,...result,connected:true};setAccountStatus();toast(`Токен подтверждён. Подключён ${result.user?.name||result.user?.login||'Twitch'}.`);}catch(error){toast(error.message||'Не удалось проверить токен.',true);}});
$('clearTokenInputBtn').addEventListener('click',()=>{$('manualTokenInput').value='';$('manualTokenInput').focus();});
$('logoutTwitchBtn').addEventListener('click',async()=>{try{await window.twitchBridge?.logout();twitchStatus={connected:false};setAccountStatus();toast('Аккаунт отключён.');}catch(e){toast(e.message,true);}});
if(window.twitchBridge?.onAuthStatus) window.twitchBridge.onAuthStatus(data=>{
  if(data.error){toast(data.error,true);return;}
  if(data.connected){twitchStatus={...twitchStatus,...data,connected:true};$('accountName').textContent=data.user?.name||data.user?.login||twitchStatus.user?.name||'Twitch user';setAccountStatus();toast('Twitch аккаунт успешно подключён.');}
  else {twitchStatus={...twitchStatus,...data,connected:false};setAccountStatus();}
});
if(window.twitchBridge?.onChatStatus)window.twitchBridge.onChatStatus(setChatStatus);
if(window.twitchBridge?.onChatMessage)window.twitchBridge.onChatMessage(message=>{ const channelName=String(message.channel||activeChannel||'').toLowerCase(); if(!activeChannel || channelName===String(activeChannel).toLowerCase()) addMessage(message); const card=[...document.querySelectorAll('.multi-channel')].find(el=>String(el.dataset.channel||'').toLowerCase()===channelName); if(card){const line=document.createElement('div');line.className='multi-msg';line.innerHTML=`<b class='name-purple'>${escapeHtml(message.displayName||message.username)}:</b> ${renderMessageContent(message)}`;card.appendChild(line);while(card.querySelectorAll('.multi-msg').length>5)card.querySelector('.multi-msg').remove();} });

async function connectChannel() {
  const channel=$('channelInput').value.replace(/^#/,'').trim().toLowerCase();if(!channel){toast('Введите логин Twitch-канала.',true);return;}
  activeChannel=channel;
  if(!window.twitchBridge?.connectChannel){toast('Сейчас используется локальный демо-чат. Запустите desktop-сборку и подключите Twitch.',true);return;}
  try { const result=await window.twitchBridge.connectChannel(channel);activeChannel=result.login;$('chatTitle').textContent=`#${result.login}`;$('chatLiveText').textContent='Подключение EventSub…';toast(`Запрашиваю сообщения канала #${result.login}…`);await refreshEmotes(); warmEmoteCatalog(); }
  catch(error){toast(error.message||'Не удалось подключиться к каналу.',true);}
}
$('connectChannelBtn').addEventListener('click',connectChannel);
$('channelInput').addEventListener('keydown',e=>{if(e.key==='Enter')connectChannel();});
$('sendBtn').addEventListener('click',sendMessage);
$('messageInput').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();sendMessage();}});
$('messageInput').addEventListener('input',()=>{$('charCount').textContent=`${$('messageInput').value.length} / 500`;});
async function sendMessage() {
  const text=$('messageInput').value.trim();if(!text)return;
  if(settings.mode==='streamer'&&!settings.streamerSend){toast('Отправка отключена в Streamer Mode. Включите её в настройках.',true);return;}
  if(twitchStatus.connected && window.twitchBridge?.sendMessage && activeChannel){
    try { const result=await window.twitchBridge.sendMessage(activeChannel,text);if(result?.data?.[0]?.is_sent===false)toast('Twitch не отправил сообщение. Проверьте ограничения чата.',true);else toast('Сообщение отправлено.'); }
    catch(error){toast(error.message||'Ошибка отправки сообщения.',true);return;}
  } else {
    addMessage({id:`local-${Date.now()}`,username:twitchStatus.user?.name||'You',displayName:twitchStatus.user?.name||'You',text,color:'#c49aff',badges:['✦'],timestamp:new Date().toISOString()},true);
  }
  $('messageInput').value='';$('charCount').textContent='0 / 500';
}
$('chatClearLocalBtn').addEventListener('click',()=>{messages=[];renderMessages();toast('Локальный список сообщений очищен.');});
$('openEmotesBtn').addEventListener('click',()=>showPanel('emotePanel'));
$('quickGiftBtn').addEventListener('click',()=>{insertText('💜 ');});
$('chatFilterBtn').addEventListener('click',()=>{
  const f=settings.localFilters||{};
  modal('Локальные фильтры чата',`<label class="extra-label">Скрытые слова · по одному на строку<textarea id="filterTermsInput" class="text-field" style="height:96px;padding:8px">${escapeHtml((f.blockedTerms||[]).join('\n'))}</textarea></label><label class="check-line"><input id="filterLinksToggle" type="checkbox" ${f.hideLinks?'checked':''}/> Скрывать ссылки</label><label class="check-line"><input id="filterRepeatedToggle" type="checkbox" ${f.blockRepeated!==false?'checked':''}/> Скрывать повторяющийся спам</label><p class="muted-note">Фильтры скрывают сообщения только в этом приложении; они не удаляют сообщения на Twitch.</p>`,[{label:'Сбросить',onClick:()=>{settings.localFilters={blockedTerms:[],blockedUsers:[],hideLinks:false,blockRepeated:true};saveSettings();closeModal();renderMessages();}},{label:'Сохранить',class:'btn-primary',onClick:()=>{settings.localFilters||={blockedTerms:[],blockedUsers:[],hideLinks:false,blockRepeated:true};settings.localFilters.blockedTerms=$('filterTermsInput').value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);settings.localFilters.hideLinks=$('filterLinksToggle').checked;settings.localFilters.blockRepeated=$('filterRepeatedToggle').checked;saveSettings();closeModal();renderMessages();toast('Локальные фильтры сохранены.');}}]);
});
$('chatUsersBtn').addEventListener('click',()=>toast(twitchStatus.connected?'Список участников можно подключить через Helix Get Chatters с правами модератора.':'Список участников доступен после подключения Twitch.'));
function insertText(text) { const input=$('messageInput');const start=input.selectionStart,end=input.selectionEnd;input.value=input.value.slice(0,start)+text+input.value.slice(end);input.focus();input.selectionStart=input.selectionEnd=start+text.length;$('charCount').textContent=`${input.value.length} / 500`; }

async function doModeration(action, extra = {}) {
  const m=activeMessage;
  if(!twitchStatus.connected || !window.twitchBridge?.moderate){toast('Модерация требует подключённого Twitch-аккаунта.',true);return;}
  if(!activeChannel){toast('Сначала подключитесь к каналу.',true);return;}
  if(action==='timeout'||action==='ban'||action==='warn'){
    const userId=m?.userId;
    if(!userId){toast('Для демо-сообщения неизвестен Twitch User ID. Выберите реальное сообщение из подключённого чата.',true);return;}
    modal(action==='timeout'?'Временный тайм-аут':action==='warn'?'Предупредить пользователя':'Заблокировать пользователя',`<p>Пользователь: <b>${escapeHtml(m.displayName||m.username)}</b></p><label class="extra-label">${action==='timeout'?'Длительность (секунды)':'Причина'}<input id="modDurationOrReason" class="text-field" value="${action==='timeout'?'600':''}" placeholder="Причина"/></label>`,[{label:'Отмена',onClick:closeModal},{label:'Подтвердить',class:'btn-primary',onClick:async()=>{const v=$('modDurationOrReason').value;closeModal();try{const payload = action==='timeout' ? {userId,duration:Number(v)||600,channel:m?.channel||activeChannel} : {userId,reason:v||'Модерация через Twitch Chat Studio',channel:m?.channel||activeChannel}; await window.twitchBridge.moderate(action,payload);toast(action==='timeout'?'Timeout применён.':action==='warn'?'Предупреждение отправлено.':'Пользователь заблокирован.');}catch(e){toast(e.message,true);}}}]);return;
  }
  if(action==='delete' && !m?.id?.startsWith('demo-') && !m?.id?.startsWith('local-') && !m?.isNotice){
    // Real Twitch message ID is carried in the message event.
  } else if(action==='delete' && (!m?.id || m.id.startsWith('demo-')||m.id.startsWith('local-'))){toast('Это демонстрационное сообщение: у него нет Twitch Message ID.',true);return;}
  try { if(action==='delete' && m?.isNotice) throw new Error('Системное уведомление нельзя удалить через этот клиент.'); await window.twitchBridge.moderate(action,{messageId:m?.id,channel:action==='clear'?activeChannel:(m?.channel||activeChannel)});toast(action==='delete'?'Сообщение удалено.':action==='clear'?'Чат очищен.':'Действие выполнено.'); }
  catch(error){toast(error.message||'Ошибка модерации.',true);}
}
document.querySelectorAll('[data-modaction]').forEach(btn=>btn.addEventListener('click',()=>{
  const action=btn.dataset.modaction;
  if(action==='clear') modal('Очистить чат','<p>Удалить все сообщения из чата Twitch? Это действие будет выполнено через Twitch API и может быть необратимым.</p>',[{label:'Отмена',onClick:closeModal},{label:'Очистить чат',class:'btn-primary',onClick:()=>{closeModal();doModeration('clear');}}]);
  else if(action==='delete'){if(!activeMessage)toast('Сначала нажмите правой кнопкой на сообщение.',true);else doModeration('delete');}
  else if(action==='timeout'||action==='ban'){if(!activeMessage)toast('Сначала выберите сообщение пользователя правой кнопкой.',true);else doModeration(action);}
}));
async function updateChatSettings(payload) { try { await window.twitchBridge.moderate('chat-settings',payload);toast('Настройки чата обновлены.'); } catch(e){toast(e.message||'Не удалось изменить настройку чата.',true);} }
$('slowModeToggle').addEventListener('change',e=>updateChatSettings({slow_mode:e.target.checked,slow_mode_wait_time:30}));
$('followerModeToggle').addEventListener('change',e=>updateChatSettings({follower_mode:e.target.checked,follower_mode_duration:0}));
$('subscriberModeToggle').addEventListener('change',e=>updateChatSettings({subscriber_mode:e.target.checked}));
$('emoteModeToggle').addEventListener('change',e=>updateChatSettings({emote_mode:e.target.checked}));
$('shieldModeToggle').addEventListener('change',async e=>{try{await window.twitchBridge.moderate('shield',{enabled:e.target.checked});toast('Shield Mode обновлён.');}catch(err){toast(err.message,true);}});
$('openTwitchSettingsBtn').addEventListener('click',()=>showPanel('settingsPanel'));

document.querySelectorAll('.moderation-tab').forEach(btn=>btn.addEventListener('click',()=>{
  currentModTab=btn.dataset.modtab;document.querySelectorAll('.moderation-tab').forEach(b=>b.classList.toggle('active',b===btn));
  if(currentModTab==='actions')$('moderationContent').innerHTML=`<div class="mod-action-grid"><button class="mod-action" data-modaction="timeout"><span>◷</span><b>Timeout</b><small>10 минут</small></button><button class="mod-action danger" data-modaction="ban"><span>⊘</span><b>Ban</b><small>Навсегда</small></button><button class="mod-action" data-modaction="delete"><span>⌫</span><b>Удалить</b><small>Сообщение</small></button><button class="mod-action" data-modaction="clear"><span>▤</span><b>Очистить</b><small>Чат</small></button></div><div class="mod-toggles"><label><span>Slow Mode</span><input type="checkbox" id="slowModeToggle2"/></label><label><span>Follower Mode</span><input type="checkbox" id="followerModeToggle2"/></label><label><span>Subscriber Mode</span><input type="checkbox" id="subscriberModeToggle2"/></label><label><span>Emote Only</span><input type="checkbox" id="emoteModeToggle2"/></label><label><span>Shield Mode</span><input type="checkbox" id="shieldModeToggle2"/></label></div>`;
  else if(currentModTab==='filters') { const f=settings.localFilters||{}; $('moderationContent').innerHTML=`<div class="settings-scroll"><h3>Фильтры сообщений</h3><label class="setting-line">Скрывать ссылки <input type="checkbox" id="modHideLinks" ${f.hideLinks?'checked':''}/></label><label class="setting-line">Фильтровать повторяющийся спам <input type="checkbox" id="modBlockRepeated" ${f.blockRepeated!==false?'checked':''}/></label><label class="extra-label">Заблокированные слова · по одному на строку<textarea id="modBlockedTerms" class="text-field" style="height:75px;padding:8px">${escapeHtml((f.blockedTerms||[]).join('\n'))}</textarea></label><label class="extra-label">Скрытые пользователи<input id="modBlockedUsers" class="text-field" value="${escapeHtml((f.blockedUsers||[]).join(', '))}" placeholder="логин или Twitch ID через запятую"/></label><button class="btn btn-primary btn-small" id="saveLocalFiltersBtn">Сохранить фильтры</button><p class="muted-note">Локальные фильтры влияют только на отображение в этом клиенте.</p></div>`; $('saveLocalFiltersBtn').addEventListener('click',()=>{settings.localFilters={blockedTerms:$('modBlockedTerms').value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean),blockedUsers:$('modBlockedUsers').value.split(',').map(x=>x.trim().toLowerCase()).filter(Boolean),hideLinks:$('modHideLinks').checked,blockRepeated:$('modBlockRepeated').checked};saveSettings();renderMessages();toast('Фильтры сохранены.');}); }
  else if(currentModTab==='bans')$('moderationContent').innerHTML=`<div class="settings-scroll"><h3>Управление блокировками</h3><button class="btn btn-secondary btn-small" id="loadBansBtn">Загрузить список банов</button><div id="bansList" class="mod-list"><p class="muted-note">Список будет получен из Twitch API при наличии прав модератора.</p></div></div>`;
  else $('moderationContent').innerHTML=`<div class="settings-scroll"><h3>Заявки на разбан</h3><button class="btn btn-secondary btn-small" id="loadUnbanBtn">Загрузить ожидающие заявки</button><div id="unbanList" class="mod-list"><p class="muted-note">Запросите список заявок канала.</p></div></div>`;
  $('moderationContent').querySelector('#loadBansBtn')?.addEventListener('click', async()=>{try{const result=await window.twitchBridge.getBannedUsers();$('bansList').innerHTML=(result.data||[]).map(b=>`<div class="moderation-list-row"><span><b>${escapeHtml(b.user_name||b.user_login)}</b><small>${escapeHtml(b.reason||'Без причины')}</small></span><button class="text-btn" data-unban-user="${escapeHtml(b.user_id)}">Снять бан</button></div>`).join('')||'<p class="muted-note">Банов не найдено.</p>';$('bansList').querySelectorAll('[data-unban-user]').forEach(btn=>btn.addEventListener('click',async()=>{try{await window.twitchBridge.moderate('unban',{userId:btn.dataset.unbanUser,channel:activeChannel});btn.closest('.moderation-list-row').remove();toast('Бан снят.');}catch(e){toast(e.message,true);}}));}catch(e){toast(e.message,true);}});
  $('moderationContent').querySelector('#loadUnbanBtn')?.addEventListener('click', async()=>{try{const result=await window.twitchBridge.getUnbanRequests('pending');$('unbanList').innerHTML=(result.data||[]).map(r=>`<div class="moderation-list-row"><span><b>${escapeHtml(r.user_name)}</b><small>${escapeHtml(r.text||'')}</small></span><button class="text-btn" data-resolve-unban="${escapeHtml(r.id)}" data-status="approved">Одобрить</button><button class="text-btn danger-text" data-resolve-unban="${escapeHtml(r.id)}" data-status="denied">Отклонить</button></div>`).join('')||'<p class="muted-note">Ожидающих заявок нет.</p>';$('unbanList').querySelectorAll('[data-resolve-unban]').forEach(btn=>btn.addEventListener('click',async()=>{try{await window.twitchBridge.resolveUnbanRequest(btn.dataset.resolveUnban,btn.dataset.status);btn.closest('.moderation-list-row').remove();toast('Заявка обработана.');}catch(e){toast(e.message,true);}}));}catch(e){toast(e.message,true);}});
  $('moderationContent').querySelectorAll('[data-modaction]').forEach(b=>b.addEventListener('click',()=>{const action=b.dataset.modaction;if(action==='clear')modal('Очистить чат','<p>Удалить сообщения из активного Twitch-чата?</p>',[{label:'Отмена',onClick:closeModal},{label:'Очистить',class:'btn-primary',onClick:()=>{closeModal();doModeration('clear');}}]);else if(!activeMessage)toast('Сначала выберите сообщение пользователя правым кликом.',true);else doModeration(action);}));
  $('moderationContent').querySelectorAll('.mod-toggles input').forEach(toggle=>toggle.addEventListener('change',e=>{const id=e.target.id;if(id.includes('slow'))updateChatSettings({slow_mode:e.target.checked,slow_mode_wait_time:30});else if(id.includes('follower'))updateChatSettings({follower_mode:e.target.checked,follower_mode_duration:0});else if(id.includes('subscriber'))updateChatSettings({subscriber_mode:e.target.checked});else if(id.includes('emote'))updateChatSettings({emote_mode:e.target.checked});else if(id.includes('shield'))window.twitchBridge.moderate('shield',{enabled:e.target.checked}).then(()=>toast('Shield Mode обновлён.')).catch(err=>toast(err.message,true));}));
}));

const emojiSet = ['💜','✨','🔥','😂','😭','❤️','👀','👏','🎉','😎','🐱','🚀','🥹','💀','😍','🤔','💯','🙏','🥳','🫶','💅','⚡','🌸','🦄','👑','💎','🧡','😈','🍿','🎮'];
const demoEmotes = {
  twitch: ['Kappa','PogChamp','LUL','HeyGuys','SeemsGood','Kreygasm','VoHiYo','BibleThump','NotLikeThis','CoolCat','4Head','ResidentSleeper'],
  bttv: ['pepeLaugh','OMEGALUL','monkaS','PepeHands','FeelsBadMan','FeelsGoodMan','HYPERS','catJAM','KEKW','Sadge'],
  '7tv': ['geeked','Aware','PauseChamp','Clueless','GIGACHAD','Prayge','PeepoHappy','geez','YEP','HUH'],
  ffz: ['FeelsWeirdMan','EZ','WeirdChamp','FeelsOkayMan','POGGERS','blobDance','SourPls','LULW','5Head'], emoji: emojiSet
};
function normalizeEmote(e, provider) {
  if (provider==='7tv') return {name:e.name||e.data?.name,id:e.id,url:e.data?.host?.url?`https:${e.data.host.url}/${e.data.host.files?.find(f=>f.name==='2x.webp')?.name||'2x.webp'}`:`https://cdn.7tv.app/emote/${e.id}/2x.webp`,provider};
  if (provider==='bttv') return {name:e.code,id:e.id,url:`https://cdn.betterttv.net/emote/${e.id}/2x`,provider};
  if (provider==='ffz') { const raw=e.urls?.['2']||e.urls?.['1']; return {name:e.name,id:String(e.id),url:raw?(raw.startsWith('//')?'https:'+raw:raw.startsWith('/')?'https://cdn.frankerfacez.com'+raw:raw):'',provider}; }
  if (provider==='twitch') return {name:e.name,id:e.id,url:`https://static-cdn.jtvnw.net/emoticons/v2/${e.id}/default/dark/2.0`,provider};
  return e;
}
async function fetchProviderEmotes(provider) {
  const channel=$('channelInput').value.replace(/^#/,'').trim().toLowerCase();
  const out=[];
  if (provider !== 'twitch' && provider !== 'emoji' && settings.enabledProviders?.[provider] === false) return [];
  let targetChannelInfo = null;
  if (twitchStatus.connected && channel && window.twitchBridge?.getChannelInfo) { try { targetChannelInfo = await window.twitchBridge.getChannelInfo(channel); } catch {} }
  if(provider==='emoji')return emojiSet.map((name,i)=>({name,id:`emoji-${i}`,emoji:name,provider}));
  if(provider==='twitch') {
    if(!twitchStatus.connected||!window.twitchBridge?.getGlobalEmotes)return demoEmotes.twitch.map((name,i)=>({name,id:`demo-t-${i}`,emoji:['Kappa','PogChamp','LUL','HeyGuys'][i%4]==='Kappa'?'😏':['🔥','🤣','👋'][i%3],provider}));
    const global=await window.twitchBridge.getGlobalEmotes();(global.data||[]).forEach(e=>out.push(normalizeEmote(e,'twitch')));
    try { const channelData=await window.twitchBridge.getChannelEmotes(channel);(channelData.data||[]).forEach(e=>out.push(normalizeEmote(e,'twitch'))); } catch {}
    return out;
  }
  if(provider==='7tv') {
    const global=await fetch('https://7tv.io/v3/emote-sets/global').then(r=>r.ok?r.json():Promise.reject(new Error('7TV API недоступен')));
    (global.emotes||[]).forEach(e=>out.push(normalizeEmote(e,'7tv')));
    if(targetChannelInfo?.id){try{const user=await fetch(`https://7tv.io/v3/users/twitch/${targetChannelInfo.id}`).then(r=>r.ok?r.json():null);(user?.emote_set?.emotes||[]).forEach(e=>out.push(normalizeEmote(e,'7tv')));}catch{}}
    return out;
  }
  if(provider==='bttv') {
    const global=await fetch('https://api.betterttv.net/3/cached/emotes/global').then(r=>r.ok?r.json():Promise.reject(new Error('BTTV API недоступен')));
    global.forEach(e=>out.push(normalizeEmote(e,'bttv')));
    if(targetChannelInfo?.id){try{const user=await fetch(`https://api.betterttv.net/3/cached/users/twitch/${targetChannelInfo.id}`).then(r=>r.ok?r.json():null);[...(user?.channelEmotes||[]),...(user?.sharedEmotes||[])].forEach(e=>out.push(normalizeEmote(e,'bttv')));}catch{}}
    return out;
  }
  if(provider==='ffz') {
    const global=await fetch('https://api.frankerfacez.com/v1/set/global').then(r=>r.ok?r.json():Promise.reject(new Error('FFZ API недоступен')));
    const ids=global.default_sets||[];
    for(const id of ids.slice(0,3)){try{const set=await fetch(`https://api.frankerfacez.com/v1/set/${id}`).then(r=>r.ok?r.json():null);(set?.set?.emoticons||[]).forEach(e=>out.push(normalizeEmote(e,'ffz')));}catch{}}
    if(channel){try{const room=await fetch(`https://api.frankerfacez.com/v1/room/${encodeURIComponent(channel)}`).then(r=>r.ok?r.json():null);if(room?.room?.set){const set=await fetch(`https://api.frankerfacez.com/v1/set/${room.room.set}`).then(r=>r.ok?r.json():null);(set?.set?.emoticons||[]).forEach(e=>out.push(normalizeEmote(e,'ffz')));}}catch{}}
    return out;
  }
  return out;
}
async function loadEmotes(provider=currentProvider) {
  currentProvider=provider; const grid=$('emoteGrid');grid.innerHTML='<div class="loading-emotes">Загрузка эмоутов…</div>';
  try {
    emotes=await fetchProviderEmotes(provider);
    emoteCatalog[provider]=emotes;
    const list=filterEmotes();renderEmoteGrid(list);
    $('emoteSourceInfo').textContent=`${emotes.length} эмоутов · ${provider.toUpperCase()}`;
  } catch(error) {
    emotes=demoEmotes[provider]?.map((name,i)=>({name,id:`demo-${provider}-${i}`,emoji:['🐸','😺','💜','😂','✨','😎'][i%6],provider}))||[];
    renderEmoteGrid(filterEmotes());$('emoteSourceInfo').textContent=`Демо-набор · ${provider.toUpperCase()}`;toast(`${provider.toUpperCase()}: ${error.message}. Показан демонстрационный набор.`,true);
  }
}
function emoteFavoriteKey(e) { return `${e.provider || currentProvider}:${e.name}`; }
function filterEmotes() {
  const query=$('emoteSearch').value.toLowerCase();
  return emotes.filter(e=>(!query||e.name?.toLowerCase().includes(query))&&(!settings.favoritesOnly||favorites.has(emoteFavoriteKey(e))||favorites.has(e.name)));
}
function renderEmoteGrid(list) {
  $('emoteGrid').innerHTML=list.slice(0,250).map(e=>{const favorite=favorites.has(emoteFavoriteKey(e))||favorites.has(e.name);return `<div class="emote-card"><button class="emote-item" data-emote-name="${escapeHtml(e.name)}" title="${escapeHtml(e.name)}">${e.url?`<img src="${escapeHtml(e.url)}" loading="lazy" alt="${escapeHtml(e.name)}"/>`:`<span class="emote-emoji">${escapeHtml(e.emoji||'✨')}</span>`}<small>${escapeHtml(e.name)}</small></button><button class="emote-favorite ${favorite?'active':''}" data-favorite-name="${escapeHtml(e.name)}" data-favorite-provider="${escapeHtml(e.provider||currentProvider)}" title="В избранное">${favorite?'★':'☆'}</button></div>`;}).join('') || '<div class="empty-emotes">Ничего не найдено</div>';
  $('emoteGrid').querySelectorAll('.emote-item').forEach(btn=>btn.addEventListener('click',()=>insertText(`${btn.dataset.emoteName} `)));
  $('emoteGrid').querySelectorAll('[data-favorite-name]').forEach(btn=>btn.addEventListener('click',()=>{const key=`${btn.dataset.favoriteProvider}:${btn.dataset.favoriteName}`;if(favorites.has(key))favorites.delete(key);else favorites.add(key);localStorage.setItem('tcs-favorites',JSON.stringify([...favorites]));renderEmoteGrid(filterEmotes());}));
}
async function warmEmoteCatalog() {
  const providers=['twitch',...(settings.enabledProviders?.bttv?['bttv']:[]),...(settings.enabledProviders?.['7tv']?['7tv']:[]),...(settings.enabledProviders?.ffz?['ffz']:[])];
  await Promise.allSettled(providers.map(async provider=>{try{emoteCatalog[provider]=await fetchProviderEmotes(provider);}catch{}}));
  applyAppearance();
}

async function refreshEmotes() { await loadEmotes(currentProvider); }
document.querySelectorAll('.provider-tab').forEach(btn=>btn.addEventListener('click',()=>{currentProvider=btn.dataset.provider;document.querySelectorAll('.provider-tab').forEach(b=>b.classList.toggle('active',b===btn));settings.provider=currentProvider;settings.favoritesOnly=false;$('favoritesToggle').textContent='☆ Избранное';saveSettings();loadEmotes(currentProvider);}));
$('emoteSearch').addEventListener('input',()=>renderEmoteGrid(filterEmotes()));$('refreshEmotesBtn').addEventListener('click',()=>loadEmotes(currentProvider));
$('favoritesToggle').addEventListener('click',()=>{settings.favoritesOnly=!settings.favoritesOnly;$('favoritesToggle').textContent=settings.favoritesOnly?'★ Все эмоуты':'☆ Избранное';renderEmoteGrid(filterEmotes());});

$('addMultiChannelBtn').addEventListener('click',addMultiChannel);$('addMultiChannelBtn2').addEventListener('click',addMultiChannel);
function addMultiChannel() { modal('Добавить канал в Multi-Chat','<p>Введите Twitch-логин дополнительного канала.</p><input class="text-field" id="newMultiChannelInput" placeholder="например: shroud"/>',[{label:'Отмена',onClick:closeModal},{label:'Добавить',class:'btn-primary',onClick:async()=>{const channel=$('newMultiChannelInput').value.trim().replace(/^#/,'').toLowerCase();closeModal();if(!channel)return;addMultiChannelCard(channel);if(twitchStatus.connected&&window.twitchBridge?.connectChannel){try{await window.twitchBridge.connectChannel(channel,false);toast(`Подключён канал #${channel}`);}catch(e){toast(e.message,true);}}else toast(`Канал #${channel} добавлен как демонстрационная колонка.`);}}]); }
function addMultiChannelCard(channel) {
  const existing=[...document.querySelectorAll('.multi-channel')].find(el=>String(el.dataset.channel||'').toLowerCase()===channel.toLowerCase());
  if(existing)return existing;
  const node=document.createElement('div');node.className='multi-channel';node.dataset.channel=channel;node.innerHTML=`<div class="multi-channel-head"><span class="tiny-dot off"></span><b>${escapeHtml(channel)}</b><small>Добавлен</small><button class="icon-btn subtle remove-multi" title="Убрать">×</button></div><div class="multi-msg muted-note">Ожидание сообщений…</div>`;
  $('multiChannels').appendChild(node);
  node.querySelector('.remove-multi').addEventListener('click',e=>{e.stopPropagation();node.remove();});
  node.addEventListener('dblclick',async()=>{try{const result=await window.twitchBridge?.connectChannel(channel,true);if(result){activeChannel=result.login;$('channelInput').value=result.login;$('chatTitle').textContent=`#${result.login}`;toast(`Основной чат переключён на #${result.login}`);}}catch(e){toast(e.message,true);}});
  return node;
}

$('applyPresetBtn').addEventListener('click',()=>{if(selectedPreset==='streamer'){$('applyStreamerStyleBtn').click();}else{$('applyMyStyleBtn').click();makePreset('violet');}toast(`Пресет ${selectedPreset==='streamer'?'Streamer':'Viewer'} применён.`);});
document.querySelectorAll('.preset-card').forEach(btn=>btn.addEventListener('click',()=>{selectedPreset=btn.dataset.preset;document.querySelectorAll('.preset-card').forEach(b=>b.classList.toggle('selected',b===btn));}));
function renderCustomThemes() {
  const list=$('customThemeList'); if(!list)return;
  list.innerHTML=settings.themes.map((theme,index)=>`<div class="custom-theme-row"><div><b>${escapeHtml(theme.name)}</b><small>Сохранённая тема</small></div><button class="text-btn" data-theme-apply="${index}">Применить</button><button class="text-btn danger-text" data-theme-delete="${index}">×</button></div>`).join('') || '<div class="custom-theme-empty">Сохранённых пользовательских тем пока нет.</div>';
  list.querySelectorAll('[data-theme-apply]').forEach(btn=>btn.addEventListener('click',()=>{const theme=settings.themes[Number(btn.dataset.themeApply)];if(!theme)return;settings.styles=structuredClone(theme.styles);settings.activeTheme=theme.name;settings.backgroundImage=theme.backgroundImage||'';settings.appBackgroundImage=theme.appBackgroundImage||'';settings.fontFamily=theme.fontFamily||'Inter';settings.customCss=theme.customCss||'';applyAppearance();syncEditorFromState();saveSettings();toast(`Тема «${theme.name}» применена.`);}));
  list.querySelectorAll('[data-theme-delete]').forEach(btn=>btn.addEventListener('click',()=>{settings.themes.splice(Number(btn.dataset.themeDelete),1);saveSettings();renderCustomThemes();}));
}
$('exportThemeBtn').addEventListener('click',()=>{const payload={app:'Twitch Chat Studio',version:1,name:settings.activeTheme,settings:{styles:settings.styles,backgroundImage:settings.backgroundImage,messageBubbleImage:settings.messageBubbleImage,usernamePlateImage:settings.usernamePlateImage,appBackgroundImage:settings.appBackgroundImage,fontFamily:settings.fontFamily,usernameFont:settings.usernameFont,messageFont:settings.messageFont,customCss:settings.customCss}};const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`tcs-${settings.activeTheme.toLowerCase().replace(/\s+/g,'-')}.json`;a.click();URL.revokeObjectURL(url);toast('Тема экспортирована в JSON.');});
$('importThemeBtn').addEventListener('click',()=>$('importThemeInput').click());
$('importThemeInput').addEventListener('change',async e=>{const file=e.target.files[0];if(!file)return;try{const data=JSON.parse(await file.text());const imported=data.settings||data;settings.styles=mergeDeep(settings.styles,imported.styles||{});for(const key of ['backgroundImage','messageBubbleImage','usernamePlateImage','appBackgroundImage','fontFamily','usernameFont','messageFont','customCss'])if(imported[key]!==undefined)settings[key]=imported[key];settings.activeTheme=data.name||'Imported Theme';applyAppearance();syncEditorFromState();saveSettings();toast('Тема импортирована.');}catch(err){toast('Не удалось прочитать файл темы.',true);}e.target.value='';});
$('addWidgetBtn').addEventListener('click',()=>modal('Подключить внешний виджет',`<p>Укажите HTTPS-адрес веб-виджета. Он будет показан в изолированном iframe без доступа к API приложения.</p><input class="text-field" id="widgetUrlInput" placeholder="https://example.com/widget" value="${escapeHtml(settings.customWidgetUrl||'')}"/><p class="muted-note">Не все Twitch Extensions работают вне twitch.tv: расширения, которым нужен Twitch Extension Helper/родительский контекст, требуют отдельного адаптера.</p>`,[{label:'Убрать виджет',onClick:()=>{settings.customWidgetUrl='';saveSettings();renderCustomWidget();closeModal();}},{label:'Сохранить',class:'btn-primary',onClick:()=>{const value=$('widgetUrlInput').value.trim();let url;try{url=new URL(value);}catch{toast('Введите корректный HTTPS URL.',true);return;}if(url.protocol!=='https:'){toast('Разрешены только HTTPS-адреса.',true);return;}settings.customWidgetUrl=url.href;saveSettings();renderCustomWidget();closeModal();toast('Виджет подключён в изолированной панели.');}}]));
function renderCustomWidget(){const mount=$('customWidgetMount');if(!mount)return;if(!settings.customWidgetUrl){mount.innerHTML='<div class="muted-note">Здесь появится подключённый веб-виджет.</div>';return;}const frame=document.createElement('iframe');frame.src=settings.customWidgetUrl;frame.title='Custom Twitch Chat Widget';frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-forms');frame.referrerPolicy='no-referrer';frame.loading='lazy';mount.replaceChildren(frame);}

$('openObsOverlayBtn').addEventListener('click',async()=>{try{const result=await window.twitchBridge?.openObsOverlay();$('obsOverlayStatus').textContent=`Окно overlay открыто · ${result?.url||'http://127.0.0.1:17564/overlay'}`;toast('OBS Overlay открыт.');}catch(e){toast(e.message||'Не удалось открыть overlay.',true);}});
$('copyObsUrlBtn').addEventListener('click',async()=>{const url=await window.twitchBridge?.getOverlayUrl()||'http://127.0.0.1:17564/overlay';try{await navigator.clipboard.writeText(url);toast('URL OBS Browser Source скопирован.');}catch{modal('URL OBS Overlay',`<input class="text-field" id="obsUrlCopyField" value="${url}" readonly/>`,[{label:'Закрыть',class:'btn-primary',onClick:closeModal}]);$('obsUrlCopyField')?.select();}});
$('overlayClickThroughToggle').addEventListener('change',e=>{settings.overlayClickThrough=e.target.checked;window.twitchBridge?.setOverlayClickThrough(e.target.checked);saveSettings();});
$('helpBtn').addEventListener('click',()=>modal('Twitch Chat Studio · Beta','<p><b>Как начать:</b> подключите Twitch Client ID в Настройках, добавьте Redirect URI в Twitch Developer Console, авторизуйтесь и подключите канал.</p><p><b>Оформление:</b> выберите элемент, настройте его свойства, загрузите собственное изображение, сохраните тему или примените пресет стримера.</p><p><b>Панели:</b> их можно свободно перемещать за заголовок и менять размеры за правый нижний угол.</p><p class="muted-note">Текущий проект — функциональная desktop-бета. Для сборки EXE выполните npm install и npm run dist на Windows.</p>',[{label:'Понятно',class:'btn-primary',onClick:closeModal}]));
$('minBtn').addEventListener('click',()=>window.twitchBridge?.minimize());$('maxBtn').addEventListener('click',()=>window.twitchBridge?.maximize());$('closeBtn').addEventListener('click',()=>window.twitchBridge?.close());
$('openTwitchSettingsBtn').addEventListener('click',()=>showPanel('settingsPanel'));

function initialize() {
  const initialMulti=document.querySelectorAll('.multi-channel'); if(initialMulti[0]) initialMulti[0].dataset.channel='twitch'; if(initialMulti[1]) initialMulti[1].dataset.channel='pokimane';
  $('overlayClickThroughToggle').checked = settings.overlayClickThrough !== false;
  restorePanelLayout(); attachPanelBehavior();
  settings.profileStyles ||= {viewer:null,streamer:null};
  if(!settings.profileStyles.viewer && settings.selectedProfile==='viewer') settings.profileStyles.viewer=captureVisualProfile();
  $('modeSelect').value=settings.mode; $('alwaysOnTopToggle').checked=settings.alwaysOnTop; $('streamerSendToggle').checked=settings.streamerSend; $('saveLayoutToggle').checked=settings.saveLayout;
  $('densitySelect').value=settings.density; $('timestampsToggle').checked=settings.timestamps; $('animationsToggle').checked=settings.animations;
  $('windowOpacity').value=settings.opacity;$('footerOpacity').value=settings.opacity;$('windowOpacityOut').textContent=`${settings.opacity}%`;$('footerOpacityOut').textContent=`${settings.opacity}%`;
  $('streamerStylePreview').checked=settings.streamerStylePreview;
  for(const [id,key] of [['provider7tv','7tv'],['providerBttv','bttv'],['providerFfz','ffz']]){ $(id).checked=settings.enabledProviders[key]; $(id).addEventListener('change',e=>{settings.enabledProviders[key]=e.target.checked;saveSettings();if(currentProvider===key){if(e.target.checked)loadEmotes(key);else{$('emoteGrid').innerHTML='<div class="empty-emotes">Источник отключён</div>';emotes=[];}}if(e.target.checked)warmEmoteCatalog();else delete emoteCatalog[key];}); }
  setMode(settings.mode); applyAppearance(); syncEditorFromState(); showAppearanceTab('elements'); renderCustomThemes(); renderCustomWidget(); renderMessages(); setAccountStatus(); updateThemeStatus(); updateOpacity(settings.opacity); if(settings.alwaysOnTop) window.twitchBridge?.setAlwaysOnTop(true);
  if(window.twitchBridge?.getStatus){window.twitchBridge.getStatus().then(data=>{twitchStatus={...twitchStatus,...data};setAccountStatus();if(data.connected&&data.user)toast(`Добро пожаловать, ${data.user.name||data.user.login}!`);}).catch(()=>{});}
  loadEmotes(settings.provider||'twitch');
  warmEmoteCatalog();
}
initialize();
