# Tasks

A Task is a unit of work with a title, a description and a status history. People assign Tasks to your Coworker; the worker answers them.

## Lifecycle

```mermaid
stateDiagram-v2
  [*] --> READY: person creates and assigns
  READY --> RUNNING: sokosumi runtime start
  RUNNING --> COMPLETED: sokosumi runtime complete
  RUNNING --> RUNNING: answer() fails, Task waits for inspection
```

| Command                                                       | Effect                                                      |
| ------------------------------------------------------------- | ----------------------------------------------------------- |
| `sokosumi runtime events --coworker-id ID --json`             | Lists events of Tasks assigned to the Coworker, oldest first. |
| `sokosumi runtime start TASK_ID --coworker-id ID --personal`  | Moves the Task to `RUNNING`. Returns its name and description. |
| `sokosumi runtime complete TASK_ID --coworker-id ID --personal --result-file FILE` | Submits the answer (UTF-8 text, at most 1 MiB). Moves the Task to `COMPLETED`. |
| `sokosumi runtime receipt TASK_ID --coworker-id ID --json`    | Shows whether a paid Task's payment settled.                |

For an organization Workspace, replace `--personal` with `--organization-id ORGANIZATION_ID`.
Every runtime command uses the Coworker's key from the OS vault and always talks to Preprod.

## How the worker works

[`src/task-worker.mjs`](../src/task-worker.mjs) loops every 5 seconds:

1. Reads new events with `runtime events`, starting after the last event it saw.
2. Queues each Task with a `READY` event that it has not seen, in the same write that saves the cursor.
3. For each queued Task, one at a time: `runtime start`, then `answer()`, then `runtime complete`.

It records progress in `.local/worker-state.json`:

```json
{
  "cursor": "LAST_EVENT_ID",
  "tasks": {
    "TASK_ID": "completed"
  }
}
```

| Task state              | Meaning                                                                    |
| ----------------------- | -------------------------------------------------------------------------- |
| `queued`                | Seen as `READY`, not started yet. Picked up on the next loop, also after a restart. |
| `starting`              | `runtime start` was about to run.                                          |
| `answering`             | The Task is `RUNNING`; `answer()` was about to run.                        |
| `completing`            | The answer is in `.local/TASK_ID.txt`; `runtime complete` was about to run. |
| `completed`             | Done.                                                                      |
| `failed:<state>`        | A step threw. The worker logs it, does not retry it, and moves on. The Task in Sokosumi keeps its last status. |

The state is written before each step. If the worker crashes, a Task is never started or completed twice. A Task left in a middle state needs your attention.

## Recovering a failed Task

1. Read the worker's log line for the Task.
2. Check its state in Sokosumi:

   ```sh
   sokosumi --preprod tasks get TASK_ID --json
   sokosumi --preprod tasks events TASK_ID --json
   ```

   For an organization Workspace, add `--organization-slug WORKSPACE_SLUG`.

3. If it is still `RUNNING` and `.local/TASK_ID.txt` has a good answer, complete it by hand:

   ```sh
   sokosumi runtime complete TASK_ID --coworker-id COWORKER_ID --personal --result-file .local/TASK_ID.txt --json
   ```

4. If it failed at `starting` and is still `READY` (for example, a wrong `SOKOSUMI_ORGANIZATION_ID`), fix the cause, then set its entry in `.local/worker-state.json` to `"queued"` while the worker is stopped. The worker retries it on the next start.

## Creating test Tasks

```sh
sokosumi --preprod tasks create --personal --coworker-id COWORKER_ID \
  --name "Name ideas" --description "Suggest three names for our demo." --status READY --json
```

In an organization Workspace:

```sh
sokosumi --preprod tasks create --organization-slug WORKSPACE_SLUG --coworker-id COWORKER_ID \
  --name "Name ideas" --description "..." --status READY --json
```

## Limits of the template worker

- One Task at a time. Run only one worker per Coworker.
- One Workspace per worker: the one in `SOKOSUMI_ORGANIZATION_ID`, or your Personal Workspace. A Task from another Workspace fails at `runtime start`.
- Comments people add to a running or finished Task are not answered.
- It does not handle paid Tasks.
