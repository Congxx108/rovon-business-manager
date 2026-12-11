"use client";

import { createContext, useCallback, useContext, useRef, useState } from "react";
import { catalogHref, type CatalogModule } from "@/lib/catalog/navigation";

type WorkspaceNavigation = {
  switchModule: (module: CatalogModule) => void;
  leave: () => boolean;
  logout: () => Promise<void>;
};

type CatalogNavigation = {
  module: CatalogModule;
  activateModule: (module: CatalogModule) => void;
  bind: (handlers: WorkspaceNavigation) => () => void;
  workspace: React.RefObject<WorkspaceNavigation | null>;
};

const Context = createContext<CatalogNavigation | null>(null);

export function CatalogNavigationProvider({ initialModule, children }: {
  initialModule: CatalogModule;
  children: React.ReactNode;
}) {
  const [module, setModule] = useState(initialModule);
  const workspace = useRef<WorkspaceNavigation | null>(null);

  const bind = useCallback((handlers: WorkspaceNavigation) => {
    workspace.current = handlers;
    return () => { workspace.current = null; };
  }, []);

  const activateModule = useCallback((next: CatalogModule) => {
    window.history.replaceState(null, "", catalogHref(next));
    setModule(next);
  }, []);

  return <Context.Provider value={{ module, activateModule, bind, workspace }}>{children}</Context.Provider>;
}

export function useCatalogNavigation() {
  return useContext(Context);
}
