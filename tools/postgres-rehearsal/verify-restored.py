#!/usr/bin/env python3
"""Verify the final, quiesced Reader database after restoring the verified dump.
Does not modify data or print raw database contents. Invoke before releasing writers.
"""
import argparse, pathlib, re, sqlite3
from importlib.machinery import SourceFileLoader
from rehearse import TABLES, file_digest, ident, pg_manifest, schema, sqlite_manifest
import subprocess
def query(container,statement):
    return subprocess.run(['docker','exec',container,'psql','-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-U','reader_admin','-d','reader','-c',statement],check=True,capture_output=True,timeout=180).stdout.decode().splitlines()
def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--source',required=True,type=pathlib.Path);p.add_argument('--source-sha256',required=True)
    p.add_argument('--image',required=True);p.add_argument('--container',default='news-reader-postgres')
    a=p.parse_args()
    if a.container!='news-reader-postgres' and not re.fullmatch(r'reader-pg-backup-fixture-[a-f0-9]{12}',a.container):raise ValueError('Refusing unrelated target')
    if not re.fullmatch(r'sha256:[a-f0-9]{64}',a.image):raise ValueError('Immutable image required')
    actual=subprocess.run(['docker','inspect',a.container,'--format','{{.Image}}'],check=True,capture_output=True,text=True).stdout.strip()
    if actual!=a.image:raise ValueError('Image identity mismatch')
    src=a.source.absolute()
    if src.name=='reader.db' or src.is_symlink() or not src.is_file() or src.stat().st_mode&0o077:raise ValueError('Use private verified snapshot, not live DB')
    if not re.fullmatch(r'[a-f0-9]{64}',a.source_sha256) or file_digest(src)!=a.source_sha256:raise ValueError('Snapshot digest mismatch')
    if any(pathlib.Path(str(src)+suffix).exists() for suffix in ('-wal','-shm','-journal')):raise ValueError('Snapshot has sidecar')
    with sqlite3.connect(src.as_uri()+'?mode=ro&immutable=1',uri=True) as c:
        c.execute('PRAGMA query_only=ON')
        if c.execute('PRAGMA quick_check').fetchall()!=[('ok',)] or c.execute('PRAGMA foreign_key_check').fetchone():raise ValueError('Snapshot integrity/foreign keys failed')
        columns=schema(c);expected=sqlite_manifest(c,columns)
        if pg_manifest(a.container,'reader',columns,'reader_admin')!=expected:raise ValueError('Restored row hashes differ')
        actual_tables=query(a.container,"SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")
        if set(actual_tables)!=set(TABLES):raise ValueError('Unexpected restored schema')
        for table,seq in c.execute('SELECT name,seq FROM sqlite_sequence'):
            if table not in TABLES or not isinstance(seq,int) or seq<0:raise ValueError('Invalid sequence')
            maxid=c.execute('SELECT COALESCE(max(id),0) FROM '+ident(table)).fetchone()[0]
            if query(a.container,f"SELECT last_value::text||'|'||is_called::text FROM public.{ident(table+'_id_seq')}")!=[f'{max(seq,maxid,1)}|'+('true' if seq>0 else 'false')]:raise ValueError('Restored sequence differs')
        if file_digest(src)!=a.source_sha256:raise ValueError('Source changed during verification')
        print(f'PASS: restored target matches {len(expected)} tables, {sum(n for n,_ in expected.values())} rows, canonical hashes and sequences.')
if __name__=='__main__':
    try:main()
    except (ValueError,RuntimeError) as exc:raise SystemExit(str(exc)) from None
    except Exception as exc:raise SystemExit('Target verification failed: '+type(exc).__name__) from None
