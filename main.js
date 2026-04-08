// main.js
const { app, BrowserWindow, shell } = require('electron');
const path = require('path');
const fs = require('fs');
let win;
let overlayHTML = '';

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 800,
    title: 'Discord',
    show: false,
    webPreferences: {
      contextIsolation: false,
      nodeIntegration: false
    }
  });
  
  win.loadURL('https://discord.com/app', {
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36'
  });
  
  win.once('ready-to-show', () => {
    win.show();
    overlayHTML = fs.readFileSync(path.join(__dirname, 'overlay.html'), 'utf8');
    injectObserver();
  });
  
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  
  win.webContents.on('did-navigate', () => {
    setTimeout(injectObserver, 500);
  });
}

function injectObserver() {
  const script = `
    (function() {
      console.log('[Overlay] Injection started');
      
      // Clean up old observer
      if (window.__discordOverlayObserver) {
        window.__discordOverlayObserver.disconnect();
      }
      
      // Global state
      window.__encryptionEnabled = window.__encryptionEnabled || false;
      window.__encryptionKey = 'bob';
      window.__messageObserver = null;
      
      // Simple XOR encryption
      function xorEncrypt(text, key) {
        let result = '';
        for (let i = 0; i < text.length; i++) {
          result += String.fromCharCode(text.charCodeAt(i) ^ key.charCodeAt(i % key.length));
        }
        return btoa(result); // Base64 encode
      }
      
      function xorDecrypt(encrypted, key) {
        try {
          const decoded = atob(encrypted);
          let result = '';
          for (let i = 0; i < decoded.length; i++) {
            result += String.fromCharCode(decoded.charCodeAt(i) ^ key.charCodeAt(i % key.length));
          }
          return result;
        } catch (e) {
          return null;
        }
      }
      
      // Intercept Discord's API calls to encrypt messages
      function interceptSend() {
        console.log('[Encrypt] Setting up API interception');
        
        // Patch XMLHttpRequest
        const originalXHROpen = XMLHttpRequest.prototype.open;
        const originalXHRSend = XMLHttpRequest.prototype.send;
        
        XMLHttpRequest.prototype.open = function(method, url, ...args) {
          this._url = url;
          this._method = method;
          return originalXHROpen.call(this, method, url, ...args);
        };
        
        XMLHttpRequest.prototype.send = function(data) {
          if (window.__encryptionEnabled && this._method === 'POST' && 
              this._url && this._url.includes('/messages') && !this._url.includes('/ack')) {
            try {
              const payload = JSON.parse(data);
              if (payload.content && !payload.content.startsWith('xor.')) {
                console.log('[Encrypt] Intercepted message:', payload.content);
                const encrypted = xorEncrypt(payload.content, window.__encryptionKey);
                payload.content = 'xor.' + encrypted;
                console.log('[Encrypt] Encrypted to:', payload.content);
                data = JSON.stringify(payload);
              }
            } catch (e) {
              console.error('[Encrypt] Error:', e);
            }
          }
          return originalXHRSend.call(this, data);
        };
        
        // Patch fetch
        const originalFetch = window.fetch;
        window.fetch = function(url, options = {}) {
          if (window.__encryptionEnabled && options.method === 'POST' && 
              url && url.includes('/messages') && !url.includes('/ack')) {
            try {
              if (options.body) {
                const payload = JSON.parse(options.body);
                if (payload.content && !payload.content.startsWith('xor.')) {
                  console.log('[Encrypt] Intercepted fetch message:', payload.content);
                  const encrypted = xorEncrypt(payload.content, window.__encryptionKey);
                  payload.content = 'xor.' + encrypted;
                  console.log('[Encrypt] Encrypted to:', payload.content);
                  options.body = JSON.stringify(payload);
                }
              }
            } catch (e) {
              console.error('[Encrypt] Fetch error:', e);
            }
          }
          return originalFetch.call(this, url, options);
        };
        
        console.log('[Encrypt] API interception complete');
      }
      
      // Decrypt messages in the DOM
      function decryptMessages() {
        // Find all message content elements
        const messages = document.querySelectorAll('[id^="message-content-"]');
        messages.forEach(msg => {
          if (msg.__decrypted) return;
          
          const text = msg.textContent;
          if (text.startsWith('xor.')) {
            const encryptedPart = text.substring(4);
            const decrypted = xorDecrypt(encryptedPart, window.__encryptionKey);
            
            if (decrypted) {
              msg.__decrypted = true;
              msg.textContent = decrypted;
              msg.style.color = '#a8dadc'; // Light blue to indicate decrypted
              msg.style.fontStyle = 'normal';
              console.log('[Decrypt] Decrypted message:', decrypted);
            }
          }
        });
        
        // Also check for messages in other formats (editing, etc)
        const allTextNodes = document.querySelectorAll('[class*="markup"]');
        allTextNodes.forEach(node => {
          if (node.__decrypted) return;
          
          const text = node.textContent;
          if (text.startsWith('xor.')) {
            const encryptedPart = text.substring(4);
            const decrypted = xorDecrypt(encryptedPart, window.__encryptionKey);
            
            if (decrypted) {
              node.__decrypted = true;
              node.textContent = decrypted;
              node.style.color = '#a8dadc';
              console.log('[Decrypt] Decrypted markup:', decrypted);
            }
          }
        });
      }
      
      // Watch for new messages with faster detection
      function startMessageObserver() {
        if (window.__messageObserver) {
          window.__messageObserver.disconnect();
        }
        
        const targetNode = document.querySelector('[class*="messagesWrapper"]') || 
                          document.querySelector('[class*="scrollerInner"]') ||
                          document.body;
        
        window.__messageObserver = new MutationObserver((mutations) => {
          // Decrypt immediately when new content appears
          decryptMessages();
        });
        
        window.__messageObserver.observe(targetNode, {
          childList: true,
          subtree: true,
          characterData: true,
          characterDataOldValue: false
        });
        
        // Initial decrypt and periodic check
        decryptMessages();
        setInterval(decryptMessages, 500); // Check every 500ms for any missed messages
        
        console.log('[Decrypt] Message observer started');
      }
      
      const html = ${JSON.stringify(overlayHTML)};
      
      const inject = () => {
        console.log('[Overlay] Injecting overlay');
        
        // Remove old
        document.querySelectorAll('#customOverlay, #overlayBtn').forEach(el => el.remove());
        
        // Inject overlay
        const tempDiv = document.createElement('div');
        tempDiv.innerHTML = html.trim();
        const overlayEl = tempDiv.querySelector('#customOverlay');
        if (overlayEl) {
          document.body.appendChild(overlayEl);
        } else {
          console.error('[Overlay] Could not find overlay element');
          return;
        }
        
        // Add button
        const btn = document.createElement('button');
        btn.id = 'overlayBtn';
        btn.textContent = '☰';
        btn.style.cssText = 'position:fixed;top:10px;right:10px;z-index:10001;background:#5865f2;color:white;border:none;border-radius:50%;width:40px;height:40px;font-size:20px;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,0.3);';
        document.body.appendChild(btn);
        
        // Update button appearance based on encryption state
        function updateButton() {
          const action1Btn = document.querySelector('#customOverlay button:nth-of-type(1)');
          if (action1Btn) {
            action1Btn.textContent = window.__encryptionEnabled ? '🔒 Encryption: ON' : '🔓 Encryption: OFF';
            action1Btn.style.background = window.__encryptionEnabled ? '#f04747' : '#3ba55c';
          }
        }
        
        // Toggle menu
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          
          const el = document.getElementById('customOverlay');
          if (el) {
            const currentDisplay = window.getComputedStyle(el).display;
            const newDisplay = (currentDisplay === 'none') ? 'flex' : 'none';
            el.style.display = newDisplay;
            if (newDisplay === 'flex') updateButton();
          }
        }, true);
        
        // Close button
        const close = document.querySelector('#customOverlay .close');
        if (close) {
          close.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const el = document.getElementById('customOverlay');
            if (el) el.style.display = 'none';
          }, true);
        }
        
        // Outside click
        const overlay = document.getElementById('customOverlay');
        if (overlay) {
          overlay.addEventListener('click', (e) => {
            if (e.target.id === 'customOverlay') {
              e.target.style.display = 'none';
            }
          }, true);
        }
        
        // Action buttons
        const buttons = document.querySelectorAll('#customOverlay button');
        buttons.forEach((b, idx) => {
          if (!b.classList.contains('close')) {
            b.addEventListener('click', (e) => {
              e.preventDefault();
              e.stopPropagation();
              
              // First button is encryption toggle
              if (idx === 0) {
                window.__encryptionEnabled = !window.__encryptionEnabled;
                updateButton();
                console.log('[Overlay] Encryption:', window.__encryptionEnabled ? 'ON' : 'OFF');
                
                // Setup encryption interception (only once)
                if (!window.__interceptPatched) {
                  interceptSend();
                  window.__interceptPatched = true;
                }
                
                // Always start the message observer for decryption
                startMessageObserver();
              } else {
                alert(b.textContent + ' (placeholder)');
              }
            }, true);
          }
        });
        
        updateButton();
        console.log('[Overlay] All event listeners attached');
      };
      
      // Wait for #app-mount
      const target = document.body;
      const observer = new MutationObserver(() => {
        if (document.getElementById('app-mount') && !document.getElementById('overlayBtn')) {
          inject();
        }
      });
      observer.observe(target, { childList: true, subtree: true });
      window.__discordOverlayObserver = observer;
      
      // Try immediate
      if (document.getElementById('app-mount')) inject();
    })();
  `;
  
  win.webContents.executeJavaScript(script).catch(err => console.error('Injection error:', err));
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});