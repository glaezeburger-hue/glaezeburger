import { create } from 'zustand';
import { generateUuidV4 } from '@/lib/format';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
}

interface UiState {
  sidebarCollapsed: boolean;
  mobileMenuOpen: boolean;
  isOnline: boolean;
  printerConnected: boolean;
  printerName: string | null;
  toasts: ToastItem[];
  toggleSidebar: () => void;
  setMobileMenuOpen: (open: boolean) => void;
  setOnline: (online: boolean) => void;
  setPrinterStatus: (connected: boolean, name: string | null) => void;
  toast: (params: Omit<ToastItem, 'id'>) => void;
  dismissToast: (id: string) => void;
}

export const useUiStore = create<UiState>((set) => ({
  sidebarCollapsed: true,
  mobileMenuOpen: false,
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  printerConnected: false,
  printerName: null,
  toasts: [],

  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setMobileMenuOpen: (open) => set({ mobileMenuOpen: open }),
  setOnline: (online) => set({ isOnline: online }),
  setPrinterStatus: (connected, name) => set({ printerConnected: connected, printerName: name }),

  toast: (params) => {
    const id = generateUuidV4();
    set((s) => ({ toasts: [...s.toasts.slice(-3), { ...params, id }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, params.type === 'error' ? 5000 : 3200);
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
