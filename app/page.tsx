"use client";
import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from "react";
import { detectIntent, isVisualModificationFollowUp } from "@/lib/core/request-routing";

type Message = { role: "user" | "assistant"; content: string; imageData?: string };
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
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<ApiStatus | null>(null);
  const [error, setError] = useState("");
  const [recording, setRecording] = useState(false);
  const [runtimeTheme, setRuntimeTheme] = useState<RuntimeTheme | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    fetch("/api/chat").then(r => r.json()).then(setStatus).catch(() => setStatus(null));
    try { const savedTheme = localStorage.getItem("mutam-runtime-theme"); if (savedTheme) setRuntimeTheme(JSON.parse(savedTheme) as RuntimeTheme); } catch { /* Ignore invalid saved theme data. */ }
    try {
      const saved = localStorage.getItem("mutam-chat-history");
      if (saved) setChatHistory(JSON.parse(saved));
    } catch { /* Ignore unavailable or invalid local history. */ }
  }, []);
  useEffect(() => {
    try { localStorage.setItem("mutam-chat-history", JSON.stringify(chatHistory)); }
    catch { /* History remains available for this session. */ }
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

  async function send(text = input) {
    const value = text.trim();
    if (!value || busy) return;
    const next: Message[] = [...messages, { role: "user", content: value }];
    setMessages(next);
    setInput("");
    setError("");
    setBusy(true);
    try {
      const looksLikeModification = detectIntent(value, messages) === "modification";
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
            const separator = current && !/\\s$/.test(current) ? " " : "";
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
                {message.content && <div className="message-text">{message.content}</div>}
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
          <textarea
            ref={inputRef}
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={keyDown}
            placeholder={recording ? "Listening... Speak now..." : "Message MUTAM"}
            rows={1}
            aria-label="Message MUTAM"
          />
          <button type="button" className={`composer-mic ${recording ? "recording" : ""}`} onClick={toggleRecording} aria-label="Voice input" title="Speech to text">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
              <path d="M19 10v1a7 7 0 0 1-14 0v-1" />
              <line x1="12" x2="12" y1="19" y2="22" />
            </svg>
          </button>
          <button type="submit" disabled={!input.trim() || busy} aria-label="Send message">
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
