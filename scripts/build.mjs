import { execFile } from "node:child_process";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { build } from "esbuild";

const execFileAsync = promisify(execFile);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const distDir = path.join(rootDir, "long-tigravity", "dist");
const petDir = path.join(rootDir, "src", "hud", "pet");
const petGeminiDir = path.join(rootDir, "src", "hud", "pet-gemini");

const PET_SPRITE_KEYS = [
  "idle_stand",
  "idle_blink",
  "idle_side",
  "idle_laugh_1",
  "idle_laugh_2",
  "idle_laugh_3",
  "idle_laugh_4",
  "idle_laugh_5",
  "idle_dance_1",
  "idle_dance_2",
  "idle_dance_3",
  "idle_dance_4",
  "idle_dance_5",
  "idle_dance_6",
  "idle_kungfu",
  "idle_zen",
  "idle_arms",
  "idle_redhead",
  "idle_drag",
  "idle_weak_1",
  "idle_weak_2",
  "idle_weak_drag",
  "suit_transition",
  "suit_stand",
  "suit_side",
  "suit_drag",
  "suit_weak_drag",
  "suit_dead",
  "suit_dead_dizzy",
  "suit_dead_fall",
  "suit_dead_getup",
  "work_type_1",
  "work_type_2",
  "work_weak_1",
  "work_weak_2",
  "work_annoyed",
  "work_annoyed_2",
  "work_redhead",
  "work_redhead_2",
];

function findFfmpeg() {
  const isWin = process.platform === "win32";
  const binName = isWin ? "ffmpeg.exe" : "ffmpeg";
  const candidates = isWin
    ? [
        process.env.FFMPEG_BIN,
        path.join(os.homedir(), ".local", "bin", binName),
        "C:\\ffmpeg\\bin\\ffmpeg.exe",
      ].filter(Boolean)
    : [
        process.env.FFMPEG_BIN,
        path.join(os.homedir(), ".local", "bin", binName),
        "/opt/homebrew/bin/ffmpeg",
        "/usr/local/bin/ffmpeg",
      ].filter(Boolean);

  for (const cand of candidates) {
    try {
      if (isWin) {
        if (fsSync.statSync(cand).isFile()) return cand;
      } else {
        fsSync.accessSync(cand, fsSync.constants.X_OK);
        return cand;
      }
    } catch {
      // Continue searching
    }
  }
  return binName;
}

async function encodeWebpBuffer(ffmpegBin, pngPath) {
  const { stdout } = await execFileAsync(
    ffmpegBin,
    [
      "-v",
      "error",
      "-i",
      pngPath,
      "-c:v",
      "libwebp",
      "-quality",
      "86",
      "-compression_level",
      "6",
      "-f",
      "image2",
      "pipe:1",
    ],
    { encoding: "buffer", maxBuffer: 4 * 1024 * 1024 },
  );
  if (!Buffer.isBuffer(stdout) || stdout.length < 32) {
    throw new Error(`Unexpected WebP output for ${pngPath}`);
  }
  return stdout;
}

async function loadPetSpritesDataUris(targetDir = petDir) {
  const ffmpegBin = findFfmpeg();
  let useWebp = true;
  try {
    await execFileAsync(ffmpegBin, ["-version"], { timeout: 2000 });
  } catch {
    useWebp = false;
  }

  const sprites = {};
  let format = useWebp ? "webp" : "png";
  const concurrency = Math.min(6, PET_SPRITE_KEYS.length);
  let cursor = 0;

  async function worker() {
    while (cursor < PET_SPRITE_KEYS.length) {
      const idx = cursor++;
      const key = PET_SPRITE_KEYS[idx];
      const filePath = path.join(targetDir, `${key}.png`);
      if (useWebp) {
        try {
          const webpBuf = await encodeWebpBuffer(ffmpegBin, filePath);
          sprites[key] = `data:image/webp;base64,${webpBuf.toString("base64")}`;
          continue;
        } catch {
          format = "png";
        }
      }
      const buf = await fs.readFile(filePath);
      sprites[key] = `data:image/png;base64,${buf.toString("base64")}`;
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return { sprites, format };
}

async function syncPluginManifestVersion(appVersion) {
  const manifestPath = path.join(rootDir, "long-tigravity", "plugin.json");
  const raw = await fs.readFile(manifestPath, "utf8");
  const manifest = JSON.parse(raw);
  if (manifest.version !== appVersion) {
    manifest.version = appVersion;
    await fs.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
    console.log(`Synced plugin.json version -> ${appVersion}`);
  }
}

async function main() {
  const pkg = JSON.parse(await fs.readFile(path.join(rootDir, "package.json"), "utf8"));
  const appVersion = String(pkg.version || "1.2.0");
  await syncPluginManifestVersion(appVersion);
  const versionDefine = { __APP_VERSION__: JSON.stringify(appVersion) };

  await fs.mkdir(distDir, { recursive: true });

  // 1. Bundle the MCP stdio server, lightweight quota fetcher, and non-blocking lifecycle activity hook
  const serverOut = path.join(distDir, "server.cjs");
  const fetcherOut = path.join(distDir, "quota-fetcher.cjs");
  const hookOut = path.join(distDir, "activity-hook.cjs");
  await Promise.all([
    build({
      entryPoints: [path.join(rootDir, "src", "server.mjs")],
      bundle: true,
      platform: "node",
      format: "cjs",
      target: "node20",
      outfile: serverOut,
      minify: true,
      define: versionDefine,
      sourcemap: false,
      logLevel: "warning",
    }),
    build({
      entryPoints: [path.join(rootDir, "src", "quota-fetcher.mjs")],
      bundle: true,
      platform: "node",
      format: "cjs",
      target: "node20",
      outfile: fetcherOut,
      minify: true,
      define: versionDefine,
      sourcemap: false,
      logLevel: "warning",
    }),
    build({
      entryPoints: [path.join(rootDir, "src", "activity-hook.mjs")],
      bundle: true,
      platform: "node",
      format: "cjs",
      target: "node20",
      outfile: hookOut,
      minify: true,
      define: versionDefine,
      sourcemap: false,
      logLevel: "warning",
    }),
  ]);

  // 1.5 Load pet skins (yellow + Gemini aurora) & sync working Nailong logo into plugin assets
  const assetsDir = path.join(rootDir, "long-tigravity", "assets");
  await fs.mkdir(assetsDir, { recursive: true });
  await fs.copyFile(path.join(petDir, "work_type_1.png"), path.join(assetsDir, "logo.png"));
  const [spritePayload, geminiPayload] = await Promise.all([
    loadPetSpritesDataUris(petDir),
    loadPetSpritesDataUris(petGeminiDir),
  ]);

  // 2. Bundle the MCP App browser UI into a single CSP-safe HTML file
  const uiBuild = await build({
    entryPoints: [path.join(rootDir, "src", "ui", "app.js")],
    bundle: true,
    platform: "browser",
    format: "iife",
    target: "es2020",
    write: false,
    minify: true,
    define: versionDefine,
    logLevel: "warning",
  });

  const bundledJs = uiBuild.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
  const [templateHtml, stylesCss] = await Promise.all([
    fs.readFile(path.join(rootDir, "src", "ui", "template.html"), "utf8"),
    fs.readFile(path.join(rootDir, "src", "ui", "styles.css"), "utf8"),
  ]);

  const safeCss = stylesCss.replace(/<\/style/gi, "<\\/style");
  const logoDataUri = spritePayload.sprites.work_type_1 || "";
  const skinYellowThumb = spritePayload.sprites.idle_stand || "";
  const skinGeminiThumb = geminiPayload.sprites.idle_stand || "";
  const finalHtml = templateHtml
    .replace("/*__INLINE_CSS__*/", () => safeCss)
    .replace("__INLINE_LOGO_DATA_URI__", () => logoDataUri)
    .replace("__INLINE_SKIN_YELLOW_URI__", () => skinYellowThumb)
    .replace("__INLINE_SKIN_GEMINI_URI__", () => skinGeminiThumb)
    .replace("/*__INLINE_JS__*/", () => bundledJs);

  const htmlOut = path.join(distDir, "app.html");
  await fs.writeFile(htmlOut, finalHtml, "utf8");

  // 3. Build self-contained transparent floating HUD HTML with embedded hud-core + WebP/PNG sprites
  const [hudTemplate, hudCss, hudCoreBuild] = await Promise.all([
    fs.readFile(path.join(rootDir, "src", "hud", "hud.html"), "utf8"),
    fs.readFile(path.join(rootDir, "src", "hud", "hud.css"), "utf8"),
    build({
      entryPoints: [path.join(rootDir, "src", "hud", "hud-core.mjs")],
      bundle: true,
      platform: "browser",
      format: "iife",
      target: "es2020",
      write: false,
      minify: true,
      define: versionDefine,
      logLevel: "warning",
    }),
  ]);
  const safeHudCss = hudCss.replace(/<\/style/gi, "<\\/style");
  const safeHudCoreJs = hudCoreBuild.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
  const safeSkinsJson = JSON.stringify({
    yellow: spritePayload.sprites,
    gemini: geminiPayload.sprites,
  }).replace(/<\/script/gi, "<\\/script");
  const finalHudHtml = hudTemplate
    .replace("/*__INLINE_HUD_CSS__*/", () => safeHudCss)
    .replace("/*__INLINE_PET_SKINS__*/", () => safeSkinsJson)
    .replace("/*__INLINE_HUD_CORE__*/", () => safeHudCoreJs);
  const hudHtmlOut = path.join(distDir, "hud.html");
  await fs.writeFile(hudHtmlOut, finalHudHtml, "utf8");

  // 4. Compile native floating HUD for the current OS (macOS Swift / Windows .NET 8 WPF + WebView2)
  let builtHudPath = null;
  if (process.platform === "darwin") {
    const swiftSrc = path.join(rootDir, "src", "hud", "mac", "QuotaHud.swift");
    const hudBinOut = path.join(distDir, "quota-hud");
    await execFileAsync(
      "swiftc",
      ["-O", "-framework", "Cocoa", "-framework", "WebKit", swiftSrc, "-o", hudBinOut],
      { maxBuffer: 4 * 1024 * 1024 },
    );
    await fs.chmod(hudBinOut, 0o755);
    builtHudPath = hudBinOut;
  } else if (process.platform === "win32") {
    const hudExeOut = path.join(distDir, "quota-hud.exe");
    if (process.env.LONG_TIGRAVITY_SKIP_HUD_BUILD === "1") {
      console.log("Skipped Windows HUD build (LONG_TIGRAVITY_SKIP_HUD_BUILD=1).");
      if (fsSync.existsSync(hudExeOut)) builtHudPath = hudExeOut;
    } else {
      let hasDotnet8 = false;
      try {
        const { stdout } = await execFileAsync("dotnet", ["--list-sdks"], {
          timeout: 8000,
          windowsHide: true,
        });
        hasDotnet8 = /^(?:8|9|10)\./m.test(String(stdout || ""));
      } catch {
        hasDotnet8 = false;
      }

      if (hasDotnet8) {
        const rid =
          process.env.LONG_TIGRAVITY_WIN_RID ||
          (process.arch === "arm64" ? "win-arm64" : "win-x64");
        const selfContained = process.env.LONG_TIGRAVITY_WIN_SELF_CONTAINED === "1" ? "true" : "false";
        const csprojPath = path.join(rootDir, "src", "hud", "win", "QuotaHudWin.csproj");
        const tmpPublishDir = await fs.mkdtemp(path.join(os.tmpdir(), "lt-win-hud-"));
        try {
          try {
            await execFileAsync(
              "dotnet",
              [
                "publish",
                csprojPath,
                "-c",
                "Release",
                "-r",
                rid,
                "--self-contained",
                selfContained,
                "-p:PublishSingleFile=true",
                "-p:IncludeNativeLibrariesForSelfExtract=true",
                `-p:EnableCompressionInSingleFile=${selfContained}`,
                "-o",
                tmpPublishDir,
              ],
              { maxBuffer: 8 * 1024 * 1024, windowsHide: true },
            );
          } catch (err) {
            if (err?.stdout) console.error(String(err.stdout));
            if (err?.stderr) console.error(String(err.stderr));
            throw err;
          }
          await fs.copyFile(path.join(tmpPublishDir, "quota-hud.exe"), hudExeOut);
          builtHudPath = hudExeOut;
        } finally {
          await fs.rm(tmpPublishDir, { recursive: true, force: true });
        }
      } else if (fsSync.existsSync(hudExeOut)) {
        builtHudPath = hudExeOut;
        console.log("Notice: .NET 8 SDK not found; kept existing long-tigravity/dist/quota-hud.exe.");
      } else {
        console.log(
          "Notice: .NET 8+ SDK not found. Sidebar & inline tools are ready; run install.ps1 to download prebuilt quota-hud.exe or install SDK via `winget install Microsoft.DotNet.SDK.8`.",
        );
      }
    }
  } else {
    console.log(`Notice: Native floating HUD is only built on macOS/Windows (current: ${process.platform}).`);
  }

  const [serverStat, fetcherStat, hookStat, htmlStat, hudHtmlStat] = await Promise.all([
    fs.stat(serverOut),
    fs.stat(fetcherOut),
    fs.stat(hookOut),
    fs.stat(htmlOut),
    fs.stat(hudHtmlOut),
  ]);
  const maxHtmlBytes = 10 * 1024 * 1024;
  if (htmlStat.size >= maxHtmlBytes) {
    throw new Error(`app.html exceeds 10 MiB limit (${htmlStat.size} bytes)`);
  }

  console.log(`Built ${path.relative(rootDir, serverOut)} (${(serverStat.size / 1024).toFixed(1)} KiB)`);
  console.log(`Built ${path.relative(rootDir, fetcherOut)} (${(fetcherStat.size / 1024).toFixed(1)} KiB)`);
  console.log(`Built ${path.relative(rootDir, hookOut)} (${(hookStat.size / 1024).toFixed(1)} KiB)`);
  console.log(`Built ${path.relative(rootDir, htmlOut)} (${(htmlStat.size / 1024).toFixed(1)} KiB)`);
  console.log(
    `Built ${path.relative(rootDir, hudHtmlOut)} (${(hudHtmlStat.size / 1024).toFixed(1)} KiB, sprites=${spritePayload.format}/${geminiPayload.format})`,
  );
  if (builtHudPath) {
    const hudBinStat = await fs.stat(builtHudPath);
    console.log(`Built ${path.relative(rootDir, builtHudPath)} (${(hudBinStat.size / 1024).toFixed(1)} KiB)`);
  }
}

main().catch((err) => {
  console.error("Build failed:", err);
  process.exit(1);
});
