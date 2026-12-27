import { create } from 'zustand';
import { generateUuidV4 } from '@/lib/format';

export type ToastType = 'success' | 'error' | 'warning' | 'info';
export type NetworkState = 'online' | 'degraded' | 'offline';

export interface ToastItem {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
}

interface UiState {
  sidebarCollapsed: boolean;
  mobileMenuOpen: boolean;
  networkState: NetworkState;
  isOnline: boolean;
  lastHeartbeatAt: string | null;
  storagePersisted: boolean | null;
  syncAuthPaused: boolean;
  printerConnected: boolean;
  printerName: string | null;
  toasts: ToastItem[];
  toggleSidebar: () => void;
  setMobileMenuOpen: (open: boolean) => void;
  setNetworkState: (state: NetworkState, checkedAt?: string) => void;
  setOnline: (online: boolean) => void;
  setStoragePersisted: (persisted: boolean | null) => void;
  setSyncAuthPaused: (paused: boolean) => void;
  setPrinterStatus: (connected: boolean, name: string | null) => void;
  toast: (params: Omit<ToastItem, 'id'>) => void;
  dismissToast: (id: string) => void;
}

const initialOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

export const useUiStore = create<UiState>((set) => ({
  sidebarCollapsed: true,
  mobileMenuOpen: false,
  networkState: initialOnline ? 'online' : 'offline',
  isOnline: initialOnline,
  lastHeartbeatAt: null,
  storagePersisted: null,
  syncAuthPaused: false,
  printerConnected: false,
  printerName: null,
  toasts: [],

  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setMobileMenuOpen: (open) => set({ mobileMenuOpen: open }),
  setNetworkState: (networkState, checkedAt) =>
    set((s) => ({
      networkState,
      isOnline: networkState !== 'offline',
      lastHeartbeatAt: checkedAt ?? s.lastHeartbeatAt,
    })),
  setOnline: (online) =>
    set({
      isOnline: online,
      networkState: online ? 'online' : 'offline',
    }),
  setStoragePersisted: (storagePersisted) => set({ storagePersisted }),
  setSyncAuthPaused: (syncAuthPaused) => set({ syncAuthPaused }),
  setPrinterStatus: (connected, name) => set({ printerConnected: connected, printerName: name }),

  toast: (params) => {
    const id = generateUuidV4();
    set((s) => ({ toasts: [...s.toasts.slice(-3), { ...params, id }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, params.type === 'error' ? 5000 : 3500);
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
