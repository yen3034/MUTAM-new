"use client";
import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from "react";

type Message = { role: "user" | "assistant"; content: string; imageData?: string };
type ChatHistoryItem = { id: string; title: string; messages: Message[]; savedAt: number };
type ApiStatus = { providers?: { id: string; configured: boolean }[] };
type PendingProposal = { approvalToken: string; path: string; oldContent: string; newContent: string; summary: string };

export default function Home() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [chatHistory, setChatHistory] = useState<ChatHistoryItem[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<ApiStatus | null>(null);
  const [error, setError] = useState("");
  const [pendingProposal, setPendingProposal] = useState<PendingProposal | null>(null);
  const [modificationStatus, setModificationStatus] = useState("");
  const [showUnlock, setShowUnlock] = useState(false);
  const [ownerPassword, setOwnerPassword] = useState("");
  const [queuedModification, setQueuedModification] = useState("");
  const [pullRequestUrl, setPullRequestUrl] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    fetch("/api/chat").then(r => r.json()).then(setStatus).catch(() => setStatus(null));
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

  const configured = status?.providers?.some(p => p.configured) ?? false;

  async function send(text = input) {
    const value = text.trim();
    if (!value || busy) return;
    const next: Message[] = [...messages, { role: "user", content: value }];
    setMessages(next);
    setInput("");
    setError("");
    setPendingProposal(null);
    setModificationStatus("");
    setPullRequestUrl("");
    setShowUnlock(false);
    setBusy(true);
    try {
      const looksLikeModification = /\b(change|update|edit|modify|add|remove|delete|replace|build|create|redesign|restyle|make|turn|set|put)\b/i.test(value) && /\b(background|button|microphone|mic|logo|font|colour|color|layout|page|website|interface|component|css|html|code|header|footer|composer|chat)\b/i.test(value);
      if (looksLikeModification) {
        const modificationResponse = await fetch("/api/modifications", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "propose", request: value })
        });
        const modificationData = await modificationResponse.json();
        if (modificationResponse.status === 401 && modificationData.needsUnlock) {
          setShowUnlock(true);
          setQueuedModification(value);
          setMessages([...next, { role: "assistant", content: "The Modification Engine needs the owner access code before it can prepare changes." }]);
          return;
        }
        if (!modificationResponse.ok) throw new Error(modificationData.error || "MUTAM could not prepare that change.");
        if (modificationData.isModification) {
          setMessages([...next, { role: "assistant", content: "I have prepared a change for your review. Nothing has been changed yet." }]);
          setPendingProposal({ approvalToken: modificationData.approvalToken, path: modificationData.path, oldContent: modificationData.oldContent, newContent: modificationData.newContent, summary: modificationData.summary });
          return;
        }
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

  function newChat() {
    if (messages.length) {
      const firstUserMessage = messages.find(message => message.role === "user")?.content || "New conversation";
      setChatHistory(current => [{ id: String(Date.now()), title: firstUserMessage.slice(0, 48), messages, savedAt: Date.now() }, ...current].slice(0, 50));
    }
    setMessages([]);
    setMenuOpen(false);
    setError("");
    setPendingProposal(null);
    setModificationStatus("");
    setShowUnlock(false);
    setPullRequestUrl("");
    inputRef.current?.focus();
  }

  function openSavedChat(chat: ChatHistoryItem) {
    if (messages.length) {
      const firstUserMessage = messages.find(message => message.role === "user")?.content || "New conversation";
      setChatHistory(current => [{ id: String(Date.now()), title: firstUserMessage.slice(0, 48), messages, savedAt: Date.now() }, ...current].slice(0, 50));
    }
    setMessages(chat.messages);
    setError("");
    setPendingProposal(null);
    setModificationStatus("");
    setShowUnlock(false);
    setPullRequestUrl("");
    setMenuOpen(false);
  }

  return (
    <main className="app-shell">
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
        {pendingProposal && (
          <section className="modification-review" aria-label="Proposed code change">
            <div className="modification-review-heading">Proposed change</div>
            <p>{pendingProposal.summary}</p>
            <div className="modification-file">File: <code>{pendingProposal.path}</code></div>
            <details>
              <summary>View the current file</summary>
              <pre>{pendingProposal.oldContent}</pre>
            </details>
            <details>
              <summary>View the proposed replacement</summary>
              <pre>{pendingProposal.newContent}</pre>
            </details>
            <div className="modification-actions">
              <button type="button" className="approve-change" disabled={busy} onClick={async () => {
                setBusy(true); setError(""); setModificationStatus("");
                try {
                  const response = await fetch("/api/modifications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "apply", approvalToken: pendingProposal.approvalToken }) });
                  const data = await response.json();
                  if (!response.ok) throw new Error(data.error || "MUTAM could not apply the approved change.");
                  setPendingProposal(null);
                  setModificationStatus("The change was committed to a separate branch and a draft pull request was created. It has not been deployed.");
                  setMessages(current => [...current, { role: "assistant", content: "The approved change is ready for review on GitHub." }]);
                  if (data.pullRequestUrl) setPullRequestUrl(data.pullRequestUrl);
                } catch (err) { setError(err instanceof Error ? err.message : "The change could not be applied."); }
                finally { setBusy(false); }
              }}>Approve and prepare GitHub review</button>
              <button type="button" className="reject-change" onClick={() => { setPendingProposal(null); setModificationStatus("The proposed change was rejected. No repository files were changed."); }}>Reject</button>
            </div>
            <small>Approval creates a draft pull request on a separate branch. It does not deploy.</small>
          </section>
        )}
        {showUnlock && (
          <section className="modification-review" aria-label="Owner access">
            <div className="modification-review-heading">Owner access required</div>
            <p>Enter the access code configured for MUTAM to prepare this change.</p>
            <input className="owner-access-input" type="password" value={ownerPassword} onChange={e => setOwnerPassword(e.target.value)} placeholder="Owner access code" autoComplete="current-password" />
            <div className="modification-actions">
              <button type="button" className="approve-change" disabled={!ownerPassword || busy} onClick={async () => {
                setBusy(true); setError("");
                try {
                  const unlockResponse = await fetch("/api/modifications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "unlock", password: ownerPassword }) });
                  const unlockData = await unlockResponse.json();
                  if (!unlockResponse.ok) throw new Error(unlockData.error || "Access was not granted.");
                  const proposalResponse = await fetch("/api/modifications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "propose", request: queuedModification }) });
                  const proposalData = await proposalResponse.json();
                  if (!proposalResponse.ok) throw new Error(proposalData.error || "MUTAM could not prepare the change.");
                  setPendingProposal({ approvalToken: proposalData.approvalToken, path: proposalData.path, oldContent: proposalData.oldContent, newContent: proposalData.newContent, summary: proposalData.summary });
                  setShowUnlock(false); setOwnerPassword("");
                  setMessages(current => [...current, { role: "assistant", content: "The proposed change is ready for your review. Nothing has been changed yet." }]);
                } catch (err) { setError(err instanceof Error ? err.message : "Access could not be verified."); }
                finally { setBusy(false); }
              }}>Unlock and prepare change</button>
              <button type="button" className="reject-change" onClick={() => { setShowUnlock(false); setOwnerPassword(""); }}>Cancel</button>
            </div>
          </section>
        )}
        {modificationStatus && <p className="modification-status">{modificationStatus}</p>}
        {pullRequestUrl && <p className="modification-status"><a href={pullRequestUrl} target="_blank" rel="noreferrer">Open the draft GitHub pull request</a></p>}
      </section>

      <footer className="composer-area">
        <form className="composer" onSubmit={submit}>
          <textarea
            ref={inputRef}
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={keyDown}
            placeholder="Message MUTAM"
            rows={1}
            aria-label="Message MUTAM"
          />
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
