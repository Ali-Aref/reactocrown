#!/usr/bin/env node
/**
 * Builds the first-party ReactoCrown SDK packages to ESM + declarations,
 * produces local tarballs with workspace dependencies rewritten to exact
 * versions, and installs the tarballs into an independent test project to
 * validate the package artifacts without workspace aliases.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const outputRoot = join(root, "dist", "sdk");
const stagingRoot = join(outputRoot, "staging");
const tarballsDir = join(root, "dist", "sdk-packages");
const packages = [
  { dir: "protocol", name: "@reactocrown/protocol" },
  { dir: "core", name: "@reactocrown/core" },
  { dir: "react-native", name: "@reactocrown/react-native" },
  { dir: "zustand", name: "@reactocrown/zustand" },
  { dir: "mmkv", name: "@reactocrown/mmkv" },
  { dir: "async-storage", name: "@reactocrown/async-storage" },
  { dir: "react-query", name: "@reactocrown/react-query" },
  { dir: "navigation", name: "@reactocrown/navigation" },
];

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? root,
    encoding: "utf8",
    env: {
      ...process.env,
      ...(options.env ?? {}),
    },
  });
  if (result.status !== 0) {
    process.stderr.write(result.stdout ?? "");
    process.stderr.write(result.stderr ?? "");
    throw new Error(
      `Command failed (${result.status}): ${command} ${args.join(" ")}${options.cwd ? ` in ${options.cwd}` : ""}`,
    );
  }
  return result.stdout ?? "";
}

function packageDirectory(dir) {
  return join(root, "packages", dir);
}

function createReadme(name) {
  return `# ${name}

ReactoCrown is a local-first desktop debugger for React Native and Expo. This
package is part of the first-party ReactoCrown SDK. See the repository
[docs/sdk/integration.md](../../docs/sdk/integration.md), or the installed
project documentation, for integration instructions.

Development-only: keep ReactoCrown disabled in production builds (\`__DEV__ === false\`
or \`enabled: false\`). Never commit pairing credentials.
`;
}

function rewriteWorkspaceDependencies(manifest) {
  const version = manifest.version ?? "0.1.0";
  const rewrite = (dependencies) => {
    if (!dependencies) {
      return undefined;
    }
    return Object.fromEntries(
      Object.entries(dependencies).map(([name, spec]) => [
        name,
        typeof spec === "string" && spec.startsWith("workspace:") ? version : spec,
      ]),
    );
  };
  return {
    ...manifest,
    private: undefined,
    dependencies: rewrite(manifest.dependencies),
    devDependencies: undefined,
    scripts: {},
    main: "./dist/index.js",
    module: "./dist/index.js",
    types: "./dist/index.d.ts",
    files: ["dist", "README.md", "LICENSE"],
    sideEffects: false,
    exports:
      manifest.name === "@reactocrown/navigation"
        ? {
            ".": {
              types: "./dist/index.d.ts",
              import: "./dist/index.js",
            },
            "./expo-router": {
              types: "./dist/expo-router.d.ts",
              import: "./dist/expo-router.js",
            },
          }
        : {
            ".": {
              types: "./dist/index.d.ts",
              import: "./dist/index.js",
            },
          },
  };
}

function packageJsonForWrite(manifest) {
  const cleaned = Object.fromEntries(
    Object.entries(manifest).filter(([, value]) => value !== undefined),
  );
  return `${JSON.stringify(cleaned, null, 2)}\n`;
}

function assertPublishableManifest(manifest, packageName) {
  const serialized = JSON.stringify(manifest);
  if (serialized.includes("workspace:")) {
    throw new Error(`${packageName} still contains a workspace dependency range.`);
  }
  if (!manifest.exports?.["."]?.import || !manifest.exports?.["."]?.types) {
    throw new Error(`${packageName} staging manifest is missing root import/types exports.`);
  }
}

function sha256(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

const esbuildBinary = join(root, "node_modules", ".pnpm", "node_modules", ".bin", "esbuild");
const externalModules = [
  "@reactocrown/*",
  "@tanstack/*",
  "react",
  "react/jsx-runtime",
  "react-native",
  "react-native-mmkv",
  "@react-native-async-storage/async-storage",
  "expo-router",
  "zustand",
];

function bundlePackage(pkgDir, entry, outfile) {
  run(
    esbuildBinary,
    [
      entry,
      "--bundle",
      "--format=esm",
      "--platform=neutral",
      "--target=es2022",
      `--outfile=${outfile}`,
      ...externalModules.map((name) => `--external:${name}`),
    ],
    { cwd: pkgDir },
  );
}

function rewriteDeclarationImports(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      rewriteDeclarationImports(fullPath);
      continue;
    }
    if (!entry.name.endsWith(".d.ts")) {
      continue;
    }
    const content = readFileSync(fullPath, "utf8");
    const rewritten = content.replace(
      /((?:from|import)\s*["'])(\.[^"']+)(["'])/g,
      (match, prefix, specifier, suffix) =>
        specifier.endsWith(".js") ? match : `${prefix}${specifier}.js${suffix}`,
    );
    if (rewritten !== content) {
      writeFileSync(fullPath, rewritten);
    }
  }
}

rmSync(outputRoot, { recursive: true, force: true });
rmSync(tarballsDir, { recursive: true, force: true });
mkdirSync(stagingRoot, { recursive: true });
mkdirSync(tarballsDir, { recursive: true });

const built = [];
for (const pkg of packages) {
  const pkgDir = packageDirectory(pkg.dir);
  const tsconfigPath = join(pkgDir, "tsconfig.build.json");
  if (!existsSync(tsconfigPath)) {
    throw new Error(`Missing ${relative(root, tsconfigPath)}.`);
  }
  const distDir = join(pkgDir, "dist");
  rmSync(distDir, { recursive: true, force: true });
  run(join(root, "node_modules", ".bin", "tsc"), ["-p", tsconfigPath]);
  if (!existsSync(join(distDir, "index.js"))) {
    throw new Error(`${pkg.name} build did not emit dist/index.js.`);
  }
  bundlePackage(pkgDir, "src/index.ts", "dist/index.js");
  if (pkg.dir === "navigation") {
    bundlePackage(pkgDir, "src/expo-router.tsx", "dist/expo-router.js");
  }
  rewriteDeclarationImports(distDir);

  const manifest = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
  const stagingName = pkg.name.replace(/^@/, "").replace("/", "-");
  const packageStaging = join(stagingRoot, stagingName, "package");
  mkdirSync(packageStaging, { recursive: true });
  cpSync(distDir, join(packageStaging, "dist"), { recursive: true });
  cpSync(join(root, "LICENSE"), join(packageStaging, "LICENSE"));
  writeFileSync(join(packageStaging, "README.md"), createReadme(pkg.name));
  const publishable = rewriteWorkspaceDependencies(manifest);
  assertPublishableManifest(publishable, pkg.name);
  const manifestText = packageJsonForWrite(publishable);
  const writtenManifest = JSON.parse(manifestText);
  if ("private" in writtenManifest) {
    throw new Error(`${pkg.name} staging manifest must not contain a private field.`);
  }
  if (manifestText.includes("workspace:")) {
    throw new Error(`${pkg.name} staging manifest still contains a workspace dependency range.`);
  }
  writeFileSync(join(packageStaging, "package.json"), manifestText);

  const before = new Set(readdirSync(tarballsDir));
  run("pnpm", ["pack", "--pack-destination", tarballsDir], { cwd: packageStaging });
  const created = readdirSync(tarballsDir).filter(
    (name) => name.endsWith(".tgz") && !before.has(name),
  );
  if (created.length !== 1) {
    throw new Error(`Expected one tarball for ${pkg.name}, found ${created.join(", ")}`);
  }
  const tarballPath = join(tarballsDir, created[0]);
  const size = readFileSync(tarballPath).byteLength;
  built.push({
    name: pkg.name,
    version: manifest.version,
    tarball: relative(root, tarballPath),
    bytes: size,
    sha256: sha256(tarballPath),
  });
  process.stdout.write(`Built ${pkg.name} -> ${relative(root, tarballPath)} (${size} bytes)\n`);
}

// Independent smoke project (outside pnpm workspace globs).
const smokeRoot = join(outputRoot, "smoke");
mkdirSync(join(smokeRoot, "react-native-stub"), { recursive: true });
writeFileSync(
  join(smokeRoot, "react-native-stub", "package.json"),
  packageJsonForWrite({
    name: "react-native",
    version: "0.88.2",
    type: "module",
    main: "index.js",
  }),
);
writeFileSync(
  join(smokeRoot, "react-native-stub", "index.js"),
  'export const Platform = { OS: "android", Version: 34 };\nexport default { Platform };\n',
);

const smokeDependencies = {
  "react-native": "file:./react-native-stub",
};
const smokeOverrides = {};
for (const entry of built) {
  const absoluteTarball = join(root, entry.tarball);
  smokeDependencies[entry.name] = `file:${absoluteTarball}`;
  smokeOverrides[entry.name] = `file:${absoluteTarball}`;
}
writeFileSync(
  join(smokeRoot, "package.json"),
  packageJsonForWrite({
    name: "reactocrown-sdk-smoke",
    version: "0.0.0",
    private: true,
    type: "module",
    description: "Independent installation smoke test for local ReactoCrown SDK tarballs",
    scripts: { start: "node smoke.mjs" },
    dependencies: smokeDependencies,
  }),
);
writeFileSync(
  join(smokeRoot, "pnpm-workspace.yaml"),
  `packages:\n  - "."\n\noverrides:\n${Object.entries(smokeOverrides)
    .map(([name, value]) => `  ${JSON.stringify(name)}: ${JSON.stringify(value)}`)
    .join("\n")}\n\nautoInstallPeers: false\n`,
);
writeFileSync(
  join(smokeRoot, "smoke.mjs"),
  `import { createReactoCrown as createCoreClient, isLoopbackWebSocketUrl } from "@reactocrown/core";
import { PROTOCOL_VERSION, serializeServerMessage } from "@reactocrown/protocol";
import { createReactoCrown as createNativeClient } from "@reactocrown/react-native";
import * as zustand from "@reactocrown/zustand";
import * as mmkv from "@reactocrown/mmkv";
import * as asyncStorage from "@reactocrown/async-storage";
import * as reactQuery from "@reactocrown/react-query";
import * as navigation from "@reactocrown/navigation";

if (PROTOCOL_VERSION !== 1) throw new Error("Unexpected protocol version");
if (!isLoopbackWebSocketUrl("ws://127.0.0.1:9090")) throw new Error("Loopback helper failed");
for (const [name, module] of Object.entries({
  zustand,
  mmkv,
  asyncStorage,
  reactQuery,
  navigation,
})) {
  if (Object.keys(module).length === 0) throw new Error(name + " exported nothing");
}
if (typeof zustand.createZustandStateExtension !== "function") throw new Error("zustand export missing");
if (typeof mmkv.createMmkvStorageExtension !== "function") throw new Error("mmkv export missing");
if (typeof asyncStorage.createAsyncStorageExtension !== "function") throw new Error("async-storage export missing");
if (typeof reactQuery.createReactQueryExtension !== "function") throw new Error("react-query export missing");
if (typeof navigation.createNavigationExtension !== "function") throw new Error("navigation export missing");

let sent = [];
const transport = {
  connect() {
    queueMicrotask(() => {
      transport.onOpen?.();
      transport.onMessage?.(
        serializeServerMessage({
          v: 1,
          type: "control.welcome",
          id: "welcome-smoke",
          timestamp: Date.now(),
          payload: {
            sessionId: "sess_smoke",
            protocolVersion: 1,
            server: { name: "ReactoCrown", version: "0.1.0" },
            heartbeatIntervalMs: 15000,
            heartbeatTimeoutMs: 45000,
            maxFrameBytes: 256 * 1024,
            maxBatchEvents: 100,
            maxQueueEvents: 500,
            resume: false,
            capabilities: ["logs"],
          },
        }),
      );
    });
  },
  send(data) { sent.push(data); },
  close() {},
};
const client = createCoreClient({
  url: "ws://127.0.0.1:9090",
  token: "rc_smoke_only_not_real",
  consoleCapture: false,
  networkCapture: false,
  reconnect: { enabled: false },
  transportFactory: () => transport,
});
await client.connect();
client.info("smoke password=raw-smoke-password token=rc_smoke_only_not_real", {
  password: "raw-arg-password",
  safe: "visible",
});
client.flush();
await new Promise((resolve) => setTimeout(resolve, 20));
const batches = sent.filter((frame) => frame.includes("event.batch"));
if (batches.length === 0) throw new Error("No event batch sent");
const batchText = batches.join("\\n");
if (batchText.includes("rc_smoke_only_not_real")) {
  throw new Error("Pairing credential leaked in packaged SDK");
}
if (
  !batchText.includes("raw-smoke-password") ||
  !batchText.includes("raw-arg-password") ||
  !batchText.includes("visible")
) {
  throw new Error("Default reveal failed in packaged SDK");
}
client.disconnect();

const native = createNativeClient({
  url: "ws://127.0.0.1:9090",
  token: "rc_smoke_only_not_real",
  enabled: false,
});
if (native.status.state !== "disabled") throw new Error("Disabled RN client not inert");
console.log("SDK tarball smoke test passed: 8 packages imported, logging/default-reveal/transport OK");
`,
);

writeFileSync(
  join(smokeRoot, "smoke-types.ts"),
  `import { createReactoCrown, type ReactoCrownConfig } from "@reactocrown/core";
import { PROTOCOL_VERSION } from "@reactocrown/protocol";
const config: ReactoCrownConfig = { url: "ws://127.0.0.1:9090", token: "smoke" };
void createReactoCrown(config);
const version: 1 = PROTOCOL_VERSION;
void version;
`,
);

if (process.env.REACTOCROWN_SKIP_SMOKE_INSTALL !== "1") {
  run("pnpm", ["install", "--ignore-scripts", "--offline", "--config.auto-install-peers=false"], {
    cwd: smokeRoot,
  });
  const smokeOutput = run("node", ["smoke.mjs"], { cwd: smokeRoot });
  process.stdout.write(smokeOutput);
  run(
    join(root, "node_modules", ".bin", "tsc"),
    [
      "--noEmit",
      "--module",
      "NodeNext",
      "--moduleResolution",
      "NodeNext",
      "--target",
      "ES2022",
      "--strict",
      "smoke-types.ts",
    ],
    { cwd: smokeRoot },
  );
  process.stdout.write("SDK tarball type smoke check passed\n");
}

const report = { generatedAt: new Date().toISOString(), packages: built };
writeFileSync(join(outputRoot, "build-report.json"), `${JSON.stringify(report, null, 2)}\n`);
process.stdout.write(
  `SDK build complete: ${built.length} tarballs in ${relative(root, tarballsDir)}\n`,
);
