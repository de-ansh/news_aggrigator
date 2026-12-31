#!/usr/bin/env python3
"""Run existing portable Reader backend tests against disposable PostgreSQL.
Uses only a fresh git archive, synthetic test fixtures, and a new localhost-only DB.
Does NOT alter the repository's tracked schema or generate a client in the active checkout.
"""
import argparse, os, pathlib, re, secrets, subprocess, tempfile, time, uuid
ROOT=pathlib.Path(__file__).resolve().parents[2]
# These files explicitly exercise SQLite manual migration SQL, SQLite rollback journal,
# or SQLite's online backup API, not provider-portable behavior. Existing CI still runs all.
SQLITE_ONLY={
    'src/articles/mute-migration.test.ts',
    'src/lib/sqlite-commit-recovery.test.ts',
    'src/lib/maintenance.test.ts',
    'src/sources/engineering-2026.test.ts',
}

TEMP_DB_HELPER=r'''
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {PrismaClient} from '@prisma/client';
const backendDir=join(dirname(fileURLToPath(import.meta.url)),'..','..');
const prismaBin=join(backendDir,'node_modules','.bin','prisma');
const raw=process.env.READER_PG_TEST_URL;
if(!raw)throw new Error('Missing disposable test database URL');
const admin=new URL(raw);
if(admin.protocol!=='postgresql:'||admin.hostname!=='127.0.0.1'||!admin.port||
 admin.pathname!=='/reader_qualification'||admin.username!=='postgres'||
 !process.env.READER_PG_QUALIFICATION_MARKER)throw new Error('Refusing non-fixture database URL');
const execute=(sql:string)=>execFileSync(prismaBin,['db','execute','--url',admin.href,'--stdin'],{cwd:backendDir,input:sql,stdio:['pipe','ignore','inherit']});
const ddl=execFileSync(prismaBin,['migrate','diff','--from-empty','--to-schema-datamodel','prisma/schema.prisma','--script'],{cwd:backendDir,encoding:'utf8'});
export function createTempDb():{db:PrismaClient;url:string;cleanup:()=>Promise<void>}{
 const schema='reader_test_'+randomUUID().replaceAll('-','');
 // Prisma PG generated DDL explicitly creates public schema in some versions;
 // redirect only that exact qualifier in the fixture DDL, never user input.
 const scoped=ddl.replace(/CREATE SCHEMA IF NOT EXISTS "public";/g,'').replaceAll('"public".','"'+schema+'".');
 execute('CREATE SCHEMA "'+schema+'"; SET search_path TO "'+schema+'";\n'+scoped);
 const u=new URL(admin.href);u.searchParams.set('schema',schema);u.searchParams.set('connection_limit','4');
 const url=u.href,db=new PrismaClient({datasourceUrl:url});
 return {db,url,cleanup:async()=>{await db.$disconnect();execute('DROP SCHEMA "'+schema+'" CASCADE;')}};
}
'''
def checked(args,**kwargs):
    return subprocess.run(args,check=True,**kwargs)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--image',required=True,help='immutable already-installed local PostgreSQL image ID')
    parser.add_argument('--offline',action='store_true')
    parser.add_argument('--test',action='append',help='optional exact backend relative test filename, repeatable')
    a=parser.parse_args()
    if not re.fullmatch(r'sha256:[a-f0-9]{64}',a.image):raise SystemExit('Use a local immutable image ID')
    checked(['docker','image','inspect',a.image],stdout=subprocess.DEVNULL)
    name='reader-pg-api-'+uuid.uuid4().hex[:12];password=secrets.token_hex(24)
    with tempfile.TemporaryDirectory(prefix='reader-pg-api-') as temp:
        dest=pathlib.Path(temp);archive=subprocess.Popen(['git','-C',str(ROOT),'archive','--format=tar','HEAD'],stdout=subprocess.PIPE)
        try:checked(['tar','-xf','-','-C',temp],stdin=archive.stdout)
        finally:archive.stdout.close()
        if archive.wait():raise RuntimeError('Git archive failed')
        b=dest/'backend';schema=b/'prisma/schema.prisma'
        text=schema.read_text()
        converted=re.sub(r'datasource db \{.*?\n\}', 'datasource db {\n  provider = "postgresql"\n  url = env("READER_PG_TEST_URL")\n}',text,count=1,flags=re.S)
        if converted==text:raise ValueError('Unexpected datasource')
        schema.write_text(converted)
        (b/'src/test/temp-db.ts').write_text(TEMP_DB_HELPER)
        # Existing application fixture connector forces SQLite connection_limit=1.
        # Keep that behavior for SQLite; the PG rehearsal preserves the disposable PG URL's 4 connections.
        prisma=b/'src/lib/prisma.ts';s=prisma.read_text()
        key='export function readerDatabaseUrl(url: string): string {'
        if key not in s:raise ValueError('Unexpected fixture database helper')
        prisma.write_text(s.replace(key,key+'\n  if(url.startsWith("postgresql://"))return url;',1))
        # Do not inherit database/model/Drive/API credentials or production flags into fixture children.
        keys=('PATH','HOME','USER','LOGNAME','TMPDIR','LANG','LC_ALL','COREPACK_HOME','PNPM_HOME','XDG_CACHE_HOME','DOCKER_HOST','DOCKER_CONTEXT')
        env={k:os.environ[k] for k in keys if k in os.environ}
        install=['corepack','pnpm','install','--frozen-lockfile','--ignore-scripts']+(['--offline'] if a.offline else [])
        checked(install,cwd=dest,env=env,stdout=subprocess.DEVNULL,timeout=180)
        try:
            dockerenv=env.copy();dockerenv['POSTGRES_PASSWORD']=password
            checked(['docker','run','--rm','-d','--name',name,'--label','reader.pg-api=synthetic','--memory','1024m','--cpus','1.5','-p','127.0.0.1::5432','-e','POSTGRES_PASSWORD','-e','POSTGRES_DB=reader_qualification',a.image],env=dockerenv,stdout=subprocess.DEVNULL,timeout=60)
            for _ in range(60):
                ready=subprocess.run(['docker','exec',name,'pg_isready','-U','postgres','-d','reader_qualification'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
                if ready.returncode==0:break
                time.sleep(.5)
            else:raise RuntimeError('Disposable Postgres did not start')
            port=checked(['docker','port',name,'5432/tcp'],stdout=subprocess.PIPE).stdout.decode().strip()
            if not re.fullmatch(r'127\.0\.0\.1:\d+',port):raise RuntimeError('Database not bound solely to loopback')
            env['READER_PG_TEST_URL']=f'postgresql://postgres:{password}@{port}/reader_qualification'
            env['READER_PG_QUALIFICATION_MARKER']=name
            checked(['corepack','pnpm','exec','prisma','generate'],cwd=b,env=env,stdout=subprocess.DEVNULL,timeout=90)
            checked(['corepack','pnpm','typecheck'],cwd=b,env=env,timeout=90)
            paths=sorted(str(x.relative_to(b)) for x in (b/'src').rglob('*.test.ts'))
            tests=[x for x in paths if x not in SQLITE_ONLY]
            if a.test:
                if any(x not in tests for x in a.test):raise ValueError('Requested test is not a portable tracked test')
                tests=a.test
            print('Portable test files:',len(tests),'; SQLite-specific files excluded from PG only:',len(SQLITE_ONLY),flush=True)
            result=subprocess.run(['corepack','pnpm','exec','tsx','--test','--test-concurrency=4',*tests],cwd=b,env=env,timeout=900)
            return result.returncode
        finally:
            subprocess.run(['docker','rm','-f','-v',name],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=30)
if __name__=='__main__':raise SystemExit(main())
