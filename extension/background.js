chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'download_zip') {
    handleDownloadZip(message.payload).then(
      result => sendResponse({ ok: true, result }),
      error => sendResponse({ ok: false, error: error.message })
    )
    return true
  }
  if (message.type === 'open_in_ide') {
    handleOpenInIde(message.payload).then(
      () => sendResponse({ ok: true }),
      error => sendResponse({ ok: false, error: error.message })
    )
    return true
  }
  if (message.type === 'check_health') {
    handleCheckHealth().then(
      status => sendResponse({ ok: true, status }),
      error => sendResponse({ ok: false, error: error.message })
    )
    return true
  }
})

async function handleDownloadZip(payload) {
  const { owner, repo } = payload || {}
  if (!owner || !repo) {
    throw new Error('Missing owner or repo')
  }
  const url = `https://github.com/${owner}/${repo}/archive/refs/heads/main.zip`
  return new Promise((resolve, reject) => {
    chrome.downloads.download(
      {
        url,
        filename: `${repo}.zip`,
        saveAs: false
      },
      downloadId => {
        if (chrome.runtime.lastError || !downloadId) {
          reject(new Error('Download failed'))
        } else {
          resolve({ downloadId })
        }
      }
    )
  })
}

async function handleOpenInIde(payload) {
  const { owner, repo, mode, ide } = payload || {}
  if (!owner || !repo) {
    throw new Error('Missing owner or repo')
  }
  const body = {
    owner,
    repo,
    branch: 'main',
    mode: mode === 'zip' ? 'zip' : 'clone',
    ide: typeof ide === 'string' ? ide : null
  }
  const response = await fetch('http://127.0.0.1:5173/open', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  })
  if (!response.ok) {
    throw new Error('Local app request failed')
  }
}

async function handleCheckHealth() {
  try {
    const response = await fetch('http://127.0.0.1:5173/health')
    if (!response.ok) {
      return { connected: false }
    }
    const json = await response.json()
    return {
      connected: json && json.status === 'ok',
      details: json
    }
  } catch (e) {
    return { connected: false }
  }
}
