import 'dotenv/config'
import cors from 'cors'
import express from 'express'
import fs from 'node:fs/promises'
import path from 'node:path'
import { spawn } from 'node:child_process'

const app = express()
const PORT = Number(process.env.PORT) || 4000
const WORKSPACE_ROOT = path.resolve(process.cwd(), 'workspace-files')
const RUNNER_ROOT = path.resolve(WORKSPACE_ROOT, '.runner')
const EXTERNAL_EXECUTOR_URL = process.env.EXTERNAL_EXECUTOR_URL || 'https://emkc.org/api/v2/piston/execute'
const EXTERNAL_RUNTIMES_URL = process.env.EXTERNAL_RUNTIMES_URL || 'https://emkc.org/api/v2/piston/runtimes'
const AI_BASE_URL = process.env.AI_BASE_URL || 'https://openrouter.ai/api/v1/chat/completions'
const AI_MODEL = process.env.AI_MODEL || 'openai/gpt-4o-mini'

app.use(cors())
app.use(express.json({ limit: '2mb' }))

const localLanguageConfigs = {
  javascript: { extension: '.js', type: 'single', commandCandidates: ['node'] },
  python: { extension: '.py', type: 'single', commandCandidates: ['python', 'py'] },
  typescript: {
    extension: '.ts',
    type: 'single',
    commandCandidates: ['npx'],
    fixedArgs: ['tsx'],
  },
  cpp: { extension: '.cpp', type: 'cpp', commandCandidates: ['g++'] },
  java: { extension: '.java', type: 'java', commandCandidates: ['javac'] },
}

const editorOnlyLanguages = [
  { language: 'html', version: 'editor-only', aliases: [] },
  { language: 'css', version: 'editor-only', aliases: [] },
  { language: 'jsx', version: 'editor-only', aliases: [] },
  { language: 'tsx', version: 'editor-only', aliases: [] },
  { language: 'json', version: 'editor-only', aliases: [] },
  { language: 'markdown', version: 'editor-only', aliases: ['md'] },
]

const languageAliases = {
  js: 'javascript',
  javascript: 'javascript',
  node: 'javascript',
  py: 'python',
  python: 'python',
  ts: 'typescript',
  typescript: 'typescript',
  cpp: 'cpp',
  'c++': 'cpp',
  cxx: 'cpp',
  java: 'java',
}

const sampleFiles = [
  {
    filePath: 'authService.js',
    content: "export async function loginUser(username, password) {\n  return { token: `${username}-${Date.now()}`, passwordLength: password.length }\n}\n",
  },
  {
    filePath: 'paymentService.py',
    content: 'def validate_payment(amount):\n    return amount > 0\n',
  },
]

let runtimeCache = {
  loadedAt: 0,
  items: [],
}

function normalizeLanguage(language = '') {
  const key = String(language).trim().toLowerCase()
  return languageAliases[key] || key
}

function resolveSafePath(relativePath = '') {
  const sanitizedPath = relativePath.replace(/\\/g, '/').replace(/^\/+/, '')
  const resolvedPath = path.resolve(WORKSPACE_ROOT, sanitizedPath)

  if (!resolvedPath.startsWith(WORKSPACE_ROOT)) {
    throw new Error('Invalid path')
  }

  return resolvedPath
}

async function ensureWorkspaceBootstrapped() {
  await fs.mkdir(WORKSPACE_ROOT, { recursive: true })
  await fs.mkdir(RUNNER_ROOT, { recursive: true })

  for (const sample of sampleFiles) {
    const absPath = resolveSafePath(sample.filePath)
    try {
      await fs.access(absPath)
    } catch {
      await fs.writeFile(absPath, sample.content, 'utf8')
    }
  }
}

async function readTree(currentAbsPath, currentRelativePath = '') {
  const items = await fs.readdir(currentAbsPath, { withFileTypes: true })
  const filtered = items.filter((item) => item.name !== '.runner')

  const nodes = await Promise.all(
    filtered.map(async (item) => {
      const nodeRelativePath = currentRelativePath
        ? `${currentRelativePath}/${item.name}`
        : item.name
      const nodeAbsPath = resolveSafePath(nodeRelativePath)

      if (item.isDirectory()) {
        const children = await readTree(nodeAbsPath, nodeRelativePath)
        return {
          name: item.name,
          path: nodeRelativePath,
          type: 'folder',
          children,
        }
      }

      return {
        name: item.name,
        path: nodeRelativePath,
        type: 'file',
      }
    }),
  )

  return nodes.sort((a, b) => {
    if (a.type !== b.type) {
      return a.type === 'folder' ? -1 : 1
    }

    return a.name.localeCompare(b.name)
  })
}

function runCommand(command, args, cwd, timeoutMs = 10000, stdin = '') {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd,
      shell: false,
      windowsHide: true,
    })

    let stdout = ''
    let stderr = ''
    let timedOut = false

    const timeout = setTimeout(() => {
      timedOut = true
      child.kill('SIGTERM')
    }, timeoutMs)

    child.stdout.on('data', (data) => {
      stdout += data.toString()
    })

    child.stderr.on('data', (data) => {
      stderr += data.toString()
    })

    if (typeof stdin === 'string' && stdin.length > 0) {
      child.stdin.write(stdin)
      if (!stdin.endsWith('\n')) {
        child.stdin.write('\n')
      }
      child.stdin.end()
    }

    child.on('close', (code) => {
      clearTimeout(timeout)
      resolve({ code: timedOut ? 124 : code, stdout, stderr, timedOut })
    })

    child.on('error', (error) => {
      clearTimeout(timeout)
      resolve({ code: 1, stdout, stderr: error.message, timedOut: false })
    })
  })
}

async function commandExists(command) {
  const checker = process.platform === 'win32' ? 'where' : 'which'
  const result = await runCommand(checker, [command], process.cwd(), 3000)
  return result.code === 0
}

async function pickAvailableCommand(candidates) {
  for (const candidate of candidates) {
    if (await commandExists(candidate)) {
      return candidate
    }
  }

  return null
}

async function runCodeLocally(language, code, stdin = '') {
  const config = localLanguageConfigs[language]
  if (!config) {
    return { success: false, output: `Local runtime not configured for ${language}.` }
  }

  const command = await pickAvailableCommand(config.commandCandidates)
  if (!command) {
    return {
      success: false,
      output: `Local runtime not found for ${language}. Install one of: ${config.commandCandidates.join(', ')}`,
    }
  }

  const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const runDir = path.join(RUNNER_ROOT, runId)
  await fs.mkdir(runDir, { recursive: true })

  const sourceFilePath = path.join(runDir, `Main${config.extension}`)
  await fs.writeFile(sourceFilePath, code, 'utf8')

  let result

  if (config.type === 'single') {
    const args = [...(config.fixedArgs || []), sourceFilePath]
    result = await runCommand(command, args, runDir, 10000, stdin)
  } else if (config.type === 'cpp') {
    const executable = process.platform === 'win32' ? 'app.exe' : 'app'
    const compileResult = await runCommand(command, [sourceFilePath, '-o', executable], runDir)

    if (compileResult.code !== 0) {
      await fs.rm(runDir, { recursive: true, force: true })
      return {
        success: false,
        output: compileResult.stderr || compileResult.stdout || 'Compilation failed',
      }
    }

    const binaryPath = path.join(runDir, executable)
    result = await runCommand(binaryPath, [], runDir, 10000, stdin)
  } else {
    const compileResult = await runCommand(command, [sourceFilePath], runDir)

    if (compileResult.code !== 0) {
      await fs.rm(runDir, { recursive: true, force: true })
      return {
        success: false,
        output: compileResult.stderr || compileResult.stdout || 'Compilation failed',
      }
    }

    result = await runCommand('java', ['-cp', runDir, 'Main'], runDir, 10000, stdin)
  }

  await fs.rm(runDir, { recursive: true, force: true })

  const merged = [result.stdout, result.stderr].filter(Boolean).join('\n').trim()

  return {
    success: result.code === 0,
    output: result.timedOut
      ? `Execution timed out.\n${merged || 'No output'}`
      : merged || (result.code === 0 ? 'Program executed successfully.' : 'Execution failed.'),
    mode: 'local',
  }
}

async function getExternalRuntimes() {
  const now = Date.now()
  if (runtimeCache.items.length > 0 && now - runtimeCache.loadedAt < 5 * 60 * 1000) {
    return runtimeCache.items
  }

  try {
    const response = await fetch(EXTERNAL_RUNTIMES_URL)
    if (!response.ok) {
      return runtimeCache.items
    }

    const runtimes = await response.json()
    const sanitized = Array.isArray(runtimes)
      ? runtimes.map((item) => ({
          language: normalizeLanguage(item.language),
          version: item.version || '*',
          aliases: Array.isArray(item.aliases) ? item.aliases.map((a) => normalizeLanguage(a)) : [],
        }))
      : []

    runtimeCache = {
      loadedAt: now,
      items: sanitized,
    }

    return sanitized
  } catch {
    return runtimeCache.items
  }
}

function findExternalRuntime(runtimes, language) {
  const normalized = normalizeLanguage(language)
  return runtimes.find(
    (item) =>
      item.language === normalized ||
      item.aliases.includes(normalized),
  )
}

async function runCodeExternal(language, code, stdin = '') {
  const runtimes = await getExternalRuntimes()
  const runtime = findExternalRuntime(runtimes, language)

  if (!runtime) {
    return {
      success: false,
      output: `External runtime not found for ${language}.`,
      mode: 'external',
    }
  }

  const payload = {
    language: runtime.language,
    version: runtime.version || '*',
    files: [{ name: `Main.${runtime.language}`, content: code }],
    stdin,
    compile_timeout: 10000,
    run_timeout: 10000,
  }

  try {
    const response = await fetch(EXTERNAL_EXECUTOR_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })

    const data = await response.json()

    if (!response.ok) {
      return {
        success: false,
        output: data.message || 'External execution request failed.',
        mode: 'external',
      }
    }

    const compileOut = data.compile?.output || ''
    const runOut = data.run?.output || ''
    const merged = [compileOut, runOut].filter(Boolean).join('\n').trim()

    return {
      success: (data.run?.code ?? 1) === 0,
      output: merged || ((data.run?.code ?? 1) === 0 ? 'Program executed successfully.' : 'Execution failed.'),
      mode: 'external',
    }
  } catch (error) {
    return {
      success: false,
      output: `External execution unavailable: ${error.message}`,
      mode: 'external',
    }
  }
}

async function runCode(language, code, stdin = '') {
  const normalized = normalizeLanguage(language)

  const localResult = await runCodeLocally(normalized, code, stdin)
  if (localResult.success) {
    return localResult
  }

  const externalResult = await runCodeExternal(normalized, code, stdin)
  if (externalResult.success) {
    return externalResult
  }

  return {
    success: false,
    output: `${localResult.output}\n\n${externalResult.output}`,
    mode: 'mixed',
  }
}

function extractApiKey(req) {
  const keyFromHeader = req.headers['x-api-key']
  const keyFromBody = req.body?.apiKey
  return keyFromHeader || keyFromBody || process.env.AI_API_KEY || ''
}

function generateOfflineDebugSuggestion({ language, errorOutput = '' }) {
  const lower = errorOutput.toLowerCase()
  const steps = [
    `Language: ${language}`,
    'AI key is not configured, so this is a local debug suggestion.',
  ]

  if (lower.includes('syntaxerror') || lower.includes('syntax error')) {
    steps.push('Possible syntax issue: check missing brackets, semicolons, or quotes near the reported line.')
  }

  if (lower.includes('module not found') || lower.includes('cannot find module')) {
    steps.push('Dependency/path issue: verify import path and install missing package/runtime.')
  }

  if (lower.includes('no line found') || lower.includes('scanner')) {
    steps.push('Input required: provide stdin in Execution Input box before running code.')
  }

  if (lower.includes('timed out')) {
    steps.push('Execution timeout: reduce heavy loops or wait for input only when stdin is provided.')
  }

  steps.push('If needed, set AI_API_KEY to get deeper AI debugging suggestions.')
  return steps.join('\n- ').replace('\n- Language', 'Language')
}

function generateOfflineExplanation({ language }) {
  return [
    `Language: ${language}`,
    'AI key is not configured, so detailed AI explanation is unavailable right now.',
    'Set AI_API_KEY in backend environment to enable full code explanation.',
  ].join('\n')
}

async function generateAssistantReply({ apiKey, message, language, code }) {
  if (!apiKey) {
    return {
      success: true,
      reply: `Mainne suna: ${message}. Abhi AI key configured nahi hai, phir bhi main basic help de sakta hoon. Language ${language} selected hai.`,
    }
  }

  const systemPrompt =
    'You are a helpful bilingual (Hindi + English) voice coding assistant. Keep responses short, practical, and friendly.'

  const userPrompt = [
    `User voice message: ${message}`,
    `Current language: ${language}`,
    'Current code context:',
    code || 'No code provided.',
    'Reply conversationally and provide useful next step.',
  ].join('\n\n')

  try {
    const response = await fetch(AI_BASE_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: AI_MODEL,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.4,
      }),
    })

    const data = await response.json()

    if (!response.ok) {
      return {
        success: true,
        reply: `Mainne suna: ${message}. AI service issue aaya, lekin aap ka next command bol sakte ho.`,
      }
    }

    const reply = data.choices?.[0]?.message?.content?.trim()

    if (!reply) {
      return {
        success: true,
        reply: `Mainne suna: ${message}. Aap thoda detail me phir bol sakte ho?`,
      }
    }

    return { success: true, reply }
  } catch {
    return {
      success: true,
      reply: `Mainne suna: ${message}. Network issue ki wajah se detailed AI reply nahi aa paya.`,
    }
  }
}

async function generateDebugSuggestion({ apiKey, language, code, errorOutput }) {
  if (!apiKey) {
    return {
      success: true,
      suggestion: generateOfflineDebugSuggestion({ language, errorOutput, code }),
    }
  }

  const systemPrompt =
    'You are a senior programming debugger. Return concise fixes with root cause, corrected code snippet, and prevention tips.'

  const userPrompt = [
    `Language: ${language}`,
    'Code:',
    code,
    'Error/Output:',
    errorOutput || 'No error text provided.',
    'Give the best fix with corrected code.',
  ].join('\n\n')

  try {
    const response = await fetch(AI_BASE_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: AI_MODEL,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.2,
      }),
    })

    const data = await response.json()

    if (!response.ok) {
      return {
        success: false,
        suggestion: data.error?.message || data.message || 'AI debug request failed.',
      }
    }

    const suggestion = data.choices?.[0]?.message?.content?.trim()

    if (!suggestion) {
      return {
        success: false,
        suggestion: 'AI response was empty. Try again with full error output.',
      }
    }

    return { success: true, suggestion }
  } catch (error) {
    return {
      success: false,
      suggestion: `AI debug service unavailable: ${error.message}`,
    }
  }
}

async function generateCodeExplanation({ apiKey, language, code }) {
  if (!apiKey) {
    return {
      success: true,
      explanation: generateOfflineExplanation({ language, code }),
    }
  }

  const systemPrompt =
    'You are a senior programming mentor. Explain code clearly, then list actionable improvements and a safer/faster version when needed.'

  const userPrompt = [
    `Language: ${language}`,
    'Code:',
    code,
    'Explain what this code does in simple steps, point out issues, and suggest improvements.',
  ].join('\n\n')

  try {
    const response = await fetch(AI_BASE_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: AI_MODEL,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.2,
      }),
    })

    const data = await response.json()

    if (!response.ok) {
      return {
        success: false,
        explanation: data.error?.message || data.message || 'AI explanation request failed.',
      }
    }

    const explanation = data.choices?.[0]?.message?.content?.trim()

    if (!explanation) {
      return {
        success: false,
        explanation: 'AI response was empty. Try again with complete code.',
      }
    }

    return { success: true, explanation }
  } catch (error) {
    return {
      success: false,
      explanation: `AI explanation service unavailable: ${error.message}`,
    }
  }
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true })
})

app.get('/api/languages', async (_req, res) => {
  const external = await getExternalRuntimes()
  const local = Object.keys(localLanguageConfigs).map((id) => ({
    language: id,
    version: 'local',
    aliases: [],
  }))

  const mergedMap = new Map()
  for (const item of [...external, ...local, ...editorOnlyLanguages]) {
    if (!mergedMap.has(item.language)) {
      mergedMap.set(item.language, item)
    }
  }

  res.json({ languages: Array.from(mergedMap.values()) })
})

app.get('/api/files', async (_req, res) => {
  try {
    const tree = await readTree(WORKSPACE_ROOT)
    res.json({ tree })
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

app.get('/api/file-content', async (req, res) => {
  try {
    const filePath = resolveSafePath(req.query.path || '')
    const content = await fs.readFile(filePath, 'utf8')
    res.json({ content })
  } catch (error) {
    res.status(400).json({ error: error.message })
  }
})

app.put('/api/file-content', async (req, res) => {
  try {
    const { path: relativePath, content } = req.body

    if (!relativePath) {
      res.status(400).json({ error: 'path is required' })
      return
    }

    const filePath = resolveSafePath(relativePath)
    await fs.writeFile(filePath, content ?? '', 'utf8')
    res.json({ ok: true })
  } catch (error) {
    res.status(400).json({ error: error.message })
  }
})

app.post('/api/files', async (req, res) => {
  try {
    const { path: relativePath, type, content } = req.body

    if (!relativePath || !type) {
      res.status(400).json({ error: 'path and type are required' })
      return
    }

    const targetPath = resolveSafePath(relativePath)

    if (type === 'folder') {
      await fs.mkdir(targetPath, { recursive: true })
      res.json({ ok: true })
      return
    }

    await fs.mkdir(path.dirname(targetPath), { recursive: true })
    await fs.writeFile(targetPath, content ?? '', 'utf8')
    res.json({ ok: true })
  } catch (error) {
    res.status(400).json({ error: error.message })
  }
})

app.delete('/api/files', async (req, res) => {
  try {
    const relativePath = req.query.path || ''
    const targetPath = resolveSafePath(relativePath)
    await fs.rm(targetPath, { recursive: true, force: true })
    res.json({ ok: true })
  } catch (error) {
    res.status(400).json({ error: error.message })
  }
})

app.post('/api/run', async (req, res) => {
  try {
    const { language, code, stdin } = req.body

    if (!language || typeof code !== 'string') {
      res.status(400).json({ error: 'language and code are required' })
      return
    }

    const result = await runCode(language, code, stdin)
    res.json(result)
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

app.post('/api/debug', async (req, res) => {
  try {
    const { language, code, errorOutput } = req.body

    if (!language || typeof code !== 'string') {
      res.status(400).json({ error: 'language and code are required' })
      return
    }

    const apiKey = extractApiKey(req)
    const result = await generateDebugSuggestion({ apiKey, language, code, errorOutput })
    res.json(result)
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

app.post('/api/explain', async (req, res) => {
  try {
    const { language, code } = req.body

    if (!language || typeof code !== 'string') {
      res.status(400).json({ error: 'language and code are required' })
      return
    }

    const apiKey = extractApiKey(req)
    const result = await generateCodeExplanation({ apiKey, language, code })
    res.json(result)
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

app.post('/api/assistant', async (req, res) => {
  try {
    const { message, language, code } = req.body

    if (!message || typeof message !== 'string') {
      res.status(400).json({ error: 'message is required' })
      return
    }

    const apiKey = extractApiKey(req)
    const result = await generateAssistantReply({
      apiKey,
      message,
      language: language || 'javascript',
      code: typeof code === 'string' ? code : '',
    })
    res.json(result)
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

await ensureWorkspaceBootstrapped()

app.listen(PORT, () => {
  console.log(`Backend running on http://localhost:${PORT}`)
})
