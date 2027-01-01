import test from "node:test";
import assert from "node:assert/strict";
import { BACKUP_FORMAT,BACKUP_TABLES,RESTORE_ORDER,gzip,gunzip,sha256Hex,isValidBackup,isValidBackupManifest } from "../supabase/functions/_shared/backup";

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

test("backup sidecar manifest validates identifiers, paths and checksums",()=>{
 const manifest={format:BACKUP_FORMAT,backup_id:"123e4567-e89b-42d3-a456-426614174000",object_path:"daily/2026-12-30-123.json.gz",sha256:"a".repeat(64),compressed_bytes:120,row_counts:{autonomous_engine_state:2},created_at:"2026-12-30T00:00:00.000Z",retention_until:"2027-01-29T00:00:00.000Z",status:"completed"};
 assert.equal(isValidBackupManifest(manifest),true);
 assert.equal(isValidBackupManifest({...manifest,object_path:"../private.json.gz"}),false);
 assert.equal(isValidBackupManifest({...manifest,sha256:"bad"}),false);
 assert.equal(isValidBackupManifest({...manifest,backup_id:"latest"}),false);
 assert.equal(isValidBackupManifest({...manifest,retention_until:"2026-12-29T00:00:00.000Z"}),false);
 assert.equal(isValidBackupManifest({...manifest,created_at:"2027-01-01T00:00:00.000Z"}),false);
});
