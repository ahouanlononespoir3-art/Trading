import test from "node:test";
import assert from "node:assert/strict";
import { BACKUP_FORMAT,BACKUP_TABLES,RESTORE_ORDER,gzip,gunzip,sha256Hex,isValidBackup } from "../supabase/functions/_shared/backup";

test("application backup gzip round-trips and checksum is stable",async()=>{
 const raw=new TextEncoder().encode(JSON.stringify({hello:"trading",version:1}));
 const compressed=await gzip(raw),restored=await gunzip(compressed);
 assert.deepEqual([...restored],[...raw]);
 assert.equal(await sha256Hex(new TextEncoder().encode("abc")),"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("backup validator accepts only the known table allowlist",()=>{
 const tables=Object.fromEntries(BACKUP_TABLES.map(spec=>[spec.name,[]]));
 assert.equal(isValidBackup({format:BACKUP_FORMAT,created_at:new Date(0).toISOString(),tables}),true);
 assert.ok(BACKUP_TABLES.some(spec=>spec.name==="autonomous_model_versions"));
 assert.ok(BACKUP_TABLES.some(spec=>spec.name==="autonomous_research_events"));
 assert.ok(BACKUP_TABLES.some(spec=>spec.name==="autonomous_strategy_observations"));
 const legacyTables=Object.fromEntries(BACKUP_TABLES.filter(spec=>!spec.optional).map(spec=>[spec.name,[]]));
 assert.equal(isValidBackup({format:BACKUP_FORMAT,created_at:"2026-01-01T00:00:00Z",tables:legacyTables}),true);
 assert.equal(isValidBackup({format:BACKUP_FORMAT,created_at:"2026-01-01T00:00:00Z",tables:{unexpected_table:[]}}),false);
 assert.equal(isValidBackup({format:BACKUP_FORMAT,created_at:"not-a-date",tables}),false);
 assert.equal(isValidBackup({format:"unknown",created_at:"now",tables}),false);
});

test("restore order creates parent rows before dependent virtual positions",()=>{
 assert.ok(RESTORE_ORDER.indexOf("engine_confirmed_signals")<RESTORE_ORDER.indexOf("virtual_positions"));
 assert.ok(RESTORE_ORDER.indexOf("autonomous_strategies")<RESTORE_ORDER.indexOf("autonomous_strategy_paper_trades"));
 assert.ok(RESTORE_ORDER.indexOf("autonomous_strategies")<RESTORE_ORDER.indexOf("autonomous_model_versions"));
 assert.ok(RESTORE_ORDER.indexOf("autonomous_research_runs")<RESTORE_ORDER.indexOf("autonomous_research_events"));
 assert.ok(RESTORE_ORDER.indexOf("autonomous_model_versions")<RESTORE_ORDER.indexOf("autonomous_research_events"));
 assert.ok(RESTORE_ORDER.indexOf("autonomous_strategies")<RESTORE_ORDER.indexOf("autonomous_strategy_observations"));
 assert.ok(RESTORE_ORDER.indexOf("virtual_portfolio_equity_snapshots")<RESTORE_ORDER.indexOf("virtual_positions"));
});
