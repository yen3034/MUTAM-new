"use client";
import { ChangeEvent, FormEvent, KeyboardEvent, useEffect, useRef, useState } from "react";
import { detectIntent, isVisualModificationFollowUp } from "@/lib/core/request-routing";

// Fallback definition for routing if path has typo
function safeDetectIntent(value: string, messages: { role: "user" | "assistant"; content: string }[]) {
  try {
    return detectIntent(value, messages);
  } catch {
    return "chat";
  }
}

type Attachment = { name: string; type: string; size: number; content: string };
type Message = { role: "user" | "assistant"; content: string; imageData?: string; attachments?: Attachment[] };
type ChatHistoryItem = { id: string; title: string; messages: Message[]; savedAt: number };
type ApiStatus = { providers?: { id: string; configured: boolean }[] };
type RuntimeTheme = {
  backgroundColor: string; foregroundColor: string; accentColor: string;
  mutedColor?: string; surfaceColor?: string; surfaceTextColor?: string; borderColor?: string;
  userBubbleColor?: string; userBubbleTextColor?: string; assistantTextColor?: string;
  composerColor?: string; composerTextColor?: string; backgroundSecondaryColor?: string;
  backgroundMode?: "solid" | "gradient"; surfaceMode?: "solid" | "glass";
  shadowMode?: "none" | "soft" | "glow"; fontFamily?: "arial" | "modern" | "monospace" | "serif";
  cornerStyle?: "sharp" | "soft" | "round";
};

type SpeechRecognitionResultLike = {
  isFinal: boolean;
  [index: number]: { transcript: string };
};
type SpeechRecognitionEventLike = {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
};
type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type SpeechRecognitionWindow = Window & {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
};

export default function Home() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [chatHistory, setChatHistory] = useState<ChatHistoryItem[]>([]);
  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<ApiStatus | null>(null);
  const [error, setError] = useState("");
  const [recording, setRecording] = useState(false);
  const [runtimeTheme, setRuntimeTheme] = useState<RuntimeTheme | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    fetch("/api/chat").then(r => r.json()).then(setStatus).catch(() => setStatus(null));
    try { const savedTheme = localStorage.getItem("mutam-runtime-theme"); if (savedTheme) setRuntimeTheme(JSON.parse(savedTheme) as RuntimeTheme); } catch { }
    try {
      const saved = localStorage.getItem("mutam-chat-history");
      if (saved) setChatHistory(JSON.parse(saved));
    } catch { }
  }, []);
  useEffect(() => {
    try { localStorage.setItem("mutam-chat-history", JSON.stringify(chatHistory)); }
    catch { }
  }, [chatHistory]);
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, busy]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.abort();
      recognitionRef.current = null;
    };
  }, []);

  const configured = status?.providers?.some(p => p.configured) ?? false;

  function isRestoreDefaultRequest(value: string) { return /\b(?:original|default)\b/i.test(value) && /\b(?:back|restore|reset|revert|return|change|switch|set)\b/i.test(value); }
  function isInstantVisualRequest(value: string) { return /\b(background|backdrop|theme|colour|color|appearance|look|feel|interface|style|vibe|aesthetic|design|visual|font|typography|gradient|glass|glow|shadow|panel|surface)\b/i.test(value); }

  function handleFileSelect(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    const remainingSlots = Math.max(0, 5 - attachments.length);
    if (remainingSlots === 0) {
      setError("You can attach up to 5 files to one message.");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }
    files.slice(0, remainingSlots).forEach(file => {
      if (file.size > 8 * 1024 * 1024) {
        setError(`${file.name} is too large. The limit is 8 MB per file.`);
        return;
      }
      const extension = file.name.split(".").pop()?.toLowerCase() || "";
      const inferredTypes: Record<string, string> = {
        txt: "text/plain", md: "text/markdown", csv: "text/csv", json: "application/json",
        js: "text/plain", ts: "text/plain", html: "text/html", css: "text/css",
        pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif"
      };
      const type = file.type && file.type !== "application/octet-stream" ? file.type : (inferredTypes[extension] || "");
      const supported = type.startsWith("image/") || type === "application/pdf" || type.startsWith("text/") || type === "application/json";
      if (!supported) {
        setError(`${file.name} is not supported. Attach an image, PDF, or text document.`);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const result = reader.result;
        if (typeof result !== "string") {
          setError(`Could not read file: ${file.name}`);
          return;
        }
        setAttachments(prev => prev.length >= 5 ? prev : [...prev, {
          name: file.name, type, size: file.size, content: result
        }]);
      };
      reader.onerror = () => setError(`Could not read file: ${file.name}`);
      reader.readAsDataURL(file);
    });
    if (files.length > remainingSlots) setError("You can attach up to 5 files to one message.");
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function removeAttachment(index: number) {
    setAttachments(prev => prev.filter((_, i) => i !== index));
  }

  async function send(text = input) {
    const value = text.trim();
    if ((!value && attachments.length === 0) || busy) return;
    
    let fullContent = value;
    if (attachments.length > 0) {
      const summaryText = attachments.map(a => `[Attached file: ${a.name} (${Math.round(a.size / 1024)} KB)]`).join(" ");
      fullContent = value ? `${value} \n\n${summaryText}` : summaryText;
    }

    const currentAttachments = [...attachments];
    const next: Message[] = [...messages, { role: "user", content: fullContent, attachments: currentAttachments }];
    setMessages(next);
    setInput("");
    setAttachments([]);
    setError("");
    setBusy(true);
    try {
      const looksLikeModification = safeDetectIntent(value, messages) === "modification";
      const visualModification = isInstantVisualRequest(value) || isVisualModificationFollowUp(value, messages) || isRestoreDefaultRequest(value);
      if (looksLikeModification && visualModification) {
        const instantResponse = await fetch("/api/modifications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "instant", request: value }) });
        const instantData = await instantResponse.json();
        if (!instantResponse.ok) throw new Error(instantData.error || "MUTAM could not apply that instant change.");
        if (instantData.reset) {
          const originalTheme: RuntimeTheme = { backgroundColor: "#F7F4EA", foregroundColor: "#242424", accentColor: "#9ABF8D" };
          setRuntimeTheme(originalTheme);
          localStorage.setItem("mutam-runtime-theme", JSON.stringify(originalTheme));
          setMessages([...next, { role: "assistant", content: instantData.message || "Restored the original default appearance." }]);
          return;
        }
        if (instantData.theme) { const nextTheme = instantData.theme as RuntimeTheme; setRuntimeTheme(nextTheme); localStorage.setItem("mutam-runtime-theme", JSON.stringify(nextTheme)); setMessages([...next, { role: "assistant", content: instantData.message || "Applied instantly." }]); return; }
      }
      if (looksLikeModification) {
        const modificationResponse = await fetch("/api/modifications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "change", request: value }) });
        const modificationData = await modificationResponse.json();
        if (!modificationResponse.ok) throw new Error(modificationData.error || "MUTAM could not make that change.");
        if (modificationData.changed) { setMessages([...next, { role: "assistant", content: modificationData.message || "The code update is deploying now." }]); return; }
      }
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "MUTAM could not respond.");
      setMessages([...next, { role: "assistant", content: data.message || "", imageData: data.imageData }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void send();
  }

  function keyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void send();
    }
  }

  function toggleRecording() {
    if (recording) {
      recognitionRef.current?.stop();
      return;
    }

    const speechWindow = window as SpeechRecognitionWindow;
    const Recognition = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
    if (!Recognition) {
      setError("Speech recognition is not supported by this browser. Try the latest Chrome on Android or desktop.");
      return;
    }

    try {
      const recognition = new Recognition();
      recognition.lang = navigator.language || "en-GB";
      recognition.interimResults = false;
      recognition.continuous = true;
      recognition.onresult = event => {
        let transcript = "";
        for (let index = event.resultIndex; index < event.results.length; index += 1) {
          const result = event.results[index];
          if (result.isFinal) transcript += result[0].transcript;
        }
        const spokenText = transcript.trim();
        if (spokenText) {
          setInput(current => {
            const separator = current && !/\s$/.test(current) ? " " : "";
            return current + separator + spokenText;
          });
        }
      };
      recognition.onerror = event => {
        setRecording(false);
        const messages: Record<string, string> = {
          "not-allowed": "Microphone permission was denied. Allow microphone access in your browser settings.",
          "audio-capture": "No working microphone was found.",
          "no-speech": "No speech was detected. Try again.",
          network: "Speech recognition needs a network connection. Check your connection and try again."
        };
        setError(messages[event.error] || `Speech recognition error: ${event.error}.`);
      };
      recognition.onend = () => {
        setRecording(false);
        recognitionRef.current = null;
      };
      recognitionRef.current = recognition;
      setError("Listening… Speak clearly. Tap the microphone again to stop.");
      recognition.start();
      setRecording(true);
    } catch {
      recognitionRef.current = null;
      setRecording(false);
      setError("MUTAM could not start the microphone. Check browser microphone permissions and try again.");
    }
  }

  function newChat() {
    if (messages.length) {
      const firstUserMessage = messages.find(message => message.role === "user")?.content || "New conversation";
      setChatHistory(current => [{ id: String(Date.now()), title: firstUserMessage.slice(0, 48), messages, savedAt: Date.now() }, ...current].slice(0, 50));
    }
    setMessages([]);
    setMenuOpen(false);
    setError("");
    inputRef.current?.focus();
  }

  function openSavedChat(chat: ChatHistoryItem) {
    if (messages.length) {
      const firstUserMessage = messages.find(message => message.role === "user")?.content || "New conversation";
      setChatHistory(current => [{ id: String(Date.now()), title: firstUserMessage.slice(0, 48), messages, savedAt: Date.now() }, ...current].slice(0, 50));
    }
    setMessages(chat.messages);
    setError("");
    setMenuOpen(false);
  }

  return (
    <main className="app-shell" style={runtimeTheme ? ({
        "--background": runtimeTheme.backgroundColor,
        "--foreground": runtimeTheme.foregroundColor,
        "--accent": runtimeTheme.accentColor,
        "--muted": runtimeTheme.mutedColor || "#858585",
        "--surface": runtimeTheme.surfaceColor || "#FFFFFF",
        "--surface-paint": runtimeTheme.surfaceMode === "glass" ? "color-mix(in srgb, " + (runtimeTheme.surfaceColor || "#FFFFFF") + " 78%, transparent)" : (runtimeTheme.surfaceColor || "#FFFFFF"),
        "--surface-blur": runtimeTheme.surfaceMode === "glass" ? "16px" : "0px",
        "--surface-text": runtimeTheme.surfaceTextColor || runtimeTheme.foregroundColor,
        "--border-color": runtimeTheme.borderColor || "#dedede",
        "--user-bubble": runtimeTheme.userBubbleColor || runtimeTheme.accentColor,
        "--user-bubble-text": runtimeTheme.userBubbleTextColor || "#172016",
        "--assistant-text": runtimeTheme.assistantTextColor || runtimeTheme.foregroundColor,
        "--composer-surface": runtimeTheme.composerColor || (runtimeTheme.surfaceMode === "glass" ? "color-mix(in srgb, " + (runtimeTheme.surfaceColor || "#FFFFFF") + " 78%, transparent)" : (runtimeTheme.surfaceColor || "#FFFFFF")),
        "--composer-text": runtimeTheme.composerTextColor || runtimeTheme.foregroundColor,
        "--background-paint": runtimeTheme.backgroundMode === "gradient"
          ? "linear-gradient(135deg, " + runtimeTheme.backgroundColor + ", " + (runtimeTheme.backgroundSecondaryColor || runtimeTheme.backgroundColor) + ")"
          : runtimeTheme.backgroundColor,
        "--font-choice": runtimeTheme.fontFamily === "modern" ? "Inter, ui-sans-serif, system-ui, sans-serif"
          : runtimeTheme.fontFamily === "monospace" ? "ui-monospace, SFMono-Regular, Menlo, monospace"
          : runtimeTheme.fontFamily === "serif" ? "Georgia, 'Times New Roman', serif"
          : "Arial, Helvetica, sans-serif",
        "--corner-radius": runtimeTheme.cornerStyle === "sharp" ? "8px" : runtimeTheme.cornerStyle === "round" ? "24px" : runtimeTheme.cornerStyle === "soft" ? "16px" : "22px",
        "--bubble-radius": runtimeTheme.cornerStyle === "sharp" ? "8px" : runtimeTheme.cornerStyle === "round" ? "24px" : runtimeTheme.cornerStyle === "soft" ? "16px" : "20px",
        "--surface-shadow": runtimeTheme.shadowMode === "glow"
          ? "0 0 24px " + runtimeTheme.accentColor + "55"
          : runtimeTheme.shadowMode === "soft" ? "0 4px 24px rgba(0,0,0,.10)" : runtimeTheme.shadowMode === "none" ? "none" : "0 2px 12px rgba(0,0,0,.045)",
        background: "var(--background-paint)"
      } as React.CSSProperties) : undefined}>
      {menuOpen && (
        <div className="menu-backdrop" onClick={() => setMenuOpen(false)}>
          <aside className="side-menu" onClick={event => event.stopPropagation()} aria-label="Main menu">
            <div className="side-menu-top">
              <img className="side-menu-logo" src="/mutam-logo.svg" alt="MUTAM" />
              <button className="menu-close" onClick={() => setMenuOpen(false)} aria-label="Close menu">×</button>
            </div>
            <button className="menu-new-chat" onClick={newChat}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
              <span>New chat</span>
            </button>
            <div className="menu-section-label">Recent</div>
            <div className="menu-history">
              {chatHistory.length ? chatHistory.map(chat => (
                <button className="menu-history-item" key={chat.id} onClick={() => openSavedChat(chat)}>{chat.title}</button>
              )) : <p className="menu-empty-history">Your previous chats will appear here.</p>}
            </div>
            <div className="menu-footer">MUTAM · Gemini connected: {configured ? "Yes" : "No"}</div>
          </aside>
        </div>
      )}
      <header className="app-header">
        <button className="menu-toggle" onClick={() => setMenuOpen(true)} aria-label="Open menu" title="Menu">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M3 12h18M3 18h18" /></svg>
        </button>
        <img className="app-logo" src="/mutam-logo.svg" alt="MUTAM" />
        <a className="chatgpt-link" href="https://chatgpt.com" target="_blank" rel="noopener noreferrer">ChatGPT</a>
      </header>

      <section className="chat-area" aria-label="Conversation">
        {messages.length === 0 ? (
          <div className="welcome">
            <h1>What would you like to work on?</h1>
            <p>Ask MUTAM anything.</p>
          </div>
        ) : (
          <div className="messages">
            {messages.map((message, index) => (
              <article className={`message ${message.role}`} key={index}>
                <div className="message-text">
                  {message.attachments && message.attachments.length > 0 && (
                    <div className="message-attachments-preview">
                      {message.attachments.map((att, attIdx) => (
                        <div key={attIdx} className="message-attachment-chip">
                          {att.type.startsWith("image/") ? (
                            <img src={att.content} alt={att.name} className="chip-thumb" />
                          ) : (
                            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                          )}
                          <span>{att.name}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {message.content}
                </div>
                {message.imageData && (
                  <img
                    src={message.imageData}
                    alt="Image generated by MUTAM"
                    style={{ display: "block", width: "100%", maxWidth: 640, height: "auto", borderRadius: 14, marginTop: 10 }}
                  />
                )}
              </article>
            ))}
            {busy && <div className="message assistant"><div className="typing" aria-label="MUTAM is thinking"><i /><i /><i /></div></div>}
            {error && <div className="error-message">{error}</div>}
            <div ref={bottomRef} />
          </div>
        )}
      </section>

      <footer className="composer-area">
        <form className="composer" onSubmit={submit}>
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileSelect}
            multiple
            accept="image/*,application/pdf,.txt,.md,.csv,.json,.js,.ts,.html,.css"
            style={{ display: "none" }}
          />
          <button
            type="button"
            className="composer-attach"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Attach files"
            title="Attach images, PDFs or documents"
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
            </svg>
          </button>
          <div className="composer-input-wrapper">
            {attachments.length > 0 && (
              <div className="composer-attachments">
                {attachments.map((att, index) => (
                  <div key={index} className="attachment-chip">
                    {att.type.startsWith("image/") ? (
                      <img src={att.content} alt={att.name} className="chip-thumb" />
                    ) : (
                      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                    )}
                    <span className="chip-name" title={att.name}>{att.name}</span>
                    <button
                      type="button"
                      className="chip-remove"
                      onClick={() => removeAttachment(index)}
                      aria-label={`Remove ${att.name}`}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
            <textarea
              ref={inputRef}
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={keyDown}
              placeholder={recording ? "Listening... Speak now..." : "Message MUTAM"}
              rows={1}
              aria-label="Message MUTAM"
            />
          </div>
          <button type="button" className={`composer-mic ${recording ? "recording" : ""}`} onClick={toggleRecording} aria-label="Voice input" aria-pressed={recording} title="Speech to text">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
              <path d="M19 10v1a7 7 0 0 1-14 0v-1" />
              <line x1="12" x2="12" y1="19" y2="22" />
            </svg>
          </button>
          <button type="submit" disabled={(!input.trim() && attachments.length === 0) || busy} aria-label="Send message">
            {busy ? "…" : (
              <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 20V4" />
                <path d="m5 11 7-7 7 7" />
              </svg>
            )}
          </button>
        </form>
        <p className="disclaimer">MUTAM can make mistakes. Verify important information.</p>
      </footer>
    </main>
  );
}