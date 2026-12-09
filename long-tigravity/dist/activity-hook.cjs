var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// src/activity-hook.mjs
var import_node_fs = __toESM(require("node:fs"), 1);
var import_node_os = __toESM(require("node:os"), 1);
var import_node_path = __toESM(require("node:path"), 1);
var ACTIVE_TTL_MS = 10 * 60 * 1e3;
function resolveActivityFile() {
  if (process.env.LONG_TIGRAVITY_ACTIVITY_FILE) {
    return import_node_path.default.resolve(process.env.LONG_TIGRAVITY_ACTIVITY_FILE);
  }
  const pluginData = process.env.PLUGIN_DATA || import_node_path.default.join(import_node_os.default.homedir(), ".gemini", "antigravity", "plugin_data", "long-tigravity");
  return import_node_path.default.resolve(pluginData, "activity.json");
}
function readStdinSafe(timeoutMs = 150) {
  return new Promise((resolve) => {
    if (process.stdin.isTTY) {
      resolve("");
      return;
    }
    const chunks = [];
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(Buffer.concat(chunks).toString("utf8"));
    };
    const timer = setTimeout(finish, timeoutMs);
    process.stdin.on("data", (chunk) => chunks.push(chunk));
    process.stdin.on("end", finish);
    process.stdin.on("error", finish);
    process.stdin.resume();
  });
}
function readExistingState(filePath) {
  try {
    const raw = import_node_fs.default.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}
async function main() {
  const mode = process.argv[2] === "stop" ? "stop" : "start";
  try {
    const stdinText = await readStdinSafe();
    let payload = {};
    if (stdinText.trim()) {
      try {
        payload = JSON.parse(stdinText);
      } catch {
        payload = {};
      }
    }
    const convId = typeof payload?.conversationId === "string" && payload.conversationId.trim() ? payload.conversationId.trim() : "default";
    const activityFile = resolveActivityFile();
    import_node_fs.default.mkdirSync(import_node_path.default.dirname(activityFile), { recursive: true });
    const prev = readExistingState(activityFile);
    const now = Date.now();
    const active = {};
    if (prev.active && typeof prev.active === "object") {
      for (const [k, ts] of Object.entries(prev.active)) {
        if (typeof ts === "number" && now - ts < ACTIVE_TTL_MS && now - ts >= -6e4) {
          active[k] = ts;
        }
      }
    }
    if (mode === "start") {
      active[convId] = now;
    } else {
      delete active[convId];
    }
    const next = {
      active,
      updatedAt: new Date(now).toISOString()
    };
    const lsAddress = (process.env.ANTIGRAVITY_LS_ADDRESS || "").trim();
    const csrfToken = (process.env.ANTIGRAVITY_CSRF_TOKEN || "").trim();
    if (lsAddress && csrfToken) {
      next.lsAddress = lsAddress;
      next.csrfToken = csrfToken;
      next.lsUpdatedAt = next.updatedAt;
    } else if (typeof prev.lsAddress === "string" && typeof prev.csrfToken === "string") {
      next.lsAddress = prev.lsAddress;
      next.csrfToken = prev.csrfToken;
      if (prev.lsUpdatedAt) next.lsUpdatedAt = prev.lsUpdatedAt;
    }
    const payloadText = `${JSON.stringify(next)}
`;
    const tmpFile = `${activityFile}.${process.pid}.tmp`;
    import_node_fs.default.writeFileSync(tmpFile, payloadText, { mode: 384 });
    try {
      import_node_fs.default.renameSync(tmpFile, activityFile);
    } catch {
      import_node_fs.default.writeFileSync(activityFile, payloadText, { mode: 384 });
      try {
        import_node_fs.default.unlinkSync(tmpFile);
      } catch {
      }
    }
  } catch {
  }
  if (mode === "stop") {
    process.stdout.write('{"decision":"allow"}\n');
  } else {
    process.stdout.write("{}\n");
  }
}
main().catch(() => {
  const mode = process.argv[2] === "stop" ? "stop" : "start";
  process.stdout.write(mode === "stop" ? '{"decision":"allow"}\n' : "{}\n");
});
