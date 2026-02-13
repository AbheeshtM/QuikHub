function updateStatusView(status) {
  const dot = document.getElementById('status-dot')
  const text = document.getElementById('status-text')
  if (!status || !status.connected) {
    dot.classList.remove('connected')
    dot.classList.add('disconnected')
    text.textContent = 'App not running'
    return
  }
  dot.classList.remove('disconnected')
  dot.classList.add('connected')
  text.textContent = 'Connected to local app'
}

function checkHealth() {
  chrome.runtime.sendMessage({ type: 'check_health' }, response => {
    if (response && response.ok) {
      updateStatusView(response.status)
    } else {
      updateStatusView({ connected: false })
    }
  })
}

function safeSendToTab(tabId, message) {
  chrome.tabs.sendMessage(tabId, message, () => {
    if (chrome.runtime.lastError) {
    }
  })
}

function getRepoFromUrl(url) {
  try {
    const u = new URL(url)
    if (!u.hostname.endsWith('github.com')) return null
    const parts = u.pathname.split('/').filter(Boolean)
    if (parts.length < 2) return null
    const owner = parts[0]
    const repo = parts[1]
    const disallowed = ['issues', 'pulls', 'actions', 'settings', 'wiki']
    if (parts[2] && disallowed.includes(parts[2])) return null
    return { owner, repo }
  } catch (e) {
    return null
  }
}

function withActiveRepo(callback) {
  chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
    const tab = tabs[0]
    if (!tab || !tab.url) return
    const info = getRepoFromUrl(tab.url)
    if (!info) return
    callback(info, tab.id)
  })
}

document.getElementById('popup-download').addEventListener('click', () => {
  withActiveRepo(({ owner, repo }) => {
    chrome.runtime.sendMessage({
      type: 'download_zip',
      payload: { owner, repo }
    })
  })
})

document.getElementById('popup-open').addEventListener('click', () => {
  withActiveRepo(({ owner, repo }) => {
    chrome.runtime.sendMessage({
      type: 'open_in_ide',
      payload: { owner, repo, mode: 'clone' }
    })
  })
})

document.getElementById('popup-download-open').addEventListener('click', () => {
  withActiveRepo(({ owner, repo }) => {
    chrome.runtime.sendMessage({
      type: 'open_in_ide',
      payload: { owner, repo, mode: 'zip' }
    })
  })
})

document.getElementById('show-sidebar').addEventListener('click', () => {
  withActiveRepo((info, tabId) => {
    safeSendToTab(tabId, { type: 'set_sidebar_open', open: true })
  })
})

document.getElementById('hide-sidebar').addEventListener('click', () => {
  withActiveRepo((info, tabId) => {
    safeSendToTab(tabId, { type: 'set_sidebar_open', open: false })
  })
})

document.getElementById('reset-sidebar').addEventListener('click', () => {
  withActiveRepo((info, tabId) => {
    safeSendToTab(tabId, { type: 'reset_sidebar_state' })
  })
  chrome.storage.local.remove('gqoSidebarOpen')
})

checkHealth()
