// Local OpenAI Responses stand-in. Plain text for "plain"/"nightly" turns, otherwise message(action=send) then NO_REPLY.
import http from "node:http";
let n = 0;
http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    if (!req.url.endsWith("/responses")) { res.writeHead(404).end("{}"); return; }
    const body = JSON.parse(raw);
    const input = Array.isArray(body.input) ? body.input : [];
    const last = input.at(-1);
    const afterTool = last?.type === "function_call_output";
    const users = input.filter((i) => i.role === "user");
    const ask = JSON.stringify(users.at(-1) ?? "");
    const text = /nightly/i.test(ask) ? "Nightly summary: 12 checks passed." : /plain/i.test(ask) ? "Model answer: the build is green." : null;
    const hasTool = (body.tools ?? []).some((t) => t.name === "message");
    const id = ++n;
    console.log(JSON.stringify({ id, last: last?.type ?? last?.role, hasTool, text, toolOutput: afterTool ? String(last.output).slice(0, 200) : undefined }));
    const reply = text ?? "NO_REPLY";
    const item = text || afterTool || !hasTool
      ? { type: "message", id: `msg_${id}`, role: "assistant", status: "completed", content: [{ type: "output_text", text: reply, annotations: [] }] }
      : { type: "function_call", id: `fc_${id}`, call_id: `call_${id}`, name: "message", status: "completed", arguments: JSON.stringify({ action: "send", message: "Yes. All release checks passed." }) };
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (e) => res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
    const response = { id: `resp_${id}`, object: "response", model: body.model, status: "in_progress", output: [] };
    send({ type: "response.created", response });
    send({ type: "response.output_item.added", output_index: 0, item: item.type === "message" ? { ...item, content: [], status: "in_progress" } : { ...item, arguments: "", status: "in_progress" } });
    if (item.type === "message") {
      send({ type: "response.content_part.added", item_id: item.id, output_index: 0, content_index: 0, part: { type: "output_text", text: "", annotations: [] } });
      send({ type: "response.output_text.delta", item_id: item.id, output_index: 0, content_index: 0, delta: reply });
      send({ type: "response.output_text.done", item_id: item.id, output_index: 0, content_index: 0, text: reply });
    } else {
      send({ type: "response.function_call_arguments.delta", item_id: item.id, output_index: 0, delta: item.arguments });
      send({ type: "response.function_call_arguments.done", item_id: item.id, output_index: 0, arguments: item.arguments });
    }
    send({ type: "response.output_item.done", output_index: 0, item });
    send({ type: "response.completed", response: { ...response, status: "completed", output: [item], usage: { input_tokens: 100, output_tokens: 10, total_tokens: 110 } } });
    res.end();
  });
}).listen(Number(process.env.PORT), "127.0.0.1", () => console.log("ready"));
