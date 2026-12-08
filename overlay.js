(() => {
  const root = document.documentElement;
  const container = document.getElementById('overlayMessages');
  let socket;
  let styleConfig = {};
  let maxMessages = 12;
  let messageCount = 0;
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function alpha(hex, a) {
    const s = String(hex || '#000000').replace('#',''); if (!/^[\da-f]{6}$/i.test(s)) return hex;
    return `rgba(${parseInt(s.slice(0,2),16)},${parseInt(s.slice(2,4),16)},${parseInt(s.slice(4,6),16)},${a})`;
  }
  function applyStyle(config) {
    styleConfig = config || {};
    const styles = styleConfig.styles || {};
    const m = styles.message || {};
    const u = styles.username || {};
    const plate = styles.usernamePlate || {};
    const badge = styles.badge || {};
    const messageText = styles.messageText || {};
    root.style.setProperty('--bubble-a', alpha(m.fillColor || '#5426b6', (m.opacity ?? 90)/100));
    root.style.setProperty('--bubble-b', alpha(m.gradientEnabled ? (m.gradientColor || '#a56aff') : (m.fillColor || '#5426b6'), (m.opacity ?? 90)/100));
    root.style.setProperty('--txt', messageText.textColor || '#fff');
    root.style.setProperty('--radius', `${m.radius ?? 20}px`);
    root.style.setProperty('--pad', `${m.padding ?? 12}px`);
    root.style.setProperty('--font', `'${String(styleConfig.messageFont || styleConfig.fontFamily || 'Inter').replace(/['";]/g,'')}', 'Segoe UI', sans-serif`);
    root.style.setProperty('--glow', m.glowEnabled ? `0 0 ${m.glowStrength || 18}px ${alpha(m.gradientColor || '#a56aff', .38)}` : 'none');
    root.style.backgroundImage = styleConfig.backgroundImage ? `linear-gradient(${alpha((styles.chatBackground||{}).fillColor||'#0d0920',.18)},${alpha((styles.chatBackground||{}).fillColor||'#0d0920',.18)}),url("${styleConfig.backgroundImage}")` : 'none';
    root.style.backgroundSize = styleConfig.backgroundSize === 'tile' ? 'auto' : (styleConfig.backgroundSize || 'cover');
    root.style.backgroundPosition = styleConfig.backgroundPosition || 'center';
    root.style.backgroundRepeat = styleConfig.backgroundSize === 'tile' ? 'repeat' : 'no-repeat';
    root.style.backdropFilter = styleConfig.backgroundBlur ? `blur(${Math.min(20,Number(styleConfig.backgroundBlur))}px)` : 'none';
    maxMessages = styleConfig.maxMessages || 12;
    let dynamic = document.getElementById('overlayDynamicStyle');
    if (!dynamic) { dynamic = document.createElement('style'); dynamic.id='overlayDynamicStyle'; document.head.appendChild(dynamic); }
    const fontRules = (styleConfig.customFonts || []).map(f => `@font-face{font-family:'${String(f.name).replace(/['";]/g,'')}';src:url('${f.dataUrl}');font-display:swap}`).join('');
    const usernameFont = String(styleConfig.usernameFont || 'Inter').replace(/['";]/g,'');
    dynamic.textContent = `${fontRules}
      .overlay-nameplate{background:${alpha(plate.fillColor || '#171129',(plate.opacity ?? 94)/100)};color:${u.textColor || '#f4eaff'};font-size:${u.size || 11}px;font-family:'${usernameFont}', 'Segoe UI',sans-serif;padding:${plate.padding || 5}px;border-radius:${plate.radius || 7}px;${plate.borderEnabled?`border:${plate.borderWidth||1}px solid ${alpha(plate.gradientColor||'#b58cff',.55)};`:'border:0;'}${styleConfig.usernamePlateImage ? `background-image:linear-gradient(${alpha(plate.fillColor||'#171129',.16)},${alpha(plate.fillColor||'#171129',.16)}),url('${styleConfig.usernamePlateImage}');background-size:cover;background-position:center;` : ''}}
      .overlay-badges{color:${badge.textColor||'#d8baff'};font-size:${badge.size||12}px;text-shadow:${badge.glowEnabled?`0 0 ${badge.glowStrength||8}px ${badge.gradientColor||'#a56aff'}`:'none'}}
      .overlay-bubble{color:${messageText.textColor||'#fff'};font-size:${messageText.size||14}px;line-height:${styleConfig.lineHeight||1.4};${m.borderEnabled ? `border:${m.borderWidth||1}px solid ${alpha(m.gradientColor||'#b58cff',.65)};`:'border:0;'}${styleConfig.messageBubbleImage ? `background-image:linear-gradient(${alpha(m.fillColor || '#4a2498',.25)},${alpha(m.fillColor || '#4a2498',.25)}),url('${styleConfig.messageBubbleImage}');background-size:cover;background-position:center;` : ''}}
      .overlay-bubble img{width:${(styles.emote||{}).size||28}px;height:${(styles.emote||{}).size||28}px;object-fit:contain;vertical-align:middle}
    `;
  }
  function emoteText(text) {
    let html = esc(text || '');
    const list = (styleConfig.emotes || []).filter(e => e?.name && e?.url).sort((a,b) => b.name.length-a.name.length);
    for (const item of list) {
      const escapedName = String(item.name).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
      try { html = html.replace(new RegExp(`(^|\\s)(${escapedName})(?=$|\\s|[.,!?])`, 'g'), (_m, before, name) => `${before}<img src="${esc(item.url)}" alt="${esc(name)}" title="${esc(name)}"/>`); } catch {}
    }
    return html;
  }

  function renderMessage(message) {
    if (!message) return;
    const outer = document.createElement('article'); outer.className='overlay-message';
    if (message.isNotice) {
      outer.innerHTML = `<div class="overlay-notice">${esc(message.text || 'Событие чата')}</div>`;
    } else {
      const badges = Array.isArray(message.badges) ? message.badges.map(b => typeof b === 'string' ? b : (b.set_id === 'moderator' ? '◆' : b.set_id === 'broadcaster' ? '👑' : b.set_id === 'subscriber' ? '✦' : b.set_id === 'vip' ? '♛' : '')).filter(Boolean).slice(0,4) : [];
      if (message.isModerator) badges.push('◆');
      const time = message.timestamp ? new Date(message.timestamp).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}) : '';
      let text = emoteText(message.text || '');
      if (Array.isArray(message.fragments) && message.fragments.length) {
        text = message.fragments.map(f => f.type === 'emote' && f.emote?.id ? `<img src="https://static-cdn.jtvnw.net/emoticons/v2/${encodeURIComponent(f.emote.id)}/default/dark/2.0" alt="${esc(f.text)}"/>` : emoteText(f.text || '')).join('');
      }
      outer.innerHTML = `<div class="overlay-nameplate"><span class="overlay-badges">${badges.map(esc).join(' ')}</span><b>${esc(message.displayName || message.username || 'Viewer')}</b></div><div class="overlay-bubble"><span>${text}</span>${styleConfig.timestamps ? `<span class="overlay-time">${esc(time)}</span>` : ''}</div>`;
    }
    container.appendChild(outer);
    while (container.children.length > maxMessages) container.firstElementChild.remove();
  }
  function connect() {
    socket = new WebSocket('ws://127.0.0.1:17564/ws');
    socket.onmessage = event => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === 'init') { container.innerHTML=''; applyStyle(data.style); (data.messages || []).slice(-maxMessages).forEach(renderMessage); }
        if (data.type === 'style') applyStyle(data.style);
        if (data.type === 'message') renderMessage(data.message);
      } catch (e) { /* ignore malformed local overlay payloads */ }
    };
    socket.onclose = () => setTimeout(connect, 1800);
    socket.onerror = () => { try { socket.close(); } catch {} };
  }
  connect();
})();
