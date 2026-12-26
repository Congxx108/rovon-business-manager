import "./workspace.css";
import { AppShell } from "@/components/app-shell";
import { AppSWRProvider } from "@/components/swr-provider";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppSWRProvider>
      <AppShell>{children}</AppShell>
    </AppSWRProvider>
  );
}
