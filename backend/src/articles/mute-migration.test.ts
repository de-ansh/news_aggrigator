import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PrismaClient} from '@prisma/client';

test('additive mute migration preserves prior owner rules and gives them indefinite active defaults',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'reader-mute-migration-'));
  const db=new PrismaClient({datasourceUrl:`file:${join(dir,'legacy.db')}?connection_limit=1`});
  async function migrate(name:string){
    const sql=readFileSync(new URL(`../../prisma/manual/${name}`,import.meta.url),'utf8').replace(/^--.*$/gm,'');
    // Trusted, static checked-in migration files; no runtime/user inputs.
    for(const stmt of sql.split(';').map(s=>s.trim()).filter(Boolean)) await db.$executeRawUnsafe(stmt);
  }
  try{
    await migrate('2027-01-03-mutes.sql');
    await db.$executeRaw`INSERT INTO "mutes" ("user_email","kind","value") VALUES ('old@example.test','word','crypto'), ('other@example.test','source','42')`;
    await migrate('2027-01-16-mute-duration.sql');
    const rows=await db.mute.findMany({orderBy:{id:'asc'}});
    assert.deepEqual(rows.map(({userEmail,kind,value,paused,expiresAt})=>({userEmail,kind,value,paused,expiresAt})),[
      {userEmail:'old@example.test',kind:'word',value:'crypto',paused:false,expiresAt:null},
      {userEmail:'other@example.test',kind:'source',value:'42',paused:false,expiresAt:null},
    ]);
    assert.deepEqual(await db.$queryRaw`PRAGMA quick_check`,[{quick_check:'ok'}]);
  }finally{await db.$disconnect();rmSync(dir,{recursive:true,force:true});}
});
