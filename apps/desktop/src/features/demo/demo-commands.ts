import type { CommandsSnapshot } from "@/features/commands/command-types";

const DEMO_TIME = Date.parse("2026-12-24T12:30:00.000Z");

export const DEMO_COMMANDS_SNAPSHOT: CommandsSnapshot = {
  registry: {
    sessionId: "demo-fixture",
    registryRevision: 1,
    truncated: false,
    capturedAtMs: DEMO_TIME,
    updatedAtMs: DEMO_TIME,
    commands: [
      {
        id: "demo.refreshConfig",
        name: "Refresh demo config",
        description: "Reload fictional development configuration for the demo fixture.",
        destructive: false,
        mutating: true,
        shortcut: "Ctrl+Shift+R",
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
            description: "Short synthetic audit reason; blank input is rejected.",
          },
        ],
      },
      {
        id: "demo.toggleFlag",
        name: "Toggle feature flag",
        description: "Flip a fictional development feature flag.",
        destructive: false,
        mutating: true,
        parameters: [
          {
            name: "enabled",
            label: "Enabled",
            type: "boolean",
            required: true,
          },
        ],
      },
      {
        id: "demo.resetState",
        name: "Reset fictional state",
        description: "Reset only synthetic playground state. Never executed on the demo fixture.",
        destructive: true,
        mutating: true,
        parameters: [
          {
            name: "scope",
            label: "Reset scope",
            type: "select",
            required: true,
            options: ["cart", "profile", "all"],
          },
        ],
      },
    ],
  },
  history: [
    {
      sessionId: "demo-fixture",
      requestId: "demo_cmd_req_1",
      commandId: "demo.toggleFlag",
      commandName: "Toggle feature flag",
      params: { enabled: true },
      status: "success",
      result: { enabled: true, synthetic: true },
      resultTruncated: false,
      durationMs: 18,
      startedAtMs: DEMO_TIME - 60_000,
      executedAtMs: DEMO_TIME - 59_982,
    },
    {
      sessionId: "demo-fixture",
      requestId: "demo_cmd_req_2",
      commandId: "demo.refreshConfig",
      commandName: "Refresh demo config",
      params: { scope: "demo", reason: "synthetic refresh" },
      status: "error",
      resultTruncated: false,
      error: "Fictional failure: demo configuration source unavailable.",
      durationMs: 42,
      startedAtMs: DEMO_TIME - 120_000,
      executedAtMs: DEMO_TIME - 119_958,
    },
  ],
};
