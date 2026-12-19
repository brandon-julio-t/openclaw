import { DatabaseSync } from "node:sqlite";
const db = new DatabaseSync(process.argv[2], { readOnly: true });
const rows = db.prepare("select queue_name,status,recovery_state,channel,target,last_error,entry_json from delivery_queue_entries").all();
console.log(`${rows.length} row(s)`); for (const r of rows) console.log(JSON.stringify(r));
