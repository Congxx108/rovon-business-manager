"use client";

import { useEffect, useState } from "react";
import { Users } from "lucide-react";
import { Badge, Button, inputClassName } from "@/components/ui";

type StaffRoleRow = {
  email: string;
  role: "owner" | "assistant";
  display_name: string | null;
};

export function StaffRolesCard() {
  const [roles, setRoles] = useState<StaffRoleRow[]>([]);
  const [tableMissing, setTableMissing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"owner" | "assistant">("owner");
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  async function reload() {
    try {
      const res = await fetch("/api/settings/staff-roles", { cache: "no-store" });
      const json = (await res.json()) as { roles?: StaffRoleRow[]; tableMissing?: boolean; error?: string };
      if (!res.ok) throw new Error(json.error || "读取团队成员失败");
      setRoles(json.roles ?? []);
      setTableMissing(Boolean(json.tableMissing));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "读取失败");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    fetch("/api/settings/staff-roles", { cache: "no-store" })
      .then(async (res) => {
        const json = (await res.json()) as { roles?: StaffRoleRow[]; tableMissing?: boolean; error?: string };
        if (!res.ok) throw new Error(json.error || "读取团队成员失败");
        if (active) {
          setRoles(json.roles ?? []);
          setTableMissing(Boolean(json.tableMissing));
        }
      })
      .catch((e) => {
        if (active) setErr(e instanceof Error ? e.message : "读取失败");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setMsg("");
    setErr("");
    try {
      const res = await fetch("/api/settings/staff-roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, role, display_name: displayName }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || "保存失败");
      setEmail("");
      setDisplayName("");
      setMsg("已保存团队成员角色。");
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove(targetEmail: string) {
    if (busy || !window.confirm(`确认移除 ${targetEmail} 的角色标注吗？`)) return;
    setBusy(true);
    setMsg("");
    setErr("");
    try {
      const res = await fetch(`/api/settings/staff-roles?email=${encodeURIComponent(targetEmail)}`, {
        method: "DELETE",
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || "移除失败");
      setMsg(`已移除 ${targetEmail}。`);
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "移除失败");
    } finally {
      setBusy(false);
    }
  }

  if (tableMissing) return null;

  return (
    <section className="mt-6 rounded-2xl border border-slate-200/80 bg-white/95 p-5 shadow-sm shadow-slate-200/60">
      <div className="flex items-center gap-2.5">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-indigo-50 text-indigo-700 ring-1 ring-indigo-100">
          <Users className="h-4 w-4" aria-hidden />
        </span>
        <div>
          <h2 className="text-base font-semibold tracking-tight text-slate-950">团队成员与操作留痕</h2>
          <p className="text-xs text-slate-500">
            维护老板与助理的登录邮箱及显示名（扁平协作：老板与助理均可执行日常履约、外币手续费核销及带原因的例外放货，系统自动记录操作人）。
          </p>
        </div>
      </div>

      {loading ? (
        <p className="mt-3 text-xs text-slate-500">正在加载团队成员…</p>
      ) : roles.length > 0 ? (
        <div className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200">
          {roles.map((item) => (
            <div key={item.email} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-slate-900">{item.display_name || item.email}</span>
                <span className="text-xs text-slate-500">{item.email}</span>
                <Badge tone={item.role === "owner" ? "info" : "neutral"}>
                  {item.role === "owner" ? "老板 (owner)" : "助理 (assistant)"}
                </Badge>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRemove(item.email)}
                className="cursor-pointer text-xs font-medium text-rose-700 hover:underline disabled:opacity-50"
              >
                移除
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-3 text-xs text-slate-500">尚未登记成员显示名，可在下方添加。</p>
      )}

      <form onSubmit={handleSave} className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,0.9fr)_auto] sm:items-end">
        <label className="block text-xs font-medium text-slate-700">
          登录邮箱
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@rovon.com"
            className={inputClassName}
          />
        </label>
        <label className="block text-xs font-medium text-slate-700">
          显示名称（选填）
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="例如 Cason / 助理小王"
            className={inputClassName}
          />
        </label>
        <label className="block text-xs font-medium text-slate-700">
          角色标注
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as "owner" | "assistant")}
            className={inputClassName}
          >
            <option value="owner">老板 (owner)</option>
            <option value="assistant">助理 (assistant)</option>
          </select>
        </label>
        <Button type="submit" disabled={busy} className="h-10">
          {busy ? "保存中…" : "添加 / 更新"}
        </Button>
      </form>
      {msg ? <p className="mt-2 text-xs text-emerald-700">{msg}</p> : null}
      {err ? <p className="mt-2 text-xs text-rose-700">{err}</p> : null}
    </section>
  );
}
