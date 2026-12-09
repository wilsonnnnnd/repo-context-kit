import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeContextHash } from '../src/runtime/context-compression.js';
import { selectTaskWorkset } from '../src/runtime/task-workset.js';
import { getCachedBriefDigest, writeBriefDigestCache } from '../src/loop/context-cache.js';
import { withRepoRoot } from '../src/runtime/root-context.js';

test('context hashes retain nested values and ignore object key order', () => {
    assert.equal(computeContextHash({a:{x:1,y:2},b:3}), computeContextHash({b:3,a:{y:2,x:1}}));
    assert.notEqual(computeContextHash({a:{x:1}}), computeContextHash({a:{x:2}}));
    assert.notEqual(computeContextHash({a:[1,2]}), computeContextHash({a:[2,1]}));
});

test('task worksets prioritize explicit paths beyond the default top files', () => {
    const files = [...Array.from({length:20}, (_,i)=>({path:`src/unrelated${i}.js`,description:'other module'})), {path:'src/login.js',description:'authentication'}];
    assert.equal(selectTaskWorkset({title:'Fix login',facts:{scope:['src/login.js']}}, files, 6)[0].path,'src/login.js');
    assert.deepEqual(selectTaskWorkset({title:'zzzz'},files),[]);
    assert.deepEqual(selectTaskWorkset(null,files),[]);
});

test('brief cache uses scoped repo root and detects content edits with preserved timestamps', () => {
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'rck-content-cache-'));
    try {
        withRepoRoot(root,()=>{
            const file=path.join(root,'PROJECT.md');
            fs.writeFileSync(file,'old');
            writeBriefDigestCache('brief');
            assert.ok(getCachedBriefDigest().includes('brief'));
            const stat=fs.statSync(file);
            fs.writeFileSync(file,'new');fs.utimesSync(file,stat.atime,stat.mtime);
            assert.equal(getCachedBriefDigest(),null);
            writeBriefDigestCache('updated');
            fs.writeFileSync(path.join(root,'package.json'),'{}');
            assert.equal(getCachedBriefDigest(),null);
            writeBriefDigestCache('last');fs.unlinkSync(file);
            assert.equal(getCachedBriefDigest(),null);
        });
    } finally {fs.rmSync(root,{recursive:true,force:true});}
});
import { withTempProject, withMutedConsole, runInit, runScan, withMcpServer, callMcpTool } from './test-utils.js';

test('MCP and CLI worksets select the same task-specific candidates', async () => {
    await withTempProject(async root => {
        await withMutedConsole(() => runInit());
        await withMutedConsole(() => runScan());
        const tasksPath=path.join(root,'.aidw/runtime/task.json');
        const record=JSON.parse(fs.readFileSync(tasksPath,'utf8'));
        record.payload.tasks=[{id:'T-099',title:'Fix login',status:'in_progress',facts:{scope:['src/login.js']}}];
        fs.writeFileSync(tasksPath,JSON.stringify(record));
        fs.writeFileSync(path.join(root,'.aidw/index/files.json'),JSON.stringify([{path:'src/billing.js',description:'invoices'},{path:'src/login.js',description:'authentication'}]));
        const cli=JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL('../bin/cli.js',import.meta.url)),'context','workset','T-099'],{cwd:root,encoding:'utf8'}));
        assert.deepEqual(cli.workset.files.map(f=>f.path),['src/login.js']);
        assert.deepEqual(cli.task.facts.scope,['src/login.js']);
        await withMcpServer({args:['--root',root]},async ({request})=>{
            await request('initialize',{});
            const result=await callMcpTool(request,'rck.context.workset',{taskId:'T-099'});
            assert.deepEqual(result.parsed.workset.files.map(f=>f.path),['src/login.js']);
        });
    });
});
