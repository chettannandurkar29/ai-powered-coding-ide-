import { useEffect, useMemo, useRef, useState } from 'react'
import './App.css'

const defaultLanguageOptions = [
  { id: 'javascript', label: 'javascript', extension: '.js' },
  { id: 'jsx', label: 'jsx', extension: '.jsx' },
  { id: 'python', label: 'python', extension: '.py' },
  { id: 'typescript', label: 'typescript', extension: '.ts' },
  { id: 'tsx', label: 'tsx', extension: '.tsx' },
  { id: 'cpp', label: 'cpp', extension: '.cpp' },
  { id: 'java', label: 'java', extension: '.java' },
  { id: 'html', label: 'html', extension: '.html' },
  { id: 'css', label: 'css', extension: '.css' },
  { id: 'json', label: 'json', extension: '.json' },
  { id: 'markdown', label: 'markdown', extension: '.md' },
]

const extensionMap = {
  '.js': 'javascript',
  '.jsx': 'jsx',
  '.py': 'python',
  '.ts': 'typescript',
  '.tsx': 'tsx',
  '.cpp': 'cpp',
  '.java': 'java',
  '.html': 'html',
  '.css': 'css',
  '.json': 'json',
  '.md': 'markdown',
}

const languageExtensionMap = {
  javascript: '.js',
  jsx: '.jsx',
  python: '.py',
  typescript: '.ts',
  tsx: '.tsx',
  cpp: '.cpp',
  java: '.java',
  html: '.html',
  css: '.css',
  json: '.json',
  markdown: '.md',
}

const menuItems = ['File', 'Edit', 'Selection', 'View', 'Go', 'Run', 'Terminal']

const menuContent = {
  File: [
    'New File and New Folder from Explorer buttons.',
    'Save current file from Save button.',
    'Delete selected file or folder from Delete button.',
  ],
  Edit: [
    'Write or update code directly in the editor area.',
    'Line numbers help quick editing like VS Code.',
    'Auto language detection works from file extension.',
  ],
  Selection: [
    'Select file from Explorer tree to load in editor.',
    'Current active file appears in tab area.',
    'Selected language is shown in toolbar and status bar.',
  ],
  View: [
    'Left side Explorer panel for workspace files.',
    'Center editor panel for coding and running.',
    'Right side debug panel for output and AI help.',
  ],
  Go: [
    'Open any file quickly from Explorer tree.',
    'Switch between files using the tab section.',
    'Jump to errors from execution output and AI debug advice.',
  ],
  Run: [
    'Select language from dropdown.',
    'Click Run to execute code.',
    'Execution output appears in Debug Console.',
  ],
  Terminal: [
    'Backend runs on port 4000 with npm run server.',
    'Frontend runs with npm run dev.',
    'Use npm run dev:full to run both together.',
  ],
}

function getFileExtension(filePath) {
  const lastDot = filePath.lastIndexOf('.')
  if (lastDot < 0) {
    return ''
  }

  return filePath.slice(lastDot)
}

function inferLanguage(filePath) {
  return extensionMap[getFileExtension(filePath)] || 'javascript'
}

function getParentFolder(pathValue) {
  if (!pathValue || !pathValue.includes('/')) {
    return ''
  }

  return pathValue.split('/').slice(0, -1).join('/')
}

function joinPath(basePath, name) {
  if (!basePath) {
    return name
  }

  return `${basePath}/${name}`
}

function flattenNodes(nodes) {
  const result = []

  for (const node of nodes) {
    result.push(node)
    if (node.type === 'folder' && node.children?.length) {
      result.push(...flattenNodes(node.children))
    }
  }

  return result
}

function FileTree({ nodes, selectedPath, onSelect }) {
  if (!nodes.length) {
    return <p className="tree-empty">No files found.</p>
  }

  return (
    <ul className="tree-list">
      {nodes.map((node) => (
        <li key={node.path}>
          <button
            type="button"
            className={`tree-node ${selectedPath === node.path ? 'active' : ''}`}
            onClick={() => onSelect(node)}
          >
            <span aria-hidden="true">{node.type === 'folder' ? '📁' : '📄'}</span>
            <span>{node.name}</span>
          </button>
          {node.type === 'folder' && node.children?.length > 0 && (
            <FileTree nodes={node.children} selectedPath={selectedPath} onSelect={onSelect} />
          )}
        </li>
      ))}
    </ul>
  )
}

function App() {
  const [tree, setTree] = useState([])
  const [selectedNode, setSelectedNode] = useState(null)
  const [code, setCode] = useState('')
  const [language, setLanguage] = useState('javascript')
  const [languageOptions, setLanguageOptions] = useState(defaultLanguageOptions)
  const [status, setStatus] = useState('Ready')
  const [output, setOutput] = useState('Program output will appear here.')
  const [executionInput, setExecutionInput] = useState('')
  const [htmlPreview, setHtmlPreview] = useState('')
  const [debugAdvice, setDebugAdvice] = useState('AI debug suggestions will appear here when an error happens.')
  const [codeExplanation, setCodeExplanation] = useState('Code explanation will appear here.')
  const [isRunning, setIsRunning] = useState(false)
  const [isDebugging, setIsDebugging] = useState(false)
  const [isExplaining, setIsExplaining] = useState(false)
  const [activeMenu, setActiveMenu] = useState('File')
  const [voiceSupported, setVoiceSupported] = useState(false)
  const [isListening, setIsListening] = useState(false)
  const [voiceStatus, setVoiceStatus] = useState('Voice assistant ready.')
  const [voiceTranscript, setVoiceTranscript] = useState('No voice command captured yet.')
  const [voiceAssistantReply, setVoiceAssistantReply] = useState('Voice assistant responses will appear here.')
  const [voiceLocale, setVoiceLocale] = useState('hi-IN')
  const [micPermission, setMicPermission] = useState('unknown')

  const recognitionRef = useRef(null)

  const lineCount = useMemo(() => Math.max(code.split('\n').length, 1), [code])

  async function fetchTree() {
    const response = await fetch('/api/files')
    const data = await response.json()

    if (!response.ok) {
      throw new Error(data.error || 'Failed to load files')
    }

    setTree(data.tree)
  }

  async function openFile(pathValue) {
    const response = await fetch(`/api/file-content?path=${encodeURIComponent(pathValue)}`)
    const data = await response.json()

    if (!response.ok) {
      throw new Error(data.error || 'Unable to open file')
    }

    setCode(data.content)
    setLanguage(inferLanguage(pathValue))
  }

  async function selectNode(node) {
    try {
      setSelectedNode(node)
      setStatus(`Selected: ${node.path}`)

      if (node.type === 'file') {
        await openFile(node.path)
      }
    } catch (error) {
      setStatus(error.message)
    }
  }

  async function handleCreate(type) {
    const rawName = window.prompt(type === 'folder' ? 'Folder name' : 'File name')

    if (!rawName) {
      return
    }

    const trimmedName = rawName.trim()
    if (!trimmedName) {
      return
    }

    try {
      const baseFolder = selectedNode
        ? selectedNode.type === 'folder'
          ? selectedNode.path
          : getParentFolder(selectedNode.path)
        : ''

      let finalName = trimmedName

      if (type === 'file' && !getFileExtension(trimmedName)) {
        const selectedLanguage = languageOptions.find((item) => item.id === language)
        finalName = `${trimmedName}${selectedLanguage?.extension || '.txt'}`
      }

      const fullPath = joinPath(baseFolder, finalName)

      const response = await fetch('/api/files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: fullPath, type, content: '' }),
      })
      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || `Unable to create ${type}`)
      }

      setStatus(`${type} created: ${fullPath}`)
      await fetchTree()
    } catch (error) {
      setStatus(error.message)
    }
  }

  async function handleDelete() {
    if (!selectedNode?.path) {
      setStatus('Select a file or folder first.')
      return
    }

    const confirmed = window.confirm(`Delete ${selectedNode.path}?`)
    if (!confirmed) {
      return
    }

    try {
      const response = await fetch(`/api/files?path=${encodeURIComponent(selectedNode.path)}`, {
        method: 'DELETE',
      })
      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || 'Unable to delete item')
      }

      if (selectedNode.type === 'file') {
        setCode('')
      }

      setSelectedNode(null)
      setStatus('Deleted successfully')
      await fetchTree()
    } catch (error) {
      setStatus(error.message)
    }
  }

  async function saveCurrentFile() {
    if (!selectedNode || selectedNode.type !== 'file') {
      setStatus('Select a file before saving.')
      return
    }

    try {
      const response = await fetch('/api/file-content', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: selectedNode.path, content: code }),
      })
      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || 'Unable to save file')
      }

      setStatus(`Saved: ${selectedNode.path}`)
    } catch (error) {
      setStatus(error.message)
    }
  }

  async function runCode() {
    if (language === 'html') {
      setHtmlPreview(code)
      setOutput('HTML preview rendered below.')
      setStatus('HTML preview ready')
      return
    }

    setHtmlPreview('')
    setIsRunning(true)

    try {
      const response = await fetch('/api/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language, code, stdin: executionInput }),
      })
      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || 'Execution failed')
      }

      setOutput(data.output)

      if (data.success) {
        setStatus(`Execution successful (${data.mode || 'local'})`)
      } else {
        setStatus('Execution failed. Fetching AI debug help...')
        await debugWithAI(data.output)
      }
    } catch (error) {
      setOutput(error.message)
      setStatus('Execution failed')
      await debugWithAI(error.message)
    } finally {
      setIsRunning(false)
    }
  }

  async function debugWithAI(errorText = output) {
    setIsDebugging(true)

    try {
      const response = await fetch('/api/debug', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          language,
          code,
          errorOutput: errorText,
        }),
      })
      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || 'Debug request failed')
      }

      setDebugAdvice(data.suggestion || 'No suggestion returned.')
      setStatus(data.success ? 'AI debug suggestion ready' : 'AI debug unavailable')
    } catch (error) {
      setDebugAdvice(error.message)
      setStatus('AI debug failed')
    } finally {
      setIsDebugging(false)
    }
  }

  async function explainCodeWithAI() {
    setIsExplaining(true)

    try {
      const response = await fetch('/api/explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language, code }),
      })
      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || 'AI explanation failed')
      }

      setCodeExplanation(data.explanation || 'No explanation returned.')
      setStatus(data.success ? 'AI explanation ready' : 'AI explanation unavailable')
    } catch (error) {
      setCodeExplanation(error.message)
      setStatus('AI explanation failed')
    } finally {
      setIsExplaining(false)
    }
  }

  async function processVoiceCommand(transcriptText) {
    const normalized = transcriptText.toLowerCase().trim()

    if (!normalized) {
      setVoiceStatus('Voice command was empty. Try again.')
      return
    }

    async function respondWithVoice(text) {
      setVoiceAssistantReply(text)

      if ('speechSynthesis' in window) {
        const utterance = new SpeechSynthesisUtterance(text)
        utterance.lang = 'hi-IN'
        utterance.rate = 1
        window.speechSynthesis.cancel()
        window.speechSynthesis.speak(utterance)
      }
    }

    async function askAssistant(message) {
      try {
        const response = await fetch('/api/assistant', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message, language, code }),
        })
        const data = await response.json()

        if (!response.ok) {
          throw new Error(data.error || 'Assistant response failed')
        }

        const reply = data.reply || 'Main sun raha hoon. Aap apna next question bol sakte ho.'
        await respondWithVoice(reply)
        setVoiceStatus('Voice response generated.')
      } catch (error) {
        const fallback = `Mainne suna: ${message}. Lekin abhi response service available nahi hai.`
        await respondWithVoice(fallback)
        setVoiceStatus(error.message)
      }
    }

    if (normalized.includes('run')) {
      setVoiceStatus('Running code from voice command...')
      await runCode()
      await respondWithVoice('Code run command execute kar diya gaya hai.')
      return
    }

    if (normalized.includes('save')) {
      setVoiceStatus('Saving file from voice command...')
      await saveCurrentFile()
      await respondWithVoice('File save command execute kar diya gaya hai.')
      return
    }

    if (normalized.includes('debug') || normalized.includes('resolve')) {
      setVoiceStatus('Fetching AI debug from voice command...')
      await debugWithAI()
      await respondWithVoice('AI debug suggestion generate kar diya gaya hai.')
      return
    }

    if (normalized.includes('explain')) {
      setVoiceStatus('Generating AI explanation from voice command...')
      await explainCodeWithAI()
      await respondWithVoice('AI explanation generate kar diya gaya hai.')
      return
    }

    if (normalized.includes('set language') || normalized.startsWith('language ')) {
      const query = normalized
        .replace('set language', '')
        .replace(/^language\s+/, '')
        .trim()

      const languageMatch = languageOptions.find(
        (item) => item.id.toLowerCase() === query || item.label.toLowerCase() === query,
      )

      if (languageMatch) {
        setLanguage(languageMatch.id)
        setVoiceStatus(`Language changed to ${languageMatch.label}.`)
        await respondWithVoice(`Language ${languageMatch.label} set kar di gayi hai.`)
      } else {
        setVoiceStatus(`Language not found: ${query}`)
        await respondWithVoice(`Language ${query} nahi mili.`)
      }
      return
    }

    if (normalized.startsWith('open file')) {
      const query = normalized.replace('open file', '').trim()
      if (!query) {
        setVoiceStatus('Say a file name after open file command.')
        return
      }

      const allNodes = flattenNodes(tree).filter((node) => node.type === 'file')
      const match = allNodes.find(
        (node) => node.name.toLowerCase() === query || node.path.toLowerCase().includes(query),
      )

      if (!match) {
        setVoiceStatus(`File not found: ${query}`)
        await respondWithVoice(`File ${query} nahi mili.`)
        return
      }

      await selectNode(match)
      setVoiceStatus(`Opened file ${match.path}`)
      await respondWithVoice(`File ${match.name} open kar di gayi hai.`)
      return
    }

    setVoiceStatus('General voice mode: generating AI reply...')
    await askAssistant(transcriptText)
  }

  async function handleManualVoiceResponse() {
    const text = voiceTranscript?.trim()
    if (!text || text === 'No speech captured.' || text === 'No voice command captured yet.') {
      setVoiceStatus('Pehle kuch bolke transcript capture karo, phir Respond Now dabao.')
      return
    }

    setVoiceStatus('Manual response generation in progress...')
    await processVoiceCommand(text)
  }

  function stopVoiceAssistant() {
    if (recognitionRef.current) {
      recognitionRef.current.stop()
    }
  }

  async function requestMicAccess() {
    if (!navigator.mediaDevices?.getUserMedia) {
      setVoiceStatus('Microphone API not supported in this browser.')
      setMicPermission('unsupported')
      return
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      for (const track of stream.getTracks()) {
        track.stop()
      }
      setMicPermission('granted')
      setVoiceStatus('Microphone permission granted.')
    } catch {
      setMicPermission('denied')
      setVoiceStatus('Microphone permission denied. Browser settings se allow karo.')
    }
  }

  function startVoiceAssistant() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SpeechRecognition) {
      setVoiceSupported(false)
      setVoiceStatus('Voice assistant is not supported in this browser.')
      return
    }

    const recognition = new SpeechRecognition()
    recognition.lang = voiceLocale
    recognition.continuous = false
    recognition.interimResults = false
    recognition.maxAlternatives = 1

    recognition.onstart = () => {
      setIsListening(true)
      setVoiceStatus('Listening... say commands like run code, save file, or explain code.')
    }

    recognition.onresult = async (event) => {
      const transcriptText = event.results?.[0]?.[0]?.transcript?.trim() || ''
      setVoiceTranscript(transcriptText || 'No speech captured.')
      if (!transcriptText) {
        setVoiceStatus('Voice capture clear nahi hua. Fir se boliye ya Respond Now use kijiye.')
        return
      }

      await processVoiceCommand(transcriptText)
    }

    recognition.onerror = (event) => {
      setVoiceStatus(`Voice error: ${event.error || 'unknown error'}`)
    }

    recognition.onend = () => {
      setIsListening(false)
      if (voiceTranscript === 'No voice command captured yet.') {
        setVoiceStatus('Mic stopped. Agar response nahi aaya to dubara Start Voice karo.')
      }
    }

    recognitionRef.current = recognition
    recognition.start()
  }

  useEffect(() => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition
    setVoiceSupported(Boolean(SpeechRecognition))

    if (!SpeechRecognition) {
      setVoiceStatus('Voice assistant is not supported in this browser.')
    }

    async function syncMicPermission() {
      if (!navigator.permissions?.query) {
        setMicPermission('unknown')
        return
      }

      try {
        const result = await navigator.permissions.query({ name: 'microphone' })
        setMicPermission(result.state)
        result.onchange = () => setMicPermission(result.state)
      } catch {
        setMicPermission('unknown')
      }
    }

    syncMicPermission()
  }, [])

  useEffect(() => {
    async function bootstrap() {
      try {
        await fetchTree()

        const response = await fetch('/api/languages')
        const data = await response.json()

        if (response.ok && Array.isArray(data.languages)) {
          const mapped = data.languages
            .map((item) => ({
              id: item.language,
              label: item.language,
              extension: languageExtensionMap[item.language] || `.${item.language}`,
            }))
            .filter((item) => Boolean(item.id))

          if (mapped.length > 0) {
            const merged = [...defaultLanguageOptions]

            for (const option of mapped) {
              if (!merged.find((item) => item.id === option.id)) {
                merged.push(option)
              }
            }

            setLanguageOptions(merged)
            setLanguage((prevLanguage) => {
              if (merged.find((item) => item.id === prevLanguage)) {
                return prevLanguage
              }

              return merged[0].id
            })
          }
        }

        setStatus('Workspace loaded')
      } catch (error) {
        setStatus(error.message)
      }
    }

    bootstrap()
  }, [])

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        recognitionRef.current.stop()
      }
    }
  }, [])

  return (
    <div className="app-shell">
      <header className="window-bar">
        <div className="brand-mark" aria-hidden="true">
          <span className="bolt">AI</span>
        </div>
        <h1>AI-Powered Coding IDE</h1>

        <nav className="menu-strip" aria-label="Main menu">
          {menuItems.map((item) => (
            <button
              key={item}
              type="button"
              className={`menu-item ${activeMenu === item ? 'active' : ''}`}
              onClick={() => setActiveMenu(item)}
            >
              {item}
            </button>
          ))}
        </nav>
      </header>

      <section className="menu-content-card" aria-label="Menu section content">
        <h2>{activeMenu}</h2>
        <ul>
          {menuContent[activeMenu].map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>

      <div className="workspace-shell">
        <aside className="activity-bar" aria-label="Activity bar">
          <button type="button" className="activity-btn active" title="Explorer">≡</button>
          <button type="button" className="activity-btn" title="Search">⌕</button>
          <button type="button" className="activity-btn" title="Source Control">⑂</button>
          <button type="button" className="activity-btn" title="Run and Debug">▷</button>
          <button type="button" className="activity-btn" title="Extensions">◫</button>
        </aside>

        <main className="ide-layout">
          <aside className="left-panel glass-card">
            <div className="panel-head">Explorer</div>

            <div className="action-row">
              <button type="button" onClick={() => handleCreate('file')}>+ File</button>
              <button type="button" onClick={() => handleCreate('folder')}>+ Folder</button>
              <button type="button" onClick={handleDelete}>Delete</button>
            </div>

            <div className="tree-scroll">
              <FileTree nodes={tree} selectedPath={selectedNode?.path || ''} onSelect={selectNode} />
            </div>

            <div className="feature-note">
              <h3>Status</h3>
              <p>{status}</p>
            </div>

            <article className="assistant-card issue-card left-debugger-card">
              <h3>AI Debugger</h3>
              <div className="assistant-action-row">
                <button type="button" disabled={isDebugging} onClick={() => debugWithAI()}>
                  {isDebugging ? 'Debugging...' : 'Debug With AI'}
                </button>
                <button type="button" disabled={isDebugging} onClick={() => debugWithAI()}>
                  {isDebugging ? 'Resolving...' : 'Resolve Error'}
                </button>
              </div>
              <pre className="output-box advice-box">{debugAdvice}</pre>
            </article>
          </aside>

          <section className="center-panel glass-card">
            <div className="tabs-row">
              <span className="tab active">{selectedNode?.path || 'No file selected'}</span>
            </div>

            <div className="editor-toolbar">
              <label htmlFor="language-picker">Language</label>
              <select
                id="language-picker"
                value={language}
                onChange={(event) => setLanguage(event.target.value)}
              >
                {languageOptions.map((item) => (
                  <option key={item.id} value={item.id}>{item.label}</option>
                ))}
              </select>
              <button type="button" onClick={saveCurrentFile}>Save</button>
              <button type="button" disabled={isRunning} onClick={runCode}>
                {isRunning ? 'Running...' : 'Run'}
              </button>
            </div>

            <article className="editor-card">
              <div className="code-grid">
                <ol className="line-numbers">
                  {Array.from({ length: lineCount }, (_, idx) => (
                    <li key={idx}>{idx + 1}</li>
                  ))}
                </ol>
                <textarea
                  className="code-input"
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  placeholder="Select or create a file to start coding..."
                  spellCheck="false"
                />
              </div>
            </article>
          </section>

          <aside className="right-panel glass-card">
            <div className="assistant-head">
              <span className="avatar" aria-hidden="true" />
              <h2>Debug Console</h2>
            </div>

            <article className="assistant-card issue-card">
              <h3>Execution Output</h3>
              <label htmlFor="execution-input" className="input-label">Execution Input (stdin)</label>
              <textarea
                id="execution-input"
                className="stdin-input"
                value={executionInput}
                onChange={(event) => setExecutionInput(event.target.value)}
                placeholder="Type input values here. Example:\nChetan"
              />
              <pre className="output-box">{output}</pre>
              {language === 'html' && htmlPreview ? (
                <iframe
                  title="HTML Preview"
                  className="preview-frame"
                  sandbox="allow-scripts"
                  srcDoc={htmlPreview}
                />
              ) : null}
            </article>

            <article className="assistant-card issue-card">
              <h3>Voice Assistant</h3>
              <div className="assistant-action-row">
                <p className="mic-permission">Mic Permission: {micPermission}</p>
                <label htmlFor="voice-locale" className="input-label">Voice Locale</label>
                <select
                  id="voice-locale"
                  className="voice-locale-select"
                  value={voiceLocale}
                  onChange={(event) => setVoiceLocale(event.target.value)}
                >
                  <option value="hi-IN">Hindi (hi-IN)</option>
                  <option value="en-US">English (en-US)</option>
                </select>
                <button
                  type="button"
                  disabled={!voiceSupported || isListening}
                  onClick={startVoiceAssistant}
                >
                  {isListening ? 'Listening...' : 'Start Voice'}
                </button>
                <button
                  type="button"
                  disabled={!isListening}
                  onClick={stopVoiceAssistant}
                >
                  Stop Voice
                </button>
                <button
                  type="button"
                  onClick={requestMicAccess}
                >
                  Request Mic Access
                </button>
                <button
                  type="button"
                  disabled={isListening}
                  onClick={handleManualVoiceResponse}
                >
                  Respond Now
                </button>
              </div>
              <p className="voice-status">{voiceStatus}</p>
              <pre className="output-box advice-box">{voiceTranscript}</pre>
              <pre className="output-box advice-box">{voiceAssistantReply}</pre>
            </article>

            <article className="assistant-card issue-card">
              <h3>AI Code Assistant</h3>
              <button type="button" disabled={isExplaining} onClick={explainCodeWithAI}>
                {isExplaining ? 'Explaining...' : 'Explain Code'}
              </button>
              <pre className="output-box advice-box">{codeExplanation}</pre>
            </article>
          </aside>
        </main>
      </div>

      <footer className="status-bar">
        <span>{selectedNode?.path || 'No file open'}</span>
        <span>{language}</span>
        <span>{status}</span>
      </footer>
    </div>
  )
}

export default App
