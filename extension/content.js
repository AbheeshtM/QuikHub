;(function () {
  if (!location.hostname.endsWith('github.com')) {
    return
  }
  const pathParts = location.pathname.split('/').filter(Boolean)
  if (pathParts.length < 2) {
    return
  }
  const disallowed = ['issues', 'pulls', 'actions', 'settings', 'wiki']
  if (pathParts[2] && disallowed.includes(pathParts[2])) {
    return
  }
  const owner = pathParts[0]
  const repo = pathParts[1]

  const root = document.createElement('div')
  root.style.position = 'fixed'
  root.style.top = '0'
  root.style.right = '0'
  root.style.zIndex = '9999'
  root.style.height = '100%'
  root.style.pointerEvents = 'none'
  const shadow = root.attachShadow({ mode: 'open' })

  const container = document.createElement('div')
  container.className = 'gqo-sidebar'
  container.innerHTML = `
    <div class="gqo-header">
      <div class="gqo-title">${owner}/${repo}</div>
      <button class="gqo-close" aria-label="Close">×</button>
    </div>
    <div class="gqo-body">
      <div class="gqo-buttons">
        <button class="gqo-btn" data-action="download">Download ZIP</button>
        <button class="gqo-btn" data-action="open">Open in IDE</button>
        <button class="gqo-btn" data-action="download-open">Download & Open</button>
      </div>
      <div class="gqo-status">
        <span class="gqo-dot gqo-disconnected"></span>
        <span class="gqo-text">Checking app status…</span>
      </div>
      <div class="gqo-help">
        Start the local app to enable IDE features.
      </div>
    </div>
  `

  const style = document.createElement('style')
  style.textContent = `
    .gqo-sidebar {
      box-sizing: border-box;
      position: absolute;
      top: 16px;
      right: 16px;
      width: 260px;
      max-height: calc(100% - 32px);
      background: #0d1117;
      color: #c9d1d9;
      border-radius: 12px;
      box-shadow: 0 8px 24px rgba(0,0,0,0.4);
      border: 1px solid #30363d;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      transform: translateX(280px);
      opacity: 0;
      transition: transform 0.2s ease-out, opacity 0.2s ease-out;
      pointer-events: auto;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    .gqo-sidebar.gqo-open {
      transform: translateX(0);
      opacity: 1;
    }
    .gqo-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 10px 12px;
      border-bottom: 1px solid #21262d;
      background: #161b22;
    }
    .gqo-title {
      font-size: 13px;
      font-weight: 600;
      color: #e6edf3;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      margin-right: 8px;
    }
    .gqo-close {
      border: none;
      background: transparent;
      color: #8b949e;
      cursor: pointer;
      font-size: 16px;
      line-height: 1;
      padding: 4px;
      border-radius: 999px;
    }
    .gqo-close:hover {
      background: #21262d;
      color: #f0f6fc;
    }
    .gqo-body {
      padding: 10px 12px 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .gqo-buttons {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .gqo-btn {
      border-radius: 6px;
      border: 1px solid #30363d;
      background: #21262d;
      color: #e6edf3;
      padding: 6px 10px;
      font-size: 12px;
      cursor: pointer;
      text-align: left;
      transition: background 0.12s ease-out, border-color 0.12s ease-out, transform 0.08s ease-out;
    }
    .gqo-btn:hover {
      background: #30363d;
      border-color: #58a6ff;
      transform: translateY(-1px);
    }
    .gqo-status {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      color: #8b949e;
    }
    .gqo-dot {
      width: 8px;
      height: 8px;
      border-radius: 999px;
      display: inline-block;
    }
    .gqo-connected {
      background: #3fb950;
    }
    .gqo-disconnected {
      background: #f85149;
    }
    .gqo-help {
      font-size: 11px;
      color: #6e7681;
    }
  `

  shadow.appendChild(style)
  shadow.appendChild(container)
  document.documentElement.appendChild(root)

  const sidebar = container
  const closeButton = container.querySelector('.gqo-close')
  const buttons = container.querySelectorAll('.gqo-btn')
  const dot = container.querySelector('.gqo-dot')
  const text = container.querySelector('.gqo-text')
  const buttonsWrap = container.querySelector('.gqo-buttons')
  const ideSelect = document.createElement('select')
  ideSelect.className = 'gqo-ide'
  ideSelect.title = 'Choose IDE'
  ideSelect.style.borderRadius = '6px'
  ideSelect.style.border = '1px solid #30363d'
  ideSelect.style.background = '#21262d'
  ideSelect.style.color = '#e6edf3'
  ideSelect.style.padding = '6px 10px'
  ideSelect.style.fontSize = '12px'
  ideSelect.style.cursor = 'pointer'
  ideSelect.style.textAlign = 'left'
  ideSelect.style.transition = 'background 0.12s ease-out, border-color 0.12s ease-out, transform 0.08s ease-out'
  buttonsWrap.insertBefore(ideSelect, buttonsWrap.firstChild)

  chrome.storage.local.get({ gqoSidebarOpen: true }, values => {
    if (values.gqoSidebarOpen) {
      requestAnimationFrame(() => {
        sidebar.classList.add('gqo-open')
      })
    }
  })

  closeButton.addEventListener('click', () => {
    sidebar.classList.remove('gqo-open')
    chrome.storage.local.set({ gqoSidebarOpen: false })
  })

  buttons.forEach(button => {
    button.addEventListener('click', () => {
      const action = button.getAttribute('data-action')
      const selectedIde = ideSelect.value || null
      if (action === 'download') {
        chrome.runtime.sendMessage({
          type: 'download_zip',
          payload: { owner, repo }
        })
      } else if (action === 'open') {
        chrome.runtime.sendMessage({
          type: 'open_in_ide',
          payload: { owner, repo, mode: 'clone', ide: selectedIde }
        })
      } else if (action === 'download-open') {
        chrome.runtime.sendMessage({
          type: 'open_in_ide',
          payload: { owner, repo, mode: 'zip', ide: selectedIde }
        })
      }
    })
  })

  function updateStatus(status) {
    if (!status || !status.connected) {
      dot.classList.remove('gqo-connected')
      dot.classList.add('gqo-disconnected')
      text.textContent = 'App not running'
      return
    }
    dot.classList.remove('gqo-disconnected')
    dot.classList.add('gqo-connected')
    text.textContent = 'Connected to local app'
    if (!sidebar.classList.contains('gqo-open')) {
      sidebar.classList.add('gqo-open')
      chrome.storage.local.set({ gqoSidebarOpen: true })
    }
  }

  function pollHealth() {
    chrome.runtime.sendMessage({ type: 'check_health' }, response => {
      if (response && response.ok) {
        updateStatus(response.status)
        fetch('http://127.0.0.1:5173/ides').then(r=>r.json()).then(list=>{
          ideSelect.innerHTML = ''
          list.forEach(x => {
            const o = document.createElement('option')
            o.value = x.id
            o.textContent = x.name
            ideSelect.appendChild(o)
          })
          chrome.storage.local.get({ gqoSelectedIde: null }, v => {
            if (v.gqoSelectedIde && list.find(x=>x.id===v.gqoSelectedIde)) {
              ideSelect.value = v.gqoSelectedIde
            }
          })
        }).catch(()=>{})
      } else {
        updateStatus({ connected: false })
      }
    })
  }

  pollHealth()
  setInterval(pollHealth, 10000)

  chrome.runtime.onMessage.addListener(message => {
    if (message && message.type === 'set_sidebar_open') {
      if (message.open) {
        sidebar.classList.add('gqo-open')
        chrome.storage.local.set({ gqoSidebarOpen: true })
      } else {
        sidebar.classList.remove('gqo-open')
        chrome.storage.local.set({ gqoSidebarOpen: false })
      }
    }
    if (message && message.type === 'reset_sidebar_state') {
      chrome.storage.local.set({ gqoSidebarOpen: true }, () => {
        sidebar.classList.add('gqo-open')
      })
    }
  })
})()
