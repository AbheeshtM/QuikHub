const path = require('path')
const os = require('os')
const fs = require('fs')
const https = require('https')
const dns = require('dns')
const express = require('express')
const cors = require('cors')
const unzipper = require('unzipper')
const { spawn, spawnSync } = require('child_process')
const CONFIG_DIR = path.join((process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')), 'QuikHubv1')
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json')
let customIdes = []
let config = { customIdes: [], uiOpenedOnce: false }

let consoleWindow
try {
  if (process.platform === 'win32') {
    consoleWindow = require('node-hide-console-window')
    if (consoleWindow && typeof consoleWindow.hideConsole === 'function') {
      consoleWindow.hideConsole()
    }
  }
} catch (e) {
}

const appName = 'QuikHubv1'
const version = '1.0.0'
const host = '127.0.0.1'
const port = 5173

const appDataDir = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
const logDir = path.join(appDataDir, 'QuikHubv1', 'logs')
const logFile = path.join(logDir, 'app.log')

let ideCache = []
let server = null
const serverStartedAt = Date.now()

function ensureLogDir() {
  fs.mkdirSync(logDir, { recursive: true })
}

function log(message, meta) {
  try {
    ensureLogDir()
    const line = JSON.stringify({
      time: new Date().toISOString(),
      level: 'info',
      message,
      meta: meta || {}
    })
    fs.appendFile(logFile, line + os.EOL, () => {})
  } catch (e) {
  }
}

function validateName(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_.-]+$/.test(value)
}

function getRepoDir(owner, repo) {
  const base = path.join(os.homedir(), 'github-quick-open', owner, repo)
  fs.mkdirSync(base, { recursive: true })
  return base
}

function detectIdes() {
  const results = []
  const candidates = [
    { id: 'vscode', name: 'VS Code', commands: ['code.cmd', 'code'] },
    { id: 'idea', name: 'IntelliJ IDEA', commands: ['idea64.exe'] },
    { id: 'pycharm', name: 'PyCharm', commands: ['pycharm64.exe'] },
    { id: 'webstorm', name: 'WebStorm', commands: ['webstorm64.exe'] }
  ]
  candidates.forEach(c => {
    for (const cmd of c.commands) {
      try {
        const res = spawnSync('where', [cmd], { encoding: 'utf8' })
        if (res.status === 0 && res.stdout) {
          const firstLine = res.stdout.split(/\r?\n/).find(Boolean)
          if (firstLine && !results.find(x => x.id === c.id)) {
            const commandPath = firstLine.trim()
            results.push({
              id: c.id,
              name: c.name,
              command: commandPath
            })
            log('IDE detected', { id: c.id, command: commandPath })
          }
        }
      } catch (e) {
      }
    }
  })
  const jetBrainsRoots = [
    'C:\\Program Files\\JetBrains',
    'C:\\Program Files (x86)\\JetBrains'
  ]
  const jetBrainsConfigs = [
    { id: 'idea', name: 'IntelliJ IDEA', exe: 'idea64.exe' },
    { id: 'pycharm', name: 'PyCharm', exe: 'pycharm64.exe' },
    { id: 'webstorm', name: 'WebStorm', exe: 'webstorm64.exe' }
  ]
  jetBrainsRoots.forEach(root => {
    try {
      if (!fs.existsSync(root)) {
        return
      }
      const entries = fs.readdirSync(root, { withFileTypes: true })
      entries.forEach(entry => {
        if (!entry.isDirectory()) {
          return
        }
        const dir = path.join(root, entry.name)
        jetBrainsConfigs.forEach(config => {
          const exePath = path.join(dir, 'bin', config.exe)
          if (fs.existsSync(exePath) && !results.find(x => x.id === config.id)) {
            results.push({
              id: config.id,
              name: config.name,
              command: exePath
            })
            log('IDE detected', { id: config.id, command: exePath })
          }
        })
      })
    } catch (e) {
    }
  })
  const merged = [...results]
  customIdes.forEach(ci => {
    if (!merged.find(x => x.id === ci.id)) {
      merged.push({ id: ci.id, name: ci.name, command: ci.command })
    }
  })
  ideCache = merged
}

function openInIde(ideId, repoPath) {
  let ide = null
  if (typeof ideId === 'string') {
    ide = ideCache.find(x => x.id === ideId) || null
  }
  if (!ide && ideCache.length > 0) {
    ide = ideCache[0]
  }
  if (!ide) {
    throw new Error('No IDE detected')
  }
  const child = spawn(ide.command, [repoPath], { detached: true, stdio: 'ignore' })
  child.unref()
  log('IDE launch requested', { ide: ide.id, path: repoPath })
}

function checkInternetConnectivity() {
  return new Promise((resolve, reject) => {
    dns.resolve('github.com', err => {
      if (err) {
        reject(new Error('DNS lookup failed'))
      } else {
        resolve()
      }
    })
  })
}

function ensureGitAvailable() {
  return new Promise((resolve, reject) => {
    const child = spawn('git', ['--version'], { stdio: 'ignore' })
    child.on('error', () => {
      reject(new Error('git not available'))
    })
    child.on('close', code => {
      if (code === 0) {
        resolve()
      } else {
        reject(new Error('git not available'))
      }
    })
  })
}

function cloneRepo(owner, repo, branch) {
  return new Promise((resolve, reject) => {
    const targetDir = getRepoDir(owner, repo)
    const gitDir = path.join(targetDir, '.git')
    if (fs.existsSync(gitDir)) {
      resolve(targetDir)
      return
    }
    const url = `https://github.com/${owner}/${repo}.git`
    const parentDir = path.dirname(targetDir)
    const name = path.basename(targetDir)
    const args = ['clone', '--branch', branch, '--single-branch', url, name]
    const child = spawn('git', args, { cwd: parentDir, stdio: 'ignore' })
    child.on('error', err => {
      reject(err)
    })
    child.on('close', code => {
      if (code === 0) {
        resolve(targetDir)
      } else {
        reject(new Error('git clone failed'))
      }
    })
  })
}

function resolveZipRoot(targetDir, repo, branch) {
  try {
    const entries = fs.readdirSync(targetDir, { withFileTypes: true })
    const prefix = `${repo}-${branch}`
    const exact = entries.find(e => e.isDirectory() && e.name.startsWith(prefix))
    if (exact) {
      return path.join(targetDir, exact.name)
    }
    const anyDir = entries.find(e => e.isDirectory())
    if (anyDir) {
      return path.join(targetDir, anyDir.name)
    }
  } catch (e) {
  }
  return targetDir
}

function downloadZip(owner, repo, branch) {
  return new Promise((resolve, reject) => {
    const targetDir = getRepoDir(owner, repo)
    const zipUrl = `https://github.com/${owner}/${repo}/archive/refs/heads/${branch}.zip`
    const tmpZip = path.join(os.tmpdir(), `gqo-${owner}-${repo}-${Date.now()}.zip`)
    const file = fs.createWriteStream(tmpZip)
    const request = https.get(zipUrl, response => {
      if (response.statusCode !== 200) {
        file.close(() => {
          fs.unlink(tmpZip, () => {})
        })
        reject(new Error('Zip download failed'))
        return
      }
      response.pipe(file)
      file.on('finish', () => {
        file.close(() => {
          fs.createReadStream(tmpZip)
            .pipe(unzipper.Extract({ path: targetDir }))
            .on('close', () => {
              fs.unlink(tmpZip, () => {})
              const root = resolveZipRoot(targetDir, repo, branch)
              resolve(root)
            })
            .on('error', err => {
              fs.unlink(tmpZip, () => {})
              reject(err)
            })
        })
      })
    })
    request.on('error', err => {
      file.close(() => {
        fs.unlink(tmpZip, () => {})
      })
      reject(err)
    })
  })
}

function ensureAutoStart() {
  if (process.platform !== 'win32') {
    return
  }
  const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
  const valueName = appName
  const exePath = process.execPath
  try {
    spawnSync('reg', ['delete', key, '/v', 'GitHub Quick Open', '/f'], { stdio: 'ignore' })
  } catch (e) {
  }
  try {
    const query = spawnSync('reg', ['query', key, '/v', valueName], { stdio: 'ignore' })
    if (query.status === 0) {
      return
    }
  } catch (e) {
  }
  try {
    const value = `"${exePath}"`
    const child = spawn('reg', ['add', key, '/v', valueName, '/t', 'REG_SZ', '/d', value, '/f'], { stdio: 'ignore' })
    child.on('close', code => {
      if (code === 0) {
        log('Autostart registration completed', { path: exePath })
      } else {
        log('Autostart registration failed', { code })
      }
    })
  } catch (e) {
    log('Autostart registration error', { error: e.message })
  }
}

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const json = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'))
      if (json && typeof json === 'object') {
        config.customIdes = Array.isArray(json.customIdes) ? json.customIdes : []
        config.uiOpenedOnce = !!json.uiOpenedOnce
      }
    }
  } catch (e) {
  }
}

function saveConfig() {
  try {
    fs.mkdirSync(CONFIG_DIR, { recursive: true })
    const payload = { customIdes, uiOpenedOnce: !!config.uiOpenedOnce }
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(payload, null, 2))
  } catch (e) {
  }
}

function createServer() {
  const appServer = express()
  appServer.use(cors())
  appServer.use(express.json())
  appServer.get('/ui', (req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.end(`
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8">
          <title>QuikHubv1 Control</title>
          <style>
            body { font-family: system-ui, -apple-system, Segoe UI, sans-serif; background:#0d1117; color:#c9d1d9; margin:0; padding:16px; }
            h1 { font-size:16px; margin:0 0 12px; color:#e6edf3; }
            label { display:block; font-size:12px; margin:8px 0 4px; }
            input { width:100%; padding:6px; border-radius:6px; background:#161b22; border:1px solid #30363d; color:#e6edf3; }
            button { margin-top:10px; padding:6px 10px; border-radius:6px; background:#21262d; border:1px solid #30363d; color:#e6edf3; cursor:pointer; }
            button:hover { background:#30363d; border-color:#58a6ff; }
            .row { display:flex; gap:12px; margin-top:10px; }
            .col { flex:1; }
            ul { list-style:none; padding:0; margin:10px 0; }
            li { padding:6px; border:1px solid #30363d; border-radius:6px; margin-bottom:6px; background:#161b22; display:flex; justify-content:space-between; align-items:center; }
          </style>
        </head>
        <body>
          <h1>QuikHubv1 Control</h1>
          <div class="row">
            <div class="col">
              <button id="refresh">Rescan IDEs</button>
              <button id="shutdown" style="margin-left:6px">Exit Service</button>
              <ul id="ide-list"></ul>
            </div>
            <div class="col">
              <label>Custom IDE ID</label>
              <input id="cid" placeholder="my-ide"/>
              <label>Custom IDE Name</label>
              <input id="cname" placeholder="My IDE"/>
              <label>Command Path</label>
              <input id="ccmd" placeholder="C:\\Path\\to\\ide.exe"/>
              <button id="add">Add Custom IDE</button>
            </div>
          </div>
          <script>
            function loadIdes() {
              fetch('/ides').then(r=>r.json()).then(list=>{
                const ul = document.getElementById('ide-list'); ul.innerHTML='';
                list.forEach(x=>{
                  const li=document.createElement('li');
                  const span=document.createElement('span');
                  span.textContent = x.id+' — '+x.name+' ('+x.command+')';
                  const btn=document.createElement('button');
                  btn.textContent='Remove';
                  btn.onclick=()=>{ fetch('/ides/custom/'+encodeURIComponent(x.id), { method:'DELETE' }).then(loadIdes) };
                  li.appendChild(span);
                  li.appendChild(btn);
                  ul.appendChild(li);
                });
              });
            }
            document.getElementById('refresh').onclick=()=>{ fetch('/ides?refresh=true').then(loadIdes) };
            document.getElementById('shutdown').onclick=()=>{ fetch('/shutdown', { method:'POST' }) };
            document.getElementById('add').onclick=()=>{
              const id=document.getElementById('cid').value.trim();
              const name=document.getElementById('cname').value.trim();
              const command=document.getElementById('ccmd').value.trim();
              fetch('/ides/custom', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ id, name, command }) }).then(()=>{ 
                document.getElementById('cid').value=''; document.getElementById('cname').value=''; document.getElementById('ccmd').value='';
                loadIdes();
              });
            };
            loadIdes();
          </script>
        </body>
      </html>
    `)
  })
  appServer.get('/health', (req, res) => {
    res.json({
      status: 'ok',
      version,
      uptime: Math.floor((Date.now() - serverStartedAt) / 1000)
    })
  })
  appServer.get('/ides', (req, res) => {
    const refresh = req.query && req.query.refresh === 'true'
    if (refresh || ideCache.length === 0) {
      detectIdes()
    }
    res.json(ideCache)
  })
  appServer.post('/ides/custom', (req, res) => {
    const { id, name, command } = req.body || {}
    if (!validateName(id) || typeof name !== 'string' || !name.trim() || typeof command !== 'string' || !command.trim()) {
      res.status(400).json({ error: 'Invalid custom IDE' })
      return
    }
    try {
      const existing = customIdes.find(x => x.id === id)
      if (existing) {
        existing.name = name.trim()
        existing.command = command.trim()
      } else {
        customIdes.push({ id, name: name.trim(), command: command.trim() })
      }
      saveConfig()
      detectIdes()
      res.json({ status: 'ok' })
    } catch (e) {
      res.status(500).json({ error: 'Failed to save custom IDE' })
    }
  })
  appServer.delete('/ides/custom/:id', (req, res) => {
    const id = req.params && req.params.id
    if (!validateName(id)) {
      res.status(400).json({ error: 'Invalid id' })
      return
    }
    customIdes = customIdes.filter(x => x.id !== id)
    try {
      saveConfig()
      detectIdes()
      res.json({ status: 'ok' })
    } catch (e) {
      res.status(500).json({ error: 'Failed to remove custom IDE' })
    }
  })
  appServer.post('/shutdown', (req, res) => {
    res.json({ status: 'ok' })
    setTimeout(() => shutdown(0), 50)
  })
  appServer.post('/open', async (req, res) => {
    try {
      const body = req.body || {}
      const owner = body.owner
      const repo = body.repo
      const branch = typeof body.branch === 'string' && body.branch.trim() ? body.branch.trim() : 'main'
      const mode = body.mode === 'zip' ? 'zip' : 'clone'
      const ide = typeof body.ide === 'string' ? body.ide : null
      if (!validateName(owner) || !validateName(repo)) {
        res.status(400).json({ error: 'Invalid owner or repo' })
        return
      }
      if (mode !== 'clone' && mode !== 'zip') {
        res.status(400).json({ error: 'Invalid mode' })
        return
      }
      log('Open request', { owner, repo, branch, mode, ide })
      await checkInternetConnectivity()
      if (mode === 'clone') {
        await ensureGitAvailable()
      }
      let targetPath
      if (mode === 'clone') {
        targetPath = await cloneRepo(owner, repo, branch)
      } else {
        targetPath = await downloadZip(owner, repo, branch)
      }
      openInIde(ide, targetPath)
      res.json({
        status: 'ok',
        owner,
        repo,
        branch,
        mode,
        path: targetPath
      })
    } catch (e) {
      log('Open failed', { error: e.message })
      res.status(500).json({ error: 'Failed to open project' })
    }
  })
  appServer.use((err, req, res, next) => {
    if (err && err.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Invalid JSON' })
      return
    }
    next(err)
  })
  server = appServer.listen(port, host, () => {
    log('HTTP server started', { host, port })
  })
  server.on('error', err => {
    if (err && err.code === 'EADDRINUSE') {
      log('Existing instance detected, exiting')
      process.exit(0)
    } else {
      log('Server error', { error: err.message })
      process.exit(1)
    }
  })
}

function setupProcessHandlers() {
  const exitAfter = parseInt(process.env.GQO_EXIT_AFTER_MS || '', 10)
  if (!Number.isNaN(exitAfter) && exitAfter > 0) {
    setTimeout(() => {
      shutdown(0)
    }, exitAfter)
  }
  process.on('SIGINT', () => {
    shutdown(0)
  })
  process.on('SIGTERM', () => {
    shutdown(0)
  })
  process.on('uncaughtException', err => {
    log('Uncaught exception', { error: err && err.message })
    shutdown(1)
  })
  process.on('unhandledRejection', err => {
    log('Unhandled rejection', { error: err && err.message })
    shutdown(1)
  })
}

function shutdown(code) {
  if (server) {
    try {
      server.close(() => {
        log('HTTP server stopped')
        process.exit(code)
      })
    } catch (e) {
      process.exit(code)
    }
  } else {
    process.exit(code)
  }
}

function start() {
  ensureLogDir()
  log('Service starting')
  loadConfig()
  customIdes = (config.customIdes || []).filter(x => x && x.id && x.name && x.command)
  detectIdes()
  ensureAutoStart()
  createServer()
  setupProcessHandlers()
  setTimeout(() => {
    if (!config.uiOpenedOnce && process.env.GQO_SUPPRESS_UI !== '1') {
      try {
        const url = `http://${host}:${port}/ui`
        const child = spawn('cmd', ['/c', 'start', url], { detached: true, stdio: 'ignore' })
        child.unref()
        config.uiOpenedOnce = true
        saveConfig()
      } catch (e) {
      }
    }
  }, 250)
}

start()
