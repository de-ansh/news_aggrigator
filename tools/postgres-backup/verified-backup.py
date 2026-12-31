#!/usr/bin/env python3
"""Produce a consistent Reader-only PG dump; publish only after a fresh isolated restore.
No raw rows or credentials are emitted. The target must be an exact reviewed local image.
"""
import argparse, hashlib, os, pathlib, re, secrets, subprocess, tempfile, time, uuid
BASE_TABLES=frozenset({'sources','articles','article_content','user_article_state','article_progress','books','book_progress','book_marks','drive_logins','article_marks','collections','collection_books','collection_articles','mutes','article_explanations','listen_queues'})
# Explicit two-version transition. No arbitrary or unreviewed table accepted.
SUPPORTED_TABLES=(BASE_TABLES, BASE_TABLES|{'learning_progress'})
def command(args, **kwargs):
    return subprocess.run(args,check=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=kwargs.pop('timeout',180),**kwargs).stdout
def sql_args(container, database, query=None):
    args=['docker','exec','-i','-e','PGOPTIONS=-c statement_timeout=0 -c idle_in_transaction_session_timeout=0',container,'psql','-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-v','FETCH_COUNT=100','-U','reader_admin','-d',database]
    return args+(['-c',query] if query else [])
def query(container,db,statement):
    return command(sql_args(container,db,statement)).decode().splitlines()
def manifest(container,db,snapshot=None):
    prefix="BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\n"
    if snapshot:prefix+=f"SET TRANSACTION SNAPSHOT '{snapshot}';\n"
    tables=query(container,db,prefix+"SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename; COMMIT;")
    if frozenset(tables) not in SUPPORTED_TABLES:raise ValueError('Unexpected schema; update the verified backup contract')
    result={}
    for table in tables:
        with tempfile.TemporaryFile() as errors:
            # Send statements separately over stdin so psql's FETCH_COUNT
            # cursor actually limits libpq buffering even for a huge table.
            with subprocess.Popen(sql_args(container,db),stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=errors) as proc:
                proc.stdin.write((prefix+f"SELECT encode(sha256(convert_to(row_to_json(t)::text, 'UTF8')), 'hex') FROM public.\"{table}\" AS t;\nCOMMIT;\n").encode())
                proc.stdin.close()
                digests=[]
                for line in proc.stdout:
                    value=line.removesuffix(b'\n')
                    if not re.fullmatch(rb'[a-f0-9]{64}',value):raise RuntimeError('Malformed server row hash')
                    digests.append(bytes.fromhex(value.decode('ascii')))
                digests.sort()
                if proc.wait(timeout=180)!=0:raise RuntimeError('Failed to read snapshot manifest: '+table)
                result[table]=(len(digests),hashlib.sha256(b''.join(digests)).hexdigest())
    return result
def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source',default='news-reader-postgres')
    parser.add_argument('--image',required=True,help='Exact locally scanned PostgreSQL image ID')
    parser.add_argument('--output',type=pathlib.Path,required=True)
    a=parser.parse_args()
    if a.source!='news-reader-postgres' and not re.fullmatch(r'reader-pg-(?:backup-fixture|import)-[a-f0-9]{12}',a.source):raise ValueError('Refusing non-Reader database container')
    if not re.fullmatch(r'sha256:[a-f0-9]{64}',a.image):raise ValueError('Require immutable local image ID')
    image=command(['docker','inspect','--format','{{.Image}}',a.source]).decode().strip()
    if image!=a.image:raise ValueError('Source image does not match approved local image')
    # Restore on no network, never into the production instance.
    restore='reader-pg-backup-restore-'+uuid.uuid4().hex[:12]
    output=a.output.absolute()
    if not output.parent.is_dir() or output.parent.is_symlink() or output.exists() or output.is_symlink():raise ValueError('Output must be new in an existing trusted directory')
    fd,tmp=tempfile.mkstemp(prefix='.'+output.name+'.',suffix='.partial',dir=output.parent)
    holder=None
    try:
        with os.fdopen(fd,'w+b') as dump, tempfile.TemporaryFile() as errors:
            holder=subprocess.Popen(sql_args(a.source,'reader'),stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=errors)
            holder.stdin.write(b"BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\nSELECT pg_export_snapshot();\n");holder.stdin.flush()
            snapshot=holder.stdout.readline().decode().strip()
            if not re.fullmatch(r'[A-Fa-f0-9]+-[A-Fa-f0-9]+-[0-9]+',snapshot):raise RuntimeError('No valid exported snapshot')
            subprocess.run(['docker','exec','-e','PGOPTIONS=-c statement_timeout=0 -c idle_in_transaction_session_timeout=0',a.source,'pg_dump','-Fc','--no-owner','--no-acl','-U','reader_admin','-d','reader','--snapshot',snapshot],stdout=dump,stderr=subprocess.PIPE,check=True,timeout=900)
            dump.flush();os.fsync(dump.fileno())
            expected=manifest(a.source,'reader',snapshot)
            holder.stdin.write(b'ROLLBACK;\n\\q\n');holder.stdin.flush()
            if holder.wait(timeout=20)!=0:raise RuntimeError('Snapshot holder failed')
            holder=None
            env={**os.environ,'POSTGRES_PASSWORD':secrets.token_hex(24)}
            command(['docker','run','--rm','-d','--name',restore,'--label','reader.backup=isolated-restore','--network','none','--memory','1024m','--cpus','1','-e','POSTGRES_PASSWORD','-e','POSTGRES_USER=reader_admin','-e','POSTGRES_DB=reader',a.image],env=env)
            for _ in range(60):
                if subprocess.run(['docker','exec',restore,'pg_isready','-q','-h','127.0.0.1','-U','reader_admin','-d','reader'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0:break
                time.sleep(.5)
            else:raise RuntimeError('Restore instance unavailable')
            dump.seek(0)
            subprocess.run(['docker','exec','-i',restore,'pg_restore','--no-owner','--no-acl','--exit-on-error','-U','reader_admin','-d','reader'],stdin=dump,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE,check=True,timeout=900)
            if manifest(restore,'reader')!=expected:raise RuntimeError('Restored data does not match exported snapshot')
            dump.seek(0,os.SEEK_END);size=dump.tell()
            # Publish atomically, never overwrite even if the requested name appeared concurrently.
            os.link(tmp,output)
            print(f'Verified PostgreSQL dump: {size} bytes; {len(expected)} tables; {sum(n for n,_ in expected.values())} rows; independent snapshot/restore hash parity.')
    finally:
        if holder is not None:
            try:
                holder.stdin.close()
                holder.wait(timeout=10)
            except (OSError,subprocess.TimeoutExpired):holder.kill();holder.wait()
        subprocess.run(['docker','rm','-f','-v',restore],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=30)
        os.unlink(tmp)
if __name__=='__main__':
    try:main()
    except Exception as exc:
        # Do not include command stderr, SQL, row values or credentials in operational logs.
        detail = str(exc) if isinstance(exc,(ValueError,RuntimeError)) else type(exc).__name__
        if isinstance(exc,subprocess.CalledProcessError):
            # Only a fixed subprocess category, never arguments or row data.
            detail += ' (' + next((x for x in ('pg_dump','pg_restore','psql','inspect','run') if x in exc.cmd),'docker') + ')'
            if '--source' in __import__('sys').argv and __import__('sys').argv[__import__('sys').argv.index('--source')+1].startswith('reader-pg-backup-fixture-'):
                detail += ': ' + (exc.stderr or b'').decode(errors='replace')[:400]
        raise SystemExit(f'Verified Reader PG backup failed: {detail}') from None
