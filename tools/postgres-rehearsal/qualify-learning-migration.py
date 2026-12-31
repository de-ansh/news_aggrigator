#!/usr/bin/env python3
"""Rehearse additive LearningProgress DDL and both approved backup schema versions.
Requires the already qualified old PG app image and actual PG image; synthetic only.
"""
import argparse, pathlib, re, secrets, subprocess, tempfile, time, uuid, os
ROOT=pathlib.Path(__file__).resolve().parents[2]
def cmd(args,**kw):return subprocess.run(args,check=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=kw.pop('timeout',90),**kw).stdout
def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--db-image',required=True);p.add_argument('--old-app-image',required=True)
    a=p.parse_args()
    for image in (a.db_image,a.old_app_image):
        if not re.fullmatch(r'sha256:[a-f0-9]{64}',image):raise ValueError('Require exact local image ID')
        cmd(['docker','image','inspect',image])
    n='reader-pg-backup-fixture-'+uuid.uuid4().hex[:12]
    ps=['docker','exec','-i',n,'psql','-X','-q','-v','ON_ERROR_STOP=1','-U','reader_admin','-d','reader']
    try:
        env={**os.environ,'POSTGRES_PASSWORD':secrets.token_hex(24)}
        cmd(['docker','run','--rm','-d','--name',n,'--network','none','--memory','1024m','--cpus','1','-e','POSTGRES_PASSWORD','-e','POSTGRES_USER=reader_admin','-e','POSTGRES_DB=reader',a.db_image],env=env)
        for _ in range(60):
            if subprocess.run(['docker','exec',n,'pg_isready','-q','-h','127.0.0.1','-U','reader_admin','-d','reader'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0:break
            time.sleep(.5)
        else:raise RuntimeError('Disposable database unavailable')
        ddl=cmd(['docker','run','--rm','--network','none','--entrypoint','sh',a.old_app_image,'-c','test "$(cat prisma/.reader-provider)" = postgresql && node_modules/.bin/prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script'])
        cmd(ps,input=ddl)
        cmd(ps,input=b"""INSERT INTO sources(type,feed_url,title) VALUES('manual','https://example.test/source','Synthetic source');
INSERT INTO articles(source_id,title,canonical_url,status,language) VALUES(1,'Synthetic article','https://example.test/article','extracted','eng');
INSERT INTO user_article_state(article_id,user_email,is_starred,notes) VALUES(1,'owner@example.test',true,'Original private fictional note');""")
        with tempfile.TemporaryDirectory(prefix='reader-learning-migration-') as t:
            d=pathlib.Path(t);f=d/'app.env';f.write_text('DATABASE_URL=postgresql://reader_app:'+secrets.token_hex(32)+'@reader-db:5432/reader\n');f.chmod(0o600)
            cmd(['python3',str(ROOT/'tools/postgres-rehearsal/provision-app-role.py'),'--container',n,'--image',a.db_image,'--env',str(f)])
            script=ROOT/'tools/postgres-backup/verified-backup.py'
            before=cmd(['python3',str(script),'--source',n,'--image',a.db_image,'--output',str(d/'before.dump')],timeout=300)
            assert b'16 tables' in before;print(before.decode().strip(),flush=True)
            # Exact relational state hashes before and after; no rows printed.
            import importlib.util
            spec=importlib.util.spec_from_file_location('backup_manifest',script);mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
            baseline=mod.manifest(n,'reader')
            sql=(ROOT/'backend/prisma/postgres/2027-01-18-learning-progress.sql').read_bytes()
            cmd(ps,input=sql);cmd(ps,input=sql)
            current=mod.manifest(n,'reader')
            assert set(current)==set(baseline)|{'learning_progress'}
            assert all(current[k]==v for k,v in baseline.items()) and current['learning_progress'][0]==0
            assert cmd(ps+['-Atc',"SELECT has_table_privilege('reader_app','learning_progress','SELECT') AND has_table_privilege('reader_app','learning_progress','INSERT') AND has_table_privilege('reader_app','learning_progress','UPDATE') AND has_table_privilege('reader_app','learning_progress','DELETE') AND NOT has_table_privilege('reader_app','learning_progress','TRUNCATE') AND NOT has_schema_privilege('reader_app','public','CREATE')"]).strip()==b't'
            # Exercise the newly granted role; not admin.
            cmd(ps,input=b"""SET ROLE reader_app; INSERT INTO learning_progress(user_email,path_id,step_id,notes,updated_at) VALUES('owner@example.test','karpathy-ai-engineering','micrograd','Synthetic note',now()); RESET ROLE;""")
            after=cmd(['python3',str(script),'--source',n,'--image',a.db_image,'--output',str(d/'after.dump')],timeout=300)
            assert b'17 tables' in after;print(after.decode().strip(),flush=True)
            print('PASS: idempotent additive PG DDL, all prior table hashes unchanged, expected DML-only grant, 16/17-table independent restores.')
    finally:subprocess.run(['docker','rm','-f','-v',n],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=30)
if __name__=='__main__':main()
