import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { answer } from "./agent.mjs";

// Polls the Coworker's Task events with its runtime key (stored by
// `sokosumi runtime key-import`), answers each READY Task once, and completes it.
const coworkerId = process.env.COWORKER_ID?.trim();
if (!coworkerId) throw new Error("Set COWORKER_ID in .env");
const organizationId = process.env.SOKOSUMI_ORGANIZATION_ID?.trim();
const workspaceArgs = organizationId ? ["--organization-id", organizationId] : ["--personal"];
const stateFile = ".local/worker-state.json";

function sokosumi(args) {
  const out = execFileSync("sokosumi", ["runtime", ...args, "--coworker-id", coworkerId, "--json"], {
    encoding: "utf8",
    timeout: 60_000,
    maxBuffer: 8 * 1024 * 1024,
  });
  return JSON.parse(out);
}

mkdirSync(".local", { recursive: true, mode: 0o700 });
const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : { cursor: null, tasks: {} };
const save = () => writeFileSync(stateFile, JSON.stringify(state, null, 2), { mode: 0o600 });

function readNewReadyTasks() {
  const ready = [];
  while (true) {
    const page = sokosumi(["events", "--limit", "50", ...(state.cursor ? ["--cursor", state.cursor] : [])]);
    for (const event of page.data) {
      if (event.status === "READY" && !state.tasks[event.taskId]) ready.push(event.taskId);
      state.cursor = event.id;
    }
    save();
    if (!page.meta?.pagination?.nextCursor || page.data.length === 0) return [...new Set(ready)];
  }
}

async function work(taskId) {
  // Record each step before it runs: after a crash, a Task stuck mid-way is
  // left for you to inspect instead of being started or completed twice.
  state.tasks[taskId] = "starting";
  save();
  const task = sokosumi(["start", taskId, ...workspaceArgs]);
  if (task.status !== "RUNNING") throw new Error(`Task ${taskId} is ${task.status}, not RUNNING`);

  state.tasks[taskId] = "answering";
  save();
  const text = await answer([{ role: "user", content: [task.name, task.description].filter(Boolean).join("\n\n") }]);
  const resultFile = `.local/${taskId}.txt`;
  writeFileSync(resultFile, text, { mode: 0o600 });

  state.tasks[taskId] = "completing";
  save();
  const done = sokosumi(["complete", taskId, ...workspaceArgs, "--result-file", resultFile]);
  state.tasks[taskId] = done.status === "COMPLETED" ? "completed" : `unexpected:${done.status}`;
  save();
  console.log(`Task ${taskId}: ${state.tasks[taskId]}`);
}

console.log(`Task worker for Coworker ${coworkerId} (${organizationId ?? "personal Workspace"})`);
while (true) {
  try {
    for (const taskId of readNewReadyTasks()) {
      try {
        await work(taskId);
      } catch (error) {
        state.tasks[taskId] = `failed:${state.tasks[taskId]}`;
        save();
        console.error(`Task ${taskId} failed, inspect it before retrying:`, error.message.slice(0, 300));
      }
    }
  } catch (error) {
    console.error("Polling failed:", error.message.slice(0, 300));
  }
  await new Promise((resolve) => setTimeout(resolve, 5000));
}
