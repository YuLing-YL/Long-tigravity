import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ACTIVE_TTL_MS = 10 * 60 * 1000;

function resolveActivityFile() {
  if (process.env.LONG_TIGRAVITY_ACTIVITY_FILE) {
    return path.resolve(process.env.LONG_TIGRAVITY_ACTIVITY_FILE);
  }
  const pluginData =
    process.env.PLUGIN_DATA ||
    path.join(os.homedir(), ".gemini", "antigravity", "plugin_data", "long-tigravity");
  return path.resolve(pluginData, "activity.json");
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
    const raw = fs.readFileSync(filePath, "utf8");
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

    const convId =
      typeof payload?.conversationId === "string" && payload.conversationId.trim()
        ? payload.conversationId.trim()
        : "default";

    const activityFile = resolveActivityFile();
    fs.mkdirSync(path.dirname(activityFile), { recursive: true });

    const prev = readExistingState(activityFile);
    const now = Date.now();
    const active = {};
    if (prev.active && typeof prev.active === "object") {
      for (const [k, ts] of Object.entries(prev.active)) {
        if (typeof ts === "number" && now - ts < ACTIVE_TTL_MS && now - ts >= -60_000) {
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
      updatedAt: new Date(now).toISOString(),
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

    const payloadText = `${JSON.stringify(next)}\n`;
    const tmpFile = `${activityFile}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, payloadText, { mode: 0o600 });
    try {
      fs.renameSync(tmpFile, activityFile);
    } catch {
      fs.writeFileSync(activityFile, payloadText, { mode: 0o600 });
      try {
        fs.unlinkSync(tmpFile);
      } catch {
        // Ignore cleanup failure
      }
    }
  } catch {
    // Hook must remain strictly non-blocking and fail-open.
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
