import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Branch, User } from '@/types/api';

interface AuthState {
  token: string | null;
  user: User | null;
  activeBranchId: number | 'all' | null;
  activeBranch: Branch | null;
  availableBranches: Branch[];
  setSession: (payload: {
    token: string;
    user: User;
    activeBranchId: number | null;
    availableBranches: Branch[];
  }) => void;
  updateContext: (payload: {
    user: User;
    activeBranchId: number | 'all' | null;
    activeBranch: Branch | null;
    availableBranches: Branch[];
  }) => void;
  setActiveBranch: (branchId: number | 'all', branch?: Branch | null) => void;
  clearSession: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      token: null,
      user: null,
      activeBranchId: null,
      activeBranch: null,
      availableBranches: [],

      setSession: ({ token, user, activeBranchId, availableBranches }) => {
        const resolvedId = activeBranchId ?? availableBranches[0]?.id ?? user.branch_id ?? null;
        const resolvedBranch = availableBranches.find((b) => b.id === resolvedId) ?? user.branch ?? null;
        set({
          token,
          user,
          activeBranchId: resolvedId,
          activeBranch: resolvedBranch,
          availableBranches,
        });
      },

      updateContext: ({ user, activeBranchId, activeBranch, availableBranches }) => {
        set({ user, activeBranchId, activeBranch, availableBranches });
      },

      setActiveBranch: (branchId, branch) => {
        const current = get().availableBranches;
        set({
          activeBranchId: branchId,
          activeBranch:
            branchId === 'all' ? null : (branch ?? current.find((b) => b.id === branchId) ?? null),
        });
      },

      clearSession: () => {
        set({
          token: null,
          user: null,
          activeBranchId: null,
          activeBranch: null,
          availableBranches: [],
        });
      },
    }),
    { name: 'glaeze-pos-auth' }
  )
);

export function isOwnerRole(user: User | null | undefined): boolean {
  return user?.role === 'owner' || user?.role === 'super_owner';
}

export function isSuperOwnerRole(user: User | null | undefined): boolean {
  return user?.role === 'super_owner';
}
