#!/usr/bin/env python3
"""Make a verified Reader PG dump from an offline, private SQLite backup.
Runs entirely on the host of the snapshot, in a disposable isolated database.
Never touches the active Reader container or source database. No rows emitted.
"""
import argparse, collections, hashlib, json, os, pathlib, re, secrets, sqlite3, subprocess, sys, tempfile, time, uuid
from rehearse import TABLES, copy_snapshot, file_digest, pg_manifest, schema, sqlite_manifest, ident, normalized, canonical_field, pg_projection
ROOT=pathlib.Path(__file__).resolve().parents[2]
def run(args, **kwargs):
    return subprocess.run(args,check=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=kwargs.pop('timeout',180),**kwargs).stdout
def query(container,statement):
    return run(['docker','exec',container,'psql','-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-U','reader_admin','-d','reader','-c',statement]).decode().splitlines()
def diagnose_mismatch(c,container,table,columns):
    # Hash per field, keyed by hashed PK; print only counts/column names.
    # Never retain or emit raw articles, secrets, or owner identifiers.
    cols=columns[table]
    keys=[x[1] for x in sorted((r for r in c.execute('PRAGMA table_info('+ident(table)+')') if r[5]),key=lambda r:r[5])]
    if not keys:raise ValueError('No primary key for diagnostic')
    keyindices=[next(i for i,(name,_) in enumerate(cols) if name==k) for k in keys]
    def h(value):return hashlib.sha256(json.dumps(value,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode()).digest()
    def hashed(row,pg_digest=False):
        v=[canonical_field(x,kind,pg_digest=pg_digest) for x,(_,kind) in zip(row,cols)]
        return h([v[i] for i in keyindices]),[h(x) for x in v]
    names=','.join(ident(col) for col,_ in cols)
    original=dict(hashed(row) for row in c.execute('SELECT '+names+' FROM '+ident(table)))
    mismatches=collections.Counter();extra=0
    with tempfile.TemporaryFile() as errors:
        args=['docker','exec',container,'psql','-X','-U','reader_admin','-d','reader','-At','-v','ON_ERROR_STOP=1','-v','FETCH_COUNT=100','-c','SELECT '+pg_projection(cols)+' FROM '+ident(table)]
        with subprocess.Popen(args,stdout=subprocess.PIPE,stderr=errors) as proc:
            for raw in proc.stdout:
                row=json.loads(raw);key,values=hashed(row,True);old=original.pop(key,None)
                if old is None:extra+=1
                else:
                    for i,(left,right) in enumerate(zip(old,values)):
                        if left!=right:mismatches[cols[i][0]]+=1
            if proc.wait(timeout=120)!=0:raise RuntimeError('Bounded diagnostic query failed')
    print(f'Parity diagnostic: {table}; missing={len(original)} extra={extra}; differing column counts={dict(mismatches)}',flush=True)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--source',required=True,type=pathlib.Path)
    p.add_argument('--source-sha256',required=True)
    p.add_argument('--db-image',required=True)
    p.add_argument('--app-image',required=True)
    p.add_argument('--output',required=True,type=pathlib.Path)
    a=p.parse_args()
    for image in (a.db_image,a.app_image):
        if not re.fullmatch(r'sha256:[a-f0-9]{64}',image):raise ValueError('Immutable local image required')
        if run(['docker','image','inspect','--format','{{.Id}}',image]).decode().strip()!=image:raise ValueError('Image identity mismatch')
    src=a.source.absolute()
    if src.name=='reader.db' or src.is_symlink() or not src.is_file() or src.stat().st_mode & 0o077:
        raise ValueError('Use a distinct private verified SQLite snapshot, never the live DB')
    if any(pathlib.Path(str(src)+suffix).exists() for suffix in ('-wal','-shm','-journal')):raise ValueError('Snapshot has SQLite sidecar')
    if not re.fullmatch(r'[a-f0-9]{64}',a.source_sha256) or file_digest(src)!=a.source_sha256:raise ValueError('Snapshot digest mismatch')
    output=a.output.absolute()
    if not output.parent.is_dir() or output.parent.is_symlink() or output.exists() or output.is_symlink():raise ValueError('Output must be new')
    container='reader-pg-import-'+uuid.uuid4().hex[:12]
    try:
        with sqlite3.connect(src.as_uri()+'?mode=ro&immutable=1',uri=True) as c:
            c.execute('PRAGMA query_only=ON')
            if c.execute('PRAGMA quick_check').fetchall()!=[('ok',)] or c.execute('PRAGMA foreign_key_check').fetchone() is not None:
                raise ValueError('Snapshot integrity/foreign keys failed')
            columns=schema(c);expected=sqlite_manifest(c,columns)
            print('Snapshot integrity and canonical source manifest verified.',flush=True)
            env={**os.environ,'POSTGRES_PASSWORD':secrets.token_hex(24)}
            run(['docker','run','--rm','-d','--name',container,'--label','reader.migration=isolated','--network','none','--memory','1024m','--cpus','1','--cap-drop','ALL','--security-opt','no-new-privileges:true','-e','POSTGRES_PASSWORD','-e','POSTGRES_USER=reader_admin','-e','POSTGRES_DB=reader',a.db_image],env=env)
            for _ in range(60):
                if subprocess.run(['docker','exec',container,'pg_isready','-q','-h','127.0.0.1','-U','reader_admin','-d','reader'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0:break
                time.sleep(.5)
            else:raise RuntimeError('Isolated import database did not become ready')
            ddl=run(['docker','run','--rm','--network','none','--entrypoint','sh',a.app_image,'-c',
                'test "$(cat prisma/.reader-provider)" = postgresql && node_modules/.bin/prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script'])
            print('Generated PostgreSQL schema from qualified application image.',flush=True)
            run(['docker','exec','-i',container,'psql','-X','-q','-v','ON_ERROR_STOP=1','-U','reader_admin','-d','reader'],input=ddl)
            # Strict column/type parity against actual generated PG schema; order not significant.
            pgcols=query(container,"SELECT table_name||'|'||column_name||'|'||data_type FROM information_schema.columns WHERE table_schema='public' ORDER BY 1")
            typemap={'INTEGER':'integer','TEXT':'text','DATETIME':'timestamp without time zone','REAL':'double precision','BOOLEAN':'boolean'}
            required={f'{t}|{col}|{typemap[k]}' for t,cols in columns.items() for col,k in cols}
            if set(pgcols)!=required:raise ValueError('SQLite/PG column contract differs')
            print('Column contract matches; starting isolated import.',flush=True)
            copy_snapshot(c,columns,container,'reader','reader_admin')
            print('Isolated import completed; verifying canonical row hashes.',flush=True)
            actual=pg_manifest(container,'reader',columns,'reader_admin')
            if actual!=expected:
                for table in TABLES:
                    if actual[table]!=expected[table]:
                        print(f'Parity mismatch in {table}: expected {expected[table][0]} rows; got {actual[table][0]}',flush=True)
                        diagnose_mismatch(c,container,table,columns)
                raise ValueError('Imported hash parity failed')
            for table,seq in c.execute('SELECT name,seq FROM sqlite_sequence'):
                if table not in TABLES or not isinstance(seq,int) or seq<0:raise ValueError('Invalid sequence metadata')
                values=query(container,f"SELECT last_value::text||'|'||is_called::text FROM public.{ident(table+'_id_seq')}")
                maxid=c.execute('SELECT COALESCE(max(id),0) FROM '+ident(table)).fetchone()[0]
                required_value=max(seq,maxid,1)
                if values!=[f'{required_value}|'+('true' if seq>0 else 'false')]:raise ValueError('Sequence parity failed')
            if file_digest(src)!=a.source_sha256:raise ValueError('Source changed while importing')
            print(f'Import: {len(expected)} tables, {sum(n for n,_ in expected.values())} rows, canonical hashes and source sequences match.',flush=True)
            result=run(['python3',str(ROOT/'tools/postgres-backup/verified-backup.py'),'--source',container,'--image',a.db_image,'--output',str(output)],timeout=1800)
            print(result.decode().strip(),flush=True)
            print('Verified dump SHA-256:',file_digest(output),flush=True)
    finally:
        subprocess.run(['docker','rm','-f','-v',container],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=30)
if __name__=='__main__':
    try:main()
    except (ValueError,RuntimeError) as exc:raise SystemExit(str(exc)) from None
    except subprocess.CalledProcessError as exc:
        # Only fixed command category, SQLSTATE and schema identifiers; never
        # echo arbitrary DB error text containing article content or credentials.
        raw=(exc.stderr or b'').decode(errors='replace')
        sqlstate=re.search(r'ERROR:\s+([0-9A-Z]{5}):',raw)
        location=re.search(r'COPY ([a-z_]+), line ([0-9]+)(?:, column ([a-z_]+))?',raw)
        category=next((x for x in ('psql','pg_dump','pg_restore','run','inspect','python3') if x in exc.cmd),'subprocess')
        detail=f'{category} exit {exc.returncode}'
        if sqlstate:detail+=' SQLSTATE '+sqlstate[1]
        if location and location[1] in TABLES:detail+=f' table {location[1]} line {location[2]}'
        if 'No space left on device' in raw:detail+=' insufficient disk'
        if 'server closed the connection unexpectedly' in raw:detail+=' connection closed'
        if 'Prisma schema' in raw:detail+=' schema tool error'
        raise SystemExit('Snapshot import failed: '+detail) from None
    except Exception as exc:raise SystemExit('Snapshot import failed: '+type(exc).__name__) from None
