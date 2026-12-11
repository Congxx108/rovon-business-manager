'use client';
import { useEffect, useRef, useState } from 'react';
import { SESSION_REQUIRED, SESSION_RESTORED } from '@/lib/catalog/catalogSession';

export default function SessionRecovery({ userId, email: currentEmail }) {
  const [required, setRequired] = useState(false), [busy, setBusy] = useState(false);
  const [email, setEmail] = useState(currentEmail), [password, setPassword] = useState(''), [error, setError] = useState('');
  const formRef = useRef(null);
  useEffect(() => {
    const requireLogin = () => setRequired(true), restored = () => { setRequired(false); setPassword(''); setError(''); };
    window.addEventListener(SESSION_REQUIRED, requireLogin); window.addEventListener(SESSION_RESTORED, restored);
    return () => { window.removeEventListener(SESSION_REQUIRED, requireLogin); window.removeEventListener(SESSION_RESTORED, restored); };
  }, []);
  useEffect(() => {
    if (!required) return;
    const previousFocus = document.activeElement;
    formRef.current?.querySelector('input')?.focus();
    return () => { if (previousFocus?.isConnected) previousFocus.focus(); };
  }, [required]);
  async function login(event) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const response = await fetch('/api/catalog/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, userId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || '登录失败，请重试。');
      window.dispatchEvent(new Event(SESSION_RESTORED));
    } catch (e) { setError(e.message || '登录失败，请重试。'); }
    finally { setBusy(false); }
  }
  function keepFocus(event) {
    event.stopPropagation();
    if (event.key !== 'Tab') return;
    const nodes = [...formRef.current.querySelectorAll('input:not(:disabled),button:not(:disabled)')];
    if (event.shiftKey && document.activeElement === nodes[0]) { event.preventDefault(); nodes.at(-1)?.focus(); }
    else if (!event.shiftKey && document.activeElement === nodes.at(-1)) { event.preventDefault(); nodes[0]?.focus(); }
  }
  if (!required) return null;
  return <div className="f-overlay f-session-overlay" onKeyDown={keepFocus}>
    <section className="f-panel f-session-card" role="dialog" aria-modal="true" aria-labelledby="session-title">
      <h2 id="session-title">重新登录，继续编辑</h2>
      <p className="f-help">登录已失效。本页未保存的内容仍保留；登录成功后，请重新点击保存或导出。</p>
      <form ref={formRef} onSubmit={login}>
        <fieldset disabled={busy} className="space-y-4">
          <label className="f-field">邮箱<input className="f-control" type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} /></label>
          <label className="f-field">密码<input className="f-control" type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></label>
          {error && <p role="alert" className="text-red-700">{error}</p>}
          <button className="f-button primary" type="submit">{busy ? '正在登录…' : '登录并继续'}</button>
        </fieldset>
      </form>
    </section>
  </div>;
}
