import { spawn } from "node:child_process";
import { afterEach, expect, it } from "vitest";
import { CodexAppServer } from "./app-server.ts";
import { AGENT_INSTRUCTIONS } from "../instructions.ts";

const fixture = `
const readline = require('node:readline');
let initialized = false;
const send = frame => process.stdout.write(JSON.stringify(frame)+'\\n');
readline.createInterface({input:process.stdin}).on('line', line => {
  const frame = JSON.parse(line);
  if(frame.id==='approval') {send({method:'approval/response',params:frame});return;}
  if(frame.method==='initialize') {send({id:frame.id,result:{userAgent:'test'}});return;}
  if(frame.method==='initialized') {initialized=true;return;}
  if(!initialized) {send({id:frame.id,error:{code:-1,message:'Not initialized'}});return;}
  switch(frame.method) {
    case 'model/list': {
      if(frame.params.limit!==100 || frame.params.includeHidden!==false) {send({id:frame.id,error:{code:-1,message:'invalid model page'}});break;}
      const second=frame.params.cursor==='models-2';
      send({id:frame.id,result:{data:[{model:second?'model-b':'model-a',displayName:second?'Model B':'Model A'}],nextCursor:second?null:'models-2'}});
      break;
    }
    case 'thread/compact/start': {
      send({id:frame.id,result:{}});
      send({method:'turn/started',params:{threadId:frame.params.threadId,turn:{id:'compact-turn',status:'inProgress'}}});
      send({method:'item/started',params:{threadId:frame.params.threadId,turnId:'compact-turn',item:{id:'compact-item',type:'contextCompaction'}}});
      send({method:'thread/compacted',params:{threadId:frame.params.threadId,turnId:'compact-turn'}});
      send({method:'item/completed',params:{threadId:frame.params.threadId,turnId:'compact-turn',item:{id:'compact-item',type:'contextCompaction'}}});
      send({method:'thread/compacted',params:{threadId:frame.params.threadId,turnId:'compact-turn'}});
      break;
    }
    case 'thread/start': case 'thread/resume': case 'thread/fork': case 'turn/steer': case 'turn/start':send({id:frame.id,result:frame.params});break;
    case 'thread/rollback':send({method:'rolledBack',params:frame.params});send({id:frame.id,result:{}});break;
    case 'echo':setTimeout(()=>send({id:frame.id,result:frame.params}),frame.params.delay || 0);break;
    case 'notify': {
      const data=Buffer.from(JSON.stringify({method:'item/agentMessage/delta',params:{delta:'hello 🌍'}})+'\\n');
      const at=data.indexOf(Buffer.from('🌍'))+2;
      process.stdout.write(data.subarray(0,at));
      setTimeout(()=>{process.stdout.write(data.subarray(at));send({id:frame.id,result:{}});},5);break;
    }
    case 'approval':send({id:'approval',method:'item/commandExecution/requestApproval',params:{command:'test'}});send({id:frame.id,result:{}});break;
    case 'hang':break;
    case 'exit':process.exit(2);break;
    case 'bad':process.stdout.write('not-json\\n');break;
    case 'large':process.stdout.write('x'.repeat(64*1024*1024+1));break;
    case 'image':send({method:'item/completed',params:{item:{id:'img',type:'imageGeneration',status:'completed',result:'A'.repeat(3*1024*1024)}}});send({id:frame.id,result:{}});break;
  }
});
`;
const clients: CodexAppServer[] = [];
afterEach(async () => {
  for (const client of clients.splice(0)) await client.close();
});
function open(
  handler?: ConstructorParameters<typeof CodexAppServer>[1],
  options?: ConstructorParameters<typeof CodexAppServer>[3],
) {
  const client = new CodexAppServer(
    spawn(process.execPath, ["-e", fixture], { stdio: "pipe" }),
    handler,
    [],
    options,
  );
  clients.push(client);
  return client;
}
it("initializes once, correlates out-of-order replies and decodes split UTF-8 notifications", async () => {
  const client = open();
  await expect(client.request("echo")).rejects.toThrow("Initialize");
  await Promise.all([client.initialize(), client.initialize()]);
  expect(
    await Promise.all([
      client.request("echo", { delay: 20, value: "first" }),
      client.request("echo", { value: "second" }),
    ]),
  ).toEqual([{ delay: 20, value: "first" }, { value: "second" }]);
  const events: unknown[] = [];
  client.onNotification((_method, params) => events.push(params));
  await client.request("notify");
  expect(events).toContainEqual({ delta: "hello 🌍" });
});
it("gives every Codex thread Concors's instructions alongside its MCP servers", async () => {
  const client = open();
  await client.initialize();
  for (const method of ["thread/start", "thread/resume", "session/fork"])
    expect(await client.request(method, { cwd: "/repo" })).toEqual({
      cwd: "/repo",
      developerInstructions: AGENT_INSTRUCTIONS,
    });
});
it("keeps a locked-down thread in its own profile and asking nobody, whatever a turn asks", async () => {
  const client = open(undefined, { lockdown: true });
  await client.initialize();
  const approval = {
    granular: {
      sandbox_approval: false,
      rules: false,
      skill_approval: false,
      request_permissions: false,
      mcp_elicitations: true,
    },
  };
  const thread = (await client.request("thread/start", {
    cwd: "/dm",
    sandbox: "workspace-write",
    approvalPolicy: "on-request",
  })) as Record<string, unknown> & { config: { features: Record<string, boolean> } };
  // No sandbox named: one would replace the home's profile, which reads only its own folder.
  expect(thread).not.toHaveProperty("sandbox");
  expect(thread).toMatchObject({
    approvalPolicy: approval,
    approvalsReviewer: "user",
    config: { default_permissions: "concors_dm", web_search: "disabled" },
  });
  expect(thread.config.features).toMatchObject({ shell_tool: false, unified_exec: false });
  // Full access chosen on the chat changes nothing for a locked-down turn.
  const turn = await client.request("turn/start", {
    threadId: "t",
    sandboxPolicy: { type: "dangerFullAccess" },
    approvalPolicy: "never",
    approvalsReviewer: "auto_review",
  });
  expect(turn).not.toHaveProperty("sandboxPolicy");
  expect(turn).toMatchObject({ approvalPolicy: approval, approvalsReviewer: "user" });
  // An ordinary chat's turn is left as it was asked.
  const plain = open();
  await plain.initialize();
  expect(
    await plain.request("turn/start", {
      threadId: "t",
      sandboxPolicy: { type: "dangerFullAccess" },
    }),
  ).toEqual({ threadId: "t", sandboxPolicy: { type: "dangerFullAccess" } });
});
it("runs a turn from someone below Admin with secret files hidden, on a teammate's login", async () => {
  const client = open(undefined, { teammate: true });
  await client.initialize();
  // The thread keeps its sandbox; the profiles come with the process (`teammateCodexArgs`).
  expect(
    await client.request("thread/start", { cwd: "/repo", sandbox: "workspace-write" }),
  ).toEqual({
    cwd: "/repo",
    sandbox: "workspace-write",
    developerInstructions: AGENT_INSTRUCTIONS,
  });
  const workspaceWrite = {
    type: "workspaceWrite",
    writableRoots: ["/repo"],
    networkAccess: false,
    excludeTmpdirEnvVar: false,
    excludeSlashTmp: false,
  };
  for (const [sandboxPolicy, permissions] of [
    [workspaceWrite, "concors_teammate"],
    [{ type: "readOnly" }, "concors_teammate_read"],
    [{ type: "dangerFullAccess" }, "concors_teammate_full"],
  ] as const) {
    const turn = await client.request("turn/start", {
      threadId: "t",
      sandboxPolicy,
      secretGuard: true,
    });
    expect(turn).toEqual({ threadId: "t", permissions });
  }
  // An Admin's turn on the same login keeps the chat's sandbox.
  expect(
    await client.request("turn/start", { threadId: "t", sandboxPolicy: workspaceWrite }),
  ).toEqual({ threadId: "t", sandboxPolicy: workspaceWrite });
  // The owner's runtime has no profiles, and never sends the guard on to Codex.
  const plain = open();
  await plain.initialize();
  expect(
    await plain.request("turn/start", {
      threadId: "t",
      sandboxPolicy: workspaceWrite,
      secretGuard: true,
    }),
  ).toEqual({ threadId: "t", sandboxPolicy: workspaceWrite });
});
it("forks from an earlier turn by rolling back only the new thread", async () => {
  const client = open();
  await client.initialize();
  const events: unknown[] = [];
  client.onNotification((_method, params) => events.push(params));
  const fork = await client.request("session/fork", {
    threadId: "source",
    thread: { id: "copy" },
    before: { nativeTurnId: "turn-3", numTurns: 2 },
  });
  expect(fork).not.toHaveProperty("before");
  await expect.poll(() => events).toContainEqual({ threadId: "copy", numTurns: 2 });
});
it("steers a turn with the same input items a turn starts with, images included", async () => {
  const client = open();
  await client.initialize();
  const input = [
    { type: "text", text: "i mean for this" },
    { type: "localImage", path: "/tmp/shot.png" },
  ];
  expect(
    await client.request("session/steer", { threadId: "t", turnId: "turn", text: "x", input }),
  ).toEqual({ threadId: "t", expectedTurnId: "turn", input });
  // A client that sends only text still steers with it.
  expect(
    await client.request("session/steer", { threadId: "t", turnId: "turn", text: "focus" }),
  ).toEqual({ threadId: "t", expectedTurnId: "turn", input: [{ type: "text", text: "focus" }] });
});
it("loads every visible Codex model page", async () => {
  const client = open();
  await client.initialize();
  await expect(client.request("model/list")).resolves.toEqual({
    data: [
      { model: "model-a", displayName: "Model A" },
      { model: "model-b", displayName: "Model B" },
    ],
    nextCursor: null,
  });
});
it("passes input requests to the host and never implicitly approves an unknown request", async () => {
  const client = open();
  const events: unknown[] = [];
  client.onNotification((_method, params) => events.push(params));
  await client.initialize();
  await client.request("approval");
  await expect
    .poll(() => events)
    .toContainEqual({
      id: "approval",
      error: {
        code: -32601,
        message: "Unsupported Codex request: item/commandExecution/requestApproval",
      },
    });
  const handled = open(async (method, params) => {
    expect(method).toBe("item/commandExecution/requestApproval");
    expect(params).toEqual({ command: "test" });
    return { decision: "decline" };
  });
  const replies: unknown[] = [];
  handled.onNotification((_method, params) => replies.push(params));
  await handled.initialize();
  await handled.request("approval");
  await expect
    .poll(() => replies)
    .toContainEqual({ id: "approval", result: { decision: "decline" } });
});
it("does not replay timed out requests and rejects all pending work on exit", async () => {
  const client = open();
  await client.initialize();
  await expect(client.request("hang", {}, 10)).rejects.toThrow("outcome is unknown");
  expect(await client.request("echo", { value: "still connected" })).toEqual({
    value: "still connected",
  });
  const pending = client.request("hang");
  const exiting = client.request("exit");
  await expect(Promise.all([pending, exiting])).rejects.toThrow("exited");
});
it.each(["bad", "large"])("fails closed on %s frames", async (method) => {
  const client = open();
  await client.initialize();
  await expect(client.request(method)).rejects.toThrow(method === "bad" ? "Invalid" : "64 MiB");
});
it("takes a generated image's multi-megabyte frame without ending the connection", async () => {
  const client = open();
  await client.initialize();
  const items: unknown[] = [];
  client.onNotification((method, params) => {
    if (method === "item/completed") items.push(params);
  });
  await expect(client.request("image")).resolves.toEqual({});
  expect(items).toHaveLength(1);
  await expect(client.request("echo", { still: "connected" })).resolves.toEqual({
    still: "connected",
  });
});

it("rejects auto-review when the provider does not report a supported version", async () => {
  const client = open();
  await client.initialize();
  await expect(client.request("turn/start", { approvalsReviewer: "auto_review" })).rejects.toThrow(
    "0.115.0",
  );
  expect(await client.request("echo", { value: "still connected" })).toEqual({
    value: "still connected",
  });
});

it("dispatches native compaction and reconciles duplicate completion channels", async () => {
  const client = open();
  const events: { method: string; params: unknown }[] = [];
  client.onNotification((method, params) => events.push({ method, params }));
  await client.initialize();
  expect(
    await client.request("command/execute", { name: "compact", args: "", threadId: "thread" }),
  ).toMatchObject({ turn: { id: "compact-turn" } });
  await expect.poll(() => events.filter((e) => e.method === "item/completed")).toHaveLength(1);
  expect(events.find((e) => e.method === "item/completed")?.params).toMatchObject({
    item: { id: "compact-item", type: "contextCompaction" },
  });
  await expect(
    client.request("command/execute", {
      name: "compact",
      args: "ignored instructions",
      threadId: "thread",
    }),
  ).rejects.toThrow("does not accept");
});
