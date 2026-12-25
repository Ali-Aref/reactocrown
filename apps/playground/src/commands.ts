import type { ReactoCrownClient } from "@reactocrown/react-native";
import { useCartStore, useProfileStore } from "./stores";

const initialCart = (() => {
  const state = useCartStore.getState();
  return {
    checkout: { ...state.checkout },
    items: state.items.map((item) => ({ ...item })),
    total: state.total,
    password: state.password,
    sequence: state.sequence,
  };
})();

const initialProfile = (() => {
  const state = useProfileStore.getState();
  return {
    profile: {
      ...state.profile,
      preferences: { ...state.profile.preferences },
    },
    flags: { ...state.flags },
    apiToken: state.apiToken,
    sequence: state.sequence,
  };
})();

let configRevision = 0;

/** Registers the three explicit Sprint 10 development commands. */
export function registerPlaygroundCommands(client: ReactoCrownClient): () => void {
  const teardowns = [
    client.registerCommand({
      id: "playground.refreshConfig",
      name: "Refresh demo config",
      description:
        "Reloads fictional playground configuration and returns a redacted synthetic token.",
      shortcut: "Ctrl+Shift+R",
      permissions: { mutating: true },
      parameters: [
        {
          name: "scope",
          label: "Configuration scope",
          type: "select",
          required: true,
          options: ["demo", "fixtures"],
          description: "Which fictional configuration set to reload.",
        },
        {
          name: "reason",
          label: "Reason",
          type: "string",
          required: true,
          description: "Short synthetic audit reason; blank input is rejected on both sides.",
        },
      ],
      handler: (params) => {
        configRevision += 1;
        return {
          scope: params.scope,
          reason: params.reason,
          revision: configRevision,
          refreshedAtMs: Date.now(),
          experimentalSync: useProfileStore.getState().flags.experimentalSync,
          apiToken: "synthetic-command-api-token",
        };
      },
    }),
    client.registerCommand({
      id: "playground.toggleFlag",
      name: "Toggle fake development flag",
      description:
        "Sets the synthetic experimentalSync flag in the playground Zustand profile store.",
      permissions: { mutating: true },
      parameters: [
        {
          name: "enabled",
          label: "Enabled",
          type: "boolean",
          required: true,
          description: "Whether the fictional development flag is enabled.",
        },
      ],
      handler: (params) => {
        useProfileStore.setState((state) => ({
          flags: { ...state.flags, experimentalSync: params.enabled === true },
          sequence: state.sequence + 1,
        }));
        return {
          experimentalSync: useProfileStore.getState().flags.experimentalSync,
          updatedAtMs: Date.now(),
        };
      },
    }),
    client.registerCommand({
      id: "playground.resetState",
      name: "Reset fictional state",
      description:
        "Resets only synthetic playground Zustand store data. Marked destructive; requires confirmation.",
      permissions: { destructive: true, mutating: true },
      parameters: [
        {
          name: "scope",
          label: "Reset scope",
          type: "select",
          required: true,
          options: ["cart", "profile", "all"],
          description: "Which synthetic store snapshot to restore.",
        },
      ],
      handler: (params) => {
        const scope = params.scope;
        if (scope === "cart" || scope === "all") {
          useCartStore.setState({
            checkout: { ...initialCart.checkout },
            items: initialCart.items.map((item) => ({ ...item })),
            total: initialCart.total,
            password: initialCart.password,
            sequence: initialCart.sequence,
          });
        }
        if (scope === "profile" || scope === "all") {
          useProfileStore.setState({
            profile: {
              ...initialProfile.profile,
              preferences: { ...initialProfile.profile.preferences },
            },
            flags: { ...initialProfile.flags },
            apiToken: initialProfile.apiToken,
            sequence: initialProfile.sequence,
          });
        }
        return {
          reset: scope,
          cartSequence: useCartStore.getState().sequence,
          profileSequence: useProfileStore.getState().sequence,
          resetAtMs: Date.now(),
        };
      },
    }),
  ];
  return () => {
    for (const teardown of teardowns) {
      try {
        teardown();
      } catch {
        // Unregistering a command after disconnect must stay isolated.
      }
    }
  };
}
