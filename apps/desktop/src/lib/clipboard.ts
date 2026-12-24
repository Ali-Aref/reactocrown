import { pushToast } from "@/app/toast-store";

export async function copyText(text: string, label: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      pushToast({ title: `${label} copied`, variant: "success" });
      return true;
    }
    throw new Error("Clipboard API unavailable");
  } catch {
    try {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      const success = document.execCommand("copy");
      document.body.removeChild(textarea);
      if (!success) {
        throw new Error("Copy command failed");
      }
      pushToast({ title: `${label} copied`, variant: "success" });
      return true;
    } catch {
      pushToast({
        title: `Could not copy ${label.toLowerCase()}`,
        description: "Select the text and copy it manually.",
        variant: "error",
      });
      return false;
    }
  }
}
