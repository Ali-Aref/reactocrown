import { create } from "zustand";

export type ToastVariant = "info" | "success" | "error";

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant: ToastVariant;
}

interface ToastState {
  toasts: ToastItem[];
  addToast: (toast: ToastItem) => void;
  dismissToast: (id: string) => void;
  clearToasts: () => void;
}

let toastCounter = 0;
const TOAST_DURATION_MS = 4500;

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  addToast: (toast) =>
    set((state) => ({
      toasts: [...state.toasts.filter((item) => item.id !== toast.id), toast].slice(-4),
    })),
  dismissToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((toast) => toast.id !== id),
    })),
  clearToasts: () => set({ toasts: [] }),
}));

export function pushToast(input: Omit<ToastItem, "id" | "variant"> & { variant?: ToastVariant }) {
  toastCounter += 1;
  const id = `toast-${Date.now()}-${toastCounter}`;
  const toast: ToastItem = {
    id,
    title: input.title,
    variant: input.variant ?? "info",
    ...(input.description ? { description: input.description } : {}),
  };
  useToastStore.getState().addToast(toast);
  if (typeof window !== "undefined") {
    window.setTimeout(() => {
      useToastStore.getState().dismissToast(id);
    }, TOAST_DURATION_MS);
  }
  return id;
}
