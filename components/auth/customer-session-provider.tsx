"use client";

import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { CustomerSessionStore } from "@/lib/auth/customer-session";

const Context = createContext<CustomerSessionStore | null>(null);
export function CustomerSessionProvider({ slug, children }: { slug: string; children: ReactNode }) {
  // The keyed boundary also discards local pagination and observers on business changes.
  return <SessionBoundary key={slug} slug={slug}>{children}</SessionBoundary>;
}
function SessionBoundary({ slug, children }: { slug: string; children: ReactNode }) {
  const [store] = useState(() => new CustomerSessionStore(slug));
  useEffect(() => { void store.restore(); return () => store.dispose(); }, [store]);
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === "visible") void store.refresh(); };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [store]);
  return <Context.Provider value={store}><QueryClientProvider client={store.cache}>{children}</QueryClientProvider></Context.Provider>;
}
export function useCustomerSession() {
  const store = useContext(Context);
  if (!store) throw new Error("CustomerSessionProvider required");
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
  return { store, state };
}
