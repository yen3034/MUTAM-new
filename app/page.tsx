"use client";
import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from "react";
type Message = { role: "user" | "assistant"; content: string };
type ApiStatus = { providers?: { id: string; configured: boolean }[] };
const starters = [
  { title: "Challenge an idea", prompt: "I have an idea. Help me test its assumptions and find weaknesses." },
  { title: "Understand something", prompt: "Explain a difficult concept clearly, including what is uncertain about it." },
  { title: "Build something", prompt: "Help me plan a practical project, identify risks and work through the first step." },
];
export default function Home() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<ApiStatus | null>(null);
  const [error, setError] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { fetch("/api/chat").then(r => r.json()).then(setStatus).catch(() => setStatus(null)); }, []);
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, busy]);
  const configured = status?.providers?.some(p => p.configured) ?? false;
  async function send(text = input) {
    const value = text.trim(); if (!value || busy) return;
    const next: Message[] = [...messages, { role: "user", content: value }];
    setMessages(next); setInput(""); setError(""); setBusy(true);
    try {
      const response = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: next }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || "MUTAM could not respond.");
      setMessages([...next, { role: "assistant", content: data.message }]);
    } catch (err) { setError(err instanceof Error ? err.message : "Something went wrong."); }
    finally { setBusy(false); inputRef.current?.focus(); }
  }
  function submit(e: FormEvent) { e.preventDefault(); void send(); }
  function keyDown(e: KeyboardEvent<HTMLTextAreaElement>) { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }
  function newChat() { setMessages([]); setError(""); setMenuOpen(false); inputRef.current?.focus(); }
  return <main className="shell">
    <aside className={`sidebar ${menuOpen ? "sidebar-open" : ""}`}>
      <div className="brand"><img className="brand-logo" src="/mutam-logo.svg" alt="MUTAM" /><button className="mobile-close" onClick={() => setMenuOpen(false)} aria-label="Close menu">×</button></div>
      <button className="new-chat" onClick={newChat}><span>＋</span> New conversation</button>
      <div className="side-label">WORKSPACE</div>
      <div className="side-item active"><span className="side-icon">◈</span> Assistant</div>
      <div className="side-item muted"><span className="side-icon">⌘</span> Core systems <small>In development</small></div>
      <div className="side-item muted"><span className="side-icon">⤢</span> Modification engine <small>In development</small></div>
      <div className="side-spacer"/>
      <div className="side-status"><span className={`status-dot ${configured ? "online" : ""}`}/><div><strong>{configured ? "Provider connected" : "Provider not configured"}</strong><small>{configured ? "MUTAM Core is ready" : "Add an API key to activate"}</small></div></div>
      <div className="side-footer">MUTAM · EARLY ACCESS <span>v0.1</span></div>
    </aside>
    {menuOpen && <button className="scrim" onClick={() => setMenuOpen(false)} aria-label="Close menu"/>}
    <section className="main-panel">
      <header className="topbar"><button className="mobile-menu" onClick={() => setMenuOpen(true)} aria-label="Open menu">☰</button><div className="breadcrumb">Workspace <span>/</span> <strong>Assistant</strong></div><div className="top-right"><span className="top-indicator"/> CORE ONLINE</div></header>
      <div className="conversation">
        {messages.length === 0 ? <div className="welcome">
          <div className="eyebrow"><span/> AN INDEPENDENT WAY TO THINK</div>
          <h1>Think beyond<br/><em>agreement.</em></h1>
          <p className="welcome-copy">A space to question assumptions, explore difficult ideas and turn clear thinking into action.</p>
          <div className="starter-grid">{starters.map(item => <button className="starter" key={item.title} onClick={() => void send(item.prompt)}><span className="starter-arrow">↗</span><strong>{item.title}</strong><small>{item.prompt}</small></button>)}</div>
          {!configured && <div className="setup-note"><span>!</span><div><strong>One setup step remains</strong><p>Add <code>GEMINI_API_KEY</code> to your Vercel environment variables to enable conversations. The interface is ready, but the AI provider is not connected yet.</p></div></div>}
        </div> : <div className="messages">
          <div className="conversation-heading"><span>CONVERSATION</span><button onClick={newChat}>Clear chat</button></div>
          {messages.map((m, i) => <article className={`message ${m.role}`} key={i}><div className="avatar">{m.role === "assistant" ? "M" : "Y"}</div><div className="message-body"><div className="message-label">{m.role === "assistant" ? "MUTAM" : "YOU"}</div><div className="message-text">{m.content}</div></div></article>)}
          {busy && <article className="message assistant"><div className="avatar">M</div><div className="message-body"><div className="message-label">MUTAM</div><div className="typing"><i/><i/><i/></div></div></article>}
          {error && <div className="error-box"><strong>Request failed</strong><p>{error}</p></div>}<div ref={bottomRef}/>
        </div>}
      </div>
      <div className="composer-wrap"><form className="composer" onSubmit={submit}><textarea ref={inputRef} value={input} onChange={e => setInput(e.target.value)} onKeyDown={keyDown} placeholder="Ask MUTAM anything..." rows={1} aria-label="Message MUTAM"/><div className="composer-bottom"><span>ENTER TO SEND · SHIFT + ENTER FOR NEW LINE</span><button type="submit" disabled={!input.trim() || busy} aria-label="Send message">{busy ? "…" : "↑"}</button></div></form><p className="disclaimer">MUTAM can make mistakes. Verify important information.</p></div>
    </section>
  </main>;
}