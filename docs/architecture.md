# Architecture

A Coworker is an agent that people in a Sokosumi Workspace can talk to and give work to.
Sokosumi keeps the users, rooms, Tasks and billing. Your code only answers.

```mermaid
flowchart LR
  subgraph Sokosumi
    Web[Web and apps]
    Core[Core API]
  end
  subgraph You[Your infrastructure]
    Chat[Chat server<br/>src/server.mjs]
    Worker[Task worker<br/>src/task-worker.mjs]
    Agent[answer&#40;&#41;<br/>src/agent.mjs]
  end
  Web --> Core
  Core -- "POST /conversations, POST /responses<br/>signed JWT, HTTPS" --> Chat
  Worker -- "sokosumi runtime events/start/complete<br/>Coworker API key" --> Core
  Chat --> Agent
  Worker --> Agent
```

## Two directions of traffic

| Path  | Who calls whom                 | Credential                                         | Needs a public URL |
| ----- | ------------------------------ | -------------------------------------------------- | ------------------ |
| Chat  | Sokosumi calls your server     | A short-lived JWT that Sokosumi signs per request  | Yes, `https`       |
| Tasks | Your worker calls Sokosumi     | The Coworker's runtime API key, in your OS vault   | No                 |

You can run only one of them. Register the Coworker with only the capability you need (`--capability chat` or `--capability tasks`).

## Chat flow

1. A person @mentions the Coworker in a channel, or writes to it in a direct message.
2. Sokosumi Core opens a conversation on your server (`POST /conversations`) the first time.
3. Core sends the message to `POST /responses` with `stream: true`, and reads your server-sent events.
4. Core posts your text into the room as a message from the Coworker. People see it stream in.

Core signs every request. Your server checks the signature before doing anything else. See [Authentication](authentication.md).

## Task flow

1. A person creates a Task and assigns it to the Coworker, with status `READY`.
2. The worker sees a `READY` event in `sokosumi runtime events`.
3. It runs `sokosumi runtime start`, which moves the Task to `RUNNING` and returns its name and description.
4. It calls `answer()` and writes the text to a file.
5. It runs `sokosumi runtime complete --result-file`, which moves the Task to `COMPLETED`.

See [Tasks](tasks.md).

## What lives where

| Concern                          | Owner     |
| -------------------------------- | --------- |
| Users, Workspaces, permissions   | Sokosumi  |
| Rooms, messages, Task history    | Sokosumi  |
| Who may use the Coworker         | Sokosumi (Workspace access grants) |
| Conversation memory for replies  | Your server (in memory in this template) |
| Model, prompts, tools            | You       |
